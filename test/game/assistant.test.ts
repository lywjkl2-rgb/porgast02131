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
import { fuse, fuseTypes, readMember } from "./src/fusion.js";
import { CLASSIC_WAVES, ENDLESS_BUILDS } from "./src/guide.js";
import { getNatureStatMultiplier } from "#data/nature";
import { Stat } from "#enums/stat";
import { PokemonMove } from "#data/moves/pokemon-move";
import { moveStrength, planMove } from "./src/moves.js";
import { cannonLevelBoost, DRAGON, finalPrep, FINAL_LEVEL_CAP } from "./src/boss.js";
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

  it("제작법의 기술 습득 경로와 융합 타입이 게임과 같다", async () => {
    const { speciesEggMoves } = await import("#balance/moves/egg-moves");
    const { tmPoolTiers } = await import("#balance/tm-pool-tiers");
    const { allMoves } = await import("#data/data-lists");
    const { PokemonType } = await import("#enums/pokemon-type");
    const check = (id, move, how) => {
      const label = `${id} ${move} ${how}`;
      const level = Number(how.match(/Lv\.(\d+)/)?.[1]);
      const egg = Number(how.match(/알기술 (\d)/)?.[1]);
      const root = speciesDataRegistry.getSpecies(SpeciesId[id]).getRootSpeciesId();
      if (level) expect(speciesDataRegistry.getLevelMoves(SpeciesId[id]).some(([l, m]) => l === level && m === MoveId[move]), label).toBe(true);
      if (egg) expect(speciesEggMoves[root][egg - 1], label).toBe(MoveId[move]);
      if (how.includes("TM")) expect(speciesDataRegistry.getTms(SpeciesId[id]), label).toContain(MoveId[move]);
      return level || egg || how.includes("TM");
    };
    for (const s of ENDLESS_BUILDS.flatMap(b => b.sets)) {
      for (const [name, move, how] of s.moves) {
        expect(allMoves[MoveId[move]].name, move).toBeTruthy();
        if (how.includes("TM")) expect(tmPoolTiers[MoveId[move]], name).toBe(how.includes("그레이트") ? ModifierTier.GREAT : ModifierTier.COMMON);
        if (!s.species || s.also) continue;
        for (const part of how.split(" · ")) {
          const id = /^(콜로솔트|데스니칸)/.test(part) ? s.material ?? s.species : s.species;
          expect(check(id, move, part), `${name} ${part}`).toBeTruthy();
        }
      }
      if (!s.material) continue;
      const types = id => { const x = speciesDataRegistry.getSpecies(SpeciesId[id]); return [x.type1, x.type2]; };
      expect(fuseTypes(types(s.species), types(s.material)).map(t => PokemonType[t])).toEqual(s.types);
    }
    check("LINOONE", "EXTREME_SPEED", "알기술 1");
    check("LINOONE", "SUPER_FANG", "TM");
    check("RATICATE", "EXTREME_SPEED", "알기술 4");
    check("RATICATE", "SUPER_FANG", "Lv.34");
    check("COFAGRIGUS", "CURSE", "Lv.29");
  });

  it.each(["DODRIO", "FURRET", "RAPIDASH", "RATICATE", "DUDUNSPARCE", "PACHIRISU"])("도주 재료 후보 %s의 특성과 진화 전 특성 칸이 같다", id => {
    const s = speciesDataRegistry.getSpecies(SpeciesId[id]);
    const slot = [s.ability1, s.ability2, s.abilityHidden].indexOf(AbilityId.RUN_AWAY);
    expect(slot).toBeGreaterThanOrEqual(0);
    const root = speciesDataRegistry.getSpecies(s.getRootSpeciesId());
    expect([root.ability1, root.ability2, root.abilityHidden][slot]).toBe(AbilityId.RUN_AWAY);
  });

  it("도주 패시브는 직구리에는 남고 링곰에서는 사라진다", () => {
    const passive = id => speciesDataRegistry.getSpecies(id).getPassiveAbility(0);
    expect(passive(SpeciesId.LINOONE)).toBe(AbilityId.RUN_AWAY);
    expect(passive(SpeciesId.URSARING)).not.toBe(AbilityId.RUN_AWAY);
  });

  it("합체형: 소금절이·씨뿌리기·저주가 겹쳐 최대 HP의 7/16씩 깎는다", async () => {
    game.override.moveset([MoveId.SALT_CURE, MoveId.LEECH_SEED, MoveId.CURSE, MoveId.PROTECT]).enemyLevel(100).startingLevel(5);
    await game.classicMode.startBattle(SpeciesId.TREVENANT, SpeciesId.GARGANACL);
    const [mon, material] = game.scene.getPlayerParty();
    mon.fusionSpecies = material.species;
    mon.fusionFormIndex = 0;
    mon.calculateStats();
    mon.hp = mon.getMaxHp();
    const enemy = game.scene.getEnemyPokemon();
    const max = enemy.getMaxHp();
    for (const move of [MoveId.SALT_CURE, MoveId.LEECH_SEED]) {
      game.move.select(move);
      await game.setTurnOrder([0, 2]);
      await game.move.forceHit();
      await game.toNextTurn();
    }
    const before = [enemy.hp, mon.hp];
    game.move.select(MoveId.CURSE);
    await game.toNextTurn();
    const lost = Math.floor(max / 4) + Math.floor(max / 16) + Math.floor(max / 8);
    expect(before[0] - enemy.hp).toBe(lost);
    expect(mon.hp).toBeGreaterThan(0);
    game.doSwitchPokemon(1);
    await game.phaseInterceptor.to("TurnEndPhase", false);
    for (const tag of ["SALT_CURED", "SEEDED", "CURSED"]) expect(enemy.getTag(tag), tag).toBeDefined();
  });

  it("저주: HP가 절반 이하면 쓰러지지만 저주는 걸린다", async () => {
    game.override.moveset([MoveId.CURSE]);
    await game.classicMode.startBattle(SpeciesId.TREVENANT, SpeciesId.GARGANACL);
    game.scene.getPlayerPokemon().hp = 1;
    const enemy = game.scene.getEnemyPokemon();
    game.move.select(MoveId.CURSE);
    game.doSelectPartyPokemon(1);
    await game.toNextTurn();
    expect(game.scene.getPlayerParty().some(p => p.isFainted())).toBe(true);
    expect(enemy.getTag("CURSED")).toBeDefined();
  });

  it("도주 특성이면 느려도 확정으로 도망친다", async () => {
    const chance = () => game.scene.phaseManager.create("AttemptRunPhase").calculateEscapeChance(0);
    game.override.startingLevel(1);
    await game.classicMode.startBattle(SpeciesId.SHUCKLE);
    expect(chance()).toBeLessThan(100);
    game.override.ability(AbilityId.RUN_AWAY);
    expect(chance()).toBeLessThanOrEqual(100);
    const { applyAbAttrs } = await import("#abilities/apply-ab-attrs");
    const holder = { value: 0 };
    applyAbAttrs("RunSuccessAbAttr", { pokemon: game.scene.getPlayerPokemon(), chance: holder });
    expect(holder.value).toBeGreaterThanOrEqual(100);
  });

  it("최종 보스 준비: 다이맥스포 배율과 테라스탈 횟수가 게임과 같다", async () => {
    const { allMoves } = await import("#data/data-lists");
    const { PokemonType } = await import("#enums/pokemon-type");
    game.override.moveset([MoveId.SPLASH]).startingLevel(201);
    await game.classicMode.startBattle(SpeciesId.MIRAIDON, SpeciesId.SEAKING);
    game.scene.currentBattle.waveIndex = 196;
    expect(game.scene.getMaxExpLevel()).toBe(FINAL_LEVEL_CAP);
    const cannon = allMoves[MoveId.DYNAMAX_CANNON];
    expect(cannon.type).toBe(DRAGON);
    const [attr] = cannon.getAttrs("MovePowerMultiplierAttr");
    const mon = game.scene.getPlayerPokemon();
    const power = { value: 100 };
    attr.apply(game.scene.getEnemyPokemon(), mon, cannon, [power]);
    expect(power.value).toBeCloseTo(100 * cannonLevelBoost(201));

    const { modifierTypes: types } = await import("#data/data-lists");
    const shard = types.TERA_SHARD().generateType?.([], [PokemonType.FAIRY]) ?? types.TERA_SHARD();
    expect(shard.teraType).toBe(PokemonType.FAIRY);
    expect(rate(Object.assign(shard, { id: "TERA_SHARD" }), makeContext(game.scene)).score).toBeGreaterThan(70);
    shard.newModifier(mon).apply(mon);
    expect(finalPrep(game.scene).members[0]).toMatchObject({ tera: PokemonType.FAIRY, plain: 2, withTera: 0 });
    expect(mon.getAttackTypeEffectiveness(DRAGON)).toBe(2);

    const recorder = createRecorder(() => game.scene, null, []);
    game.move.selectWithTera(MoveId.SPLASH);
    await game.toNextTurn();
    recorder.tick();
    expect(mon.getAttackTypeEffectiveness(DRAGON)).toBe(0);
    expect(finalPrep(game.scene).teraUsed).toBe(true);
    expect(recorder.current.waves[196].tera.type).toBe(PokemonType.FAIRY);
    game.scene.arena.playerTerasUsed = 1;
    const heal = game.scene.phaseManager.create("PartyHealPhase", false);
    heal.start();
    expect(game.scene.arena.playerTerasUsed).toBe(0);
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
