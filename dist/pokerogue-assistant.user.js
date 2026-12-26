// ==UserScript==
// @name         포켓로그 어시스턴트
// @namespace    https://github.com/lywjkl2-rgb/porgast02131
// @version      0.1.0
// @description  예상 데미지, 융합 조합, 유전자쐐기, 엔드리스 정보를 보여주는 읽기 전용 오버레이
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

  // src/battle.js
  var CATEGORY_STATUS = 2;
  var MULTI_HIT = { TWO: 0, TWO_TO_FIVE: 1, THREE: 2, TEN: 3, BEAT_UP: 4 };
  var RANDOM_POWER_ATTRS = ["PresentPowerAttr", "MagnitudePowerAttr", "DoublePowerChanceAttr"];
  var PHASE_MUTATORS = ["pushPhase", "unshiftPhase", "pushNew", "unshiftNew", "queueMessage", "queueAbilityDisplay"];
  function withoutSideEffects(scene, user, fn) {
    const { phaseManager: pm, currentBattle: battle } = scene;
    const seedState = battle.battleSeedState;
    const { hitCount, hitsLeft } = user.turnData;
    for (const name of PHASE_MUTATORS) {
      if (typeof pm[name] === "function") {
        Object.defineProperty(pm, name, { value: () => {
        }, configurable: true, writable: true });
      }
    }
    let result;
    try {
      scene.executeWithSeedOffset(() => {
        try {
          result = fn();
        } catch (error) {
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
  function applyShield(damage, hp, segmentHp, segmentIndex, minIndex = 0) {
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
      index: Math.max(segmentIndex - bypassed - 1, 0)
    };
  }
  function applyHits(target, hits) {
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
  function turnsToKo(target, hits, limit = 99) {
    let state = target;
    for (let n = 1; n <= limit; n++) {
      state = applyHits(state, hits);
      if (state.hp <= 0) return n;
    }
    return null;
  }
  var roll = (hits, percent2) => hits.map((d) => Math.max(Math.floor(d * percent2 / 100), 1));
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
    const lens = user.getHeldItems().find((item) => item.type?.id === "MULTI_LENS");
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
      minIndex: finalBossFirstForm ? 1 : 0
    };
  }
  function predictMove(scene, user, target, move) {
    if (move.category === CATEGORY_STATUS) {
      return { kind: "status" };
    }
    if (RANDOM_POWER_ATTRS.some((a) => move.hasAttr(a))) {
      return { kind: "random" };
    }
    return withoutSideEffects(scene, user, () => {
      const ignoreAbility = !target.waveData.abilityRevealed;
      const effectiveness2 = target.getMoveEffectiveness(user, move, ignoreAbility, true, void 0, true);
      if (effectiveness2 === 0) {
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
      const options = { ignoreAbility, effectiveness: effectiveness2 };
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
      const sum = (hits) => hits.reduce((a, b) => a + b, 0);
      const kos = (hits) => applyHits(state, hits).hp <= 0;
      let koChance = 0;
      if (kos(low)) {
        koChance = 1;
      } else if (fixed) {
        koChance = kos(high) ? null : 0;
      } else if (kos(high)) {
        koChance = maxCount === 1 ? Array.from({ length: 16 }, (_, i) => kos(roll(high, 85 + i))).filter(Boolean).length / 16 : null;
      }
      const capped = applyHits(state, high);
      return {
        kind: "damage",
        effectiveness: effectiveness2,
        fixed,
        low: sum(low),
        high: sum(high),
        crit: crit && sum(crit),
        hits: [minCount, maxCount],
        koChance,
        /** 실드에 막혀 실제로 깎이는 최대치 */
        shielded: state.segments > 0 && state.hp - capped.hp < Math.min(sum(high), state.hp) ? state.hp - capped.hp : null,
        // 현재 HP에 비례하는 기술은 매번 데미지가 달라져 반복 횟수를 낼 수 없다.
        turns: move.hasAttr("TargetHalfHpDamageAttr") || move.hasAttr("MatchHpAttr") ? null : [turnsToKo(state, high), turnsToKo(state, low)]
      };
    });
  }
  function predictBattle(scene) {
    if (scene.phaseManager.getCurrentPhase()?.phaseName !== "CommandPhase" || !scene.currentBattle) {
      return null;
    }
    const targets = scene.getEnemyField().filter((p) => p?.isActive(true));
    const users = scene.getPlayerField().filter((p) => p?.isActive(true));
    return {
      targets: targets.map((t) => ({
        name: t.getNameToRender(),
        level: t.level,
        hp: t.hp,
        maxHp: t.getMaxHp(),
        shields: t.isBoss() ? t.bossSegmentIndex : 0,
        types: t.getTypes({ returnOriginalTypesIfStellar: true, useIllusion: true }),
        ability: t.waveData.abilityRevealed ? t.getAbility().name : null
      })),
      users: users.map((u) => ({
        name: u.getNameToRender(),
        moves: u.getMoveset().map((pm) => {
          const move = pm.getMove();
          return {
            name: pm.getName(),
            type: u.getMoveType(move),
            accuracy: move.accuracy,
            ppLeft: pm.getMovePp() - pm.ppUsed,
            results: targets.map((t) => predictMove(scene, u, t, move))
          };
        })
      }))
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

  // src/style.css
  var style_default = ':host { all: initial; }\n* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }\n.fab, .panel {\n  position: fixed; pointer-events: auto; color: #f3f1f7;\n  font: 13px/1.4 system-ui, "Noto Sans KR", sans-serif;\n}\n.fab {\n  width: 44px; height: 44px; border-radius: 50%; border: 2px solid #f3f1f7; background: #7a2f3a;\n  font-weight: 700; font-size: 15px; padding: 0; touch-action: none; opacity: .85; user-select: none;\n}\n.panel {\n  background: rgba(28, 24, 36, .93); border: 1px solid #6c627c; border-radius: 10px;\n  display: flex; flex-direction: column; overflow: hidden;\n}\n.panel[hidden] { display: none; }\nnav { display: flex; flex: none; border-bottom: 1px solid #4a4257; }\nnav button {\n  flex: 1; min-height: 40px; background: none; border: 0; border-bottom: 2px solid transparent;\n  color: #b9b1c6; font: inherit; padding: 0 4px;\n}\nnav button[aria-selected="true"] { color: #fff; border-bottom-color: #e8808c; font-weight: 700; }\nnav .close { flex: 0 0 44px; font-size: 18px; }\nmain { overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding: 8px 10px 12px; }\nmain * { touch-action: pan-y; }\nh3 { margin: 12px 0 4px; font-size: 13px; color: #d9d2e4; }\nh3:first-child { margin-top: 0; }\np { margin: 4px 0; }\n.muted { color: #b0a8be; font-size: 12px; }\n.warn { color: #ffc46b; }\n.row { padding: 6px 0; border-top: 1px solid #3a3346; }\nmain > .row:first-child { border-top: 0; padding-top: 0; }\n.line { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }\n.line > .end { margin-left: auto; text-align: right; font-variant-numeric: tabular-nums; }\n.ko { color: #7fe3a0; font-weight: 700; }\n.maybe { color: #ffd479; font-weight: 700; }\n.t { display: inline-block; border-radius: 4px; padding: 0 5px; font-size: 11px; color: #fff; line-height: 17px; }\n.stepper { display: flex; align-items: center; gap: 10px; margin: 4px 0; }\n.stepper button {\n  width: 40px; height: 36px; border-radius: 8px; border: 1px solid #6c627c; background: #3a3346; color: #fff; font-size: 18px;\n}\n.stepper output { min-width: 48px; text-align: center; font-weight: 700; }\n';

  // src/ui.js
  var STORAGE_KEY = "pokerogue-assistant";
  var REFRESH_MS = 700;
  var esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  var badge = (t) => t in TYPE_NAMES ? `<span class="t" style="background:${TYPE_COLORS[t]}">${TYPE_NAMES[t]}</span>` : "";
  var badges = (types) => types.map(badge).join(" ");
  var range = (a, b) => a === b ? `${a}` : `${a}~${b}`;
  var percent = (v, max) => {
    const p = v / max * 100;
    return p >= 1e3 ? "999+" : p < 10 ? p.toFixed(1) : String(Math.round(p));
  };
  function koLabel(r) {
    if (r.koChance === 1) return `<span class="ko">확정 1타</span>`;
    if (r.koChance === null) return `<span class="maybe">1타 가능</span>`;
    if (r.koChance > 0) return `<span class="maybe">1타 ${Math.round(r.koChance * 100)}%</span>`;
    if (!r.turns) return "";
    const [fast, slow] = r.turns;
    if (fast === null) return "99타 초과";
    return `${slow === null ? `${fast}타 이상` : range(fast, slow) + "타"}`;
  }
  function resultLine(r, target) {
    switch (r.kind) {
      case "status":
        return `<span class="muted">변화 기술</span>`;
      case "random":
        return `<span class="muted">위력이 무작위라 예측 불가</span>`;
      case "immune":
        return `<span class="muted">효과 없음</span>`;
      case "counter":
        return `받은 피해의 ${r.multiplier}배`;
      case "ohko":
        return r.fails ? `<span class="warn">상대 레벨이 높아 실패</span>` : `<span class="maybe">일격기</span>`;
      case "error":
        return `<span class="warn">계산 실패</span>`;
    }
    const notes = [];
    if (r.effectiveness !== 1 && !r.fixed) notes.push(`상성 ×${r.effectiveness}`);
    if (r.hits[1] > 1) notes.push(`${range(...r.hits)}회 합계`);
    if (r.crit) notes.push(`급소 최대 ${r.crit}`);
    if (r.shielded !== null) notes.push(`<span class="warn">실드로 최대 ${r.shielded}만 깎임</span>`);
    return `<b>${range(r.low, r.high)}</b> (${range(percent(r.low, target.maxHp), percent(r.high, target.maxHp))}%) ${koLabel(r)}
    ${notes.length ? `<div class="muted">${notes.join(" · ")}</div>` : ""}`;
  }
  function battleView(data) {
    if (!data) return `<p class="muted">전투에서 행동을 고를 차례가 되면 예상 데미지가 표시됩니다.</p>`;
    const targets = data.targets.map((t) => {
      const p = defenseProfile(t.types);
      return `<div class="row"><div class="line"><b>${esc(t.name)}</b> Lv.${t.level} ${badges(t.types)}
      <span class="end">HP ${percent(t.hp, t.maxHp)}%${t.shields ? ` · 실드 ${t.shields}` : ""}</span></div>
      <div class="line"><span class="muted">약점</span> ${badges([...p.quad, ...p.weak]) || "없음"}</div>
      <div class="muted">${t.ability ? `특성 ${esc(t.ability)}` : "특성 미확인 (예측에 반영 안 됨)"}</div></div>`;
    });
    const users = data.users.map((u) => `<h3>${esc(u.name)}의 기술</h3>${u.moves.map((m) => `
    <div class="row"><div class="line">${badge(m.type)} <b>${esc(m.name)}</b>
      <span class="end muted">${m.accuracy > 0 ? `명중 ${m.accuracy} · ` : ""}PP ${m.ppLeft}</span></div>
      ${m.results.map((r, i) => `<div>${data.targets.length > 1 ? `<span class="muted">→ ${esc(data.targets[i].name)}</span> ` : ""}${resultLine(r, data.targets[i])}</div>`).join("")}
    </div>`).join("")}`);
    return targets.join("") + users.join("") + `<p class="muted">비율은 최대 HP 기준입니다. 빗나감과 급소는 N타 계산에 넣지 않았습니다.</p>`;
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
    const attacks = members.flatMap((m) => m.moves).filter((m) => m.category !== 2 && !m.hasAttr("FixedDamageAttr"));
    const { shared, uncovered } = analyzeTeam(teamTypes, attacks.map((m) => m.type));
    const solo = (m) => `<div class="row line"><b>${esc(m.name)}</b> ${badges(m.types)}
    <span class="end muted">${m.fused ? "융합 완료" : "미융합"}</span></div>`;
    return `<h3>지금 파티로 만들 수 있는 최종 덱</h3>
    <p class="muted">쐐기 ${count}개를 쓰면 ${teamTypes.length}마리가 되고 ${PARTY_MAX - teamTypes.length}칸이 빕니다. 목표 수는 융합 탭에서 바꿉니다.</p>
    ${best.fusions.map(fusionRow).join("")}${kept.map(solo).join("")}${best.solos.map(solo).join("")}
    <h3>겹치는 약점</h3>
    ${shared.map((s) => `<div class="line">${badge(s.type)} 약점 ${s.weak}마리 · 반감/무효 ${s.safe}마리</div>`).join("") || `<p>2마리 이상 겹치는 약점이 없습니다.</p>`}
    <h3>약점을 찌를 기술이 없는 타입</h3>
    <p>${badges(uncovered) || "없음"}</p>
    <p class="muted">현재 파티가 가진 기술의 기본 타입 기준입니다. 융합하면 두 포켓몬의 기술 중 4개만 남깁니다.</p>`;
  }
  function endlessView(scene, members) {
    if (!scene.gameMode.isEndless) return `<p class="muted">엔드리스 모드에서만 표시됩니다.</p>`;
    const wave = scene.currentBattle?.waveIndex ?? 1;
    const next = milestones(wave);
    const tokens = readTokens(scene);
    const mult = tokenMultipliers(tokens);
    const roles = members.flatMap((m) => m.moves.map((move) => ({ m, move, role: endlessRole(move) }))).filter((x) => x.role);
    return `<h3>${wave}웨이브</h3>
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
  var TABS = { battle: "전투", fusion: "융합", deck: "최종 덱", endless: "엔드리스" };
  function loadState() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
    } catch {
      return {};
    }
  }
  function mountOverlay(getScene) {
    const state = { tab: "battle", open: false, target: MAX_SPLICED, x: 8, y: 8, ...loadState() };
    if (!(state.tab in TABS)) state.tab = "battle";
    const save = () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
      }
    };
    const host = document.createElement("div");
    host.id = "pokerogue-assistant";
    host.style.cssText = "position:fixed;inset:0;z-index:2147483000;pointer-events:none;touch-action:auto";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${style_default}</style>
    <button class="fab" aria-label="어시스턴트 열기">도움</button>
    <section class="panel" hidden><nav role="tablist">${Object.entries(TABS).map(([id, label]) => `<button role="tab" data-tab="${id}">${label}</button>`).join("")}
      <button class="close" aria-label="닫기">×</button></nav><main></main></section>`;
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
    let lastHtml = "";
    let lastBattle = null;
    function layout() {
      const { innerWidth: w, innerHeight: h } = window;
      fab.style.left = `${Math.max(0, Math.min(state.x, w - 44))}px`;
      fab.style.top = `${Math.max(0, Math.min(state.y, h - 44))}px`;
      const canvas = document.querySelector("#app canvas")?.getBoundingClientRect();
      const portrait = h > w;
      const top = portrait && canvas && canvas.bottom < h * 0.6 ? canvas.bottom + 4 : 4;
      const width = portrait ? w - 8 : Math.min(330, w * 0.45);
      const left = w - 4 - width;
      let bottom = h - 4;
      for (const button of document.querySelectorAll("#touchControls [data-key]")) {
        const r = button.getBoundingClientRect();
        if (r.width && r.right > left && r.top > top + 100) bottom = Math.min(bottom, r.top - 6);
      }
      Object.assign(panel.style, { left: `${left}px`, width: `${width}px`, top: `${top}px`, maxHeight: `${bottom - top}px` });
    }
    function view() {
      const scene = getScene();
      if (!scene) return `<p class="muted">게임을 불러오는 중입니다. 계속 이 문구가 보이면 페이지를 새로고침하세요.</p>`;
      if (state.tab === "battle") {
        const data = predictBattle(scene);
        if (data) lastBattle = data;
        else if (!scene.currentBattle) lastBattle = null;
        return battleView(lastBattle);
      }
      const members = scene.getPlayerParty().map(readMember);
      if (state.tab === "fusion") return fusionView(scene, members, state.target);
      if (state.tab === "deck") return deckView(scene, members, state.target);
      return endlessView(scene, members);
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
        main.innerHTML = lastHtml = html;
      }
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
      const step = Number(e.target.closest("[data-step]")?.dataset.step);
      if (step) {
        state.target = Math.max(1, Math.min(PARTY_MAX, state.target + step));
        sync();
      }
    });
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
    const start = () => mountOverlay(() => getBattleScene(game));
    if (document.readyState === "loading") {
      captureGame(onGame);
      document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
      captureRunningGame(onGame);
      start();
    }
  }
})();
