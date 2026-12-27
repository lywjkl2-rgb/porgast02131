/**
 * 상점 추천: 승리 보상 중 무엇을 고르고, 유료 상점에서 무엇을 살지 정한다.
 *
 * 학습된 모델이 아니라 규칙 기반 점수다. 기본 점수는 공략의 우선순위를,
 * 가감은 현재 모드·웨이브·파티 상태(부상, 보유 도구, 쓸 수 있는 포켓몬)를 반영한다.
 * 게임 값을 읽기만 한다.
 */
import { FINAL_BOSS_WAVE, FINAL_LEVEL_CAP, LAST_TERA_FROM, shardGain } from "./boss.js";
import { rankFusions, readMember, scoreMember } from "./fusion.js";
import { endlessMode, nextDanger } from "./guide.js";
import { planMove } from "./moves.js";
import { TYPE_NAMES } from "./types.js";

const UI_MODIFIER_SELECT = 6;
const STAT = { HP: 0, ATK: 1, DEF: 2, SPATK: 3, SPDEF: 4, SPD: 5 };
const STAT_ACC = 6;
const CATEGORY_STATUS = 2;

/** [최소 회복량, 최대 HP 대비 비율]. 게임의 PokemonHpRestoreModifierType 인자와 같다. */
const HEAL = { POTION: [20, 0.1], SUPER_POTION: [50, 0.25], HYPER_POTION: [200, 0.5], MAX_POTION: [0, 1], FULL_RESTORE: [0, 1] };

/** 상태를 보지 않아도 되는 도구: [클래식 점수, 엔드리스 점수, 이유] */
const BASE = {
  MINI_BLACK_HOLE: [97, 97, "매 턴 상대 도구를 빼앗음"],
  MULTI_LENS: [92, 90, "단일 대상 공격의 타격 횟수 증가"],
  GOLDEN_POKEBALL: [95, 95, "보상 선택지가 영구히 1개 늘어남"],
  LEFTOVERS: [82, 66, "매 턴 HP 회복"],
  SHELL_BELL: [82, 66, "준 피해만큼 HP 회복"],
  REVIVER_SEED: [80, 60, "쓰러져도 한 번 부활"],
  FOCUS_BAND: [70, 62, "쓰러질 피해를 확률로 버팀"],
  GRIP_CLAW: [72, 88, "공격할 때 확률로 상대 도구를 빼앗음"],
  HEALING_CHARM: [70, 55, "모든 회복량 10% 증가"],
  SOUL_DEW: [64, 88, "성격 보정 강화 (10개까지)"],
  SCOPE_LENS: [66, 66, "급소율 상승"],
  LEEK: [70, 66, "파오리 계열의 급소율 대폭 상승"],
  KINGS_ROCK: [55, 50, "공격에 풀죽음 확률 추가"],
  BERRY_POUCH: [54, 48, "열매가 소모되지 않을 확률"],
  WIDE_LENS: [48, 44, "기술 명중률 상승"],
  QUICK_CLAW: [44, 36, "확률로 먼저 행동"],
  BATON: [24, 20, "교체할 때 능력 변화를 넘김"],
  BERRY: [44, 32, "위급할 때 자동 발동"],
  EVIOLITE: [58, 40, "진화가 남은 포켓몬의 방어·특방 1.5배"],
  MYSTICAL_ROCK: [52, 44, "날씨·필드 지속 턴 증가"],
  TOXIC_ORB: [60, 50, "상태이상으로 강해지는 포켓몬에게만"],
  FLAME_ORB: [60, 50, "상태이상으로 강해지는 포켓몬에게만"],
  SPECIES_STAT_BOOSTER: [80, 70, "전용 도구로 능력치 대폭 상승"],
  RARE_SPECIES_STAT_BOOSTER: [80, 70, "전용 도구로 능력치 대폭 상승"],
  RARE_CANDY: [36, 20, "레벨 1 상승"],
  RARER_CANDY: [56, 30, "파티 전체 레벨 상승"],
  CANDY_JAR: [38, 24, "이상한사탕 효과 증가"],
  MINT: [40, 58, "성격을 에이스에 맞게 바꿀 때만"],
  MEMORY_MUSHROOM: [36, 34, "잊은 기술이 필요할 때만"],
  TERA_SHARD: [24, 24, "테라스탈 타입 변경"],
  TERA_ORB: [48, 48, "테라스탈 사용 가능"],
  SHINY_CHARM: [44, 84, "색이 다른 포켓몬 확률 증가 → 행운 확보"],
  ABILITY_CHARM: [28, 44, "숨겨진 특성 확률 증가"],
  CATCHING_CHARM: [30, 36, "급소 포획 확률 증가"],
  LOCK_CAPSULE: [70, 80, "보상 등급을 고정하고 리롤 가능"],
  IV_SCANNER: [12, 12, "정보 확인용"],
  SOOTHE_BELL: [16, 14, "친밀도 상승"],
  VOUCHER: [16, 16, "이번 런의 전력에는 도움 없음 (알 뽑기용)"],
  VOUCHER_PLUS: [34, 34, "이번 런의 전력에는 도움 없음 (알 뽑기용)"],
  VOUCHER_PREMIUM: [46, 46, "이번 런의 전력에는 도움 없음 (알 뽑기용)"],
  LURE: [14, 40, "더블 배틀 증가"],
  SUPER_LURE: [16, 44, "더블 배틀 증가"],
  MAX_LURE: [18, 48, "더블 배틀 증가"],
};

