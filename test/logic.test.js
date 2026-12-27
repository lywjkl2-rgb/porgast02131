import assert from "node:assert/strict";
import test from "node:test";
import { CLASSIC, CLASSIC_WAVES, currentStage, ENDLESS, nextDanger } from "../src/guide.js";
import { createRecorder, matchRun, prune } from "../src/history.js";
import { review, shopStats } from "../src/review.js";
import { combine, planPurchases, rate, rerollAdvice } from "../src/shop.js";
import { milestones, tokensAt } from "../src/endless.js";
import { analyzeTeam, bestPairing, fuseTypes, rankFusions, splicerPlan } from "../src/fusion.js";

const mon = (id, stats, baseTypes, fused = false) => ({
  id, name: `m${id}`, baseStats: stats, baseTypes, types: baseTypes.filter(t => t != null), fused, level: 5, ability: "a", passive: "p",
});
const flat = n => Array(6).fill(n);

test("융합 타입", () => {
  assert.deepEqual(fuseTypes([15, 4], [6, 8]), [15, 8]);
  assert.deepEqual(fuseTypes([0, null], [9, 2]), [0, 2]);
  assert.deepEqual(fuseTypes([12, null], [12, null]), [12]);
  assert.deepEqual(fuseTypes([2, 0], [0, 2]), [2, 0]);
});

test("쐐기 계획", () => {
  const free = n => Array.from({ length: n }, (_, i) => mon(i, flat(50), [0, null]));
  const fused = n => Array.from({ length: n }, (_, i) => mon(100 + i, flat(50), [0, null], true));
  assert.deepEqual(splicerPlan(free(4), 5), { fused: 0, free: 4, splicers: 5, catches: 0, morePokemon: 6, canAppear: true });
  assert.deepEqual(splicerPlan([...fused(4), ...free(2)], 5), { fused: 4, free: 2, splicers: 1, catches: 0, morePokemon: 0, canAppear: true });
  // 5마리가 융합체면 쐐기로는 더 만들 수 없다
  const last = splicerPlan([...fused(5), ...free(1)], 6);
  assert.equal(last.splicers, 0);
  assert.equal(last.catches, 1);
  assert.equal(last.canAppear, false);
  assert.equal(splicerPlan(fused(6), 5).splicers, 0);
});

test("최적 조합은 모든 경우를 직접 비교한 결과와 같다", () => {
  const members = [
    mon(1, [108, 130, 95, 80, 85, 102], [15, 4]), mon(2, [70, 130, 100, 55, 80, 65], [6, 8]),
    mon(3, [78, 84, 78, 109, 85, 100], [9, 2]), mon(4, [160, 110, 65, 65, 110, 30], [0, null]),
    mon(5, flat(60), [10, null]),
  ];
  const best = bestPairing(members, 2, false);
  assert.equal(best.fusions.length, 2);
  const used = [...best.fusions.flatMap(f => [f.base.id, f.material.id]), ...best.solos.map(m => m.id)].sort();
  assert.deepEqual(used, [1, 2, 3, 4, 5]);
  let max = -Infinity;
  const all = rankFusions(members);
  for (const a of all) for (const b of all) {
    if (new Set([a.base.id, a.material.id, b.base.id, b.material.id]).size < 4) continue;
    const solo = members.filter(m => ![a.base, a.material, b.base, b.material].includes(m));
    max = Math.max(max, a.score + b.score + bestPairing(solo, 0, false).score);
  }
  assert.equal(best.score, max);
});

test("팀 분석", () => {
  const { shared, uncovered } = analyzeTeam([[9], [6], [2]], [4]);
  assert.deepEqual(shared.map(s => s.type), [5]);
  assert(!uncovered.includes(9) && uncovered.includes(0));
});

test("엔드리스 토큰 일정", () => {
  assert.deepEqual(tokensAt(50), { draws: 1, stacks: 1 });
  assert.deepEqual(tokensAt(500), { draws: 2, stacks: 3 });
  assert.deepEqual(tokensAt(1000), { draws: 4, stacks: 5 });
  assert.equal(milestones(251).minorBoss, 500);
  assert.equal(milestones(50).token.wave, 50);
});

const fighter = (label, { level = 50, hp = 100, ppUsed = 0 } = {}) => ({
  level, hp, species: { forms: [] }, getMaxHp: () => 100, getNameToRender: () => label, getTypes: () => [12],
  getStat: s => (s === 3 ? 200 : 100),
  getMoveset: () => [{ ppUsed, getMovePp: () => 10, getMove: () => ({ type: 12, category: 1, power: 90, accuracy: 100 }) }],
});
const context = (party, over = {}) => ({
  party, carry: party[0], endless: false, wave: 30, danger: null, wallet: 1000, money: m => m * 100, stackOf: () => undefined, move: () => null, ...over,
});

