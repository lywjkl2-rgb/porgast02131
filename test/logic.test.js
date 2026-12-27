import assert from "node:assert/strict";
import test from "node:test";
import { CLASSIC, CLASSIC_WAVES, currentStage, ENDLESS, nextDanger } from "../src/guide.js";
import { createRecorder, matchRun, prune } from "../src/history.js";
import { cannonLevelBoost, shardGain } from "../src/boss.js";
import { josa, review, shopStats } from "../src/review.js";
import { combine, findCarry, natureValue, planPurchases, rate, rateSplicer, rerollAdvice } from "../src/shop.js";
import { planMove } from "../src/moves.js";
import { milestones, tokensAt } from "../src/endless.js";
import { analyzeTeam, bestPairing, fuse, fuseTypes, rankFusions, splicerPlan } from "../src/fusion.js";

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
  assert.deepEqual(run.waves[2].faints, [{ name: "에이스", level: 50, foe: "구구", foeLevel: 50, move: "몸통박치기", type: 0 }]);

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

test("융합 직후 4배 약점으로 진 런: 원인을 짚는다", () => {
  const faints = [
    { name: "에이스", foe: "트리토돈", move: "분함의발구르기", type: 4 },
    { name: "나", foe: "트리토돈", move: "열탕", type: 10 },
    { name: "다", foe: "글라이온", move: "지진", type: 4 },
  ];
  const attack = type => [{ name: "기술", type, attack: true }];
  const offers = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [90 + i, {
    faints: [], foes: [], shop: { rerolls: 0, bought: [], options: [{ name: "열매", score: 44 }], picked: { name: "열매", score: 44 }, unrevived: 0 },
  }]));
  const run = makeRun({
    wave: 112, money: 37873, unit: 1920,
    party: [{ name: "에이스", level: 99, carry: true, types: [12, 8], moves: attack(12) }, { name: "나", level: 97, types: [0], moves: attack(0) },
      { name: "다", level: 97, types: [12, 16], moves: [] }, { name: "풀", level: 97, types: [11], moves: [] }],
    waves: { ...offers,
      111: { faints: [], foes: [], shop: { rerolls: 0, bought: [], options: [{ id: "DNA_SPLICERS", name: "유전자쐐기", score: 76 }], picked: { id: "DNA_SPLICERS", name: "유전자쐐기", score: 76 }, fusion: { base: "에이스", material: "재료", before: [12, 15], after: [12, 8] }, unrevived: 0 } },
      112: { faints, foes: ["트리토돈"] } },
    losses: [{ wave: 112, foes: ["트리토돈"], faints, left: [{ name: "트리토돈", level: 95, types: [10, 4] }] }],
  });
  const text = texts(review(run));
  assert.match(text, /에이스\(전기\/강철\): 땅 타입에 4배 약점/);
  assert.match(text, /111웨이브에서 융합하고 1웨이브 뒤.*땅 4배 약점도 새로/);
  assert.match(text, /에이스 에이스.*가장 먼저/);
  assert.match(text, /트리토돈 한 마리에게 2마리/);
  assert.match(text, /트리토돈의 약점을 찌를 공격 기술이 파티에 없었습니다/);
  assert.match(text, /반감·무효인 풀/);
  assert.match(text, /112웨이브 악의 조직 조무래기/);
  assert.match(text, /12번이었는데 리롤은 0번/);
});

test("유전자쐐기: 4배 약점과 눈앞의 고비를 반영한다", () => {
  // 전기/드래곤 ← 벌레/강철 = 전기/강철 (땅 4배)
  const risky = fuse(mon(1, flat(80), [12, 15]), mon(2, flat(140), [6, 8]));
  const safe = fuse(mon(1, flat(80), [12, null]), mon(2, flat(140), [0, 2]));
  const at = (fusion, wave, danger = { wave: 112 }) => rateSplicer({ fusion, wave, danger, endless: false });
  assert.match(at(risky, 111).reason, /땅 4배 약점.*112웨이브 직전/);
  assert(at(risky, 111).score < at(risky, 97).score && at(risky, 97).score < at(safe, 97).score);
  assert.equal(at(safe, 97).score, 76);
  assert(at(fuse(mon(1, flat(140), [12, null]), mon(2, flat(20), [0, 2])), 97).score < 40);
  assert.equal(rateSplicer({ fusion: risky, wave: 111, danger: null, endless: true }).score, 92);
});