const BALL = { POKEBALL: 18, GREAT_BALL: 26, ULTRA_BALL: 38, ROGUE_BALL: 50, MASTER_BALL: 72 };
const MONEY = { NUGGET: 1, BIG_NUGGET: 2.5, RELIC_GOLD: 10 };

/** 유료 상점 물품은 id가 비어 있어 이름 키("modifierType:ModifierType.REVIVE")에서 얻는다. */
const itemId = type => type.id ?? type.localeKey?.split(".").pop();

const fainted = p => p.hp <= 0;
const missing = p => p.getMaxHp() - p.hp;
const ratio = p => p.hp / p.getMaxHp();
const name = p => p.getNameToRender();
const attacks = p => p.getMoveset(true).map(m => m.getMove()).filter(m => m.category !== CATEGORY_STATUS);

/**
 * 에이스: 레벨이 최고 레벨의 95% 이상인 포켓몬 중 능력치 합이 가장 높은 쪽. 같으면 파티 순서.
 * 레벨 상한에 걸리면 모두 비슷해지므로, 레벨이나 순서만 보면 에이스가 수시로 바뀐다.
 */
export function findCarry(party) {
  const top = Math.max(...party.map(p => p.level));
  const total = p => Object.values(STAT).reduce((sum, s) => sum + p.getStat(s), 0);
  return party.filter(p => p.level >= top * 0.95).reduce((best, p) => (!best || total(p) > total(best) ? p : best), null);
}

/** 성격 번호는 5×5 표다: 몫이 오르는 능력치, 나머지가 내리는 능력치. 같으면 변화가 없다. */
const NATURE_STATS = [STAT.ATK, STAT.DEF, STAT.SPD, STAT.SPATK, STAT.SPDEF];
const isNeutral = p => p.getNature?.() % 6 === 0;
export function natureValue(nature, main) {
  const worth = s => (s === main ? 2 : s === STAT.SPD ? 1.6 : s === STAT.ATK || s === STAT.SPATK ? 0 : 0.8);
  return worth(NATURE_STATS[Math.floor(nature / 5)]) - worth(NATURE_STATS[nature % 5]);
}
const mainAttack = p => (p.getStat(STAT.ATK) >= p.getStat(STAT.SPATK) ? STAT.ATK : STAT.SPATK);

