/**
 * 예상 데미지 계산.
 *
 * 공식을 다시 구현하지 않고 게임의 `getAttackDamage`를 simulated 모드로 호출한다.
 * 도구, 날씨, 랭크, 특성, 적 토큰이 모두 게임과 같은 코드로 반영된다.
 */

// 게임 enum 값
const CATEGORY_STATUS = 2;
const MULTI_HIT = { TWO: 0, TWO_TO_FIVE: 1, THREE: 2, TEN: 3, BEAT_UP: 4 };

/** 계산할 때마다 위력이 굴려지는 기술. 프레젠트는 시뮬레이션만 해도 회복 페이즈가 생기므로 호출하면 안 된다. */
const RANDOM_POWER_ATTRS = ["PresentPowerAttr", "MagnitudePowerAttr", "DoublePowerChanceAttr"];

const PHASE_MUTATORS = ["pushPhase", "unshiftPhase", "pushNew", "unshiftNew", "queueMessage", "queueAbilityDisplay"];

/** fn을 실행하는 동안 RNG, 페이즈 큐, 턴 데이터가 바뀌지 않게 막고 끝나면 원래대로 돌린다. */
export function withoutSideEffects(scene, user, fn) {
  const { phaseManager: pm, currentBattle: battle } = scene;
  const seedState = battle.battleSeedState;
  const { hitCount, hitsLeft } = user.turnData;
  for (const name of PHASE_MUTATORS) {
    if (typeof pm[name] === "function") {
      Object.defineProperty(pm, name, { value: () => {}, configurable: true, writable: true });
    }
  }
  let result;
  try {
    // 전역 RNG 상태를 저장하고 복원해 주는 게임 함수
    scene.executeWithSeedOffset(() => {
      try {
        result = fn();
      } catch (error) {
        // 여기서 던지면 게임이 RNG 상태를 복원하지 못한다.
        result = { kind: "error", error };
      }
    }, 0);
  } finally {
    for (const name of PHASE_MUTATORS) {
      delete pm[name];
    }
    battle.battleSeedState = seedState;
    user.turnData.hitCount = hitCount;
    user.turnData.hitsLeft = hitsLeft;
  }
  return result;
}

/** 게임의 calculateBossSegmentDamage와 같은 규칙: 보스 실드가 초과 데미지를 막는다. */
export function applyShield(damage, hp, segmentHp, segmentIndex, minIndex = 0) {
  if (segmentIndex <= 0) {
    return { damage, index: 0 };
  }
  const threshold = segmentHp * segmentIndex;
  const leftover = damage - (hp - Math.round(threshold));
  if (leftover < 0) {
    return { damage, index: segmentIndex };
  }
  if (leftover === 0) {
    return { damage, index: segmentIndex - 1 };
  }
  const bypassed = Math.min(Math.max(Math.floor(Math.log2(leftover / segmentHp)), 0), segmentIndex - minIndex);
  return {
    damage: Math.max(Math.floor(hp - threshold + segmentHp * bypassed), 1),
    index: Math.max(segmentIndex - bypassed - 1, 0),
  };
}

/** 한 번의 기술(여러 타)을 맞은 뒤의 대상 상태 */
export function applyHits(target, hits) {
  let { hp, index } = target;
  for (const hit of hits) {
    if (hp <= 0) break;
    let dealt = hit;
    if (target.segments > 0) {
      ({ damage: dealt, index } = applyShield(hit, hp, target.maxHp / target.segments, index, target.minIndex));
    }
    hp -= Math.min(dealt, hp);
  }
  return { ...target, hp, index };
}

/** 같은 데미지를 반복했을 때 쓰러뜨리는 데 필요한 횟수 */
export function turnsToKo(target, hits, limit = 99) {
  let state = target;
  for (let n = 1; n <= limit; n++) {
    state = applyHits(state, hits);
    if (state.hp <= 0) return n;
  }
  return null;
}

const roll = (hits, percent) => hits.map(d => Math.max(Math.floor((d * percent) / 100), 1));

function hitCounts(user, target, move) {
  let min = 1;
  let max = 1;
  const attr = move.getAttrs("MultiHitAttr")[0];
  if (attr) {
    const holder = { value: 1 };
    attr.apply(user, target, move, [holder]);
    if (attr.getMultiHitType() === MULTI_HIT.TWO_TO_FIVE) {
      max = 5;
      min = user.hasAbilityWithAttr("MaxMultiHitAbAttr") ? 5 : 2;
    } else {
      min = max = holder.value;
    }
  }
  let extra = 0;
  if (user.hasAbilityWithAttr("AddSecondStrikeAbAttr") && move.canBeMultiStrikeEnhanced(user, true, target)) {
    extra += 1;
  }
  if (move.canBeMultiStrikeEnhanced(user)) {
    extra += multiLensStacks(user);
  }
  return [min + extra, max + extra];
}

function multiLensStacks(user) {
  const lens = user.getHeldItems().find(item => item.type?.id === "MULTI_LENS");
  return lens?.getStackCount() ?? 0;
}

function perHitDamage(user, target, move, count, options) {
  const hits = [];
  user.turnData.hitCount = count;
  for (let i = 0; i < count; i++) {
    user.turnData.hitsLeft = count - i;
    hits.push(target.getAttackDamage({ source: user, move, simulated: true, ...options }).damage);
  }
  return hits;
}

