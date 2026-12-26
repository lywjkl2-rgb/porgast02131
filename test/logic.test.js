import assert from "node:assert/strict";
import test from "node:test";
import { applyHits, turnsToKo } from "../src/battle.js";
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

test("N타 계산과 보스 실드", () => {
  const plain = { hp: 100, maxHp: 100, segments: 0, index: 0, minIndex: 0 };
  assert.equal(turnsToKo(plain, [34]), 3);
  const boss = { hp: 300, maxHp: 300, segments: 3, index: 2, minIndex: 0 };
  assert.equal(applyHits(boss, [150]).hp, 200);
  assert.equal(turnsToKo(boss, [150]), 3);
});