/** 보상이 가진 selectFilter로 실제로 쓸 수 있는 포켓몬을 고른다. 대상이 필요 없는 도구면 null */
export function usableBy(type, party) {
  if (typeof type.selectFilter !== "function") return null;
  return party.filter(p => {
    if (type.selectFilter(p) !== null) return false;
    return typeof type.moveSelectFilter !== "function" || p.getMoveset(true).some(m => type.moveSelectFilter(m) === null);
  });
}

function lowPp(p) {
  return p.getMoveset(true).filter(m => m.getMove().category !== CATEGORY_STATUS && m.ppUsed / m.getMovePp() >= 0.7).length;
}

function hasForm(p, key) {
  return [p.species, p.fusionSpecies].some(s => s?.forms?.some(f => f.formKey?.includes(key)));
}

/**
 * 유전자쐐기. 융합하면 파티가 한 마리 줄고 타입이 바뀌므로, 클래식에서는
 * 가장 좋은 조합의 4배 약점과 바로 앞의 고비까지 따진다. 엔드리스는 융합이 전제라 깎지 않는다.
 */
export function rateSplicer({ endless, wave, danger, fusion }) {
  if (endless || !fusion) return { score: endless ? 92 : 76, reason: "융합 가능 (조합은 융합 탭 참고)" };
  const label = `${fusion.base.name} ← ${fusion.material.name}`;
  if (fusion.score <= scoreMember(fusion.base.baseStats, fusion.base.types)) {
    return { score: 34, reason: `가장 나은 ${label} 조합도 융합 전보다 좋아지지 않음` };
  }
  let score = 76;
  const notes = [];
  const { quad } = fusion.profile;
  if (quad.length) {
    score -= 22;
    notes.push(`${quad.map(t => TYPE_NAMES[t]).join("·")} 4배 약점이 생김`);
  }
  if (danger && danger.wave - wave <= 5) {
    score -= 20;
    notes.push(`${danger.wave}웨이브 직전에 파티가 1마리 줄어듦`);
  }
  return { score, reason: notes.length ? `${label}: ${notes.join(", ")}` : `${label} 추천 (파티는 1마리 줄어듦)` };
}

/** 기술을 배우는 도구. 가장 이득이 큰 포켓몬과, 그 포켓몬이 잊을 기술을 함께 알려 준다. */
function rateMoves(plans, carry, result, named = false) {
  const weight = ([p, plan]) => plan.gain * (p === carry ? 1.5 : 1);
  const [best] = plans.filter(([, plan]) => plan).sort((a, b) => b[1].learn - a[1].learn || weight(b) - weight(a));
  if (!best) return result(10, "배울 만한 기술이 없음", null);
  const [who, swap] = best;
  const label = named ? `${swap.move.name}: ` : "";
  if (swap.status) return { ...result(22, `${label}변화 기술, 필요할 때만`, who), swap };
  if (!swap.learn || swap.gain < 0.04) return result(20, "지금 기술보다 나은 점이 적음", null);
  const [floor, cap, rise] = who === carry ? [46, 76, 250] : [34, 54, 150];
  return { ...result(Math.min(cap, floor + swap.gain * rise), `${label}공격 범위와 위력 ${Math.round(swap.gain * 100)}% 상승`, who), swap };
}

/** 테라피스. 클래식 후반에는 최종 보스의 다이맥스포(드래곤)를 받아낼 테라 타입인지를 본다. */
function rateShard(type, { carry, wave, teraUsed }, usable, result) {
  if (wave >= LAST_TERA_FROM && teraUsed) return result(5, "최종 보스까지 쓸 테라스탈을 이미 사용함", null);
  const [best] = usable.map(p => ({ p, gain: shardGain(p, type.teraType) })).sort((a, b) => b.gain - a.gain || (b.p === carry) - (a.p === carry));
  if (!best || best.gain <= 0) return result(24, "테라스탈 타입 변경");
  const who = usable.includes(carry) && shardGain(carry, type.teraType) > 0 ? carry : best.p;
  return result((who === carry ? 50 : 36) + shardGain(who, type.teraType) * 34, `최종 보스의 다이맥스포(드래곤)를 ${type.teraType === 17 ? "무효로" : "반감해"} 받을 수 있음`, who);
}

