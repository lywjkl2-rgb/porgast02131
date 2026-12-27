// 포켓로그 저장소 안에서 실행되는 대조 테스트. `test/game/run.sh <포켓로그 경로>`로 실행한다.
// @ts-nocheck
import { modifierTypes } from "#data/data-lists";
import { getTypeDamageMultiplier } from "#data/type";
import { classicFixedBattles } from "#trainers/fixed-battle-configs";
import { AbilityId } from "#enums/ability-id";
import { MoveId } from "#enums/move-id";
import { ModifierPoolType } from "#enums/modifier-pool-type";
import { ModifierTier } from "#enums/modifier-tier";
import { SpeciesId } from "#enums/species-id";
import { getPlayerModifierTypeOptions, getPlayerShopModifierTypeOptionsForWave, regenerateModifierPoolThresholds } from "#modifiers/modifier-type";
import { GameManager } from "#test/framework/game-manager";
import { speciesDataRegistry } from "#app/global-species-data-registry";
import Phaser from "phaser";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readTokens, tokenMultipliers } from "./src/endless.js";
import { fuse, readMember } from "./src/fusion.js";
import { CLASSIC_WAVES } from "./src/guide.js";
import { getNatureStatMultiplier } from "#data/nature";
import { Stat } from "#enums/stat";
import { PokemonMove } from "#data/moves/pokemon-move";
import { moveStrength, planMove } from "./src/moves.js";
import { createRecorder } from "./src/history.js";
import { adviseShop, makeContext, planPurchases, rate, usableBy } from "./src/shop.js";
import { effectiveness } from "./src/types.js";