test("보상 점수는 상황에 따라 바뀐다", () => {
  const ace = fighter("에이스");
  const score = (type, over, party = [ace]) => rate(type, context(party, over)).score;
  const held = { selectFilter: () => null };
  // 다친 정도에 따라 회복약의 가치가 달라진다
  const potion = { id: "HYPER_POTION", selectFilter: p => (p.hp < 100 ? null : "no") };
  assert.equal(score(potion), 0);
  assert(score(potion, {}, [fighter("a", { hp: 10 })]) > score(potion, {}, [fighter("a", { hp: 80 })]));
  // 부적금화는 클래식 막바지에 가치가 떨어지고 엔드리스에서는 유지된다
  assert(score({ id: "AMULET_COIN" }, { wave: 10 }) > score({ id: "AMULET_COIN" }, { wave: 170 }) + 40);
  assert(score({ id: "AMULET_COIN" }, { wave: 170, endless: true }) > 85);
  assert.equal(score({ id: "AMULET_COIN" }, { stackOf: () => ({ full: true }) }), 0);
  // 강화 도구는 고비가 가까울 때만, 에이스가 쓰는 능력치만
  const x = stat => ({ id: "TEMP_STAT_STAGE_BOOSTER", stat });
  assert(score(x(3), { danger: { wave: 33 } }) > score(x(3), { danger: { wave: 55 } }));
  assert(score(x(1), { danger: { wave: 33 } }) < 20);
  // 타입 강화 도구는 해당 타입 공격이 있을 때만
  assert(score({ id: "ATTACK_TYPE_BOOSTER", moveType: 12, ...held }) > score({ id: "ATTACK_TYPE_BOOSTER", moveType: 9, ...held }) + 40);
  assert.equal(rate({ id: "NEW_ITEM" }, context([ace])).reason, "평가 자료 없음");
});

test("상점 구매는 예산 안에서 기절한 포켓몬부터", () => {
  const party = [fighter("에이스", { hp: 30 }), fighter("둘", { hp: 0, level: 40 }), fighter("셋", { hp: 70, level: 40 })];
  const shop = [["POTION", 100], ["REVIVE", 600], ["HYPER_POTION", 300]].map(([id, cost]) => ({ cost, type: { id, name: id } }));
  const { plan, left } = planPurchases(shop, context(party));
  assert.deepEqual(plan.map(p => [p.name, p.target]), [["REVIVE", "둘"], ["HYPER_POTION", "에이스"]]);
  assert.equal(left, 100);
  assert.deepEqual(planPurchases(shop, context(party, { wallet: 50 })).plan, []);
});

test("보상과 상점에서 같은 회복을 두 번 권하지 않는다", () => {
  const rewards = () => [{ index: 0, id: "REVIVE", target: "둘", score: 74, reason: "" }, { index: 1, id: "MAP", target: null, score: 60, reason: "" }];
  const purchases = wallet => ({ plan: [{ target: "둘", cost: 300 }], left: wallet - 300 });
  const rich = combine(rewards(), purchases(5000), 5000);
  assert.equal(rich.rewards[0].id, "MAP");
  assert.equal(rich.plan.length, 1);
  const poor = combine(rewards(), purchases(400), 400);
  assert.equal(poor.rewards[0].id, "REVIVE");
  assert.equal(poor.plan.length, 0);
  assert.equal(poor.left, 400);
});

test("리롤 판단", () => {
  assert.equal(rerollAdvice(30, 100, 1000).reroll, true);
  assert.equal(rerollAdvice(30, 500, 1000).reroll, false);
  assert.equal(rerollAdvice(80, 100, 1000).reroll, false);
  assert.equal(rerollAdvice(30, -1, 1000), null);
});

test("공략 구간은 빈틈없이 이어진다", () => {
  for (const [stages, end] of [[CLASSIC, 200], [ENDLESS, 5850]]) {
    assert.equal(stages[0].from, 1);
    assert.equal(stages.at(-1).to, end);
    stages.slice(1).forEach((s, i) => assert.equal(s.from, stages[i].to + 1));
  }
  assert.equal(currentStage(CLASSIC, 45).from, 25);
  assert.equal(nextDanger({ isClassic: true }, 45).wave, 55);
  assert.equal(nextDanger({ isEndless: true }, 250).wave, 500);
  assert.equal(CLASSIC_WAVES.at(-1).wave, 200);
});

const makeRun = (over = {}) => ({
  id: "a", key: "s:0", started: 1, updated: 1, from: 1, wave: 55, mode: "classic", result: "loss", retries: 0, money: 0, unit: 500,
  losses: [], party: [{ name: "가", level: 60, carry: true, types: [9] }, { name: "나", level: 40, types: [6, 2] }, { name: "다", level: 38, types: [2] }], waves: {}, ...over,
});
const texts = notes => notes.map(n => n[1]).join("\n");