/** 도구 하나를 평가한다. { score: 0~100, reason, target } */
export function rate(type, ctx) {
  const { party, carry, endless, wave, danger, stackOf } = ctx;
  const id = itemId(type);
  const usable = usableBy(type, party);
  if (usable && !usable.length) return { score: 0, reason: "지금 쓸 수 있는 포켓몬이 없음" };
  if (!usable && stackOf(id)?.full) return { score: 0, reason: "이미 최대 개수" };
  const target = usable ? (usable.includes(carry) ? carry : findCarry(usable)) : null;
  const forCarry = target === carry;
  const result = (score, reason, who = target) => ({
    score: Math.max(0, Math.min(100, Math.round(score))), reason, target: who ? name(who) : null,
  });

  // ----- 회복 -----
  if (id in HEAL) {
    const [flat, percent] = HEAL[id];
    const healed = p => Math.min(missing(p), Math.max(flat, p.getMaxHp() * percent)) / p.getMaxHp();
    const value = p => healed(p) * (p === carry ? 1.25 : 1);
    const best = usable.filter(p => !fainted(p)).sort((a, b) => value(b) - value(a))[0];
    if (!best) return result(0, "회복할 포켓몬이 없음", null);
    // 10의 배수 웨이브를 넘기면 파티가 자동 회복된다.
    return result(value(best) * 62 + (wave % 10 === 9 ? 8 : 0), `HP ${Math.round(ratio(best) * 100)}%`, best);
  }
  const down = party.filter(fainted);
  if (id === "REVIVE" || id === "MAX_REVIVE") {
    return result((forCarry ? 90 : 74) + (id === "MAX_REVIVE" ? 4 : 0), "기절한 포켓몬 부활");
  }
  if (id === "SACRED_ASH") {
    return down.length ? result(70 + down.length * 8, `기절 ${down.length}마리 전부 부활`) : result(0, "기절한 포켓몬이 없음");
  }
  if (id === "FULL_HEAL") return result(forCarry ? 56 : 34, "상태이상 회복");
  if (["ETHER", "MAX_ETHER", "ELIXIR", "MAX_ELIXIR"].includes(id)) {
    const need = usable.map(p => [p, lowPp(p)]).sort((a, b) => b[1] - a[1])[0];
    return need[1] ? result(48 + need[1] * 8 + (need[0] === carry ? 12 : 0), "공격 기술 PP 부족", need[0]) : result(8, "PP가 아직 충분함");
  }

  // ----- 경험치·돈 -----
  const early = Math.max(0, 1 - wave / (endless ? 700 : 150));
  // 클래식 최종 보스의 다이맥스포는 레벨 상한을 넘은 상대에게 더 강해진다.
  if (!endless && wave >= LAST_TERA_FROM && (id === "RARE_CANDY" || id === "RARER_CANDY") && party.some(p => p.level >= FINAL_LEVEL_CAP)) {
    return result(8, `레벨 ${FINAL_LEVEL_CAP}을 넘으면 최종 보스의 다이맥스포가 더 아파짐`, null);
  }
  if (id === "TERA_SHARD" && usable && !endless && wave >= 100) return rateShard(type, ctx, usable, result);
  if (id === "EXP_SHARE") return result(52 + 32 * early, "안 싸운 포켓몬도 경험치 획득");
  if (id === "EXP_CHARM") return result(34 + 36 * early, "경험치 25% 증가");
  if (id === "SUPER_EXP_CHARM") return result(38 + 44 * early, "경험치 60% 증가");
  if (id === "MAP") return result(wave >= 170 ? 10 : 82, "다음 바이옴을 직접 선택");
  if (id === "AMULET_COIN") {
    return endless ? result(92, "얻는 돈 20% 증가, 일찍 모을수록 이득") : result(30 + 60 * Math.max(0, 1 - wave / 180), "얻는 돈 20% 증가, 일찍 모을수록 이득");
  }
  if (id === "GOLDEN_PUNCH") return result(endless ? 86 : 26 + 50 * Math.max(0, 1 - wave / 180), "준 피해만큼 돈 획득");
  if (id in MONEY) {
    const amount = `₽${ctx.money(MONEY[id]).toLocaleString("en-US")} 획득`;
    const base = { NUGGET: 34, BIG_NUGGET: 50, RELIC_GOLD: 74 }[id];
    // 클래식은 200웨이브에서 끝나므로 막바지에 번 돈은 쓸 곳이 거의 없다.
    if (!endless && wave >= 190) return result(base * 0.3, `${amount}, 쓸 상점이 얼마 남지 않음`);
    if (ctx.wallet >= ctx.money(12)) return result(base * 0.6, `${amount}, 돈은 이미 넉넉함`);
    const need = down.length || party.some(p => ratio(p) < 0.5) ? 10 : 0;
    return result(base + need, amount);
  }

  // ----- 포획 -----
  if (id in BALL) {
    if (!endless && wave >= 190 && party.length >= 6) return result(BALL[id] * 0.15, "이번 런에서 쓸 일이 거의 없음");
    const room = party.length < 6 ? 14 : 0;
    if (!endless && !room && wave >= 100) return result(BALL[id] * 0.6, "파티가 가득 차 쓸 일이 적음");
    return result(BALL[id] + room + (endless && id === "MASTER_BALL" ? 14 : 0), room ? "파티에 빈자리가 있음" : "포획용");
  }

  // ----- 에이스 강화 -----
  if (id === "EVOLUTION_ITEM" || id === "RARE_EVOLUTION_ITEM") return result(forCarry ? 94 : 82, "바로 진화 가능");
  if (id === "FORM_CHANGE_ITEM" || id === "RARE_FORM_CHANGE_ITEM") return result(forCarry ? 92 : 78, "폼 체인지 가능");
  if (id === "MEGA_BRACELET" || id === "DYNAMAX_BAND") {
    const key = id === "MEGA_BRACELET" ? "mega" : "gigantamax";
    const who = party.find(p => hasForm(p, key));
    return who ? result(who === carry ? 84 : 66, "전용 도구가 나오기 시작함", who) : result(8, "해당하는 포켓몬이 파티에 없음");
  }
  if (id === "DNA_SPLICERS") {
    const { score, reason } = rateSplicer(ctx);
    return result(score, reason, null);
  }
  if (id === "ATTACK_TYPE_BOOSTER") {
    const users = usable.filter(p => attacks(p).some(m => m.type === type.moveType));
    if (!users.length) return result(12, "해당 타입 공격 기술이 없음", null);
    return users.includes(carry) ? result(76, "에이스 공격 기술 위력 20% 증가", carry) : result(48, "공격 기술 위력 20% 증가", findCarry(users));
  }
  if (id === "BASE_STAT_BOOSTER") {
    const main = mainAttack(carry);
    if (!forCarry) return result(26, "에이스는 이미 최대");
    if (type.stat === STAT.SPD) return result(endless ? 82 : 66, "에이스 스피드 영구 상승");
    if (type.stat === main) return result(endless ? 78 : 66, "에이스 주력 공격 영구 상승");
    if (type.stat === STAT.HP) return result(52, "에이스 HP 영구 상승");
    return result(type.stat === STAT.ATK || type.stat === STAT.SPATK ? 14 : 40, "에이스 주력 능력치가 아님");
  }
  if (id === "TEMP_STAT_STAGE_BOOSTER" || id === "DIRE_HIT") {
    const ahead = danger ? danger.wave - wave : Infinity;
    const main = mainAttack(carry);
    if (type.stat === (main === STAT.ATK ? STAT.SPATK : STAT.ATK)) return result(10, "에이스가 쓰지 않는 능력치");
    if (type.stat === STAT_ACC && !attacks(carry).some(m => m.accuracy > 0 && m.accuracy <= 90)) return result(8, "에이스 기술은 이미 잘 맞음");
    // 같은 도구를 또 쓰면 남은 배틀 수만 5로 돌아간다.
    const left = ctx.boostLeft?.(id, type.stat) ?? 0;
    if (left >= Math.min(ahead, 4)) return result(12, `같은 효과가 ${left}배틀 남아 있음`);
    if (ahead > 5) return result(26, "5배틀만 지속");
    if (!endless && danger.wave === FINAL_BOSS_WAVE) {
      if (type.stat === STAT.SPDEF) return result(66, "5배틀 지속, 최종 보스의 다이맥스포는 특수 공격");
      if (type.stat === STAT.DEF) return result(24, "최종 보스의 주력 기술은 특수 공격이라 효과가 적음");
    }
    const worth = id === "DIRE_HIT" ? 64 : { [main]: 70, [STAT.SPD]: 60, [STAT_ACC]: 52 }[type.stat] ?? 50;
    return result(worth, `5배틀 지속, ${danger.wave}웨이브 대비`);
  }
  if (id === "PP_UP" || id === "PP_MAX") return result((id === "PP_UP" ? 44 : 58) - (forCarry ? 0 : 20), "주력 기술 최대 PP 증가");
  if (id?.startsWith("TM_")) {
    const move = ctx.move(type.moveId);
    if (!move) return result(38, "배울 수 있음");
    return rateMoves(usable.map(p => [p, planMove(p, move)]), carry, result);
  }
  if (id === "MEMORY_MUSHROOM" && ctx.learnable) {
    return rateMoves(usable.flatMap(p => ctx.learnable(p).map(m => [p, planMove(p, m)])), carry, result, true);
  }

  if (id === "BERRY") {
    // 에이스가 열매를 많이 들고 있으면 다른 멤버에게 준다.
    const [best] = (usable ?? [carry]).map(p => {
      const held = ctx.berriesOf?.(p) ?? 0;
      return { p, held, score: BASE.BERRY[endless ? 1 : 0] - held * 5 - (p === carry ? 0 : 12) };
    }).sort((a, b) => b.score - a.score);
    return result(best.score, best.held ? `위급할 때 자동 발동 (이미 열매 ${best.held}개 보유)` : BASE.BERRY[2], best.p);
  }

  if (id === "MINT" && type.nature !== undefined && carry.getNature) {
    if (!forCarry) return result(8, "에이스는 이미 이 성격");
    const main = mainAttack(carry);
    const gain = natureValue(type.nature, main) - natureValue(carry.getNature(), main);
    if (gain <= 0) return result(6, "에이스의 지금 성격보다 나은 점이 없음", null);
    return result((endless ? 58 : 42) + Math.min(gain, 3) * 6, "에이스에게 더 잘 맞는 성격");
  }
  if (id === "SOUL_DEW" && usable) {
    const who = isNeutral(carry) || !usable.includes(carry) ? findCarry(usable.filter(p => !isNeutral(p))) : carry;
    if (!who) return result(4, "성격 보정이 없는 포켓몬뿐이라 효과 없음", null);
    return result(BASE.SOUL_DEW[endless ? 1 : 0] - (who === carry ? 0 : 24), BASE.SOUL_DEW[2], who);
  }

  const base = BASE[id];
  if (!base) return result(35, "평가 자료 없음");
  let score = base[endless ? 1 : 0];
  if (id === "WIDE_LENS" && attacks(carry).some(m => m.accuracy > 0 && m.accuracy <= 85)) score += 16;
  if (id === "SHELL_BELL" || id === "LEFTOVERS" || id === "SCOPE_LENS") score -= forCarry ? 0 : 18;
  return result(score, base[2]);
}