test("열매는 이미 가진 만큼 점수가 내려간다", () => {
  const berry = held => rate({ id: "BERRY", selectFilter: () => null }, context([fighter("에이스")], { berriesOf: () => held })).score;
  assert.equal(berry(0), 44);
  assert(berry(4) < 36); // 이상한사탕보다 낮다
});

test("새 기술: 겹치거나 약한 기술을 잊고, 변화 기술은 남긴다", () => {
  const m = (id, type, power, category = 1, attrs = []) => ({ id, name: id, type, power, category, accuracy: 100, hasAttr: a => attrs.includes(a) });
  const user = moves => ({ ...fighter("에이스"), getMoveset: () => moves.map(x => ({ getMove: () => x })) });
  const bolt = m("10만볼트", 12, 90);
  const shock = m("전기쇼크", 12, 40);
  const beam = m("냉동빔", 14, 90);
  const plot = m("나쁜음모", 16, -1, 2);
  const ace = user([bolt, shock, beam, plot]);
  const ground = planMove(ace, m("대지의힘", 4, 90));
  assert.equal(ground.forget, shock);
  assert(ground.learn && ground.gain > 0.09);
  // 같은 타입의 약한 기술은 배울 이유가 없다
  assert.equal(planMove(ace, m("차지빔", 12, 50)).learn, false);
  // 안 쓰는 쪽 공격과 반동으로 쉬는 기술은 낮게 본다
  assert(planMove(ace, m("지진", 4, 90, 0)).gain < ground.gain);
  assert(planMove(ace, m("파괴", 4, 90, 1, ["RechargeAttr"])).gain < ground.gain);
  const wish = planMove(ace, m("전자파", 12, -1, 2));
  assert(wish.status && !wish.learn && wish.forget === shock);
  assert.equal(planMove(ace, bolt), null);
  assert.equal(planMove(user([bolt]), beam).forget, null);
  // 상점의 기술머신에도 같은 결과가 붙는다
  const tm = move => rate({ id: "TM_GREAT", moveId: 1, selectFilter: () => null }, context([ace], { move: () => move }));
  assert.equal(tm(m("대지의힘", 4, 90)).swap.forget, shock);
  assert(tm(m("대지의힘", 4, 90)).score > tm(m("차지빔", 12, 50)).score);
});

test("에이스는 레벨이 비슷하면 능력치로 정해 순서에 흔들리지 않는다", () => {
  const ace = { ...fighter("에이스", { level: 97 }), getStat: () => 300 };
  const other = fighter("둘", { level: 99 });
  assert.equal(findCarry([other, ace]), ace);
  assert.equal(findCarry([ace, other]), ace);
  assert.equal(findCarry([{ ...ace, level: 60 }, other]), other);
});

