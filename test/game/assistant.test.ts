// 포켓로그 저장소 안에서 실행되는 대조 테스트. `test/game/run.sh <포켓로그 경로>`로 실행한다.
// @ts-nocheck
import { allMoves, modifierTypes } from "#data/data-lists";
import { getTypeDamageMultiplier } from "#data/type";
import { AbilityId } from "#enums/ability-id";
import { MoveId } from "#enums/move-id";
import { SpeciesId } from "#enums/species-id";
import { GameManager } from "#test/framework/game-manager";
import { calculateBossSegmentDamage } from "#utils/damage";
import Phaser from "phaser";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyShield, predictBattle, predictMove } from "./src/battle.js";
import { endlessRole, readTokens, tokenMultipliers } from "./src/endless.js";
import { fuse, readMember } from "./src/fusion.js";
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

  /** 예측한 뒤 실제로 기술을 써서, 게임이 계산한 데미지 합계와 비교한다. */
  async function compare(move: MoveId, species = SpeciesId.GARCHOMP, percent = 100, setup?: () => void) {
    game.override.moveset([move]);
    await game.classicMode.startBattle(species);
    const user = game.field.getPlayerPokemon();
    const target = game.field.getEnemyPokemon();
    target.waveData.abilityRevealed = true;
    setup?.();
    vi.spyOn(target, "randBattleSeedIntRange").mockReturnValue(percent);
    const predicted = predictMove(game.scene, user, target, allMoves[move]);
    const spy = vi.spyOn(target, "getAttackDamage");
    const hpBefore = target.hp;
    game.move.select(move);
    await game.move.forceHit();
    await game.phaseInterceptor.to("MoveEndPhase");
    const actual = spy.mock.calls.reduce((s, [a], i) => s + (a.simulated === false ? spy.mock.results[i].value.damage : 0), 0);
    return { predicted, actual, lost: hpBefore - target.hp };
  }

  it.each([
    ["TACKLE"], ["EARTHQUAKE"], ["SURF"], ["ICE_BEAM"], ["DOUBLE_KICK"], ["TRIPLE_AXEL"], ["KNOCK_OFF"],
    ["GYRO_BALL"], ["FLARE_BLITZ"], ["SUPER_FANG"], ["SEISMIC_TOSS"],
  ])("%s: 최대 난수가 실제 데미지와 일치", async name => {
    const { predicted, actual } = await compare(MoveId[name]);
    expect(actual).toBeGreaterThan(0);
    expect(actual).toBe(predicted.high);
  });

  it.each([["TACKLE"], ["EARTHQUAKE"], ["DOUBLE_KICK"]])("%s: 최소 난수(85) 오차는 타당 1 이하", async name => {
    const { predicted, actual } = await compare(MoveId[name], undefined, 85);
    expect(Math.abs(actual - predicted.low)).toBeLessThanOrEqual(predicted.hits[1]);
  });

  it("2~5회 기술은 범위 안에 들어온다", async () => {
    const { predicted, actual } = await compare(MoveId.BULLET_SEED);
    expect(predicted.hits).toEqual([2, 5]);
    expect(actual).toBeGreaterThanOrEqual(predicted.low);
    expect(actual).toBeLessThanOrEqual(predicted.high);
  });

  it.each([[1], [2]])("멀티렌즈 %i개의 추가타까지 합산한다", async count => {
    game.override.startingHeldItems([{ name: "MULTI_LENS", count }]);
    const { predicted, actual } = await compare(MoveId.TACKLE);
    expect(predicted.hits).toEqual([1 + count, 1 + count]);
    expect(actual).toBe(predicted.high);
  });

  it("부모의마음 + 멀티렌즈", async () => {
    game.override.startingHeldItems([{ name: "MULTI_LENS", count: 1 }]).ability(AbilityId.PARENTAL_BOND);
    const { predicted, actual } = await compare(MoveId.TACKLE);
    expect(actual).toBe(predicted.high);
  });

  it("적 피해 감소 토큰: 일반 기술은 줄고 고정 피해는 그대로", async () => {
    const addTokens = () => {
      const token = modifierTypes.ENEMY_DAMAGE_REDUCTION().newModifier();
      token.type.id = "ENEMY_DAMAGE_REDUCTION";
      token.stackCount = 40;
      game.scene.addEnemyModifier(token);
      expect(tokenMultipliers(readTokens(game.scene)).myDamage).toBeCloseTo(0.975 ** 40);
    };
    const { predicted, actual } = await compare(MoveId.EARTHQUAKE, undefined, 100, addTokens);
    expect(actual).toBe(predicted.high);
  });

  it("토큰이 있어도 분노의앞니는 HP 절반", async () => {
    const { predicted, actual, lost } = await compare(MoveId.SUPER_FANG, undefined, 100, () => {
      const token = modifierTypes.ENEMY_DAMAGE_REDUCTION().newModifier();
      token.stackCount = 90;
      game.scene.addEnemyModifier(token);
    });
    expect(endlessRole(allMoves[MoveId.SUPER_FANG])).toBe("HP 절반");
    expect(actual).toBe(predicted.high);
    expect(lost).toBe(Math.floor(game.field.getEnemyPokemon().getMaxHp() / 2));
  });

  it("보스 실드에 막힌 실제 감소량을 맞힌다", async () => {
    game.override.startingLevel(100).enemyLevel(60).enemyHealthSegments(4);
    const { predicted, lost } = await compare(MoveId.EARTHQUAKE);
    expect(predicted.shielded).not.toBeNull();
    expect(lost).toBe(predicted.shielded);
  });

  it("실드 규칙이 게임 함수와 같다", () => {
    for (let hp = 1; hp <= 400; hp += 7) {
      for (let dmg = 1; dmg <= 900; dmg += 13) {
        const index = Math.ceil(hp / 100) - 1;
        const [d, cleared] = calculateBossSegmentDamage(dmg, hp, 100, 0, index);
        const mine = applyShield(dmg, hp, 100, index);
        expect(mine.damage).toBe(d);
        if (index > 0) expect(mine.index).toBe(Math.max(cleared - 1, 0));
      }
    }
  });

  it("모든 기술을 계산해도 게임 상태(RNG, 페이즈, 턴 데이터)가 바뀌지 않는다", async () => {
    game.override.moveset([MoveId.TACKLE]);
    await game.classicMode.startBattle(SpeciesId.GARCHOMP);
    const user = game.field.getPlayerPokemon();
    const target = game.field.getEnemyPokemon();
    const { phaseManager: pm, currentBattle } = game.scene;
    currentBattle.randSeedInt(10);
    const pushes = ["pushPhase", "unshiftPhase", "pushNew", "unshiftNew", "queueMessage"].map(n => vi.spyOn(pm, n));
    const snap = () => JSON.stringify([
      Phaser.Math.RND.state(), currentBattle.battleSeedState, game.scene.rngOffset, game.scene.rngSeedOverride,
      user.turnData, target.turnData, user.hp, target.hp, user.summonData.statStages, target.summonData.statStages,
      user.summonData.tags.length, target.summonData.tags.length,
    ]);
    const before = snap();
    const failed = [];
    for (const move of allMoves.filter(Boolean)) {
      const r = predictMove(game.scene, user, target, move);
      if (r.kind === "error") failed.push(`${move.id} ${r.error}`);
    }
    expect(failed).toEqual([]);
    expect(snap()).toBe(before);
    for (const spy of pushes) expect(spy).not.toHaveBeenCalled();
    expect(predictBattle(game.scene).users).toHaveLength(1);
  });

  it("미확인 특성은 예측에 쓰지 않는다", async () => {
    game.override.moveset([MoveId.SURF]).enemyAbility(AbilityId.WATER_ABSORB);
    await game.classicMode.startBattle(SpeciesId.GARCHOMP);
    const target = game.field.getEnemyPokemon();
    const run = () => predictMove(game.scene, game.field.getPlayerPokemon(), target, allMoves[MoveId.SURF]).kind;
    target.waveData.abilityRevealed = false;
    expect(run()).toBe("damage");
    target.waveData.abilityRevealed = true;
    expect(run()).toBe("immune");
  });

  it("반감 특성: 확인 전에는 2배 높게 예측하고, 확인하면 실제와 일치한다", async () => {
    game.override.enemyAbility(AbilityId.FLUFFY);
    let hidden;
    const { predicted, actual } = await compare(MoveId.TACKLE, undefined, 100, () => {
      const target = game.field.getEnemyPokemon();
      target.waveData.abilityRevealed = false;
      hidden = predictMove(game.scene, game.field.getPlayerPokemon(), target, allMoves[MoveId.TACKLE]);
      target.waveData.abilityRevealed = true;
    });
    expect(actual).toBe(predicted.high);
    expect(Math.abs(hidden.high - actual * 2)).toBeLessThanOrEqual(1);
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
});