/** 유료 상점에서 살 것. 에이스 → 기절 → 빈사 순으로, 가진 돈 안에서 고른다. */
export function planPurchases(shop, ctx) {
  const { party, carry } = ctx;
  let budget = ctx.wallet;
  const plan = [];
  const buy = (option, who, reason) => {
    if (!option || option.cost > budget) return false;
    budget -= option.cost;
    plan.push({ name: option.type.name, cost: option.cost, target: who && name(who), reason, fainted: fainted(who) });
    return true;
  };
  const find = id => shop.find(o => itemId(o.type) === id);
  // 10의 배수 웨이브가 지나면 전원 회복되므로, 그 직전이 아니면 에이스와 큰 부상만 챙긴다.
  const order = [...party].sort((a, b) => (b === carry) - (a === carry) || b.level - a.level);
  for (const p of order.filter(fainted)) {
    if (!buy(find("REVIVE"), p, "기절")) buy(find("MAX_REVIVE"), p, "기절");
  }
  for (const p of order.filter(p => !fainted(p) && ratio(p) < (p === carry ? 0.6 : 0.4))) {
    const enough = shop
      .filter(o => itemId(o.type) in HEAL)
      .filter(o => p.hp + Math.max(HEAL[itemId(o.type)][0], p.getMaxHp() * HEAL[itemId(o.type)][1]) >= p.getMaxHp() * 0.75)
      .sort((a, b) => a.cost - b.cost)[0];
    buy(enough, p, `HP ${Math.round(ratio(p) * 100)}%`);
  }
  if (lowPp(carry) && !fainted(carry)) buy(lowPp(carry) > 1 ? find("ELIXIR") ?? find("ETHER") : find("ETHER"), carry, "PP 부족");
  return { plan, left: budget };
}