test("클리어 기록에서 드러난 점수 문제", () => {
  const ace = fighter("에이스");
  const bench = fighter("둘", { level: 40 });
  const six = [ace, bench, ...Array(4).fill(fighter("셋", { level: 40 }))];
  const score = (type, over, party = [ace, bench]) => rate(type, context(party, over)).score;
  const boost = stat => ({ id: "TEMP_STAT_STAGE_BOOSTER", stat });
  const near = { wave: 162, danger: { wave: 164 } };
  // 이미 걸려 있는 강화 도구는 다시 권하지 않는다
  assert(score(boost(3), near) >= 70);
  assert(score(boost(3), { ...near, boostLeft: () => 4 }) < 20);
  assert(score(boost(3), { ...near, boostLeft: () => 1 }) >= 70);
  // 명중률은 빗나가는 기술이 있을 때만, 방어는 공격보다 낮게
  assert(score(boost(6), near) < 20);
  assert(score(boost(2), near) < score(boost(3), near));
  // 돈이 넉넉하거나 막바지면 돈의 가치가 떨어진다
  const gold = { id: "BIG_NUGGET" };
  assert(score(gold, { wave: 100, wallet: 5000 }) < score(gold, { wave: 100, wallet: 500 }));
  assert(score(gold, { wave: 195, wallet: 500 }) < 20);
  assert.equal(score(gold, { wave: 195, wallet: 500, endless: true }), 50);
  assert(score({ id: "ROGUE_BALL" }, { wave: 150 }, six) < 40);
  assert(score({ id: "ROGUE_BALL" }, { wave: 150 }) > 50);
  // 에이스가 열매를 많이 들었으면 다른 멤버에게
  const berry = rate({ id: "BERRY", selectFilter: () => null }, context([ace, bench], { berriesOf: p => (p === ace ? 9 : 0) }));
  assert.deepEqual([berry.target, berry.score], ["둘", 32]);
  // 성격: 고집(3)은 물리, 조심(15)은 특수에 맞고 노력(0)은 변화가 없다
  assert(natureValue(15, 3) > 0 && natureValue(3, 3) < 0 && natureValue(3, 1) > 0);
  assert.equal(natureValue(0, 3), 0);
  const natured = nature => ({ ...ace, getNature: () => nature });
  const mint = (nature, now) => score({ id: "MINT", nature, selectFilter: () => null }, {}, [natured(now)]);
  assert(mint(15, 0) > 50 && mint(8, 0) < 10);
  const dew = nature => score({ id: "SOUL_DEW", selectFilter: () => null }, {}, [natured(nature)]);
  assert(dew(15) === 64 && dew(0) < 10);
  // 막바지에는 돈을 아끼지 않는다
  assert.equal(rerollAdvice(55, 300, 1000, true).reroll, true);
  assert.equal(rerollAdvice(55, 300, 1000).reroll, false);
});

test("쓸 때마다 특공이 떨어지는 기술은 낮게 본다", () => {
  const m = (id, type, power, attrs = []) => ({ id, name: id, type, power, category: 1, accuracy: 100, attrs });
  const ace = { ...fighter("에이스"), getMoveset: () => [["a", 12, 90], ["b", 15, 90], ["c", 10, 90], ["d", 12, 120]].map(x => ({ getMove: () => m(...x) })) };
  const drop = [{ selfTarget: true, stages: -2, stats: [3] }];
  assert(planMove(ace, m("오버히트", 9, 130)).gain > planMove(ace, m("오버히트", 9, 130, drop)).gain);
  assert.equal(planMove(ace, m("오버히트", 9, 117, drop)).learn, false);
});

test("클리어한 런의 피드백은 위험했던 전투와 돈을 짚는다", () => {
  const down = name => ({ name, foe: "더스트나", move: "더스트슈트", type: 3 });
  const waves = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [i + 1, { faints: [], foes: ["상대"], turns: 1, shop: { advised: i < 40, rerolls: 0, money: 1000 * i, bought: [], options: [], picked: null } }]));
  waves[127].faints = [down("미라이돈"), down("맘박쥐"), down("직구리")];
  waves[81].turns = 11;
  const text = texts(review(makeRun({ result: "win", wave: 200, waves })));
  assert.match(text, /127웨이브의 더스트나입니다. 3마리\(미라이돈·맘박쥐·직구리\)/);
  assert.match(text, /81웨이브 상대에게 11턴/);
  assert.match(text, /40번에서 리롤하지/);
  assert.doesNotMatch(text, /121~130/);
  assert.deepEqual([josa("모르페코", "이", "가"), josa("맘박쥐", "으로", "로"), josa("구슬", "으로", "로"), josa("딥상어동", "이", "가")], ["모르페코가", "맘박쥐로", "구슬로", "딥상어동이"]);
});