describe("포켓로그 어시스턴트", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleStyle("single")
      .ability(AbilityId.BALL_FETCH)
      .enemySpecies(SpeciesId.SNORLAX)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .startingLevel(60)
      .enemyLevel(100)
      .criticalHits(false);
  });

  const snap = () => JSON.stringify([
    Phaser.Math.RND.state(), game.scene.rngOffset, game.scene.rngSeedOverride, game.scene.money,
    game.scene.modifiers.map(m => [m.type.id, m.stackCount]),
    game.scene.getPlayerParty().map(p => [p.hp, p.turnData, p.summonData.statStages, p.getMoveset().map(m => m.ppUsed)]),
  ]);

  it("실제 보상 풀의 모든 도구를 평가하고, 게임 상태를 바꾸지 않는다", async () => {
    game.override.moveset([MoveId.EARTHQUAKE, MoveId.TACKLE]);
    await game.classicMode.startBattle(SpeciesId.GARCHOMP, SpeciesId.EEVEE, SpeciesId.PIKACHU);
    const party = game.scene.getPlayerParty();
    party[1].hp = 1;
    const seen = new Set();
    const unknown = new Set();
    for (let i = 0; i < 60; i++) {
      game.scene.currentBattle.waveIndex = 1 + i * 3;
      regenerateModifierPoolThresholds(party, ModifierPoolType.PLAYER, 0);
      const options = getPlayerModifierTypeOptions(6, party, [...Array(6).keys()].map(t => Math.min(t, ModifierTier.MASTER)));
      const before = snap();
      const ctx = makeContext(game.scene);
      for (const { type } of options) {
        const r = rate(type, ctx);
        seen.add(type.id);
        if (r.reason === "평가 자료 없음") unknown.add(type.id);
        expect(r.score, type.id).toBeGreaterThanOrEqual(0);
        expect(r.score, type.id).toBeLessThanOrEqual(100);
        if (r.target && usableBy(type, party)) {
          expect(usableBy(type, party).map(p => p.getNameToRender()), type.id).toContain(r.target);
        }
      }
      expect(snap()).toBe(before);
    }
    expect([...unknown]).toEqual([]);
    expect(seen.size).toBeGreaterThan(30);
  });

  it("보상 풀에 정의된 모든 도구에 평가 규칙이 있다", async () => {
    await game.classicMode.startBattle(SpeciesId.GARCHOMP);
    const ctx = makeContext(game.scene);
    const { modifierPool } = await import("#modifiers/modifier-pools");
    const types = Object.values(modifierPool).flat().map(m => m.modifierType);
    expect(types.length).toBeGreaterThan(70);
    // 대상 조건에 걸려 규칙까지 가지 못하는 일이 없도록 조건을 뺀다.
    const open = t => ({ id: t.id, selectFilter: () => null });
    expect(types.map(t => t.id).filter(id => !id)).toEqual([]);
    expect(types.filter(t => rate(open(t), ctx).reason === "평가 자료 없음").map(t => t.id)).toEqual([]);
  });

  it("실제 상점 목록으로 예산 안에서 부활을 산다", async () => {
    await game.classicMode.startBattle(SpeciesId.GARCHOMP, SpeciesId.EEVEE);
    game.scene.getPlayerParty()[1].hp = 0;
    game.scene.money = 100000;
    game.scene.currentBattle.waveIndex = 45;
    const shop = getPlayerShopModifierTypeOptionsForWave(45, game.scene.getWaveMoneyAmount(1));
    const { plan, left } = planPurchases(shop, makeContext(game.scene));
    expect(plan).toHaveLength(1);
    expect(plan[0].name).toBe(modifierTypes.REVIVE().name);
    expect(left).toBe(100000 - plan[0].cost);
  });

  it("공략의 고정 배틀과 보상이 게임과 같다", () => {
    const label = { [ModifierTier.ROGUE]: "로그", [ModifierTier.ULTRA]: "울트라", [ModifierTier.GREAT]: "그레이트" };
    const fixed = Object.entries(classicFixedBattles).filter(([w]) => Number(w) !== 5);
    expect(CLASSIC_WAVES.map(w => w.wave).filter(w => w !== 200)).toEqual(fixed.map(([w]) => Number(w)));
    for (const [wave, config] of fixed) {
      const tiers = config.customModifierRewardSettings?.guaranteedModifierTiers;
      const count = {};
      for (const t of tiers ?? []) count[label[t]] = (count[label[t]] ?? 0) + 1;
      const expected = Object.entries(count).map(([k, v]) => `${k} ${v}`).join(" · ");
      const actual = (CLASSIC_WAVES.find(w => w.wave === Number(wave)).reward ?? "").replace("록캡슐 + ", "");
      expect(actual, wave).toBe(expected);
    }
  });

  it.each([
    [SpeciesId.ETERNAL_FLOETTE, AbilityId.MAGIC_GUARD], [SpeciesId.PUMPKABOO, AbilityId.ILLUMINATE],
    [SpeciesId.GOURGEIST, AbilityId.ILLUMINATE], [SpeciesId.TEDDIURSA, AbilityId.RUN_AWAY],
  ])("공략에 적은 패시브가 게임과 같다 (%i)", (species, ability) => {
    expect(speciesDataRegistry.getSpecies(species).getPassiveAbility(0)).toBe(ability);
  });

  it("적 토큰 배율을 읽는다", async () => {
    await game.classicMode.startBattle(SpeciesId.GARCHOMP);
    const token = modifierTypes.ENEMY_DAMAGE_REDUCTION().newModifier();
    token.type.id = "ENEMY_DAMAGE_REDUCTION";
    token.stackCount = 40;
    game.scene.addEnemyModifier(token);
    expect(tokenMultipliers(readTokens(game.scene)).myDamage).toBeCloseTo(0.975 ** 40);
  });

  it("타입표가 게임과 같다", () => {
    for (let a = 0; a < 18; a++) for (let d = 0; d < 18; d++) {
      expect(effectiveness(a, [d]), `${a}->${d}`).toBe(getTypeDamageMultiplier(a, d));
    }
  });

  it.each([
    [SpeciesId.GARCHOMP, SpeciesId.SCIZOR], [SpeciesId.SCIZOR, SpeciesId.GARCHOMP],
    [SpeciesId.SNORLAX, SpeciesId.CHARIZARD], [SpeciesId.CHARIZARD, SpeciesId.PIDGEOT],
    [SpeciesId.PIKACHU, SpeciesId.RAICHU], [SpeciesId.GENGAR, SpeciesId.GASTLY],
  ])("융합 예측이 실제 융합과 같다 (%i + %i)", async (a, b) => {
    // 특성 덮어쓰기를 끄고 실제 특성을 비교한다.
    game.override.ability(AbilityId.NONE);
    await game.classicMode.startBattle(a, b);
    const [base, material] = game.scene.getPlayerParty();
    const predicted = fuse(readMember(base), readMember(material));
    base.fuse(material);
    expect(base.calculateBaseStats()).toEqual(predicted.stats);
    expect(base.getTypes({ includeTeraType: false, bypassSummonData: true }).filter(t => t >= 0)).toEqual(predicted.types);
    expect(base.getAbility(true).name).toBe(predicted.ability);
    expect(readMember(base).baseStats).toEqual(predicted.stats);
  });

  it("기억버섯과 기술머신은 실제 기술로 잊을 기술을 고르고, 상태를 바꾸지 않는다", async () => {
    game.override.moveset([MoveId.THUNDERBOLT, MoveId.THUNDER_SHOCK, MoveId.ICE_BEAM, MoveId.NASTY_PLOT]);
    await game.classicMode.startBattle(SpeciesId.MIRAIDON);
    const [ace] = game.scene.getPlayerParty();
    ace.moveset = [MoveId.THUNDERBOLT, MoveId.THUNDER_SHOCK, MoveId.ICE_BEAM, MoveId.NASTY_PLOT].map(id => new PokemonMove(id));
    const ctx = makeContext(game.scene);
    const before = snap();
    const pulse = planMove(ace, ctx.move(MoveId.DRAGON_PULSE));
    expect([pulse.learn, pulse.forget.id]).toEqual([true, MoveId.THUNDER_SHOCK]);
    expect(moveStrength(ace, ctx.move(MoveId.HYPER_BEAM))).toBeLessThan(moveStrength(ace, ctx.move(MoveId.TRI_ATTACK)));
    const mushroom = modifierTypes.MEMORY_MUSHROOM();
    mushroom.id = "MEMORY_MUSHROOM";
    const rated = rate(mushroom, ctx);
    expect(rated.swap.move.name).toBeTruthy();
    expect(rated.swap.forget.id).toBe(MoveId.THUNDER_SHOCK);
    expect(snap()).toBe(before);
  });

  it("성격표가 게임과 같고, 클리어한 파티에 부작용 큰 기술을 권하지 않는다", async () => {
    const order = [Stat.ATK, Stat.DEF, Stat.SPD, Stat.SPATK, Stat.SPDEF];
    for (let n = 0; n < 25; n++) {
      const up = order.filter(s => getNatureStatMultiplier(n, s) > 1);
      const down = order.filter(s => getNatureStatMultiplier(n, s) < 1);
      expect([up, down]).toEqual(n % 6 === 0 ? [[], []] : [[order[Math.floor(n / 5)]], [order[n % 5]]]);
    }
    await game.classicMode.startBattle(SpeciesId.MIRAIDON, SpeciesId.OBSTAGOON);
    const [ace] = game.scene.getPlayerParty();
    ace.moveset = [MoveId.SURF, MoveId.SPACIAL_REND, MoveId.ELECTRO_DRIFT, MoveId.THUNDER_CAGE].map(id => new PokemonMove(id));
    const ctx = makeContext(game.scene);
    expect(ctx.carry).toBe(ace);
    expect(planMove(ace, ctx.move(MoveId.OVERHEAT)).learn).toBe(false);
    expect(ctx.learnable(ace).some(m => m.isUnimplemented)).toBe(false);
    // 강화 도구의 남은 배틀 수
    const x = modifierTypes.TEMP_STAT_STAGE_BOOSTER().generateType([], [Stat.SPATK]);
    x.id = "TEMP_STAT_STAGE_BOOSTER";
    game.scene.addModifier(x.newModifier());
    expect(makeContext(game.scene).boostLeft("TEMP_STAT_STAGE_BOOSTER", Stat.SPATK)).toBe(5);
    expect(rate(x, { ...makeContext(game.scene), wave: 162, danger: { wave: 164 } }).score).toBeLessThan(20);
  });

  it("보상으로 융합하면 전후 타입을 기록한다", async () => {
    game.override.ability(AbilityId.NONE).moveset([MoveId.SPLASH]);
    await game.classicMode.startBattle(SpeciesId.MIRAIDON, SpeciesId.SCIZOR, SpeciesId.SNORLAX);
    const [base, material] = game.scene.getPlayerParty();
    const options = getPlayerModifierTypeOptions(3, game.scene.getPlayerParty());
    const type = modifierTypes.DNA_SPLICERS();
    type.id = "DNA_SPLICERS";
    options[0].type = type;
    let applied = null;
    const shop = { phaseName: "SelectModifierPhase", typeOptions: options, rerollCount: 0, applyModifier: m => { applied = m; } };
    const scene = Object.create(game.scene, { phaseManager: { value: { getCurrentPhase: () => shop } } });
    const recorder = createRecorder(() => scene, null, []);
    recorder.tick();
    const wave = recorder.current.waves[1];
    expect(wave.shop.options).toHaveLength(3); // 고르기 전에도 후보가 남는다
    expect(adviseShop(scene).rewards.find(r => r.id === "DNA_SPLICERS").reason).toMatch(/←|조합/);
    shop.applyModifier(type.newModifier(base, material));
    expect(applied).not.toBeNull();
    base.fuse(material);
    expect(wave.shop.fusion.after).toEqual(base.getTypes({ includeTeraType: false, bypassSummonData: true }).filter(t => t >= 0));
    expect(wave.shop.picked.id).toBe("DNA_SPLICERS");
  });
});