const RECOVERY = new Set([...Object.keys(HEAL), "REVIVE", "MAX_REVIVE", "ETHER", "MAX_ETHER", "ELIXIR", "MAX_ELIXIR"]);

/**
 * 같은 회복을 보상과 상점에서 두 번 권하지 않는다.
 * 구매 총액이 소지금의 30% 이하면 상점에서 해결하고 보상은 다른 것을, 아니면 보상으로 해결하고 그 구매를 뺀다.
 */
export function combine(rewards, purchases, wallet) {
  const sort = list => list.sort((a, b) => b.score - a.score || a.index - b.index);
  const { plan, left } = purchases;
  const covered = r => RECOVERY.has(r.id) && plan.some(p => p.target === r.target);
  if (wallet - left <= wallet * 0.3) {
    const adjusted = rewards.map(r => (covered(r) ? { ...r, score: Math.max(0, r.score - 45), reason: `${r.reason} (상점에서 싸게 해결 가능)` } : r));
    return { rewards: sort(adjusted), plan, left };
  }
  const best = sort([...rewards])[0];
  const kept = best && covered(best) ? plan.filter(p => p.target !== best.target) : plan;
  return { rewards: sort([...rewards]), plan: kept, left: wallet - kept.reduce((sum, p) => sum + p.cost, 0) };
}