test("피드백: 원인·상점·파티를 근거와 함께 짚는다", () => {
  const zap = { name: "가", foe: "피카츄", move: "10만볼트", type: 12 };
  const waves = {
    20: { faints: [], foes: [], shop: { bought: [], options: [{ name: "지도", score: 82 }, { name: "몬스터볼", score: 20 }], picked: { name: "몬스터볼", score: 20 }, unrevived: 1 } },
    55: { faints: [zap, zap, { ...zap, name: "다" }], foes: [] },
  };
  const run = makeRun({ waves, money: 4000, losses: [{ wave: 55, foes: [], faints: waves[55].faints }] });
  const text = texts(review(run));
  assert.match(text, /전기 타입 기술에 3번/);
  assert.match(text, /2마리가 이 타입에 약합니다/);
  assert.match(text, /51~60웨이브에서 3번.*라이벌 3/);
  assert.match(text, /몬스터볼\(20점\) 대신 지도\(82점\)/);
  assert.match(text, /살릴 돈이 있었는데.*1번/);
  assert.match(text, /₽4,000을 남기고/);
  assert.match(text, /레벨 차이/);
  assert.equal(shopStats(run).followed, 0);
  assert.deepEqual(review(makeRun({ result: null, wave: 2 })), []);
});

test("피드백: 지난 런과 비교한다", () => {
  const past = makeRun({ id: "b", started: 0, wave: 52 });
  const text = texts(review(makeRun(), [past]));
  assert.match(text, /52웨이브에서 55웨이브로/);
  assert.match(text, /51~60웨이브에서 진 런이 2번/);
});

test("런 이어 기록하기와 새로 시작하기", () => {
  const run = makeRun({ result: null });
  assert.equal(matchRun([run], "s:0", 56), run);
  assert.equal(matchRun([run], "s:0", 51), run); // 서버 세이브가 조금 뒤로 간 경우
  assert.equal(matchRun([run], "s:0", 1), null);
  assert.equal(matchRun([run], "other", 56), null);
  assert.equal(matchRun([makeRun()], "s:0", 55).id, "a"); // 재도전
  assert.equal(matchRun([makeRun()], "s:0", 3), null);
});

test("웨이브 기록은 상한을 지키고 쓰러진 웨이브를 남긴다", () => {
  const waves = Object.fromEntries(Array.from({ length: 450 }, (_, i) => [i + 1, { faints: i < 10 ? [{}] : [] }]));
  prune(waves);
  assert.equal(Object.keys(waves).length, 400);
  assert(waves[1] && !waves[11] && waves[450]);
});

test("기록기: 패배, 재도전, 접속을 끊었다 이어 하기", () => {
  const mon = label => ({ ...fighter(label), id: label, turnData: { attacksReceived: [] } });
  const ace = mon("에이스");
  const foe = { ...mon("구구"), id: 7, getMoveset: () => [{ getMove: () => ({ id: 33, name: "몸통박치기", type: 0 }) }] };
  let phase;
  const battle = wave => ({ waveIndex: wave, turn: 1, battleType: 0, playerFaintsHistory: [] });
  const scene = {
    seed: "s", money: 0, modifiers: [], gameMode: { modeId: 0, isClassic: true, getName: () => "클래식" },
    currentBattle: battle(1), phaseManager: { getCurrentPhase: () => phase }, getPlayerParty: () => [ace],
    getEnemyParty: () => [foe], getEnemyField: () => [foe], getWaveMoneyAmount: () => 100, ui: { handlers: [] },
  };
  const saved = new Map();
  const store = { put: async r => saved.set(r.id, structuredClone(r)), remove: async id => saved.delete(id) };
  const go = name => {
    phase = { phaseName: name };
    recorder.tick();
  };
  let recorder = createRecorder(() => scene, store, []);
  go("TitlePhase");
  assert.equal(recorder.current, null);
  go("CommandPhase");
  scene.currentBattle = battle(2);
  go("CommandPhase");
  ace.turnData.attacksReceived = [{ move: 33, sourceId: 7 }];
  scene.currentBattle.playerFaintsHistory.push({ pokemon: ace, turn: 1 });
  go("GameOverPhase");
  const run = recorder.current;
  assert.equal(run.result, "loss");
  assert.deepEqual(run.waves[2].faints, [{ name: "에이스", foe: "구구", move: "몸통박치기", type: 0 }]);

  // 재도전하면 같은 런으로 이어지고, 진 기록은 losses에 남는다
  scene.currentBattle = battle(2);
  go("CommandPhase");
  assert.equal(recorder.current, run);
  assert.deepEqual([run.result, run.retries, run.waves[2].faints.length, run.losses[0].faints.length], [null, 1, 0, 1]);
  recorder.flush();

  // 새로고침 뒤 저장된 런에 이어서 적는다
  recorder = createRecorder(() => scene, store, [...saved.values()]);
  scene.currentBattle = battle(3);
  go("CommandPhase");
  assert.equal(recorder.runs.length, 1);
  assert.equal(recorder.current.id, run.id);
  assert.deepEqual(Object.keys(recorder.current.waves), ["1", "2", "3"]);
  recorder.remove(run.id);
  assert.equal(saved.size, 0);
});
