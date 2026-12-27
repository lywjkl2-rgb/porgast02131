/** 클래식 최종 보스(200웨이브 무한다이노) 대비. 게임 값을 읽기만 한다. */
import { effectiveness, TYPE_NAMES } from "./types.js";

export const FINAL_BOSS_WAVE = 200;
/** 테라스탈 횟수는 10웨이브마다 파티가 회복될 때 초기화되므로, 이 웨이브부터 최종 보스까지 한 번뿐이다. */
export const LAST_TERA_FROM = 191;
/** 다이맥스포: 경험치 레벨 상한을 넘은 만큼 강해져 상한의 5%를 넘으면 두 배가 된다. 200웨이브의 상한은 200이다. */
export const FINAL_LEVEL_CAP = 200;
export const DRAGON = 15;
const STELLAR = 18;

export const cannonLevelBoost = level => 1 + Math.min(1, Math.max(0, level - FINAL_LEVEL_CAP) / (FINAL_LEVEL_CAP * 0.05));

/** 테라스탈하면 방어 타입이 테라 타입 하나로 바뀐다. 스텔라는 그대로다. */
export const teraDefense = (types, tera) => (tera === STELLAR || !(tera in TYPE_NAMES) ? types : [tera]);

const typesOf = p => p.getTypes({ includeTeraType: false, bypassSummonData: true }).filter(t => t >= 0);

/** 테라피스로 테라 타입을 바꾸면 다이맥스포를 얼마나 덜 받게 되는가 (양수면 이득) */
export function shardGain(p, tera) {
  const types = typesOf(p);
  const now = Math.min(effectiveness(DRAGON, types), effectiveness(DRAGON, teraDefense(types, p.getTeraType?.())));
  return now - effectiveness(DRAGON, teraDefense(types, tera));
}

export function finalPrep(scene) {
  const wave = scene.currentBattle?.waveIndex;
  const party = scene.getPlayerParty();
  if (!scene.gameMode.isClassic || !(wave >= 165 && wave <= FINAL_BOSS_WAVE) || !party.length) return null;
  const members = party.map(p => {
    const types = typesOf(p);
    const tera = p.getTeraType();
    return {
      name: p.getNameToRender(), level: p.level, types, tera,
      plain: effectiveness(DRAGON, types), withTera: effectiveness(DRAGON, teraDefense(types, tera)), boost: cannonLevelBoost(p.level),
    };
  });
  return {
    wave, members,
    teraUsed: wave >= LAST_TERA_FROM ? scene.arena.playerTerasUsed > 0 : null,
    guarded: members.some(m => m.plain < 1),
    teraGuards: members.filter(m => m.withTera < 1).map(m => m.name),
  };
}
