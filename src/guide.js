/**
 * 공략 데이터.
 * `game`: 게임 소스(v1.12)에서 확인한 규칙. `community`: 공개 공략을 요약한 의견. 승률 통계는 공개된 자료가 없다.
 */
const G = "game";
const C = "community";

export const SOURCES = [
  ["DexBattler 클래식", "https://dexbattler.com/pokerogue-classic-guide"],
  ["DexBattler 엔드리스", "https://dexbattler.com/pokerogue-endless-guide"],
  ["PokeRogue Endless Guide", "https://zi-cong-tan.github.io/PokeRogue-Endless-Guide/"],
  ["MegaBonk 클래식", "https://megabonk.org/pokerogue/classic-guide/"],
  ["MegaBonk 엔드리스", "https://megabonk.org/pokerogue/endless-guide/"],
  ["아이템 공략 (inesstory)", "https://inesstory.com/%ED%8F%AC%EC%BC%93%EB%A1%9C%EA%B7%B8-%ED%8F%AC%EC%BC%80%EB%A1%9C%EA%B7%B8-%EB%AA%A8%EB%B0%94%EC%9D%BC-200%EC%B8%B5-%ED%81%B4%EB%A6%AC%EC%96%B4-%EA%B3%B5%EB%9E%B5-%EB%B0%8F-%EC%95%84%EC%9D%B4%ED%85%9C/"],
  ["나무위키 PokéRogue", "https://namu.wiki/w/Pok%C3%A9Rogue"],
];

/** 클래식 고정 배틀. reward: 승리 보상 등급 (게임의 fixed-battle-configs) */
export const CLASSIC_WAVES = [
  { wave: 8, name: "라이벌 1" },
  { wave: 25, name: "라이벌 2", reward: "울트라 1 · 그레이트 2", hard: true },
  { wave: 35, name: "악의 조직 조무래기" },
  { wave: 55, name: "라이벌 3", reward: "울트라 2 · 그레이트 2", hard: true },
  { wave: 62, name: "악의 조직 조무래기" },
  { wave: 64, name: "악의 조직 조무래기" },
  { wave: 66, name: "악의 조직 간부", hard: true },
  { wave: 95, name: "라이벌 4", reward: "울트라 4", hard: true },
  { wave: 112, name: "악의 조직 조무래기 (114·115로 이어짐)", hard: true },
  { wave: 114, name: "악의 조직 간부" },
  { wave: 115, name: "악의 조직 보스", reward: "로그 2 · 울트라 3", hard: true },
  { wave: 145, name: "라이벌 5", reward: "로그 3 · 울트라 2", hard: true },
  { wave: 164, name: "악의 조직 간부" },
  { wave: 165, name: "악의 조직 보스 (재전)", reward: "록캡슐 + 로그 2 · 울트라 4", hard: true },
  { wave: 182, name: "사천왕 1", hard: true },
  { wave: 184, name: "사천왕 2", hard: true },
  { wave: 186, name: "사천왕 3", hard: true },
  { wave: 188, name: "사천왕 4", hard: true },
  { wave: 190, name: "챔피언", hard: true },
  { wave: 195, name: "라이벌 6", reward: "로그 2 · 울트라 2 · 그레이트 2", hard: true },
  { wave: 200, name: "무한다이노 (최종 보스)", hard: true },
];

export const CLASSIC = [
  { from: 1, to: 24, title: "초반: 에이스와 경험치", tips: [
    [C, "스타터 한 마리를 에이스로 정해 경험치와 도구를 몰아주세요. 신규 계정은 뜨아거가 가장 자주 추천되고, 이상해씨·물짱이도 함께 꼽힙니다."],
    [C, "보상 우선순위: 지도·학습장치·로그 등급 이상 → 비타민류·부적금화·골든펀치·타입 강화 도구 → 사탕·열매 → 일시 강화."],
    [G, "10웨이브마다 파티가 전부 회복됩니다. x8~x9웨이브의 가벼운 부상에 약을 사지 마세요."],
    [G, "10의 배수 웨이브에는 상점과 보상 선택이 없습니다. 필요한 물건은 x9웨이브까지 준비하세요."],
  ] },
  { from: 25, to: 94, title: "중반: 파티 완성", tips: [
    [C, "부적금화는 안전할 때 일찍 집고, 비타민은 잠깐 쓸 포켓몬이 아니라 에이스에게 주세요."],
    [C, "회복 도구(조개껍질방울·먹다남은음식)와 부활의씨앗이 긴 런의 사고를 줄여 줍니다."],
    [C, "경험치와 위력 좋은 공격 기술, 기술 타입의 다양성을 가장 먼저 챙기세요. 최대 PP 증가도 돈값을 합니다."],
    [G, "라이벌은 25·55·95웨이브에 나옵니다. 능력치 강화 도구는 5배틀 지속되니 직전 상점에서 고르세요."],
  ] },
  { from: 95, to: 164, title: "후반: 보스 대비", tips: [
    [C, "115·145웨이브가 큰 고비로 꼽힙니다. 직전 상점에서 회복과 능력치 강화 도구를 챙기세요."],
    [G, "112·114·115웨이브는 악의 조직 연전입니다. 110웨이브에는 상점이 없어 112 직전 준비는 109·111웨이브 상점이 전부입니다. 융합처럼 파티가 줄어드는 선택은 연전 뒤로 미루는 편이 안전합니다."],
    [G, "115웨이브 보스는 로그 2개, 145웨이브 라이벌은 로그 3개 등급의 보상을 보장합니다. 행운에 따른 등급 상승은 없습니다."],
    [C, "포획용 볼은 희귀한 상대를 위해 아끼고, 후속 도구가 없는 메가링·다이맥스 밴드는 집지 마세요."],
  ] },
  { from: 165, to: 200, title: "막바지: 사천왕과 최종 보스", tips: [
    [G, "165웨이브에서 이기면 록캡슐을 받습니다. 바로 이어지는 상점부터 보상 등급을 고정하고 리롤할 수 있습니다."],
    [G, "182·184·186·188 사천왕 → 190 챔피언 → 195 라이벌 → 200 무한다이노 순서입니다."],
    [C, "180웨이브 전에 부활·회복에 쓸 돈을 남겨 두세요."],
    [G, "무한다이노 1페이즈 기술: 무한다이빔(드래곤)·오물폭탄(독)·화염방사(불꽃)·코스믹파워."],
    [G, "2페이즈는 무한다이맥스로 변하고 우리 쪽만 2마리가 나가는 더블 배틀이 됩니다. 기술은 다이맥스포(드래곤)·크로스포이즌(독)·화염방사(불꽃)·HP회복이고, 매 턴 우리 도구를 빼앗습니다."],
    [G, "그래서 살아 있는 포켓몬이 2마리 이상이어야 2페이즈가 수월합니다. 강철은 드래곤을 반감하고 독을 무효로 하지만 화염방사에 약합니다."],
  ] },
];