/** 리롤 판단. 좋은 후보가 없고 비용이 소지금에 비해 작을 때만 권한다. closing: 클래식 막바지라 돈을 남길 이유가 없음 */
export function rerollAdvice(best, cost, money, closing = false) {
  if (!(cost >= 0)) return null;
  if (cost > money) return { reroll: false, text: "리롤할 돈이 부족합니다." };
  if (closing && best < 60 && cost <= money * 0.4) {
    return { reroll: true, text: `클리어하면 돈은 쓸 곳이 없습니다. 부활 비용만 남기고 리롤(₽${cost.toLocaleString("en-US")})하세요.` };
  }
  if (best < 50 && cost <= money * 0.1) return { reroll: true, text: `좋은 보상이 없고 돈은 넉넉합니다. 리롤(₽${cost.toLocaleString("en-US")})하세요.` };
  if (best < 50 && cost <= money * 0.25) return { reroll: true, text: `좋은 보상이 없습니다. 리롤(₽${cost.toLocaleString("en-US")})을 고려하세요.` };
  return { reroll: false, text: best < 50 ? "보상이 아쉽지만 리롤 비용이 소지금에 비해 큽니다." : "리롤하지 않아도 됩니다." };
}

export function makeContext(scene) {
  const party = scene.getPlayerParty();
  const wave = scene.currentBattle.waveIndex;
  // 기술 정보는 전역으로 노출되지 않아, 보유 기술 객체의 생성자를 통해 얻는다.
  const move = id => {
    const known = party.flatMap(p => p.getMoveset(true))[0];
    return known ? new known.constructor(id).getMove() : null;
  };
  return {
    party,
    wave,
    move,
    learnable: p => p.getLearnableLevelMoves().map(([, id]) => move(id)).filter(m => m && !m.isUnimplemented),
    carry: findCarry(party),
    endless: endlessMode(scene.gameMode),
    danger: nextDanger(scene.gameMode, wave),
    teraUsed: scene.arena?.playerTerasUsed > 0,
    wallet: scene.money,
    money: multiplier => scene.getWaveMoneyAmount(multiplier),
    boostLeft: (id, stat) => scene.modifiers.find(m => m.type?.id === id && m.stat === stat)?.getBattleCount?.() ?? 0,
    berriesOf: p => scene.modifiers.filter(m => m.type?.id === "BERRY" && m.pokemonId === p?.id).reduce((n, m) => n + m.getStackCount(), 0),
    stackOf: id => {
      const m = scene.modifiers.find(x => x.type?.id === id);
      return m && { full: m.getStackCount() >= m.getMaxStackCount() };
    },
  };
}