test("기록기: 전투 기록 없이 쓰러진 것도 한 번만 적는다", () => {
  const mon = (label, id) => ({ ...fighter(label), id, turnData: { attacksReceived: [] } });
  const [ace, old] = [mon("에이스", 1), mon("먼저", 2)];
  old.hp = 0;
  let phase = { phaseName: "MysteryEncounterPhase" };
  const scene = {
    seed: "s", money: 1000, modifiers: [], gameMode: { modeId: 0, isClassic: true, getName: () => "클래식" },
    currentBattle: { waveIndex: 65, turn: 0, battleType: 3, playerFaintsHistory: [] }, phaseManager: { getCurrentPhase: () => phase },
    getPlayerParty: () => [ace, old], getEnemyParty: () => [], getEnemyField: () => [], getWaveMoneyAmount: () => 100, ui: { handlers: [] },
  };
  const recorder = createRecorder(() => scene, null, []);
  recorder.tick();
  ace.hp = 0;
  scene.money = 400;
  phase = { phaseName: "SelectModifierPhase", typeOptions: [], applyModifier() {} };
  recorder.tick();
  recorder.tick();
  const entry = recorder.current.waves[65];
  assert.deepEqual(entry.faints, [{ name: "에이스", level: 50, event: true }]);
  assert.equal(entry.paid, 600);
});

test("최종 보스 패배: 테라스탈 시점과 놓친 테라피스를 짚는다", () => {
  const faints = ["가", "나"].map(name => ({ name, foe: "무한다이노", move: "다이맥스포", type: 15 }));
  const shard = name => ({ faints: [], foes: [], turns: 1, shop: { options: [{ id: "TERA_SHARD", name, score: 24 }], picked: { name: "금구슬", score: 24 } } });
  const run = makeRun({
    wave: 200, party: [{ name: "가", level: 201, carry: true, types: [12, 15], tera: 12 }, { name: "나", level: 200, types: [0], tera: 0 }],
    waves: { 131: shard("테라피스 페어리"), 189: shard("테라피스 불꽃"), 195: { faints: [], foes: [], turns: 7, tera: { name: "가", type: 12 } }, 200: { faints, foes: ["무한다이노"], turns: 13 } },
    losses: [{ wave: 200, foes: ["무한다이노"], faints }],
  });
  const text = texts(review(run));
  assert.match(text, /195웨이브에서 가의 테라스탈\(전기\)/);
  assert.match(text, /131웨이브 테라피스 페어리를 고르지/);
  assert.doesNotMatch(text, /불꽃를|13턴/);
  run.party[0].tera = 17;
  assert.doesNotMatch(texts(review(run)), /고르지 않았습니다/);
});

test("막바지 보상 점수는 최종 보스를 기준으로 한다", () => {
  const p = (label, types, tera) => ({ ...fighter(label), level: 200, getTypes: () => types, getTeraType: () => tera });
  const ace = p("에이스", [12, 15], 12);
  const ctx = over => context([ace], { wave: 197, danger: { wave: 200 }, ...over });
  const shard = teraType => ({ id: "TERA_SHARD", teraType, selectFilter: () => null });
  assert.equal(shardGain(ace, 17), 1);
  assert.equal(shardGain(ace, 9), 0);
  assert(rate(shard(17), ctx()).score > rate(shard(8), ctx()).score);
  assert(rate(shard(8), ctx()).score > 60);
  assert.equal(rate(shard(9), ctx()).score, 24);
  assert(rate(shard(17), ctx({ teraUsed: true })).score < 10);
  const boost = stat => rate({ id: "TEMP_STAT_STAGE_BOOSTER", stat }, ctx()).score;
  assert(boost(4) > 60 && boost(2) < 30);
  assert(rate({ id: "RARE_CANDY", selectFilter: () => null }, ctx()).score < 10);
  assert.deepEqual([200, 201, 210, 230].map(cannonLevelBoost), [1, 1.1, 2, 2]);
});