export const ENDLESS = [
  { from: 1, to: 999, title: "초반: 돈·행운·도구 모으기", tips: [
    [G, "스타터 비용 한도는 15입니다(클래식은 10). 야생만 나오고 50웨이브마다 적에게 토큰이 쌓입니다."],
    [C, "믿을 만한 에이스 1마리로 돈과 경험치를 모으고, 두 번째 에이스는 데려오지 마세요."],
    [C, "부적금화로 돈을, 빛나는부적으로 행운을 확보하고, 에이스에게 마음의물방울과 비타민을 최대치까지 모읍니다."],
    [G, "최대 개수: 부적금화 5 · 골든펀치 5 · 끈기갈고리손톱 5 · 멀티렌즈 2 · 마음의물방울 10 · 빛나는부적 4."],
  ] },
  { from: 1000, to: 2499, title: "중반: 역할 분리", tips: [
    [C, "네 가지 고정 역할(에이스·웨이터·도주·보스 처리)을 갖춰 갑니다. 목적 없는 융합은 피하세요."],
    [C, "토큰 때문에 결국 한 방에 쓰러지므로 방어 투자는 의미가 줄어듭니다. 공격과 보조에 투자하세요."],
    [G, "피해 감소 토큰은 2000웨이브부터 최대 개수가 99개에서 999개로 늘어 일반 공격이 급격히 약해집니다."],
  ] },
  { from: 2500, to: 5850, title: "후반: 도주와 보스 처리", tips: [
    [C, "대부분의 전투는 도망치고, 피할 수 없는 보스만 보스 처리 담당으로 잡습니다."],
    [G, "일반 도주 성공률은 최대 95%(보스 25%)지만, ‘도주’ 특성이 나가 있으면 확정입니다."],
    [G, "반사·HP 비율 피해는 피해 감소 토큰을 무시합니다. 옹골참 + 메탈버스트, 씨뿌리기·저주·소금절이가 여기에 해당합니다."],
    [C, "웨이터의 스피드는 5000웨이브까지 약 40만이 목표로 제시됩니다."],
    [C, "5000웨이브 무렵에는 상점 가격이 소지금 한도에 가까워져 구매가 사실상 막힙니다. 필요한 도구는 그 전에 갖추세요."],
  ] },
];

/** 엔드리스 최종 덱 역할 (PokeRogue Endless Guide, DexBattler, 나무위키 요약) */
export const ENDLESS_ROLES = [
  { role: "에이스", pick: "플라엣테 영원의 꽃 (비용 6, 패시브 매직가드)", detail: "특공↑ 공격↓ 성격. 초중반 전투를 도맡고 후반에는 보스 처리로 넘어갑니다." },
  { role: "웨이터", pick: "펌킨인 (호바귀 비용 2, 특성 픽업 + 패시브 발광)", detail: "스피드↑ 성격, 마음의물방울 10개, 알칼로이드 31개까지. 픽업으로 상대 도구를 줍고, 발광으로 더블 배틀을 늘립니다. 대안: 한카리아스·보르그·비조도." },
  { role: "도주", pick: "깜지곰 (비용 4, 패시브 도주)", detail: "융합하면 패시브는 본체를 따르므로 깜지곰을 본체로 고르세요." },
  { role: "보스 처리 ①", pick: "저승갓숭 계열 지속 피해", detail: "저주와 방어로 버티며 지속 피해를 줍니다. 토중몬(껍질몬)과의 융합이 함께 추천됩니다." },
  { role: "보스 처리 ②", pick: "보스로라 + 콜로솔트", detail: "옹골참으로 HP 1을 남기고 메탈버스트로 되돌립니다. 특성은 재료를 따르므로 재료 쪽이 옹골참이어야 합니다." },
];

export const endlessMode = mode => Boolean(mode.isEndless);

/** 지금 웨이브 이후(포함)의 다음 고비 */
export function nextDanger(mode, wave) {
  if (mode.isClassic) return CLASSIC_WAVES.find(w => w.hard && w.wave > wave) ?? null;
  if (mode.isEndless) return { wave: (Math.floor(wave / 250) + 1) * 250, name: "무한다이노 계열 보스" };
  return null;
}

export const currentStage = (stages, wave) => stages.find(s => wave >= s.from && wave <= s.to) ?? stages.at(-1);
