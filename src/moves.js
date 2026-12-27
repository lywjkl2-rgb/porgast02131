/**
 * 새 기술을 배울 때 무엇을 잊을지 고른다.
 *
 * 기술 4개를 한 세트로 보고, 18개 타입 각각에 가장 잘 통하는 기술의 세기를 더해 비교한다.
 * 그래서 위력이 비슷하면 타입이 겹치는 기술부터 빠진다.
 * 특성, 추가 효과, 우선도는 반영하지 않으며, 변화 기술은 되도록 남긴다.
 */
import { effectiveness, TYPE_COUNT } from "./types.js";

const STAT_ATK = 1;
const STAT_SPATK = 3;
const PHYSICAL = 0;
const STATUS = 2;
const SLOTS = 4;
/** 위력이 상황에 따라 정해지는 기술은 게임 값이 -1이다. */
const VARIABLE_POWER = 65;
/** 변화 기술을 빼려면 화력이 이만큼은 더 늘어야 한다. */
const STATUS_KEEP = 0.25;
/** 자기 공격 능력치를 깎는 기술은 연달아 쓰기 어렵다. */
const SELF_DROP = { 1: 0.8, 2: 0.6 };
const WORTH = 0.04;

const has = (move, attr) => Boolean(move.hasAttr?.(attr));

/** 기술을 쓸 때마다 자기 주력 공격이 몇 단계 떨어지는가 */
function selfDrop(move) {
  const stat = move.category === PHYSICAL ? STAT_ATK : STAT_SPATK;
  const drops = (move.attrs ?? []).filter(a => a.selfTarget && a.stages < 0 && a.stats?.includes(stat)).map(a => -a.stages);
  return Math.min(2, Math.max(0, ...drops));
}

/** 이 포켓몬이 쓸 때의 기술 세기. 상대 타입은 빼고 본다. */
export function moveStrength(p, move) {
  if (move.category === STATUS || has(move, "OneHitKOAttr")) return 0;
  const fixed = has(move, "FixedDamageAttr");
  let power = move.power > 1 ? move.power : VARIABLE_POWER;
  if (has(move, "MultiHitAttr")) power *= 3;
  if (has(move, "RechargeAttr") || has(move, "DelayedAttackAttr") || move.isChargingMove?.()) power *= 0.5;
  if (has(move, "SacrificialAttr") || has(move, "SacrificialAttrOnHit")) power *= 0.2;
  power *= SELF_DROP[selfDrop(move)] ?? 1;
  if (move.accuracy > 0) power *= move.accuracy / 100;
  if (fixed) return power;
  const [atk, spa] = [p.getStat(STAT_ATK), p.getStat(STAT_SPATK)];
  const own = p.getTypes({ includeTeraType: false, bypassSummonData: true }).includes(move.type) ? 1.5 : 1;
  return power * own * (move.category === PHYSICAL ? atk : spa) / Math.max(atk, spa);
}

function coverage(p, moves) {
  const rated = moves.map(m => [m.type, moveStrength(p, m)]).filter(([, s]) => s > 0);
  let sum = 0;
  for (let t = 0; t < TYPE_COUNT; t++) sum += Math.max(0, ...rated.map(([type, s]) => s * effectiveness(type, [t])));
  return sum;
}

/**
 * { forget: 잊을 기술(빈칸이 있으면 null), gain: 세트 화력 증가율, learn: 배울 만한가, status: 새 기술이 변화 기술인가 }
 * 이미 아는 기술이면 null
 */
export function planMove(p, move) {
  const known = p.getMoveset(true).map(m => m.getMove());
  if (known.some(m => m.id !== undefined && m.id === move.id)) return null;
  const status = move.category === STATUS;
  const before = Math.max(coverage(p, known), 1);
  const gainOf = set => Math.min(2, coverage(p, set) / before - 1);
  if (known.length < SLOTS) return { move, forget: null, gain: gainOf([...known, move]), learn: true, status };
  const [best] = known
    .map((forget, i) => {
      const gain = gainOf(known.map((m, j) => (i === j ? move : m)));
      return { forget, gain, rank: gain - (forget.category === STATUS ? STATUS_KEEP : 0), strength: moveStrength(p, forget) };
    })
    .sort((a, b) => b.rank - a.rank || a.strength - b.strength);
  return { move, forget: best.forget, gain: best.gain, learn: !status && best.rank >= WORTH, status };
}