/** 보상 선택 화면이면 추천을, 아니면 null */
export function adviseShop(scene) {
  const phase = scene.phaseManager.getCurrentPhase();
  if (phase?.phaseName !== "SelectModifierPhase" || !phase.typeOptions || !scene.getPlayerParty().length) return null;
  const ctx = makeContext(scene);
  const { party } = ctx;
  if (phase.typeOptions.some(o => itemId(o.type) === "DNA_SPLICERS")) [ctx.fusion] = rankFusions(party.map(readMember));
  const handler = scene.ui.handlers[UI_MODIFIER_SELECT];
  const markup = scene.modifiers.find(m => m.type?.id === "MYSTERY_ENCOUNTER_BLACK_SLUDGE")?.shopMultiplier ?? 1;
  const shop = (handler?.shopOptionsRows ?? []).flat().map(o => o.modifierTypeOption)
    .map(o => ({ type: o.type, cost: Math.floor(o.cost * markup) }));
  const rated = phase.typeOptions
    .map((o, index) => ({ index, id: itemId(o.type), name: o.type.name, tier: o.type.tier ?? 0, ...rate(o.type, ctx) }));
  const { rewards, plan } = combine(rated, planPurchases(shop, ctx), ctx.wallet);
  return {
    rewards,
    plan,
    carry: name(ctx.carry),
    reroll: rerollAdvice(rewards[0]?.score ?? 0, handler?.rerollCost ?? -1, ctx.wallet, !ctx.endless && scene.gameMode.isClassic && ctx.wave >= 190),
  };
}

/** 새 기술을 배우는 화면이면 무엇을 잊을지, 아니면 null */
export function adviseLearn(scene) {
  const phase = scene.phaseManager.getCurrentPhase();
  if (phase?.phaseName !== "LearnMovePhase" || !scene.getPlayerParty().length) return null;
  const pokemon = phase.getPokemon();
  const move = makeContext(scene).move(phase.moveId);
  const plan = pokemon && move && planMove(pokemon, move);
  return plan ? { ...plan, name: name(pokemon) } : null;
}
