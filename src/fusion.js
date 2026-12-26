import { defenseProfile, effectiveness, TYPE_COUNT } from "./types.js";

export const PARTY_MAX = 6;
/** 보상에 쐐기가 나오려면 파티에 미융합 2마리가 필요하므로, 직접 융합으로는 5마리가 한계다. */
export const MAX_SPLICED = PARTY_MAX - 1;

/** 융합 타입 규칙: 본체의 제1타입 + 재료의 제2타입(없거나 겹치면 제1타입, 그것도 겹치면 본체의 제2타입) */
export function fuseTypes(base, material) {
  const [b1, b2] = base;
  const [m1, m2] = material;
  let second = b2;
  if (m2 != null && m2 !== b1) second = m2;
  else if (m1 !== b1) second = m1;
  return second == null || second === b1 ? [b1] : [b1, second];
}

export function fuseStats(a, b) {
  return a.map((v, i) => Math.ceil((v + b[i]) / 2));
}

/**
 * 비교용 점수(휴리스틱): 안 쓰는 쪽 공격을 뺀 종족값 합에 방어 상성을 가감한다.
 * 특성, 기술, 성격, 개체값은 반영하지 않는다.
 */
export function scoreMember(stats, types) {
  const [hp, atk, def, spa, spd, spe] = stats;
  const p = defenseProfile(types);
  return Math.round(
    hp + def + spd + spe + Math.max(atk, spa)
      - p.weak.length * 8 - p.quad.length * 30 + p.resist.length * 4 + p.immune.length * 12,
  );
}

/** 게임의 Pokemon 객체에서 필요한 값만 뽑는다. */
export function readMember(p) {
  const form = p.getSpeciesForm(true);
  const custom = p.customPokemonData?.types ?? [];
  const fused = p.isFusion();
  return {
    id: p.id,
    name: p.getNameToRender(),
    level: p.level,
    fused,
    baseTypes: [custom[0] ?? form.type1, custom[1] ?? form.type2],
    types: p.getTypes({ includeTeraType: false, bypassSummonData: true, ignoreThirdType: true }).filter(t => t >= 0),
    baseStats: fused ? fuseStats(form.baseStats, p.getFusionSpeciesForm(true).baseStats) : [...form.baseStats],
    ability: p.getAbility(true).name,
    passive: p.getPassiveAbility().name,
    passiveActive: p.hasPassive(),
    moves: p.getMoveset(true).map(pm => pm.getMove()),
  };
}

export function fuse(base, material) {
  const stats = fuseStats(base.baseStats, material.baseStats);
  const types = fuseTypes(base.baseTypes, material.baseTypes);
  return {
    base,
    material,
    stats,
    types,
    ability: material.ability,
    passive: base.passive,
    passiveActive: base.passiveActive,
    level: base.level,
    total: stats.reduce((a, b) => a + b, 0),
    score: scoreMember(stats, types),
    profile: defenseProfile(types),
  };
}

/** 가능한 모든 (본체, 재료) 순서쌍을 점수순으로 */
export function rankFusions(members) {
  const free = members.filter(m => !m.fused);
  return free
    .flatMap(a => free.filter(b => b !== a).map(b => fuse(a, b)))
    .sort((x, y) => y.score - x.score);
}

/** 미융합 멤버 중에서 `count`번 융합하는 조합 중 결과 점수 합이 가장 높은 것 */
export function bestPairing(members, count, splicedOnly) {
  const soloScore = m => scoreMember(splicedOnly ? m.baseStats.map(s => Math.ceil(s / 2)) : m.baseStats, m.types);
  let best = null;
  const search = (rest, left, fusions, solos, score) => {
    if (rest.length < left * 2) return;
    if (left === 0) {
      const all = [...solos, ...rest];
      const total = score + all.reduce((sum, m) => sum + soloScore(m), 0);
      if (!best || total > best.score) best = { score: total, fusions, solos: all };
      return;
    }
    const [first, ...others] = rest;
    for (const other of others) {
      const a = fuse(first, other);
      const b = fuse(other, first);
      const pick = a.score >= b.score ? a : b;
      search(others.filter(m => m !== other), left - 1, [...fusions, pick], solos, score + pick.score);
    }
    search(others, left, fusions, [...solos, first], score);
  };
  search(members.filter(m => !m.fused), count, [], [], 0);
  return best;
}

/** 목표 융합체 수까지 필요한 쐐기와 포켓몬 수 */
export function splicerPlan(members, target) {
  const fused = members.filter(m => m.fused).length;
  const free = members.length - fused;
  const splicers = Math.max(Math.min(target, MAX_SPLICED) - fused, 0);
  return {
    fused,
    free,
    splicers,
    /** 직접 융합으로 채울 수 없어 융합체를 포획해야 하는 수 */
    catches: target > MAX_SPLICED && fused < target ? 1 : 0,
    /** 재료로 더 잡아야 하는 미융합 포켓몬 수 */
    morePokemon: Math.max(splicers * 2 - free, 0),
    /** 지금 파티 상태에서 보상에 쐐기가 나올 수 있는가 */
    canAppear: free >= 2,
  };
}

/** 최종 덱의 공통 약점과 공격 범위 */
export function analyzeTeam(teamTypes, moveTypes) {
  const shared = [];
  const uncovered = [];
  for (let t = 0; t < TYPE_COUNT; t++) {
    const weak = teamTypes.filter(types => effectiveness(t, types) > 1).length;
    const safe = teamTypes.filter(types => effectiveness(t, types) < 1).length;
    if (weak >= 2 && weak > safe) shared.push({ type: t, weak, safe });
    if (!moveTypes.some(m => effectiveness(m, [t]) > 1)) uncovered.push(t);
  }
  return { shared: shared.sort((a, b) => b.weak - b.safe - (a.weak - a.safe)), uncovered };
}