function targetState(scene, target) {
  const boss = target.isBoss();
  const finalBossFirstForm = scene.currentBattle.isClassicFinalBoss && target.formIndex === 0;
  return {
    hp: target.hp,
    maxHp: target.getMaxHp(),
    segments: boss ? target.bossSegments : 0,
    index: boss ? target.bossSegmentIndex : 0,
    minIndex: finalBossFirstForm ? 1 : 0,
  };
}

/**
 * @returns {{kind: "status"|"random"|"error"|"counter"|"immune"|"ohko"|"damage", ...}}
 */
export function predictMove(scene, user, target, move) {
  if (move.category === CATEGORY_STATUS) {
    return { kind: "status" };
  }
  if (RANDOM_POWER_ATTRS.some(a => move.hasAttr(a))) {
    return { kind: "random" };
  }

  return withoutSideEffects(scene, user, () => {
    // 게임 UI와 같은 기준: 아직 드러나지 않은 특성과 일루전은 모르는 것으로 취급한다.
    const ignoreAbility = !target.waveData.abilityRevealed;
    const effectiveness = target.getMoveEffectiveness(user, move, ignoreAbility, true, undefined, true);
    if (effectiveness === 0) {
      return { kind: "immune" };
    }
    const counter = move.getAttrs("CounterDamageAttr")[0];
    if (counter) {
      return { kind: "counter", multiplier: counter.multiplier };
    }
    if (move.hasAttr("OneHitKOAttr") && !target.isBossImmune()) {
      return { kind: "ohko", fails: user.level < target.level };
    }

    const state = targetState(scene, target);
    const options = { ignoreAbility, effectiveness };
    const fixed = move.hasAttr("FixedDamageAttr");
    const [minCount, maxCount] = hitCounts(user, target, move);

    let low;
    let high;
    let crit = null;
    if (move.hasAttr("RandomLevelDamageAttr")) {
      low = [Math.max(Math.floor(user.level * 0.5), 1)];
      high = [Math.max(Math.floor(user.level * 1.5), 1)];
    } else {
      high = perHitDamage(user, target, move, maxCount, options);
      const fewest = minCount === maxCount ? high : perHitDamage(user, target, move, minCount, options);
      low = fixed ? fewest : roll(fewest, 85);
      if (!fixed) {
        crit = perHitDamage(user, target, move, maxCount, { ...options, isCritical: true });
      }
    }

    const sum = hits => hits.reduce((a, b) => a + b, 0);
    const kos = hits => applyHits(state, hits).hp <= 0;
    let koChance = 0;
    if (kos(low)) {
      koChance = 1;
    } else if (fixed) {
      koChance = kos(high) ? null : 0;
    } else if (kos(high)) {
      // 타수가 고정이고 1타면 85~100% 난수 16개를 그대로 센다. 다단히트는 "가능"까지만 표시한다.
      koChance = maxCount === 1 ? Array.from({ length: 16 }, (_, i) => kos(roll(high, 85 + i))).filter(Boolean).length / 16 : null;
    }
    const capped = applyHits(state, high);
    return {
      kind: "damage",
      effectiveness,
      fixed,
      low: sum(low),
      high: sum(high),
      crit: crit && sum(crit),
      hits: [minCount, maxCount],
      koChance,
      /** 실드에 막혀 실제로 깎이는 최대치 */
      shielded: state.segments > 0 && state.hp - capped.hp < Math.min(sum(high), state.hp) ? state.hp - capped.hp : null,
      // 현재 HP에 비례하는 기술은 매번 데미지가 달라져 반복 횟수를 낼 수 없다.
      turns: move.hasAttr("TargetHalfHpDamageAttr") || move.hasAttr("MatchHpAttr")
        ? null
        : [turnsToKo(state, high), turnsToKo(state, low)],
    };
  });
}

/** 현재 전투 전체 예측. 명령 선택 중이 아니면 null (행동 처리 중에는 계산하지 않는다). */
export function predictBattle(scene) {
  if (scene.phaseManager.getCurrentPhase()?.phaseName !== "CommandPhase" || !scene.currentBattle) {
    return null;
  }
  const targets = scene.getEnemyField().filter(p => p?.isActive(true));
  const users = scene.getPlayerField().filter(p => p?.isActive(true));
  return {
    targets: targets.map(t => ({
      name: t.getNameToRender(),
      level: t.level,
      hp: t.hp,
      maxHp: t.getMaxHp(),
      shields: t.isBoss() ? t.bossSegmentIndex : 0,
      types: t.getTypes({ returnOriginalTypesIfStellar: true, useIllusion: true }),
      ability: t.waveData.abilityRevealed ? t.getAbility().name : null,
    })),
    users: users.map(u => ({
      name: u.getNameToRender(),
      moves: u.getMoveset().map(pm => {
        const move = pm.getMove();
        return {
          name: pm.getName(),
          type: u.getMoveType(move),
          accuracy: move.accuracy,
          ppLeft: pm.getMovePp() - pm.ppUsed,
          results: targets.map(t => predictMove(scene, u, t, move)),
        };
      }),
    })),
  };
}
