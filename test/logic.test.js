import assert from "node:assert/strict";
import test from "node:test";
import { CLASSIC, CLASSIC_WAVES, currentStage, ENDLESS, nextDanger } from "../src/guide.js";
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
