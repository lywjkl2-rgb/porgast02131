// ==UserScript==
// @name         포켓로그 어시스턴트
// @namespace    https://github.com/lywjkl2-rgb/porgast02131
// @version      0.8.0
// @description  상점 추천, 공략, 융합 조합, 플레이 기록과 피드백을 보여주는 오버레이
// @match        https://pokerogue.net/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @noframes
// @downloadURL  https://raw.githubusercontent.com/lywjkl2-rgb/porgast02131/main/dist/pokerogue-assistant.user.js
// @updateURL    https://raw.githubusercontent.com/lywjkl2-rgb/porgast02131/main/dist/pokerogue-assistant.user.js
// ==/UserScript==

(() => {
  // src/hook.js
  function captureGame(onGame) {
    const KEY = "isBooted";
    Object.defineProperty(Object.prototype, KEY, {
      configurable: true,
      enumerable: false,
      set(value) {
        Object.defineProperty(this, KEY, { value, writable: true, configurable: true, enumerable: true });
        if (this.config && "sceneConfig" in this.config) {
          delete Object.prototype[KEY];
          onGame(this);
        }
      }
    });
  }
  function captureRunningGame(onGame, timeoutMs = 1e4) {
    const original = Object.getOwnPropertyDescriptor(Function.prototype, "call");
    const { apply } = Reflect;
    let active = true;
    const restore = () => {
      if (active) Object.defineProperty(Function.prototype, "call", original);
      active = false;
    };
    Object.defineProperty(Function.prototype, "call", {
      ...original,
      value: function(context, ...args) {
        if (active) {
          try {
            const game = context?.game;
            if (game?.config && "sceneConfig" in game.config && game.scene?.getScene) {
              restore();
              onGame(game);
            }
          } catch {
          }
        }
        return apply(this, context, args);
      }
    });
    setTimeout(restore, timeoutMs);
  }
  function getBattleScene(game) {
    const scene = game?.scene?.getScene?.("battle");
    return scene?.gameMode && scene.phaseManager ? scene : null;
  }

  // src/types.js
  var TYPE_NAMES = [
    "노말",
    "격투",
    "비행",
    "독",
    "땅",
    "바위",
    "벌레",
    "고스트",
    "강철",
    "불꽃",
    "물",
    "풀",
    "전기",
    "에스퍼",
    "얼음",
    "드래곤",
    "악",
    "페어리",
    "스텔라"
  ];
  var TYPE_COLORS = [
    "#8a8a6a",
    "#b8382e",
    "#7d6ad0",
    "#94419a",
    "#b08f3a",
    "#9a8430",
    "#7f8f1c",
    "#644e88",
    "#7a7a98",
    "#d9691f",
    "#4a78dd",
    "#55a236",
    "#c09a10",
    "#e0406f",
    "#4f9fa0",
    "#6231e0",
    "#5e4a3d",
    "#c86a88",
    "#3d8f8a"
  ];
  var TYPE_COUNT = 18;
  var CHART = [
    /* 노말 */
    [[], [5, 8], [7]],
    /* 격투 */
    [[0, 5, 8, 14, 16], [2, 3, 6, 13, 17], [7]],
    /* 비행 */
    [[1, 6, 11], [5, 8, 12], []],
    /* 독 */
    [[11, 17], [3, 4, 5, 7], [8]],
    /* 땅 */
    [[3, 5, 8, 9, 12], [6, 11], [2]],
    /* 바위 */
    [[2, 6, 9, 14], [1, 4, 8], []],
    /* 벌레 */
    [[11, 13, 16], [1, 2, 3, 7, 8, 9, 17], []],
    /* 고스트 */
    [[7, 13], [16], [0]],
    /* 강철 */
    [[5, 14, 17], [8, 9, 10, 12], []],
    /* 불꽃 */
    [[6, 8, 11, 14], [5, 9, 10, 15], []],
    /* 물 */
    [[4, 5, 9], [10, 11, 15], []],
    /* 풀 */
    [[4, 5, 10], [2, 3, 6, 8, 9, 11, 15], []],
    /* 전기 */
    [[2, 10], [11, 12, 15], [4]],
    /* 에스퍼 */
    [[1, 3], [8, 13], [16]],
    /* 얼음 */
    [[2, 4, 11, 15], [8, 9, 10, 14], []],
    /* 드래곤 */
    [[15], [8], [17]],
    /* 악 */
    [[7, 13], [1, 16, 17], []],
    /* 페어리 */
    [[1, 15, 16], [3, 8, 9], []]
  ];
  function effectiveness(attack, defenders) {
    const row = CHART[attack];
    if (!row) {
      return 1;
    }
    return defenders.reduce((m, d) => {
      if (row[2].includes(d)) return 0;
      if (row[0].includes(d)) return m * 2;
      if (row[1].includes(d)) return m * 0.5;
      return m;
    }, 1);
  }
  function defenseProfile(types) {
    const profile = { quad: [], weak: [], resist: [], immune: [] };
    for (let t = 0; t < TYPE_COUNT; t++) {
      const m = effectiveness(t, types);
      if (m === 0) profile.immune.push(t);
      else if (m >= 4) profile.quad.push(t);
      else if (m > 1) profile.weak.push(t);
      else if (m < 1) profile.resist.push(t);
    }
    return profile;
  }

  // src/fusion.js
  var PARTY_MAX = 6;
  var MAX_SPLICED = PARTY_MAX - 1;
  function fuseTypes(base, material) {
    const [b1, b2] = base;
    const [m1, m2] = material;
    let second = b2;
    if (m2 != null && m2 !== b1) second = m2;
    else if (m1 !== b1) second = m1;
    return second == null || second === b1 ? [b1] : [b1, second];
  }
  function fuseStats(a, b) {
    return a.map((v, i) => Math.ceil((v + b[i]) / 2));
  }
  function scoreMember(stats, types) {
    const [hp, atk, def, spa, spd, spe] = stats;
    const p = defenseProfile(types);
    return Math.round(
      hp + def + spd + spe + Math.max(atk, spa) - p.weak.length * 8 - p.quad.length * 30 + p.resist.length * 4 + p.immune.length * 12
    );
  }
  function readMember(p) {
    const form = p.getSpeciesForm(true);
    const custom = p.customPokemonData?.types ?? [];
    const fused = p.isFusion();
    return {
      id: p.id,
      name: p.getNameToRender(),
      level: p.level,
      fused,
      baseTypes: [custom[0] ?? form.type1, custom[1] ?? form.type2],
      types: p.getTypes({ includeTeraType: false, bypassSummonData: true, ignoreThirdType: true }).filter((t) => t >= 0),
      baseStats: fused ? fuseStats(form.baseStats, p.getFusionSpeciesForm(true).baseStats) : [...form.baseStats],
      ability: p.getAbility(true).name,
      passive: p.getPassiveAbility().name,
      passiveActive: p.hasPassive(),
      moves: p.getMoveset(true).map((pm) => pm.getMove())
    };
  }
  function fuse(base, material) {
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
      profile: defenseProfile(types)
    };
  }
  function rankFusions(members) {
    const free = members.filter((m) => !m.fused);
    return free.flatMap((a) => free.filter((b) => b !== a).map((b) => fuse(a, b))).sort((x, y) => y.score - x.score);
  }
  function bestPairing(members, count, splicedOnly) {
    const soloScore = (m) => scoreMember(splicedOnly ? m.baseStats.map((s) => Math.ceil(s / 2)) : m.baseStats, m.types);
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
        search(others.filter((m) => m !== other), left - 1, [...fusions, pick], solos, score + pick.score);
      }
      search(others, left, fusions, [...solos, first], score);
    };
    search(members.filter((m) => !m.fused), count, [], [], 0);
    return best;
  }
  function splicerPlan(members, target) {
    const fused = members.filter((m) => m.fused).length;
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
      canAppear: free >= 2
    };
  }
  function analyzeTeam(teamTypes, moveTypes) {
    const shared = [];
    const uncovered = [];
    for (let t = 0; t < TYPE_COUNT; t++) {
      const weak = teamTypes.filter((types) => effectiveness(t, types) > 1).length;
      const safe = teamTypes.filter((types) => effectiveness(t, types) < 1).length;
      if (weak >= 2 && weak > safe) shared.push({ type: t, weak, safe });
      if (!moveTypes.some((m) => effectiveness(m, [t]) > 1)) uncovered.push(t);
    }
    return { shared: shared.sort((a, b) => b.weak - b.safe - (a.weak - a.safe)), uncovered };
  }

  // src/boss.js
  var FINAL_BOSS_WAVE = 200;
  var LAST_TERA_FROM = 191;
  var FINAL_LEVEL_CAP = 200;
  var DRAGON = 15;
  var STELLAR = 18;
  var cannonLevelBoost = (level) => 1 + Math.min(1, Math.max(0, level - FINAL_LEVEL_CAP) / (FINAL_LEVEL_CAP * 0.05));
  var teraDefense = (types, tera) => tera === STELLAR || !(tera in TYPE_NAMES) ? types : [tera];
  var typesOf = (p) => p.getTypes({ includeTeraType: false, bypassSummonData: true }).filter((t) => t >= 0);
  function shardGain(p, tera) {
    const types = typesOf(p);
    const now = Math.min(effectiveness(DRAGON, types), effectiveness(DRAGON, teraDefense(types, p.getTeraType?.())));
    return now - effectiveness(DRAGON, teraDefense(types, tera));
  }
  function finalPrep(scene) {
    const wave = scene.currentBattle?.waveIndex;
    const party = scene.getPlayerParty();
    if (!scene.gameMode.isClassic || !(wave >= 165 && wave <= FINAL_BOSS_WAVE) || !party.length) return null;
    const members = party.map((p) => {
      const types = typesOf(p);
      const tera = p.getTeraType();
      return {
        name: p.getNameToRender(),
        level: p.level,
        types,
        tera,
        plain: effectiveness(DRAGON, types),
        withTera: effectiveness(DRAGON, teraDefense(types, tera)),
        boost: cannonLevelBoost(p.level)
      };
    });
    return {
      wave,
      members,
      teraUsed: wave >= LAST_TERA_FROM ? scene.arena.playerTerasUsed > 0 : null,
      guarded: members.some((m) => m.plain < 1),
      teraGuards: members.filter((m) => m.withTera < 1).map((m) => m.name)
    };
  }

  // src/guide.js
  var G = "game";
  var C = "community";
  var SOURCES = [
    ["에펨코리아 5850 클리어 후기 (소금절이·저주·도주 융합)", "https://www.fmkorea.com/7162732579"],
    ["DexBattler 클래식", "https://dexbattler.com/pokerogue-classic-guide"],
    ["DexBattler 엔드리스", "https://dexbattler.com/pokerogue-endless-guide"],
    ["PokeRogue Endless Guide", "https://zi-cong-tan.github.io/PokeRogue-Endless-Guide/"],
    ["MegaBonk 클래식", "https://megabonk.org/pokerogue/classic-guide/"],
    ["MegaBonk 엔드리스", "https://megabonk.org/pokerogue/endless-guide/"],
    ["아이템 공략 (inesstory)", "https://inesstory.com/%ED%8F%AC%EC%BC%93%EB%A1%9C%EA%B7%B8-%ED%8F%AC%EC%BC%80%EB%A1%9C%EA%B7%B8-%EB%AA%A8%EB%B0%94%EC%9D%BC-200%EC%B8%B5-%ED%81%B4%EB%A6%AC%EC%96%B4-%EA%B3%B5%EB%9E%B5-%EB%B0%8F-%EC%95%84%EC%9D%B4%ED%85%9C/"],
    ["나무위키 PokéRogue", "https://namu.wiki/w/Pok%C3%A9Rogue"]
  ];
  var CLASSIC_WAVES = [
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
    { wave: 200, name: "무한다이노 (최종 보스)", hard: true }
  ];
  var CLASSIC = [
    { from: 1, to: 24, title: "초반: 에이스와 경험치", tips: [
      [C, "스타터 한 마리를 에이스로 정해 경험치와 도구를 몰아주세요. 신규 계정은 뜨아거가 가장 자주 추천되고, 이상해씨·물짱이도 함께 꼽힙니다."],
      [C, "보상 우선순위: 지도·학습장치·로그 등급 이상 → 비타민류·부적금화·골든펀치·타입 강화 도구 → 사탕·열매 → 일시 강화."],
      [G, "10웨이브마다 파티가 전부 회복됩니다. x8~x9웨이브의 가벼운 부상에 약을 사지 마세요."],
      [G, "10의 배수 웨이브에는 상점과 보상 선택이 없습니다. 필요한 물건은 x9웨이브까지 준비하세요."]
    ] },
    { from: 25, to: 94, title: "중반: 파티 완성", tips: [
      [C, "부적금화는 안전할 때 일찍 집고, 비타민은 잠깐 쓸 포켓몬이 아니라 에이스에게 주세요."],
      [C, "회복 도구(조개껍질방울·먹다남은음식)와 부활의씨앗이 긴 런의 사고를 줄여 줍니다."],
      [C, "경험치와 위력 좋은 공격 기술, 기술 타입의 다양성을 가장 먼저 챙기세요. 최대 PP 증가도 돈값을 합니다."],
      [G, "라이벌은 25·55·95웨이브에 나옵니다. 능력치 강화 도구는 5배틀 지속되니 직전 상점에서 고르세요."]
    ] },
    { from: 95, to: 164, title: "후반: 보스 대비", tips: [
      [C, "115·145웨이브가 큰 고비로 꼽힙니다. 직전 상점에서 회복과 능력치 강화 도구를 챙기세요."],
      [G, "112·114·115웨이브는 악의 조직 연전입니다. 110웨이브에는 상점이 없어 112 직전 준비는 109·111웨이브 상점이 전부입니다. 융합처럼 파티가 줄어드는 선택은 연전 뒤로 미루는 편이 안전합니다."],
      [G, "115웨이브 보스는 로그 2개, 145웨이브 라이벌은 로그 3개 등급의 보상을 보장합니다. 행운에 따른 등급 상승은 없습니다."],
      [C, "포획용 볼은 희귀한 상대를 위해 아끼고, 후속 도구가 없는 메가링·다이맥스 밴드는 집지 마세요."]
    ] },
    { from: 165, to: 200, title: "막바지: 사천왕과 최종 보스", tips: [
      [G, "165웨이브에서 이기면 록캡슐을 받습니다. 바로 이어지는 상점부터 보상 등급을 고정하고 리롤할 수 있습니다."],
      [G, "182·184·186·188 사천왕 → 190 챔피언 → 195 라이벌 → 200 무한다이노 순서입니다."],
      [C, "180웨이브 전에 부활·회복에 쓸 돈을 남겨 두세요."],
      [G, "무한다이노 1페이즈 기술: 무한다이빔(드래곤)·오물폭탄(독)·화염방사(불꽃)·코스믹파워."],
      [G, "2페이즈는 무한다이맥스로 변하고 우리 쪽만 2마리가 나가는 더블 배틀이 됩니다. 기술은 다이맥스포(드래곤)·크로스포이즌(독)·화염방사(불꽃)·HP회복이고, 매 턴 우리 도구를 빼앗습니다."],
      [G, "테라스탈은 10웨이브 구간마다 한 번입니다. 191~200웨이브가 한 구간이라 195 라이벌에게 쓰면 200웨이브에서는 쓸 수 없습니다."],
      [G, "다이맥스포는 페어리에게 무효, 강철에게 반감입니다. 테라피스 페어리나 강철이 나오면 에이스에게 써 두세요. 페어리는 크로스포이즌, 강철은 화염방사가 약점입니다."],
      [G, "다이맥스포는 레벨이 200을 넘은 상대에게 더 강해져 210이면 두 배가 됩니다. 막바지에는 이상한사탕을 쓰지 마세요."],
      [G, "부활의씨앗은 2페이즈에서 빼앗길 수 있습니다. 195 라이벌에게 둘 중 하나를 써야 한다면 씨앗을 쓰고 테라스탈을 남기세요."],
      [G, "2페이즈는 더블 배틀이니 살아 있는 포켓몬이 2마리 이상이어야 2페이즈가 수월합니다. 강철은 드래곤을 반감하고 독을 무효로 하지만 화염방사에 약합니다."]
    ] }
  ];
  var ENDLESS = [
    { from: 1, to: 999, title: "초반: 돈·행운·도구 모으기", tips: [
      [G, "스타터 비용 한도는 15입니다(클래식은 10). 야생만 나오고 50웨이브마다 적에게 토큰이 쌓입니다."],
      [C, "믿을 만한 에이스 1마리로 돈과 경험치를 모으고, 두 번째 에이스는 데려오지 마세요."],
      [C, "부적금화로 돈을, 빛나는부적으로 행운을 확보하고, 에이스에게 마음의물방울과 비타민을 최대치까지 모읍니다."],
      [G, "최대 개수: 부적금화 5 · 골든펀치 5 · 끈기갈고리손톱 5 · 멀티렌즈 2 · 마음의물방울 10 · 빛나는부적 4."]
    ] },
    { from: 1e3, to: 2499, title: "중반: 역할 분리", tips: [
      [C, "네 가지 고정 역할(에이스·웨이터·도주·보스 처리)을 갖춰 갑니다. 목적 없는 융합은 피하세요."],
      [C, "토큰 때문에 결국 한 방에 쓰러지므로 방어 투자는 의미가 줄어듭니다. 공격과 보조에 투자하세요."],
      [G, "피해 감소 토큰은 2000웨이브부터 최대 개수가 99개에서 999개로 늘어 일반 공격이 급격히 약해집니다."]
    ] },
    { from: 2500, to: 5850, title: "후반: 도주와 보스 처리", tips: [
      [C, "대부분의 전투는 도망치고, 피할 수 없는 보스만 보스 처리 담당으로 잡습니다."],
      [G, "일반 도주 성공률은 최대 95%(보스 25%)지만, ‘도주’ 특성이 나가 있으면 확정입니다."],
      [G, "반사·HP 비율 피해는 피해 감소 토큰을 무시합니다. 옹골참 + 메탈버스트, 씨뿌리기·저주·소금절이가 여기에 해당합니다."],
      [C, "웨이터의 스피드는 5000웨이브까지 약 40만이 목표로 제시됩니다."],
      [C, "5000웨이브 무렵에는 상점 가격이 소지금 한도에 가까워져 구매가 사실상 막힙니다. 필요한 도구는 그 전에 갖추세요."]
    ] }
  ];
  var ENDLESS_ROLES = [
    { role: "에이스", pick: "플라엣테 영원의 꽃 (비용 6, 패시브 매직가드)", detail: "특공↑ 공격↓ 성격. 초중반 전투를 도맡고 후반에는 보스 처리로 넘어갑니다." },
    { role: "웨이터", pick: "펌킨인 (호바귀 비용 2, 특성 픽업 + 패시브 발광)", detail: "스피드↑ 성격, 마음의물방울 10개, 알칼로이드 31개까지. 픽업으로 상대 도구를 줍고, 발광으로 더블 배틀을 늘립니다. 대안: 한카리아스·보르그·비조도." },
    { role: "도주", pick: "특성이 도주인 날쌩마·레트라·다꼬리 등을 재료로", detail: "본체를 에이스로 두면 에이스의 패시브를 지키면서 도주 특성을 얻습니다. 아래 ‘도주몬 만들기’를 보세요." },
    { role: "보스 처리 ①", pick: "소금절이 + 저주 지속 피해", detail: "아래 ‘소금절이몬·저주몬·합체형 만들기’를 보세요. 커뮤니티에서는 저승갓숭과 토중몬(껍질몬) 융합도 추천합니다." },
    { role: "보스 처리 ②", pick: "보스로라 + 콜로솔트", detail: "옹골참으로 HP 1을 남기고 메탈버스트로 되돌립니다. 특성은 재료를 따르므로 재료 쪽이 옹골참이어야 합니다." }
  ];
  var ENDLESS_BUILDS = [
    {
      id: "salt",
      title: "소금절이몬 만들기",
      pick: "콜로솔트 (알기술이 있으면 해무기)",
      steps: [
        [G, "콜로솔트: 베베솔트(비용 4)를 스타터로 고르거나 산·동굴에서 잡습니다. Lv.24에 스태솔트로 진화할 때 소금절이를 배우고, Lv.38에 콜로솔트가 됩니다."],
        [G, "특성은 옹골참을 고릅니다. HP가 가득하면 한 방에 쓰러지지 않아 소금절이를 걸 기회가 생깁니다."],
        [G, "해무기(비용 2): 소금절이가 네 번째 알기술(레어)이라 알에서 먼저 열어야 합니다. 대신 물붓기를 혼자 배워 피해를 두 배로 만들 수 있습니다."]
      ],
      sets: [
        { name: "콜로솔트", species: "GARGANACL", moves: [["소금절이", "SALT_CURE", "Lv.24"], ["방어", "PROTECT", "TM 커먼"], ["HP회복", "RECOVER", "Lv.30"], ["대타출동", "SUBSTITUTE", "TM 커먼"]] },
        { name: "해무기", species: "PYUKUMUKU", moves: [["소금절이", "SALT_CURE", "알기술 4"], ["물붓기", "SOAK", "Lv.41"], ["방어", "PROTECT", "TM 커먼"], ["HP회복", "RECOVER", "Lv.37"]] }
      ],
      battle: [
        [G, "소금절이는 턴마다 최대 HP의 1/16, 물·강철 타입에게는 1/8을 깎습니다. 물붓기로 물 타입을 만들면 언제나 1/8입니다."],
        [G, "소금절이가 맞아야 걸리므로 상대의 방어나 대타출동에 막힙니다. 테라스탈한 상대에게는 물붓기가 실패합니다."]
      ]
    },
    {
      id: "curse",
      title: "저주몬 만들기",
      pick: "대로트 (나목령, 비용 2)",
      steps: [
        [G, "나목령을 스타터로 고르거나 묘지에서 잡습니다. 씨뿌리기와 저주를 모두 레벨업으로 배워 알기술이 필요 없습니다."],
        [G, "사용자가 고스트 타입일 때만 턴마다 1/4을 깎는 저주가 됩니다. 아니면 공격·방어가 오르고 스피드가 내려가는 기술일 뿐입니다."],
        [G, "융합할 때는 대로트를 본체로 고르세요. 재료로 쓰면 둘째 타입인 풀만 넘어가 고스트가 사라집니다."],
        [G, "대안은 데스니칸(데스마스, 비용 3)입니다. 저주 Lv.29, 고스트 단일이라 본체와 재료 어느 쪽이든 고스트가 남습니다."]
      ],
      sets: [
        { name: "대로트", species: "TREVENANT", moves: [["저주", "CURSE", "Lv.32 · TM 그레이트"], ["씨뿌리기", "LEECH_SEED", "Lv.8"], ["방어", "PROTECT", "TM 커먼"], ["도깨비불", "WILL_O_WISP", "Lv.18 · TM 커먼"]] }
      ],
      battle: [
        [G, "저주는 쓸 때 내 최대 HP의 절반을 잃습니다. HP가 절반 이하면 쓰러지지만 저주는 걸립니다."],
        [G, "저주는 방어와 대타출동을 뚫습니다. 이미 저주에 걸린 상대에게는 실패합니다."],
        [G, "씨뿌리기는 턴마다 1/8을 깎고 그만큼 회복하지만 풀 타입에게는 듣지 않습니다."]
      ]
    },
    {
      id: "both",
      title: "합체형 보스 처리 만들기",
      pick: "대로트(본체) ← 콜로솔트(재료)",
      steps: [
        [G, "옹골참 콜로솔트에게 소금절이를, 대로트에게 저주와 씨뿌리기를 가르칩니다."],
        [G, "유전자쐐기를 쓸 때 대로트를 먼저(본체), 콜로솔트를 나중에(재료) 고릅니다. 결과는 고스트/바위, 특성 옹골참입니다."],
        [G, "융합하면 재료의 기술을 하나씩 배울지 묻습니다. 소금절이를 받고 도깨비불을 지우세요. 놓쳐도 기억버섯으로 다시 배울 수 있습니다."],
        [G, "해무기를 쓴다면 해무기(본체) ← 데스니칸(재료)으로 물/고스트를 만듭니다. 저주·소금절이·물붓기·방어를 한 마리가 모두 갖춥니다."],
        [G, "알기술은 융합 뒤에는 본체 쪽 것만, 그것도 스타터로 데려온 경우에만 기억버섯에 나옵니다. 재료의 알기술은 융합 전에 배워 두세요."]
      ],
      sets: [
        { name: "대로트 ← 콜로솔트", species: "TREVENANT", material: "GARGANACL", types: ["GHOST", "ROCK"], moves: [["소금절이", "SALT_CURE", "콜로솔트 Lv.24"], ["저주", "CURSE", "대로트 Lv.32"], ["씨뿌리기", "LEECH_SEED", "대로트 Lv.8"], ["방어", "PROTECT", "TM 커먼"]] },
        { name: "해무기 ← 데스니칸", species: "PYUKUMUKU", material: "COFAGRIGUS", types: ["WATER", "GHOST"], moves: [["소금절이", "SALT_CURE", "해무기 알기술 4"], ["저주", "CURSE", "해무기 Lv.25"], ["물붓기", "SOAK", "해무기 Lv.41"], ["방어", "PROTECT", "TM 커먼 · 데스니칸 Lv.1"]] }
      ],
      battle: [
        [C, "순서는 소금절이 먼저, 저주는 그다음입니다. 저주로 HP를 잃으면 버틸 여유가 없어집니다."],
        [G, "씨뿌리기는 소금절이와 저주 사이에 넣고, 다 걸었으면 방어로 턴을 넘깁니다. 방어는 연달아 쓰면 실패하기 쉽습니다."],
        [G, "보스 실드 때문에 한 번의 피해는 대부분 실드 한 칸에서 멈춥니다. 큰 피해 하나보다 지속 피해를 여러 개 겹치는 편이 빠릅니다."],
        [G, "적의 회복 토큰이 10개면 턴마다 20%를 회복합니다. 소금절이 하나(6.25%)로는 못 잡으니 저주까지 겹쳐야 합니다."],
        [G, "매직가드를 가진 상대에게는 지속 피해가 전혀 들어가지 않습니다."],
        [G, "한 번 건 소금절이·씨뿌리기·저주는 내가 다른 포켓몬으로 바꿔도 남습니다. 두 마리로 나눠 걸어도 됩니다."]
      ]
    },
    {
      id: "run",
      title: "도주몬 만들기",
      pick: "에이스(본체) ← 특성이 ‘도주’인 포켓몬(재료)",
      steps: [
        [G, "특성은 재료를 따르므로, 특성이 도주인 포켓몬을 재료로 쓰면 에이스가 도주를 갖습니다. 재료의 특성 칸이 ‘도주’인지 꼭 확인하세요."],
        [G, "재료 후보: 두트리오·다꼬리(평야), 날쌩마(목초지·화산), 레트라(대도시·슬럼), 노고고치, 파치리스. 진화해도 도주가 그대로인 종류입니다."],
        [G, "이브이·블루·포챠나처럼 진화하면 도주를 잃는 종류는 융합 뒤에 진화를 막아야 해서 불편합니다."],
        [G, "패시브로 가는 방법도 있습니다. 직구리(지그제구리, 비용 2, 사탕 40개)를 본체로 쓰세요. 패시브를 열어 스타터로 데려온 개체만 됩니다."],
        [G, "깜지곰(비용 4, 사탕 30개)도 패시브가 도주지만 Lv.30에 링곰으로 진화하면 사라집니다. 진화를 취소하고 ‘진화 중지’를 켜 두세요."]
      ],
      sets: [
        { name: "에이스 융합형", note: "에이스 공격기 2개 + 아래 2개", moves: [["방어", "PROTECT", "TM 커먼"], ["대타출동", "SUBSTITUTE", "TM 커먼"]] },
        { name: "직구리·레트라 (전담)", species: "LINOONE", also: ["RATICATE"], moves: [["분노의앞니", "SUPER_FANG", "TM 커먼 · 레트라 Lv.34"], ["방어", "PROTECT", "TM 커먼"], ["대타출동", "SUBSTITUTE", "TM 커먼"], ["신속", "EXTREME_SPEED", "알기술 (직구리 1 · 레트라 4)"]] }
      ],
      battle: [
        [G, "도주는 기술이 아니라 특성으로 하므로 기술칸은 자유입니다. 전투에 나가 있기만 하면 ‘도망간다’가 확정 성공합니다."],
        [G, "더블 배틀에서는 둘 중 한 마리만 도주 특성이면 됩니다. 상대의 그림자밟기 같은 특성에도 묶이지 않습니다."],
        [G, "50웨이브마다 나오는 보스에게서는 도망칠 수 없습니다. 도망치면 보상 상점도 없으니 돈과 도구가 필요한 구간에서는 싸우세요."],
        [G, "화학변화가스를 가진 상대(또도가스 등)가 나오면 도주 특성이 꺼집니다. 이때는 스피드로 확률 도주를 하거나 쓰러뜨려야 합니다."],
        [C, "메인 딜러의 화력이 조금 줄더라도 도주 포켓몬과 융합하는 편이 후반에 이득이라는 의견이 많습니다."]
      ]
    }
  ];
  var endlessMode = (mode) => Boolean(mode.isEndless);
  function nextDanger(mode, wave) {
    if (mode.isClassic) return CLASSIC_WAVES.find((w) => w.hard && w.wave > wave) ?? null;
    if (mode.isEndless) return { wave: (Math.floor(wave / 250) + 1) * 250, name: "무한다이노 계열 보스" };
    return null;
  }
  var currentStage = (stages, wave) => stages.find((s) => wave >= s.from && wave <= s.to) ?? stages.at(-1);

  // src/moves.js
  var STAT_ATK = 1;
  var STAT_SPATK = 3;
  var PHYSICAL = 0;
  var STATUS = 2;
  var SLOTS = 4;
  var VARIABLE_POWER = 65;
  var STATUS_KEEP = 0.25;
  var SELF_DROP = { 1: 0.8, 2: 0.6 };
  var WORTH = 0.04;
  var has = (move, attr) => Boolean(move.hasAttr?.(attr));
  function selfDrop(move) {
    const stat = move.category === PHYSICAL ? STAT_ATK : STAT_SPATK;
    const drops = (move.attrs ?? []).filter((a) => a.selfTarget && a.stages < 0 && a.stats?.includes(stat)).map((a) => -a.stages);
    return Math.min(2, Math.max(0, ...drops));
  }
  function moveStrength(p, move) {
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
    const rated = moves.map((m) => [m.type, moveStrength(p, m)]).filter(([, s]) => s > 0);
    let sum = 0;
    for (let t = 0; t < TYPE_COUNT; t++) sum += Math.max(0, ...rated.map(([type, s]) => s * effectiveness(type, [t])));
    return sum;
  }
  function planMove(p, move) {
    const known = p.getMoveset(true).map((m) => m.getMove());
    if (known.some((m) => m.id !== void 0 && m.id === move.id)) return null;
    const status = move.category === STATUS;
    const before = Math.max(coverage(p, known), 1);
    const gainOf = (set) => Math.min(2, coverage(p, set) / before - 1);
    if (known.length < SLOTS) return { move, forget: null, gain: gainOf([...known, move]), learn: true, status };
    const [best] = known.map((forget, i) => {
      const gain = gainOf(known.map((m, j) => i === j ? move : m));
      return { forget, gain, rank: gain - (forget.category === STATUS ? STATUS_KEEP : 0), strength: moveStrength(p, forget) };
    }).sort((a, b) => b.rank - a.rank || a.strength - b.strength);
    return { move, forget: best.forget, gain: best.gain, learn: !status && best.rank >= WORTH, status };
  }

  // src/shop.js
  var UI_MODIFIER_SELECT = 6;
  var STAT = { HP: 0, ATK: 1, DEF: 2, SPATK: 3, SPDEF: 4, SPD: 5 };
  var STAT_ACC = 6;
  var CATEGORY_STATUS = 2;
  var HEAL = { POTION: [20, 0.1], SUPER_POTION: [50, 0.25], HYPER_POTION: [200, 0.5], MAX_POTION: [0, 1], FULL_RESTORE: [0, 1] };
  var BASE = {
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
    MAX_LURE: [18, 48, "더블 배틀 증가"]
  };
  var BALL = { POKEBALL: 18, GREAT_BALL: 26, ULTRA_BALL: 38, ROGUE_BALL: 50, MASTER_BALL: 72 };
  var MONEY = { NUGGET: 1, BIG_NUGGET: 2.5, RELIC_GOLD: 10 };
  var itemId = (type) => type.id ?? type.localeKey?.split(".").pop();
  var fainted = (p) => p.hp <= 0;
  var missing = (p) => p.getMaxHp() - p.hp;
  var ratio = (p) => p.hp / p.getMaxHp();
  var name = (p) => p.getNameToRender();
  var attacks = (p) => p.getMoveset(true).map((m) => m.getMove()).filter((m) => m.category !== CATEGORY_STATUS);
  function findCarry(party) {
    const top2 = Math.max(...party.map((p) => p.level));
    const total = (p) => Object.values(STAT).reduce((sum, s) => sum + p.getStat(s), 0);
    return party.filter((p) => p.level >= top2 * 0.95).reduce((best, p) => !best || total(p) > total(best) ? p : best, null);
  }
  var NATURE_STATS = [STAT.ATK, STAT.DEF, STAT.SPD, STAT.SPATK, STAT.SPDEF];
  var isNeutral = (p) => p.getNature?.() % 6 === 0;
  function natureValue(nature, main) {
    const worth = (s) => s === main ? 2 : s === STAT.SPD ? 1.6 : s === STAT.ATK || s === STAT.SPATK ? 0 : 0.8;
    return worth(NATURE_STATS[Math.floor(nature / 5)]) - worth(NATURE_STATS[nature % 5]);
  }
  var mainAttack = (p) => p.getStat(STAT.ATK) >= p.getStat(STAT.SPATK) ? STAT.ATK : STAT.SPATK;
  function usableBy(type, party) {
    if (typeof type.selectFilter !== "function") return null;
    return party.filter((p) => {
      if (type.selectFilter(p) !== null) return false;
      return typeof type.moveSelectFilter !== "function" || p.getMoveset(true).some((m) => type.moveSelectFilter(m) === null);
    });
  }
  function lowPp(p) {
    return p.getMoveset(true).filter((m) => m.getMove().category !== CATEGORY_STATUS && m.ppUsed / m.getMovePp() >= 0.7).length;
  }
  function hasForm(p, key) {
    return [p.species, p.fusionSpecies].some((s) => s?.forms?.some((f) => f.formKey?.includes(key)));
  }
  function rateSplicer({ endless, wave, danger, fusion }) {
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
      notes.push(`${quad.map((t) => TYPE_NAMES[t]).join("·")} 4배 약점이 생김`);
    }
    if (danger && danger.wave - wave <= 5) {
      score -= 20;
      notes.push(`${danger.wave}웨이브 직전에 파티가 1마리 줄어듦`);
    }
    return { score, reason: notes.length ? `${label}: ${notes.join(", ")}` : `${label} 추천 (파티는 1마리 줄어듦)` };
  }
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
  function rateShard(type, { carry, wave, teraUsed }, usable, result) {
    if (wave >= LAST_TERA_FROM && teraUsed) return result(5, "최종 보스까지 쓸 테라스탈을 이미 사용함", null);
    const [best] = usable.map((p) => ({ p, gain: shardGain(p, type.teraType) })).sort((a, b) => b.gain - a.gain || (b.p === carry) - (a.p === carry));
    if (!best || best.gain <= 0) return result(24, "테라스탈 타입 변경");
    const who = usable.includes(carry) && shardGain(carry, type.teraType) > 0 ? carry : best.p;
    return result((who === carry ? 50 : 36) + shardGain(who, type.teraType) * 34, `최종 보스의 다이맥스포(드래곤)를 ${type.teraType === 17 ? "무효로" : "반감해"} 받을 수 있음`, who);
  }
  function rate(type, ctx) {
    const { party, carry, endless, wave, danger, stackOf } = ctx;
    const id = itemId(type);
    const usable = usableBy(type, party);
    if (usable && !usable.length) return { score: 0, reason: "지금 쓸 수 있는 포켓몬이 없음" };
    if (!usable && stackOf(id)?.full) return { score: 0, reason: "이미 최대 개수" };
    const target = usable ? usable.includes(carry) ? carry : findCarry(usable) : null;
    const forCarry = target === carry;
    const result = (score2, reason, who = target) => ({
      score: Math.max(0, Math.min(100, Math.round(score2))),
      reason,
      target: who ? name(who) : null
    });
    if (id in HEAL) {
      const [flat, percent] = HEAL[id];
      const healed = (p) => Math.min(missing(p), Math.max(flat, p.getMaxHp() * percent)) / p.getMaxHp();
      const value = (p) => healed(p) * (p === carry ? 1.25 : 1);
      const best = usable.filter((p) => !fainted(p)).sort((a, b) => value(b) - value(a))[0];
      if (!best) return result(0, "회복할 포켓몬이 없음", null);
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
      const need = usable.map((p) => [p, lowPp(p)]).sort((a, b) => b[1] - a[1])[0];
      return need[1] ? result(48 + need[1] * 8 + (need[0] === carry ? 12 : 0), "공격 기술 PP 부족", need[0]) : result(8, "PP가 아직 충분함");
    }
    const early = Math.max(0, 1 - wave / (endless ? 700 : 150));
    if (!endless && wave >= LAST_TERA_FROM && (id === "RARE_CANDY" || id === "RARER_CANDY") && party.some((p) => p.level >= FINAL_LEVEL_CAP)) {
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
      const base2 = { NUGGET: 34, BIG_NUGGET: 50, RELIC_GOLD: 74 }[id];
      if (!endless && wave >= 190) return result(base2 * 0.3, `${amount}, 쓸 상점이 얼마 남지 않음`);
      if (ctx.wallet >= ctx.money(12)) return result(base2 * 0.6, `${amount}, 돈은 이미 넉넉함`);
      const need = down.length || party.some((p) => ratio(p) < 0.5) ? 10 : 0;
      return result(base2 + need, amount);
    }
    if (id in BALL) {
      if (!endless && wave >= 190 && party.length >= 6) return result(BALL[id] * 0.15, "이번 런에서 쓸 일이 거의 없음");
      const room = party.length < 6 ? 14 : 0;
      if (!endless && !room && wave >= 100) return result(BALL[id] * 0.6, "파티가 가득 차 쓸 일이 적음");
      return result(BALL[id] + room + (endless && id === "MASTER_BALL" ? 14 : 0), room ? "파티에 빈자리가 있음" : "포획용");
    }
    if (id === "EVOLUTION_ITEM" || id === "RARE_EVOLUTION_ITEM") return result(forCarry ? 94 : 82, "바로 진화 가능");
    if (id === "FORM_CHANGE_ITEM" || id === "RARE_FORM_CHANGE_ITEM") return result(forCarry ? 92 : 78, "폼 체인지 가능");
    if (id === "MEGA_BRACELET" || id === "DYNAMAX_BAND") {
      const key = id === "MEGA_BRACELET" ? "mega" : "gigantamax";
      const who = party.find((p) => hasForm(p, key));
      return who ? result(who === carry ? 84 : 66, "전용 도구가 나오기 시작함", who) : result(8, "해당하는 포켓몬이 파티에 없음");
    }
    if (id === "DNA_SPLICERS") {
      const { score: score2, reason } = rateSplicer(ctx);
      return result(score2, reason, null);
    }
    if (id === "ATTACK_TYPE_BOOSTER") {
      const users = usable.filter((p) => attacks(p).some((m) => m.type === type.moveType));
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
      if (type.stat === STAT_ACC && !attacks(carry).some((m) => m.accuracy > 0 && m.accuracy <= 90)) return result(8, "에이스 기술은 이미 잘 맞음");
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
      return rateMoves(usable.map((p) => [p, planMove(p, move)]), carry, result);
    }
    if (id === "MEMORY_MUSHROOM" && ctx.learnable) {
      return rateMoves(usable.flatMap((p) => ctx.learnable(p).map((m) => [p, planMove(p, m)])), carry, result, true);
    }
    if (id === "BERRY") {
      const [best] = (usable ?? [carry]).map((p) => {
        const held = ctx.berriesOf?.(p) ?? 0;
        return { p, held, score: BASE.BERRY[endless ? 1 : 0] - held * 5 - (p === carry ? 0 : 12) };
      }).sort((a, b) => b.score - a.score);
      return result(best.score, best.held ? `위급할 때 자동 발동 (이미 열매 ${best.held}개 보유)` : BASE.BERRY[2], best.p);
    }
    if (id === "MINT" && type.nature !== void 0 && carry.getNature) {
      if (!forCarry) return result(8, "에이스는 이미 이 성격");
      const main = mainAttack(carry);
      const gain = natureValue(type.nature, main) - natureValue(carry.getNature(), main);
      if (gain <= 0) return result(6, "에이스의 지금 성격보다 나은 점이 없음", null);
      return result((endless ? 58 : 42) + Math.min(gain, 3) * 6, "에이스에게 더 잘 맞는 성격");
    }
    if (id === "SOUL_DEW" && usable) {
      const who = isNeutral(carry) || !usable.includes(carry) ? findCarry(usable.filter((p) => !isNeutral(p))) : carry;
      if (!who) return result(4, "성격 보정이 없는 포켓몬뿐이라 효과 없음", null);
      return result(BASE.SOUL_DEW[endless ? 1 : 0] - (who === carry ? 0 : 24), BASE.SOUL_DEW[2], who);
    }
    const base = BASE[id];
    if (!base) return result(35, "평가 자료 없음");
    let score = base[endless ? 1 : 0];
    if (id === "WIDE_LENS" && attacks(carry).some((m) => m.accuracy > 0 && m.accuracy <= 85)) score += 16;
    if (id === "SHELL_BELL" || id === "LEFTOVERS" || id === "SCOPE_LENS") score -= forCarry ? 0 : 18;
    return result(score, base[2]);
  }
  function planPurchases(shop, ctx) {
    const { party, carry } = ctx;
    let budget = ctx.wallet;
    const plan = [];
    const buy = (option, who, reason) => {
      if (!option || option.cost > budget) return false;
      budget -= option.cost;
      plan.push({ name: option.type.name, cost: option.cost, target: who && name(who), reason, fainted: fainted(who) });
      return true;
    };
    const find = (id) => shop.find((o) => itemId(o.type) === id);
    const order = [...party].sort((a, b) => (b === carry) - (a === carry) || b.level - a.level);
    for (const p of order.filter(fainted)) {
      if (!buy(find("REVIVE"), p, "기절")) buy(find("MAX_REVIVE"), p, "기절");
    }
    for (const p of order.filter((p2) => !fainted(p2) && ratio(p2) < (p2 === carry ? 0.6 : 0.4))) {
      const enough = shop.filter((o) => itemId(o.type) in HEAL).filter((o) => p.hp + Math.max(HEAL[itemId(o.type)][0], p.getMaxHp() * HEAL[itemId(o.type)][1]) >= p.getMaxHp() * 0.75).sort((a, b) => a.cost - b.cost)[0];
      buy(enough, p, `HP ${Math.round(ratio(p) * 100)}%`);
    }
    if (lowPp(carry) && !fainted(carry)) buy(lowPp(carry) > 1 ? find("ELIXIR") ?? find("ETHER") : find("ETHER"), carry, "PP 부족");
    return { plan, left: budget };
  }
  var RECOVERY = /* @__PURE__ */ new Set([...Object.keys(HEAL), "REVIVE", "MAX_REVIVE", "ETHER", "MAX_ETHER", "ELIXIR", "MAX_ELIXIR"]);
  function combine(rewards, purchases, wallet) {
    const sort = (list) => list.sort((a, b) => b.score - a.score || a.index - b.index);
    const { plan, left } = purchases;
    const covered = (r) => RECOVERY.has(r.id) && plan.some((p) => p.target === r.target);
    if (wallet - left <= wallet * 0.3) {
      const adjusted = rewards.map((r) => covered(r) ? { ...r, score: Math.max(0, r.score - 45), reason: `${r.reason} (상점에서 싸게 해결 가능)` } : r);
      return { rewards: sort(adjusted), plan, left };
    }
    const best = sort([...rewards])[0];
    const kept = best && covered(best) ? plan.filter((p) => p.target !== best.target) : plan;
    return { rewards: sort([...rewards]), plan: kept, left: wallet - kept.reduce((sum, p) => sum + p.cost, 0) };
  }
  function rerollAdvice(best, cost, money2, closing = false) {
    if (!(cost >= 0)) return null;
    if (cost > money2) return { reroll: false, text: "리롤할 돈이 부족합니다." };
    if (closing && best < 60 && cost <= money2 * 0.4) {
      return { reroll: true, text: `클리어하면 돈은 쓸 곳이 없습니다. 부활 비용만 남기고 리롤(₽${cost.toLocaleString("en-US")})하세요.` };
    }
    if (best < 50 && cost <= money2 * 0.1) return { reroll: true, text: `좋은 보상이 없고 돈은 넉넉합니다. 리롤(₽${cost.toLocaleString("en-US")})하세요.` };
    if (best < 50 && cost <= money2 * 0.25) return { reroll: true, text: `좋은 보상이 없습니다. 리롤(₽${cost.toLocaleString("en-US")})을 고려하세요.` };
    return { reroll: false, text: best < 50 ? "보상이 아쉽지만 리롤 비용이 소지금에 비해 큽니다." : "리롤하지 않아도 됩니다." };
  }
  function makeContext(scene) {
    const party = scene.getPlayerParty();
    const wave = scene.currentBattle.waveIndex;
    const move = (id) => {
      const known = party.flatMap((p) => p.getMoveset(true))[0];
      return known ? new known.constructor(id).getMove() : null;
    };
    return {
      party,
      wave,
      move,
      learnable: (p) => p.getLearnableLevelMoves().map(([, id]) => move(id)).filter((m) => m && !m.isUnimplemented),
      carry: findCarry(party),
      endless: endlessMode(scene.gameMode),
      danger: nextDanger(scene.gameMode, wave),
      teraUsed: scene.arena?.playerTerasUsed > 0,
      wallet: scene.money,
      money: (multiplier) => scene.getWaveMoneyAmount(multiplier),
      boostLeft: (id, stat) => scene.modifiers.find((m) => m.type?.id === id && m.stat === stat)?.getBattleCount?.() ?? 0,
      berriesOf: (p) => scene.modifiers.filter((m) => m.type?.id === "BERRY" && m.pokemonId === p?.id).reduce((n, m) => n + m.getStackCount(), 0),
      stackOf: (id) => {
        const m = scene.modifiers.find((x) => x.type?.id === id);
        return m && { full: m.getStackCount() >= m.getMaxStackCount() };
      }
    };
  }
  function adviseShop(scene) {
    const phase = scene.phaseManager.getCurrentPhase();
    if (phase?.phaseName !== "SelectModifierPhase" || !phase.typeOptions || !scene.getPlayerParty().length) return null;
    const ctx = makeContext(scene);
    const { party } = ctx;
    if (phase.typeOptions.some((o) => itemId(o.type) === "DNA_SPLICERS")) [ctx.fusion] = rankFusions(party.map(readMember));
    const handler = scene.ui.handlers[UI_MODIFIER_SELECT];
    const markup = scene.modifiers.find((m) => m.type?.id === "MYSTERY_ENCOUNTER_BLACK_SLUDGE")?.shopMultiplier ?? 1;
    const shop = (handler?.shopOptionsRows ?? []).flat().map((o) => o.modifierTypeOption).map((o) => ({ type: o.type, cost: Math.floor(o.cost * markup) }));
    const rated = phase.typeOptions.map((o, index) => ({ index, id: itemId(o.type), name: o.type.name, tier: o.type.tier ?? 0, ...rate(o.type, ctx) }));
    const { rewards, plan } = combine(rated, planPurchases(shop, ctx), ctx.wallet);
    return {
      rewards,
      plan,
      carry: name(ctx.carry),
      reroll: rerollAdvice(rewards[0]?.score ?? 0, handler?.rerollCost ?? -1, ctx.wallet, !ctx.endless && scene.gameMode.isClassic && ctx.wave >= 190)
    };
  }
  function adviseLearn(scene) {
    const phase = scene.phaseManager.getCurrentPhase();
    if (phase?.phaseName !== "LearnMovePhase" || !scene.getPlayerParty().length) return null;
    const pokemon = phase.getPokemon();
    const move = makeContext(scene).move(phase.moveId);
    const plan = pokemon && move && planMove(pokemon, move);
    return plan ? { ...plan, name: name(pokemon) } : null;
  }

  // src/history.js
  var MAX_RUNS = 30;
  var MAX_WAVES = 400;
  var CATEGORY_STATUS2 = 2;
  var BATTLE_WILD = 0;
  var BATTLE_TRAINER = 1;
  var REVIVES = ["REVIVE", "MAX_REVIVE", "SACRED_ASH"];
  var request = (r) => new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  async function openStore() {
    const open = indexedDB.open("pokerogue-assistant", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("runs", { keyPath: "id" });
    const db = await request(open);
    const runs = (mode) => db.transaction("runs", mode).objectStore("runs");
    return {
      all: () => request(runs("readonly").getAll()),
      put: (run) => request(runs("readwrite").put(run)),
      remove: (id) => request(runs("readwrite").delete(id))
    };
  }
  function matchRun(runs, key, wave) {
    const run = runs.filter((r) => r.key === key).sort((a, b) => b.started - a.started)[0];
    if (!run) return null;
    const restarted = run.result && wave < run.wave || wave === 1 && run.wave > 5;
    return restarted ? null : run;
  }
  function prune(waves) {
    const keys = Object.keys(waves).map(Number).sort((a, b) => a - b);
    let extra = keys.length - MAX_WAVES;
    for (const quietOnly of [true, false]) {
      for (const k of keys) {
        if (extra <= 0) return;
        if (waves[k] && (!quietOnly || !waves[k].faints.length)) {
          delete waves[k];
          extra--;
        }
      }
    }
  }
  var typesOf2 = (p) => p.getTypes({ includeTeraType: false, bypassSummonData: true }).filter((t) => t >= 0);
  function describeFaint(scene, pokemon) {
    const hit = pokemon.turnData?.attacksReceived?.[0];
    const faint = { name: pokemon.getNameToRender(), level: pokemon.level };
    const source = hit && scene.getEnemyParty().find((e) => e.id === hit.sourceId);
    const ally = !source && hit && scene.getPlayerParty().find((p) => p.id === hit.sourceId);
    if (ally) faint.ally = ally.getNameToRender();
    if (source) {
      faint.foe = source.getNameToRender();
      faint.foeLevel = source.level;
      const move = source.getMoveset().map((m) => m.getMove()).find((m) => m.id === hit.move);
      if (move) Object.assign(faint, { move: move.name, type: move.type });
    }
    return faint;
  }
  function createRecorder(getScene, store, runs = []) {
    let run = null;
    let battle = null;
    let faintsSeen = 0;
    let recorded = /* @__PURE__ */ new Set();
    let shopPhase = null;
    let overPhase = null;
    let dirty = false;
    function begin(scene, wave) {
      const key = `${scene.seed}:${scene.gameMode.modeId}`;
      if (run?.key === key && matchRun([run], key, wave)) return;
      run = matchRun(runs, key, wave);
      if (run) return;
      const now = Date.now();
      run = {
        id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
        key,
        started: now,
        updated: now,
        from: wave,
        wave,
        mode: scene.gameMode.isEndless ? "endless" : scene.gameMode.isClassic ? "classic" : "other",
        modeName: scene.gameMode.getName(),
        result: null,
        retries: 0,
        losses: [],
        waves: {},
        party: [],
        money: 0
      };
      runs.push(run);
      while (runs.length > MAX_RUNS) {
        const oldest = runs.reduce((a, b) => a.updated < b.updated ? a : b);
        runs.splice(runs.indexOf(oldest), 1);
        store?.remove(oldest.id).catch(() => {
        });
      }
    }
    const waveOf = (wave) => {
      var _a;
      return (_a = run.waves)[wave] ?? (_a[wave] = { faints: [], foes: [], turns: 0 });
    };
    function readFaints(scene, wave) {
      const history = scene.currentBattle.playerFaintsHistory ?? [];
      for (; faintsSeen < history.length; faintsSeen++) {
        waveOf(wave).faints.push(describeFaint(scene, history[faintsSeen].pokemon));
        recorded.add(history[faintsSeen].pokemon.id);
        dirty = true;
      }
    }
    function readSilentFaints(scene, wave) {
      for (const p of scene.getPlayerParty()) {
        if (p.hp > 0 || recorded.has(p.id)) continue;
        recorded.add(p.id);
        waveOf(wave).faints.push({ name: p.getNameToRender(), level: p.level, event: Boolean(waveOf(wave).event) });
        dirty = true;
      }
    }
    function noteShop(shop, scene, advice) {
      shop.money = scene.money;
      shop.advised = Boolean(advice.reroll?.reroll);
      shop.options = advice.rewards.map((r) => ({ id: r.id, name: r.name, score: r.score }));
    }
    function describeFusion(scene, modifier) {
      const members = scene.getPlayerParty().map(readMember);
      const base = members.find((m) => m.id === modifier.pokemonId);
      const material = members.find((m) => m.id === modifier.fusePokemonId);
      if (!base || !material) return null;
      return { base: base.name, material: material.name, before: base.types, after: fuse(base, material).types };
    }
    function watchShop(scene, phase, entry) {
      if (!phase.isCopy || !entry.shop) {
        entry.shop = { rerolls: phase.rerollCount || 0, bought: entry.shop?.bought ?? [], options: [], picked: null, unrevived: 0 };
      }
      const { shop } = entry;
      const original = phase.applyModifier;
      if (typeof original !== "function") return;
      phase.applyModifier = function(modifier, cost = -1, ...rest) {
        const money2 = scene.money;
        let note = null;
        let fusion = null;
        try {
          note = cost === -1 ? adviseShop(scene) : null;
          if (modifier.fusePokemonId) fusion = describeFusion(scene, modifier);
        } catch {
        }
        const result = original.call(this, modifier, cost, ...rest);
        try {
          if (cost !== -1) {
            if (scene.money < money2) shop.bought.push({ name: modifier.type.name, cost: money2 - scene.money });
          } else if (note) {
            const index = phase.typeOptions.findIndex((o) => o.type === modifier.type);
            const chosen = note.rewards.find((r) => r.index === index);
            noteShop(shop, scene, note);
            if (fusion) shop.fusion = fusion;
            shop.picked = chosen ? { id: chosen.id, name: chosen.name, score: chosen.score } : { name: modifier.type.name, score: null };
            shop.unrevived = REVIVES.includes(chosen?.id) ? 0 : note.plan.filter((p) => p.fainted).length;
          }
          dirty = true;
        } catch {
        }
        return result;
      };
    }
    function snapshot(scene, wave) {
      const party = scene.getPlayerParty();
      const carry = findCarry(party);
      run.party = party.map((p) => ({
        name: p.getNameToRender(),
        level: p.level,
        carry: p === carry,
        fused: Boolean(p.fusionSpecies),
        moves: p.getMoveset(true).map((m) => m.getMove()).map((m) => ({ name: m.name, type: m.type, attack: m.category !== CATEGORY_STATUS2 })),
        types: typesOf2(p),
        tera: p.getTeraType?.()
      }));
      run.wave = Math.max(run.wave, wave);
      run.money = scene.money;
      run.unit = scene.getWaveMoneyAmount(1);
    }
    function tick() {
      const scene = getScene();
      const current = scene?.currentBattle;
      const phase = scene?.phaseManager.getCurrentPhase();
      if (!current || !phase || !scene.getPlayerParty().length) return;
      const wave = current.waveIndex;
      const { phaseName } = phase;
      if (current !== battle) {
        if (!["CommandPhase", "SelectModifierPhase", "MysteryEncounterPhase", "GameOverPhase"].includes(phaseName)) return;
        begin(scene, wave);
        battle = current;
        faintsSeen = 0;
        recorded = new Set(scene.getPlayerParty().filter((p) => p.hp <= 0).map((p) => p.id));
        const entry2 = waveOf(wave);
        entry2.faints = [];
        entry2.trainer = current.battleType === BATTLE_TRAINER ? current.trainer?.getName(0, true) : void 0;
        if (phaseName === "MysteryEncounterPhase") entry2.before = scene.money;
        entry2.event = current.battleType !== BATTLE_WILD && current.battleType !== BATTLE_TRAINER;
        dirty = true;
      }
      const entry = waveOf(wave);
      readFaints(scene, wave);
      if (phaseName === "CommandPhase" || phaseName === "SelectModifierPhase") readSilentFaints(scene, wave);
      const tera = !entry.tera && scene.getPlayerParty().find((p) => p.isTerastallized);
      if (tera) {
        entry.tera = { name: tera.getNameToRender(), type: tera.getTeraType() };
        dirty = true;
      }
      if (phaseName === "CommandPhase") {
        if (run.result === "loss") {
          if (run.losses.at(-1)?.wave === wave) run.retries++;
          else run.losses.pop();
          run.result = null;
          dirty = true;
        }
        if (entry.turns !== current.turn) {
          entry.turns = current.turn;
          snapshot(scene, wave);
          dirty = true;
        }
        for (const foe of scene.getEnemyField()) {
          const label = foe.getNameToRender();
          if (!entry.foes.includes(label)) {
            entry.foes.push(label);
            dirty = true;
          }
        }
      }
      if (phaseName === "SelectModifierPhase" && phase !== shopPhase && phase.typeOptions) {
        shopPhase = phase;
        if (entry.before > scene.money) entry.paid = entry.before - scene.money;
        delete entry.before;
        watchShop(scene, phase, entry);
        const advice = adviseShop(scene);
        if (advice) noteShop(entry.shop, scene, advice);
        snapshot(scene, wave);
        dirty = true;
      }
      if (phaseName === "GameOverPhase" && phase !== overPhase) {
        overPhase = phase;
        snapshot(scene, wave);
        run.result = phase.isVictory ? "win" : "loss";
        if (run.result === "loss") run.losses.push({
          wave,
          foes: [...entry.foes],
          trainer: entry.trainer,
          faints: [...entry.faints],
          // 이미 나온 상대만 적는다. 재도전할 때 남은 상대를 미리 알려 주지 않기 위해서다.
          left: scene.getEnemyParty().filter((e) => e.hp > 0 && entry.foes.includes(e.getNameToRender())).map((e) => ({ name: e.getNameToRender(), level: e.level, types: typesOf2(e) }))
        });
        dirty = true;
        flush();
      }
    }
    function flush() {
      if (!dirty || !run) return;
      dirty = false;
      run.updated = Date.now();
      prune(run.waves);
      store?.put(run).catch((error) => {
        console.warn("[어시스턴트] 기록 저장 실패", error);
      });
    }
    return {
      runs,
      tick,
      flush,
      get current() {
        return run;
      },
      remove(id) {
        const index = runs.findIndex((r) => r.id === id);
        if (index < 0) return;
        runs.splice(index, 1);
        if (run?.id === id) {
          run = null;
          battle = null;
          dirty = false;
        }
        store?.remove(id).catch(() => {
        });
      }
    };
  }

  // src/endless.js
  var FINAL_WAVE = 5850;
  var DAMAGE_TOKEN = 1.05;
  var REDUCTION_TOKEN = 0.975;
  function tokensAt(wave) {
    return { draws: Math.ceil(wave / 250), stacks: wave % 1e3 === 0 ? 5 : wave % 250 === 0 ? 3 : 1 };
  }
  function milestones(wave) {
    const next = (step) => Math.ceil(wave / step) * step;
    const token = next(50);
    return {
      token: { wave: token, ...tokensAt(token) },
      minorBoss: next(250),
      majorBoss: next(1e3)
    };
  }
  function readTokens(scene) {
    return scene.findModifiers((m) => String(m.type?.id).startsWith("ENEMY_"), false).map((m) => ({ id: m.type.id, name: m.type.name, stacks: m.getStackCount() }));
  }
  function tokenMultipliers(tokens) {
    const stacks = (id) => tokens.find((t) => t.id === id)?.stacks ?? 0;
    return {
      enemyDamage: DAMAGE_TOKEN ** stacks("ENEMY_DAMAGE_BOOSTER"),
      myDamage: REDUCTION_TOKEN ** stacks("ENEMY_DAMAGE_REDUCTION")
    };
  }
  function endlessRole(move) {
    if (move.hasAttr("CounterDamageAttr")) return "반사";
    if (move.hasAttr("TargetHalfHpDamageAttr")) return "HP 절반";
    if (move.hasAttr("MatchHpAttr")) return "HP 맞추기";
    if (move.hasAttr("FixedDamageAttr")) return "고정 피해";
    if (move.hasAttr("OneHitKOAttr")) return "일격기 (보스에게는 무효)";
    return null;
  }

  // src/review.js
  var MISS_GAP = 25;
  function top(items) {
    const count = /* @__PURE__ */ new Map();
    for (const i of items) count.set(i, (count.get(i) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  }
  function josa(word, withFinal, without) {
    const code = String(word).charCodeAt(String(word).length - 1) - 44032;
    if (code < 0 || code > 11171) return `${word}${withFinal}(${without})`;
    const final = code % 28;
    return word + (final && !(without === "로" && final === 8) ? withFinal : without);
  }
  var decade = (wave) => Math.floor((wave - 1) / 10) * 10 + 1;
  var money = (v) => `₽${v.toLocaleString("en-US")}`;
  function allFaints(run) {
    const lost = run.losses.filter((l) => run.result !== "loss" || l !== run.losses.at(-1));
    return [
      ...Object.entries(run.waves).flatMap(([w, e]) => e.faints.map((f) => ({ ...f, wave: Number(w) }))),
      ...lost.flatMap((l) => l.faints.map((f) => ({ ...f, wave: l.wave })))
    ].sort((a, b) => a.wave - b.wave);
  }
  function shopStats(run) {
    const shops = Object.entries(run.waves).map(([w, e]) => ({ wave: Number(w), ...e.shop })).filter((s) => s.options?.length && s.picked);
    const rated = shops.filter((s) => s.picked.score !== null);
    const misses = rated.map((s) => ({ wave: s.wave, picked: s.picked, best: s.options[0], gap: s.options[0].score - s.picked.score })).filter((m) => m.gap >= MISS_GAP).sort((a, b) => b.gap - a.gap);
    const weakOffers = shops.filter((s) => s.options[0].score < 50);
    return { weakOffers: weakOffers.length, rerolls: Object.values(run.waves).reduce((n, e) => n + (e.shop?.rerolls ?? 0), 0), total: rated.length, followed: rated.filter((s) => s.picked.score === s.options[0].score).length, misses, unrevived: shops.filter((s) => s.unrevived > 0) };
  }
  var names = (list) => list.map((p) => p.name).join("·");
  var typeNames = (types) => types.map((t) => TYPE_NAMES[t]).join("/");
  function reviewLoss(run, loss, out) {
    const { faints } = loss;
    const carry = run.party.find((p) => p.carry);
    for (const f of faints) {
      const member = run.party.find((p) => p.name === f.name);
      if (!member || !(f.type in TYPE_NAMES) || effectiveness(f.type, member.types) < 4) continue;
      out.push(["bad", `${f.name}(${typeNames(member.types)}): ${TYPE_NAMES[f.type]} 타입에 4배 약점인데 ${f.foe ? `${f.foe}의 ` : ""}${f.move}에 쓰러졌습니다.`]);
    }
    const spliced = Object.entries(run.waves).map(([w, e]) => ({ wave: Number(w), ...e.shop })).filter((s) => s.wave < loss.wave && loss.wave - s.wave <= 5 && (s.fusion || s.picked?.id === "DNA_SPLICERS" || s.picked?.name === "유전자쐐기")).at(-1);
    if (spliced) {
      const { fusion } = spliced;
      const added = fusion ? defenseProfile(fusion.after).quad.filter((t) => !defenseProfile(fusion.before).quad.includes(t)) : [];
      out.push(["bad", `${spliced.wave}웨이브에서 융합하고 ${loss.wave - spliced.wave}웨이브 뒤에 졌습니다. 융합하면 파티가 한 마리 줄어듭니다.${added.length ? ` ${fusion.base}에게 ${typeNames(added)} 4배 약점도 새로 생겼습니다.` : ""}`]);
      out.push(["tip", "융합 전에 융합 탭에서 결과 타입과 4배 약점을 확인하고, 큰 전투 직전은 피하세요. 줄어든 자리는 바로 포획으로 채우는 것이 좋습니다."]);
    }
    if (carry && faints.length >= 3 && faints[0].name === carry.name) {
      out.push(["bad", `에이스 ${josa(carry.name, "이", "가")} 가장 먼저 쓰러진 뒤 나머지 ${faints.length - 1}마리도 버티지 못했습니다.`]);
      out.push(["tip", "에이스가 불리한 상대가 나오면 교체하고, 에이스의 약점을 받아낼 두 번째 주력을 키워 보세요."]);
    }
    const [foe, kills] = top(faints.map((f) => f.foe).filter(Boolean));
    if (kills >= 2) out.push(["bad", `${foe} 한 마리에게 ${kills}마리가 쓰러졌습니다.`]);
    const attacks2 = run.party.flatMap((p) => p.moves ?? []).filter((m) => m.attack);
    const stuck = attacks2.length ? (loss.left ?? []).filter((e) => !attacks2.some((m) => effectiveness(m.type, e.types) > 1)) : [];
    if (stuck.length) out.push(["bad", `${names(stuck)}의 약점을 찌를 공격 기술이 파티에 없었습니다.`]);
  }
  function reviewFinalBoss(run, loss, out) {
    const hits = loss.faints.filter((f) => f.type === DRAGON).length;
    const teraWave = Object.keys(run.waves).map(Number).find((w) => w >= LAST_TERA_FROM && w < FINAL_BOSS_WAVE && run.waves[w].tera);
    if (teraWave) {
      const { name: name2, type } = run.waves[teraWave].tera;
      out.push(["bad", `${teraWave}웨이브에서 ${name2}의 테라스탈(${TYPE_NAMES[type]})을 써서 최종 보스전에는 남지 않았습니다. 191~200웨이브에서는 한 번만 쓸 수 있습니다.`]);
    }
    if (!hits) return;
    if (!run.party.some((p) => effectiveness(DRAGON, p.types) < 1)) {
      out.push(["bad", `최종 보스의 드래곤 타입 기술(다이맥스포)에 ${hits}마리가 쓰러졌습니다. 이 타입을 반감·무효로 받을 멤버가 없었습니다.`]);
    }
    const shards = Object.entries(run.waves).filter(([w, e]) => w >= 100 && e.shop?.picked).flatMap(([w, e]) => e.shop.options.filter((o) => o.id === "TERA_SHARD" && o.name !== e.shop.picked.name && [17, 8].some((t) => o.name.endsWith(TYPE_NAMES[t]))).map((o) => ({ w, name: o.name })));
    const carry = run.party.find((p) => p.carry);
    if (shards.length && carry && effectiveness(DRAGON, teraDefense(carry.types, carry.tera)) >= 1) {
      out.push(["bad", `${shards.map((s) => `${s.w}웨이브 ${s.name}`).join(", ")}를 고르지 않았습니다. 에이스의 테라 타입을 바꿨다면 다이맥스포를 무효·반감으로 받을 수 있었습니다.`]);
    }
    out.push(["tip", "195 라이벌에게는 부활의씨앗을 쓰더라도 테라스탈을 남기세요. 부활의씨앗은 2페이즈에서 빼앗길 수 있지만 테라스탈은 그렇지 않습니다."]);
    out.push(["tip", "강철·페어리 포켓몬을 한 마리 준비하거나, 에이스의 테라 타입을 페어리·강철로 바꿔 두세요. 196~199웨이브 상점의 스페셜가드도 도움이 됩니다."]);
  }
  function review(run, runs = []) {
    const out = [];
    const faints = allFaints(run);
    const recorded = Object.keys(run.waves).length;
    const loss = run.result === "loss" ? run.losses.at(-1) : null;
    if (loss) reviewLoss(run, loss, out);
    const finalBoss = loss?.wave === FINAL_BOSS_WAVE && run.mode === "classic";
    if (finalBoss) reviewFinalBoss(run, loss, out);
    const typed = faints.filter((f) => f.type in TYPE_NAMES);
    const [type, hits] = top(typed.map((f) => f.type));
    if (hits >= (run.result === "win" ? 3 : 2) && !(finalBoss && type === DRAGON)) {
      const weak = run.party.filter((p) => effectiveness(type, p.types) > 1).length;
      out.push(["bad", `${TYPE_NAMES[type]} 타입 기술에 ${hits}번 쓰러졌습니다.${weak ? ` 마지막 파티에서 ${weak}마리가 이 타입에 약합니다.` : ""}`]);
      const safe = run.party.filter((p) => effectiveness(type, p.types) < 1);
      out.push(["tip", safe.length ? `${TYPE_NAMES[type]} 타입 공격에는 반감·무효인 ${josa(names(safe), "으로", "로")} 교체해 받아 보세요.` : `${TYPE_NAMES[type]} 타입을 반감하거나 무효로 하는 멤버를 넣어 보세요.`]);
    }
    const [victim, times2] = top(faints.map((f) => f.name));
    if (times2 >= 3 && times2 >= recorded * 0.03) out.push(["bad", `${josa(victim, "이", "가")} ${times2}번으로 가장 많이 쓰러졌습니다. 일찍 교체하거나 회복 도구를 몰아주세요.`]);
    const [start, cluster] = top(faints.map((f) => decade(f.wave)));
    const waves = new Set(faints.filter((f) => decade(f.wave) === start).map((f) => f.wave));
    if (cluster >= 3 && !(finalBoss && waves.size === 1) && !(waves.size === 1 && !waves.has(loss?.wave))) {
      const hard = run.mode === "classic" && CLASSIC_WAVES.find((w) => waves.size === 1 ? waves.has(w.wave) : w.hard && decade(w.wave) === start);
      out.push(["bad", `${start}~${start + 9}웨이브에서 ${cluster}번 쓰러졌습니다.${hard ? ` ${hard.wave}웨이브 ${hard.name} 구간입니다.` : ""}`]);
      if (hard) out.push(["tip", `${hard.wave}웨이브 직전 상점에서 회복과 능력치 강화 도구를 챙기세요.`]);
    }
    const risky = Object.entries(run.waves).filter(([w, e]) => e.faints.length >= 2 && Number(w) !== loss?.wave).sort((a, b) => b[1].faints.length - a[1].faints.length)[0];
    if (risky) {
      const [wave, { faints: fallen, foes, trainer }] = risky;
      const killer = top(fallen.map((f) => f.foe).filter(Boolean))[0] ?? trainer ?? foes[0];
      out.push(["bad", `가장 위험했던 전투는 ${wave}웨이브${killer ? `의 ${killer}` : ""}입니다. ${fallen.length}마리(${names(fallen)})가 쓰러졌습니다.`]);
    }
    const slow = Object.entries(run.waves).filter(([w, e]) => !e.trainer && e.turns >= 8 && e.foes.length && w !== risky?.[0] && Number(w) !== loss?.wave).sort((a, b) => b[1].turns - a[1].turns)[0];
    if (slow) out.push(["tip", `${slow[0]}웨이브 ${slow[1].foes[0]}에게 ${slow[1].turns}턴이 걸렸습니다. 이런 상대에게 통하는 공격 타입을 하나 더 갖추면 PP와 체력을 아낄 수 있습니다.`]);
    const shop = shopStats(run);
    for (const m of shop.misses.slice(0, 3)) {
      out.push(["bad", `${m.wave}웨이브 보상: ${m.picked.name}(${m.picked.score}점) 대신 ${m.best.name}(${m.best.score}점)이 있었습니다.`]);
    }
    if (shop.weakOffers >= 10 && shop.rerolls <= shop.weakOffers / 10 && run.unit && run.money >= run.unit * 6) {
      out.push(["bad", `50점 이상의 보상이 없던 상점이 ${shop.weakOffers}번이었는데 리롤은 ${shop.rerolls}번뿐이었습니다. 돈이 넉넉할 때는 리롤로 좋은 도구를 노리세요.`]);
    }
    const ignored = Object.values(run.waves).filter((e) => e.shop?.advised && !e.shop.rerolls);
    const peak = Math.max(0, ...Object.values(run.waves).map((e) => e.shop?.money ?? 0));
    if (ignored.length >= 10) out.push([run.result === "win" ? "tip" : "bad", `리롤을 권한 상점 ${ignored.length}번에서 리롤하지 않았습니다. 소지금은 최고 ${money(peak)}까지 쌓였으니, 중반부터 나눠 쓰면 더 안정적입니다.`]);
    if (shop.unrevived.length) {
      const waves2 = shop.unrevived.map((s) => s.wave);
      out.push(["bad", `기절한 포켓몬을 살릴 돈이 있었는데 그대로 넘어간 적이 ${waves2.length}번 있습니다(${waves2.slice(0, 5).join("·")}${waves2.length > 5 ? " 등" : ""}웨이브).`]);
    }
    if (shop.total >= 5 && shop.followed / shop.total >= 0.7) out.push(["good", `보상 ${shop.total}번 중 ${shop.followed}번 가장 높은 점수의 보상을 골랐습니다.`]);
    if (run.result === "loss") {
      if (run.unit && run.money >= run.unit * 6) out.push(["bad", `${money(run.money)}을 남기고 끝났습니다. 고비 전에는 돈을 아끼지 말고 회복과 리롤에 쓰세요.`]);
      if (run.party.length < 6 && run.wave >= 30) out.push(["tip", `파티가 ${run.party.length}마리였습니다. 빈자리를 채우면 교체할 여유가 생깁니다.`]);
      const levels = run.party.filter((p) => !p.carry).map((p) => p.level).sort((a, b) => a - b);
      const carry = run.party.find((p) => p.carry);
      const mid = levels[Math.floor(levels.length / 2)];
      if (carry && levels.length >= 2 && carry.level - mid >= 15) {
        out.push(["tip", `에이스 ${carry.name}(Lv.${carry.level})와 나머지(중간값 Lv.${mid})의 레벨 차이가 큽니다. 학습장치로 뒤를 받칠 멤버를 키워 보세요.`]);
      }
    }
    if (run.result === "win") out.push(["good", `${run.wave}웨이브까지 클리어했습니다.${run.retries ? ` 재도전 ${run.retries}번.` : " 재도전 없이 성공했습니다."}`]);
    if (recorded >= 10 && faints.length <= recorded / 20) out.push(["good", `기록된 ${recorded}웨이브 동안 ${faints.length}번만 쓰러졌습니다.`]);
    const past = runs.filter((r) => r !== run && r.mode === run.mode && r.result && r.started < run.started);
    if (past.length) {
      const best = Math.max(...past.map((r) => r.wave));
      if (run.wave > best) out.push(["good", `이 모드의 최고 기록을 ${best}웨이브에서 ${run.wave}웨이브로 늘렸습니다.`]);
      const [spot, repeat] = top([...past, run].filter((r) => r.result === "loss").map((r) => decade(r.wave)));
      if (repeat >= 2) out.push(["bad", `${spot}~${spot + 9}웨이브에서 진 런이 ${repeat}번입니다. 이 구간을 미리 대비하세요.`]);
    }
    const order = { good: 0, bad: 1, tip: 2 };
    return out.sort((a, b) => order[a[0]] - order[b[0]]);
  }

  // src/style.css
  var style_default = ':host { all: initial; }\n* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }\n.fab, .panel {\n  position: fixed; pointer-events: auto; color: #f3f1f7;\n  font: 13px/1.4 system-ui, "Noto Sans KR", sans-serif;\n}\n.fab {\n  width: 44px; height: 44px; border-radius: 50%; border: 2px solid #f3f1f7; background: #7a2f3a;\n  font-weight: 700; font-size: 15px; padding: 0; touch-action: none; opacity: .85; user-select: none;\n}\n.panel {\n  background: rgba(28, 24, 36, .93); border: 1px solid #6c627c; border-radius: 10px;\n  display: flex; flex-direction: column; overflow: hidden;\n}\n.panel[hidden] { display: none; }\nnav { display: flex; flex: none; border-bottom: 1px solid #4a4257; }\nnav button {\n  flex: 1; min-height: 40px; background: none; border: 0; border-bottom: 2px solid transparent;\n  color: #b9b1c6; font: inherit; padding: 0 4px;\n}\nnav button[aria-selected="true"] { color: #fff; border-bottom-color: #e8808c; font-weight: 700; }\nnav .close { flex: 0 0 44px; font-size: 18px; }\nmain { overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding: 8px 10px 12px; }\nmain * { touch-action: pan-y; }\nh3 { margin: 12px 0 4px; font-size: 13px; color: #d9d2e4; }\nh4 { margin: 10px 0 2px; font-size: 13px; }\nh3:first-child { margin-top: 0; }\np { margin: 4px 0; }\n.muted { color: #b0a8be; font-size: 12px; }\n.warn { color: #ffc46b; }\n.row { padding: 6px 0; border-top: 1px solid #3a3346; }\nmain > .row:first-child { border-top: 0; padding-top: 0; }\n.line { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }\n.line > .end { margin-left: auto; text-align: right; font-variant-numeric: tabular-nums; }\n.t { display: inline-block; border-radius: 4px; padding: 0 5px; font-size: 11px; color: #fff; line-height: 17px; }\n.stepper { display: flex; align-items: center; gap: 10px; margin: 4px 0; }\n.stepper button {\n  width: 40px; height: 36px; border-radius: 8px; border: 1px solid #6c627c; background: #3a3346; color: #fff; font-size: 18px;\n}\n.stepper output { min-width: 48px; text-align: center; font-weight: 700; }\n.pick { background: #2f7d4f; color: #fff; border-radius: 4px; padding: 0 5px; font-size: 11px; font-weight: 700; }\n.src { border: 1px solid; border-radius: 4px; padding: 0 4px; font-size: 11px; }\n.src.game { color: #7fe3a0; }\n.src.community { color: #a9c7ff; }\nsummary { padding: 9px 0; font-weight: 700; }\ndetails { border-bottom: 1px solid #4a4257; }\n.toggle { display: flex; gap: 8px; margin-bottom: 6px; }\n.toggle button { flex: 1; min-height: 38px; border-radius: 8px; border: 1px solid #6c627c; background: none; color: #b9b1c6; font: inherit; }\n.toggle button[aria-pressed="true"] { background: #7a2f3a; color: #fff; font-weight: 700; }\na { color: #a9c7ff; display: inline-block; padding: 5px 0; }\nfooter { flex: none; padding: 3px 10px; border-top: 1px solid #4a4257; color: #b0a8be; font-size: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.wide { font-size: 14px; }\n.wide main { padding: 10px 14px 14px; }\nbutton, summary, a { cursor: pointer; }\n.fab { cursor: grab; }\n@media (hover: hover) {\n  .fab:hover { opacity: 1; }\n  nav button:hover, summary:hover { color: #fff; background: rgba(255, 255, 255, .07); }\n}\n.run { display: flex; justify-content: space-between; gap: 8px; width: 100%; min-height: 38px; margin: 4px 0; padding: 6px 10px; border-radius: 8px; border: 1px solid #4a4257; background: none; color: #f3f1f7; font: inherit; text-align: left; }\n.run span { color: #b0a8be; }\n.run[aria-pressed="true"] { border-color: #e8808c; }\n.swap { margin-top: 2px; color: #a9d8b8; }\n';

  // src/ui.js
  var STORAGE_KEY = "pokerogue-assistant";
  var REFRESH_MS = 700;
  var esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  var badge = (t) => t in TYPE_NAMES ? `<span class="t" style="background:${TYPE_COLORS[t]}">${TYPE_NAMES[t]}</span>` : "";
  var badges = (types) => types.map(badge).join(" ");
  var TIERS = ["커먼", "그레이트", "울트라", "로그", "마스터", "럭셔리"];
  var won = (v) => `₽${v.toLocaleString("en-US")}`;
  var moveLabel = (m) => `<b>${esc(m.name)}</b> ${badge(m.type)}${m.category === 2 ? " 변화" : m.power > 1 ? ` 위력 ${m.power}` : ""}`;
  function swapLine(swap) {
    if (!swap) return "";
    if (!swap.forget) return `<div class="swap">빈 기술 칸에 배웁니다</div>`;
    return `<div class="swap">${swap.status ? "배운다면 잊을 기술" : "잊을 기술"}: ${moveLabel(swap.forget)}</div>`;
  }
  function learnView(data) {
    const verdict = data.status ? "변화 기술은 점수로 비교하기 어렵습니다. 효과가 필요할 때만 배우세요." : data.learn ? `배우는 편이 좋습니다 (공격 범위와 위력 ${Math.round(data.gain * 100)}% 상승).` : "배우지 않는 편이 낫습니다. 지금 기술보다 나은 점이 적습니다.";
    return `<h3>${esc(data.name)}의 새 기술</h3>
    <p>${moveLabel(data.move)}</p><p>${verdict}</p>
    ${data.forget ? `<p>${data.learn ? "잊을 기술" : "그래도 배운다면 잊을 기술"}: ${moveLabel(data.forget)}</p>` : ""}
    <p class="muted">위력, 명중률, 자기 타입, 공격 능력치, 타입 다양성으로 비교합니다. 특성과 추가 효과는 직접 확인하세요.</p>`;
  }
  var times = (v) => `×${Number(v.toFixed(2))}`;
  function finalPrepView(scene, from = LAST_TERA_FROM - 1) {
    const prep = finalPrep(scene);
    if (!prep || prep.wave < from) return "";
    const { members, teraUsed, guarded, teraGuards } = prep;
    const tera = teraUsed === null ? `<p>테라스탈은 10웨이브마다 한 번입니다. <b>191~200웨이브에서도 한 번뿐</b>이라 195 라이벌에게 쓰면 200웨이브에서는 쓸 수 없습니다.</p>` : teraUsed ? `<p class="warn">이번 구간의 테라스탈을 이미 썼습니다. 200웨이브까지 다시 쓸 수 없습니다.</p>` : `<p class="warn"><b>테라스탈 1회 남음.</b> 200웨이브까지 회복되지 않습니다. ${prep.wave < 200 ? "최종 보스용으로 아끼세요." : "2페이즈의 다이맥스포에 맞춰 쓰세요."}</p>`;
    const advice = guarded ? "" : teraGuards.length && !teraUsed ? `<p>타입만으로 받아낼 멤버는 없습니다. ${esc(teraGuards.join("·"))}의 테라스탈이 유일한 대비책입니다.</p>` : `<p class="warn">다이맥스포를 반감·무효로 받을 방법이 없습니다. 강철·페어리 포켓몬을 넣거나${teraUsed ? "" : " 테라피스 페어리·강철을 고르고"} 스페셜가드를 챙기세요.</p>`;
    return `<h3>최종 보스 준비</h3>${tera}
    <p>2페이즈 주력기 <b>다이맥스포</b> ${badge(DRAGON)}를 받는 배율입니다.</p>
    ${members.map((m) => `<div class="line"><b>${esc(m.name)}</b> ${times(m.plain * m.boost)}${m.boost > 1 ? ` <span class="muted">Lv.${m.level}</span>` : ""}${teraUsed ? "" : `<span class="end">테라 ${badge(m.tera)} ${times(m.withTera * m.boost)}</span>`}</div>`).join("")}
    ${advice}
    <p class="muted">레벨이 200을 넘으면 더 아프게 맞습니다. 2페이즈 보스는 턴마다 도구를 하나씩 빼앗으므로 부활의씨앗은 끝까지 남는다는 보장이 없습니다.</p>`;
  }
  function shopView(scene) {
    const learning = adviseLearn(scene);
    if (learning) return learnView(learning);
    const data = adviseShop(scene);
    if (!data) return `${finalPrepView(scene)}<p class="muted">전투에서 이겨 보상을 고르는 화면이 되면 추천이 표시됩니다. 새 기술을 배울 때는 잊을 기술을 알려 줍니다.</p>`;
    const to = (t) => t ? ` → ${esc(t)}` : "";
    return `<h3>보상 추천</h3>
    ${data.rewards.map((r, i) => `<div class="row"><div class="line">${i === 0 && r.score >= 30 ? `<span class="pick">추천</span>` : ""}
      <b>${esc(r.name)}</b>${to(r.target)}<span class="end">${r.score}점</span></div>
      <div class="muted">왼쪽에서 ${r.index + 1}번째 · ${TIERS[r.tier] ?? ""} · ${esc(r.reason)}</div>${swapLine(r.swap)}</div>`).join("")}
    ${data.reroll ? `<p class="${data.reroll.reroll ? "warn" : "muted"}">${data.reroll.text}</p>` : ""}
    <h3>유료 상점</h3>
    ${data.plan.map((p) => `<div class="line"><b>${esc(p.name)}</b>${to(p.target)} <span class="muted">${esc(p.reason)}</span><span class="end">${won(p.cost)}</span></div>`).join("") || `<p>지금 꼭 살 것은 없습니다. 돈을 아끼세요.</p>`}
    ${data.plan.length ? `<p class="warn">보상을 고르면 상점이 닫힙니다. 유료 물건을 먼저 사세요.</p>` : ""}
    ${finalPrepView(scene)}
    <p class="muted">에이스는 레벨과 능력치가 가장 높은 ${esc(data.carry)} 기준입니다. 점수는 공략의 우선순위에 웨이브와 파티 상태를 더한 참고값입니다.</p>`;
  }
  var tipList = (tips) => tips.map(([kind, text]) => `<div class="row"><span class="src ${kind}">${kind === "game" ? "게임 확인" : "커뮤니티"}</span> ${esc(text)}</div>`).join("");
  function stagesView(stages, wave) {
    const now = wave ? currentStage(stages, wave) : null;
    return stages.map((s) => `<details data-key="${s.from}-${s.to}"${s === now || !now && s === stages[0] ? " open" : ""}>
    <summary>${s.from}~${s.to} ${esc(s.title)}${s === now ? ` <span class="pick">지금</span>` : ""}</summary>${tipList(s.tips)}</details>`).join("");
  }
  function classicView(scene, wave) {
    const next = wave ? CLASSIC_WAVES.filter((w) => w.wave >= wave) : CLASSIC_WAVES;
    return `${wave ? finalPrepView(scene, 165) : ""}${stagesView(CLASSIC, wave)}
    <h3>${wave ? "남은 고정 배틀" : "고정 배틀"}</h3>
    ${next.map((w) => `<div class="line"><span class="${w.hard ? "warn" : "muted"}">${w.wave}</span> ${esc(w.name)}
      <span class="end muted">${w.reward ? `보상 ${w.reward}` : ""}</span></div>`).join("")}`;
  }
  var buildCard = (b) => `<details data-key="build-${b.id}"><summary>${esc(b.title)}</summary>
    <p><b>${esc(b.pick)}</b></p>
    <h4>만드는 법</h4>${tipList(b.steps)}
    <h4>최종 기술 배치와 얻는 법</h4>
    ${b.sets.map((s) => `<div class="row"><b>${esc(s.name)}</b>${s.note ? ` <span class="muted">${esc(s.note)}</span>` : ""}
      ${s.moves.map(([name2, , how]) => `<div class="line">${esc(name2)}<span class="end muted">${esc(how)}</span></div>`).join("")}</div>`).join("")}
    <h4>전투에서</h4>${tipList(b.battle)}</details>`;
  function guideView(scene, members, state) {
    const mode = scene.gameMode;
    const playing = members.length > 0;
    const live = playing && (mode.isEndless ? "endless" : mode.isClassic ? "classic" : null);
    const shown = state.guide ?? live ?? "classic";
    const wave = live === shown ? scene.currentBattle?.waveIndex : null;
    const danger = wave && nextDanger(mode, wave);
    return `<div class="toggle"><button data-guide="classic" aria-pressed="${shown === "classic"}">클래식</button>
    <button data-guide="endless" aria-pressed="${shown === "endless"}">엔드리스</button></div>
    ${danger ? `<p><b>${wave}웨이브</b> · 다음 고비 <b>${danger.wave}</b> ${esc(danger.name)} (${danger.wave - wave}웨이브 뒤)</p>` : ""}
    ${shown === "classic" ? classicView(scene, wave) : `${stagesView(ENDLESS, wave)}
      <h3>최종 덱 역할</h3>
      ${ENDLESS_ROLES.map((r) => `<div class="row"><div class="line"><b>${r.role}</b> ${esc(r.pick)}</div><div class="muted">${esc(r.detail)}</div></div>`).join("")}
      <h3>보스 처리·도주 포켓몬 만들기</h3>
      ${ENDLESS_BUILDS.map(buildCard).join("")}
      ${wave ? endlessStatus(scene, members) : ""}`}
    <h3>출처</h3>
    <p class="muted">‘게임 확인’은 게임 소스 v1.12 기준, ‘커뮤니티’는 아래 공략의 의견입니다. 공략별 승률 통계는 공개된 것이 없습니다.</p>
    ${SOURCES.map(([label, url]) => `<div><a href="${url}" target="_blank" rel="noreferrer">${esc(label)}</a></div>`).join("")}`;
  }
  function fusionRow(f) {
    const [hp, atk, def, spa, spd, spe] = f.stats;
    return `<div class="row"><div class="line"><b>${esc(f.base.name)}</b> ← ${esc(f.material.name)} ${badges(f.types)}
    <span class="end">${f.score}점</span></div>
    <div class="muted">HP ${hp} · 공 ${atk} · 방 ${def} · 특공 ${spa} · 특방 ${spd} · 스피드 ${spe} · 합 ${f.total}</div>
    <div class="muted">특성 ${esc(f.ability)}${f.passiveActive ? ` · 패시브 ${esc(f.passive)}` : ""} · Lv.${f.level}</div>
    ${f.profile.quad.length ? `<div class="warn">4배 약점 ${badges(f.profile.quad)}</div>` : ""}</div>`;
  }
  function fusionView(scene, members, target) {
    const mode = scene.gameMode;
    const plan = splicerPlan(members, target);
    const ranked = rankFusions(members).slice(0, 8);
    const source = mode.isSplicedOnly ? "이 모드에서는 쐐기가 그레이트 등급 보상입니다." : mode.isEndless ? "이 모드에서는 쐐기가 마스터 등급 보상입니다." : "";
    return `<h3>유전자쐐기</h3>
    <div class="stepper"><span>목표 융합체</span><button data-step="-1" aria-label="줄이기">−</button>
      <output>${target}마리</output><button data-step="1" aria-label="늘리기">+</button></div>
    <p>현재 융합체 ${plan.fused}마리 · <b>더 필요한 쐐기 ${plan.splicers}개</b></p>
    ${plan.morePokemon ? `<p>재료로 미융합 포켓몬을 ${plan.morePokemon}마리 더 잡아야 합니다.</p>` : ""}
    ${plan.catches ? `<p class="warn">직접 융합은 ${MAX_SPLICED}마리가 한계입니다. 나머지 1마리는 이미 융합된 야생 포켓몬을 잡아야 합니다.</p>` : ""}
    <p class="${plan.canAppear ? "muted" : "warn"}">${plan.canAppear ? `파티에 미융합이 ${plan.free}마리 있어 보상에 쐐기가 나올 수 있습니다. ${source}` : "지금은 보상에 쐐기가 나오지 않습니다. 파티에 미융합 포켓몬이 2마리 이상 있어야 합니다."}</p>
    ${mode.isSplicedOnly ? `<p>이 모드는 스타터와 야생 포켓몬이 처음부터 융합되어 있습니다. 조합을 바꾸려면 파티 메뉴의 ‘융합 해제’로 미융합 2마리를 만든 뒤 쐐기를 쓰세요. 해제하면 재료 쪽 포켓몬은 사라집니다.</p>` : ""}
    <h3>융합 조합 순위</h3>
    <p class="muted">본체 ← 재료 순서입니다. 쐐기를 쓸 때 본체를 먼저 고르세요. 레벨·성격·패시브·첫 타입은 본체, 특성·둘째 타입은 재료를 따릅니다.</p>
    ${ranked.map(fusionRow).join("") || `<p class="muted">융합할 수 있는 포켓몬이 2마리 이상 필요합니다.</p>`}
    <p class="muted">점수는 종족값(낮은 쪽 공격 제외)과 방어 상성만으로 매긴 참고값입니다. 특성과 기술 궁합은 직접 확인하세요.</p>`;
  }
  function deckView(scene, members, target) {
    if (!members.length) return `<p class="muted">런을 시작하면 파티를 분석합니다.</p>`;
    const plan = splicerPlan(members, target);
    const count = Math.min(plan.splicers, Math.floor(plan.free / 2));
    const best = bestPairing(members, count, scene.gameMode.isSplicedOnly);
    const kept = members.filter((m) => m.fused);
    const teamTypes = [...best.fusions.map((f) => f.types), ...best.solos.map((m) => m.types), ...kept.map((m) => m.types)];
    const attacks2 = members.flatMap((m) => m.moves).filter((m) => m.category !== 2 && !m.hasAttr("FixedDamageAttr"));
    const { shared, uncovered } = analyzeTeam(teamTypes, attacks2.map((m) => m.type));
    const solo = (m) => `<div class="row line"><b>${esc(m.name)}</b> ${badges(m.types)}
    <span class="end muted">${m.fused ? "융합 완료" : "미융합"}</span></div>`;
    return `<h3>지금 파티로 만들 수 있는 최종 덱</h3>
    <p class="muted">쐐기 ${count}개를 쓰면 ${teamTypes.length}마리가 되고 ${PARTY_MAX - teamTypes.length}칸이 빕니다. 목표 수는 융합 탭에서 바꿉니다.</p>
    ${best.fusions.map(fusionRow).join("")}${kept.map(solo).join("")}${best.solos.map(solo).join("")}
    <h3>겹치는 약점</h3>
    ${shared.map((s) => `<div class="line">${badge(s.type)} 약점 ${s.weak}마리 · 반감/무효 ${s.safe}마리</div>`).join("") || `<p>2마리 이상 겹치는 약점이 없습니다.</p>`}
    ${[...best.solos, ...kept].map((m) => [m, defenseProfile(m.types).quad]).filter(([, q]) => q.length).map(([m, q]) => `<div class="warn">${esc(m.name)} 4배 약점 ${badges(q)}</div>`).join("")}
    <h3>약점을 찌를 기술이 없는 타입</h3>
    <p>${badges(uncovered) || "없음"}</p>
    <p class="muted">현재 파티가 가진 기술의 기본 타입 기준입니다. 융합하면 두 포켓몬의 기술 중 4개만 남깁니다.</p>`;
  }
  function endlessStatus(scene, members) {
    const wave = scene.currentBattle?.waveIndex ?? 1;
    const next = milestones(wave);
    const tokens = readTokens(scene);
    const mult = tokenMultipliers(tokens);
    const roles = members.flatMap((m) => m.moves.map((move) => ({ m, move, role: endlessRole(move) }))).filter((x) => x.role);
    return `<h3>다음 일정</h3>
    <div class="line">적 토큰 추가 <span class="end">${next.token.wave}웨이브 · ${next.token.draws}종 × ${next.token.stacks}개</span></div>
    <div class="line">무한다이노 보스 <span class="end">${next.minorBoss}웨이브</span></div>
    <div class="line">무한다이맥스 보스 <span class="end">${next.majorBoss}웨이브</span></div>
    <div class="line">엔드리스 종료 <span class="end">${FINAL_WAVE}웨이브</span></div>
    <h3>적 토큰</h3>
    <p>적이 주는 피해 ×${mult.enemyDamage.toFixed(2)} · <b>내 공격 피해 ×${mult.myDamage.toFixed(2)}</b></p>
    ${tokens.map((t) => `<div class="line">${esc(t.name)}<span class="end">${t.stacks}개</span></div>`).join("") || `<p class="muted">아직 없습니다.</p>`}
    <h3>피해 감소 토큰을 무시하는 기술</h3>
    ${roles.map((x) => `<div class="line"><b>${esc(x.move.name)}</b> ${esc(x.m.name)}<span class="end">${x.role}</span></div>`).join("") || `<p class="warn">파티에 없습니다. 웨이브가 오를수록 일반 공격은 약해지므로 HP 절반(분노의앞니 계열)이나 반사(메탈버스트 계열) 기술을 준비하세요.</p>`}`;
  }
  var RESULTS = { win: "클리어", loss: "패배" };
  var KINDS = { good: "잘한 점", bad: "아쉬운 점", tip: "다음에 해볼 것" };
  var day = (t) => new Date(t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  function waveRow([wave, e]) {
    const picked = e.shop?.picked;
    return `<div class="row"><div class="line"><b>${wave}</b> ${esc(e.trainer ?? (e.event ? "이벤트" : e.foes.join(", ") || "-"))}
      <span class="end muted">${e.turns ? `${e.turns}턴` : ""}</span></div>
    ${e.faints.map((f) => `<div class="warn">${esc(f.name)} 쓰러짐${f.foe ? ` · ${esc(f.foe)}${f.move ? `의 ${esc(f.move)}` : ""}` : f.ally ? ` · 아군 ${esc(f.ally)}의 공격` : f.event ? " · 이벤트" : ""}</div>`).join("")}
    ${e.paid ? `<div class="muted">이벤트에서 ${won(e.paid)} 사용</div>` : ""}
    ${e.shop?.options.length && !picked ? `<div class="muted">보상을 고르지 않음</div>` : ""}
    ${picked ? `<div class="muted">보상 ${esc(picked.name)}${e.shop.rerolls ? ` · 리롤 ${e.shop.rerolls}번` : ""}</div>` : ""}
    ${e.shop?.fusion ? `<div class="muted">융합 ${esc(e.shop.fusion.base)} ← ${esc(e.shop.fusion.material)} ${badges(e.shop.fusion.after)}</div>` : ""}
    ${e.shop?.bought.length ? `<div class="muted">구매 ${e.shop.bought.map((b) => `${esc(b.name)} ${won(b.cost)}`).join(", ")}</div>` : ""}</div>`;
  }
  function historyView(recorder, state) {
    if (!recorder) return `<p class="muted">기록을 불러오는 중입니다.</p>`;
    const runs = [...recorder.runs].sort((a, b) => b.updated - a.updated);
    if (!runs.length) return `<p class="muted">아직 기록이 없습니다. 어시스턴트를 켠 채로 플레이하면 자동으로 기록됩니다.</p>`;
    const run = runs.find((r) => r.id === state.run) ?? recorder.current ?? runs[0];
    const status = (r) => r.result ? RESULTS[r.result] : r === recorder.current ? "진행 중" : "중단";
    const notes = review(run, runs);
    const shop = shopStats(run);
    const waves = Object.entries(run.waves).sort((a, b) => b[0] - a[0]);
    const loss = run.result === "loss" && run.losses.at(-1);
    return `<h3>${esc(run.modeName)} ${run.wave}웨이브 · ${status(run)}</h3>
    <p class="muted">${day(run.started)} 시작${run.from > 1 ? ` · ${run.from}웨이브부터 기록` : ""}${run.retries ? ` · 재도전 ${run.retries}번` : ""}</p>
    ${loss ? `<p>마지막 상대: <b>${esc(loss.trainer ?? (loss.foes.join(", ") || "-"))}</b></p>` : ""}
    <div class="line">쓰러진 횟수 <span class="end">${allFaints(run).length}번</span></div>
    <div class="line">가장 높은 점수의 보상 선택 <span class="end">${shop.followed}/${shop.total}번</span></div>
    ${Object.entries(KINDS).map(([kind, title]) => {
      const list = notes.filter((n) => n[0] === kind);
      return list.length ? `<h3>${title}</h3>${list.map((n) => `<div class="row">${esc(n[1])}</div>`).join("")}` : "";
    }).join("") || `<p class="muted">피드백할 만큼 기록이 쌓이지 않았습니다.</p>`}
    <h3>마지막 파티</h3>
    ${run.party.map((p) => `<div class="line"><b>${esc(p.name)}</b> ${badges(p.types)}${p.carry ? ` <span class="pick">에이스</span>` : ""}<span class="end">Lv.${p.level}</span></div>`).join("")}
    <details data-key="waves"><summary>웨이브별 기록 (${waves.length})</summary>${waves.map(waveRow).join("")}</details>
    <div class="toggle"><button data-act="copy" data-id="${run.id}">${state.note ?? "기록 복사"}</button>
      <button data-act="delete" data-id="${run.id}">${state.confirm === run.id ? "한 번 더 누르면 삭제" : "이 기록 삭제"}</button></div>
    <h3>모든 런 (${runs.length})</h3>
    ${runs.map((r) => `<button class="run" data-run="${r.id}" aria-pressed="${r === run}">${esc(r.modeName)} ${r.wave}웨이브 · ${status(r)}<span>${day(r.updated)}</span></button>`).join("")}
    <p class="muted">어시스턴트가 켜져 있는 동안만 기록하며, 이 기기의 브라우저에만 저장합니다(최근 30런). 피드백의 보상 점수는 상점 탭과 같은 참고값입니다.</p>`;
  }
  var TABS = { shop: "상점", guide: "공략", fusion: "융합", deck: "최종 덱", history: "기록" };
  function loadState() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
    } catch {
      return {};
    }
  }
  function planLayout(w, h, touchControls) {
    if (w >= 900 && h >= 480 && w > h) {
      const size = Math.round(Math.min(400, Math.max(300, w * 0.26)));
      return { dock: "right", size, left: w - size + 4, top: 4, width: size - 8 };
    }
    if (!touchControls) {
      const size = Math.round(h * 0.45);
      return { dock: "bottom", size, left: 4, top: h - size + 4, width: w - 8 };
    }
    const width = h > w ? w - 8 : Math.min(330, w * 0.45);
    return { dock: null, size: 0, left: w - 4 - width, top: 4, width, belowCanvas: h > w };
  }
  function mountOverlay(getScene, getRecorder) {
    const state = { tab: "shop", open: false, target: MAX_SPLICED, x: 8, y: 8, ...loadState() };
    if (!(state.tab in TABS)) state.tab = "shop";
    const save = () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, guide: void 0, run: void 0, confirm: void 0, note: void 0 }));
      } catch {
      }
    };
    const host = document.createElement("div");
    host.id = "pokerogue-assistant";
    host.style.cssText = "position:fixed;inset:0;z-index:2147483000;pointer-events:none;touch-action:auto";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${style_default}</style>
    <button class="fab" aria-label="어시스턴트 열기" title="어시스턴트 (H)">도움</button>
    <section class="panel" hidden><nav role="tablist">${Object.entries(TABS).map(([id, label]) => `<button role="tab" data-tab="${id}">${label}</button>`).join("")}
      <button class="close" aria-label="닫기" title="닫기 (H)">×</button></nav><main></main><footer></footer></section>`;
    document.body.append(host);
    for (const type of [
      "touchstart",
      "touchmove",
      "touchend",
      "touchcancel",
      "pointerdown",
      "pointerup",
      "pointermove",
      "mousedown",
      "mouseup",
      "mousemove",
      "click",
      "wheel"
    ]) {
      host.addEventListener(type, (e) => e.stopPropagation());
    }
    const fab = root.querySelector(".fab");
    const panel = root.querySelector(".panel");
    const main = root.querySelector("main");
    const status = root.querySelector("footer");
    let lastHtml = "";
    let docked = "";
    function dock(side, size) {
      const next = side ? `${side}:${size}` : "";
      if (next === docked) return;
      docked = next;
      const { style } = document.body;
      for (const name2 of ["padding-right", "padding-bottom"]) style.removeProperty(name2);
      if (side) style.setProperty(`padding-${side}`, `${size}px`, "important");
      window.dispatchEvent(new Event("resize"));
    }
    function layout() {
      const { innerWidth: w, innerHeight: h } = window;
      fab.style.left = `${Math.max(0, Math.min(state.x, w - 44))}px`;
      fab.style.top = `${Math.max(0, Math.min(state.y, h - 44))}px`;
      const buttons = [...document.querySelectorAll("#touchControls [data-key]")].map((b) => b.getBoundingClientRect()).filter((r) => r.width);
      const place = planLayout(w, h, buttons.length > 0);
      dock(state.open ? place.dock : null, place.size);
      panel.classList.toggle("wide", place.dock !== null);
      let { left, top: top2, width } = place;
      if (place.belowCanvas) {
        const canvas = document.querySelector("#app canvas")?.getBoundingClientRect();
        if (canvas && canvas.bottom < h * 0.6) top2 = canvas.bottom + 4;
      }
      let bottom = h - 4;
      for (const r of buttons) {
        if (r.right > left && r.left < left + width && r.top > top2 + 100) bottom = Math.min(bottom, r.top - 6);
      }
      Object.assign(panel.style, { left: `${left}px`, width: `${width}px`, top: `${top2}px`, maxHeight: `${bottom - top2}px` });
    }
    function view() {
      if (state.tab === "history") return historyView(getRecorder(), state);
      const scene = getScene();
      if (!scene) return `<p class="muted">게임을 불러오는 중입니다. 계속 이 문구가 보이면 페이지를 새로고침하세요.</p>`;
      if (state.tab === "shop") return shopView(scene);
      const members = scene.getPlayerParty().map(readMember);
      if (state.tab === "fusion") return fusionView(scene, members, state.target);
      if (state.tab === "deck") return deckView(scene, members, state.target);
      return guideView(scene, members, state);
    }
    let lastError = "";
    const noteError = (e) => {
      lastError = String(e.reason ?? e.message ?? "").slice(0, 120);
    };
    window.addEventListener("error", noteError);
    window.addEventListener("unhandledrejection", noteError);
    function statusLine() {
      const scene = getScene();
      const phase = scene?.phaseManager.getCurrentPhase()?.phaseName ?? "-";
      return `${scene?.currentBattle?.waveIndex ?? "-"}웨이브 · ${phase}${lastError ? ` · 오류: ${lastError}` : ""}`;
    }
    function render() {
      if (!state.open) return;
      let html;
      try {
        html = view();
      } catch (error) {
        console.error("[어시스턴트]", error);
        html = `<p class="warn">정보를 읽지 못했습니다. 게임이 업데이트되어 어시스턴트 수정이 필요할 수 있습니다.</p><p class="muted">${esc(error)}</p>`;
      }
      if (html !== lastHtml) {
        const opened = new Map([...main.querySelectorAll("details")].map((d) => [d.dataset.key, d.open]));
        main.innerHTML = lastHtml = html;
        for (const d of main.querySelectorAll("details")) d.open = opened.get(d.dataset.key) ?? d.open;
      }
      status.textContent = statusLine();
    }
    function sync() {
      panel.hidden = !state.open;
      fab.hidden = state.open;
      for (const b of root.querySelectorAll("[data-tab]")) {
        b.setAttribute("aria-selected", String(b.dataset.tab === state.tab));
      }
      layout();
      render();
      save();
    }
    root.querySelector("nav").addEventListener("click", (e) => {
      const button = e.target.closest("button");
      if (!button) return;
      if (button.dataset.tab) {
        state.tab = button.dataset.tab;
        main.scrollTop = 0;
      } else {
        state.open = false;
      }
      sync();
    });
    main.addEventListener("click", (e) => {
      const guide = e.target.closest("[data-guide]")?.dataset.guide;
      if (guide) {
        state.guide = guide;
        sync();
      }
      const selected = e.target.closest("[data-run]")?.dataset.run;
      if (selected) {
        Object.assign(state, { run: selected, confirm: null });
        main.scrollTop = 0;
        sync();
      }
      const action = e.target.closest("[data-act]")?.dataset;
      if (action) runAction(action);
      const step = Number(e.target.closest("[data-step]")?.dataset.step);
      if (step) {
        state.target = Math.max(1, Math.min(PARTY_MAX, state.target + step));
        sync();
      }
    });
    function runAction({ act, id }) {
      const recorder = getRecorder();
      if (act === "delete") {
        if (state.confirm === id) {
          recorder.remove(id);
          Object.assign(state, { run: null, confirm: null });
        } else {
          state.confirm = id;
        }
        sync();
        return;
      }
      const { key, ...run } = recorder.runs.find((r) => r.id === id);
      const show = (note) => {
        state.note = note;
        render();
        setTimeout(() => {
          state.note = null;
          render();
        }, 2e3);
      };
      Promise.resolve(navigator.clipboard?.writeText(JSON.stringify(run)) ?? Promise.reject()).then(() => show("복사했습니다"), () => show("복사하지 못했습니다"));
    }
    let drag = null;
    fab.addEventListener("pointerdown", (e) => {
      drag = { dx: e.clientX - fab.offsetLeft, dy: e.clientY - fab.offsetTop, x: e.clientX, y: e.clientY, moved: false };
      fab.setPointerCapture(e.pointerId);
    });
    fab.addEventListener("pointermove", (e) => {
      if (!drag) return;
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) drag.moved = true;
      if (drag.moved) {
        state.x = e.clientX - drag.dx;
        state.y = e.clientY - drag.dy;
        layout();
      }
    });
    fab.addEventListener("pointerup", () => {
      if (drag?.moved) save();
    });
    fab.addEventListener("pointercancel", () => {
      drag = null;
    });
    fab.addEventListener("click", () => {
      const moved = drag?.moved;
      drag = null;
      if (moved) return;
      state.open = true;
      sync();
    });
    root.addEventListener("click", () => root.activeElement?.blur());
    window.addEventListener("keydown", (e) => {
      if (e.code !== "KeyH" || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target.closest?.("input, textarea")) return;
      state.open = !state.open;
      sync();
    });
    window.addEventListener("resize", layout);
    setInterval(() => {
      if (state.open && !document.hidden) {
        layout();
        render();
      }
    }, REFRESH_MS);
    sync();
  }

  // src/main.js
  if (!document.getElementById("pokerogue-assistant")) {
    let game = null;
    const onGame = (g) => {
      game = g;
    };
    const getScene = () => getBattleScene(game);
    let recorder = null;
    const start = () => {
      mountOverlay(getScene, () => recorder);
      startRecording();
    };
    async function startRecording() {
      let store = null;
      let runs = [];
      try {
        store = await openStore();
        runs = await store.all();
      } catch (error) {
        console.warn("[어시스턴트] 기록 저장소를 열 수 없음", error);
      }
      recorder = createRecorder(getScene, store, runs);
      let failed = false;
      setInterval(() => {
        try {
          recorder.tick();
        } catch (error) {
          if (!failed) console.error("[어시스턴트] 기록 오류", error);
          failed = true;
        }
      }, 250);
      setInterval(recorder.flush, 3e3);
      document.addEventListener("visibilitychange", () => document.hidden && recorder.flush());
      window.addEventListener("pagehide", recorder.flush);
    }
    if (document.readyState === "loading") {
      captureGame(onGame);
      document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
      captureRunningGame(onGame);
      start();
    }
  }
})();
