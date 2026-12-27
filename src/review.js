/** 기록을 돌아보는 피드백. 지나간 일만 다루고, 근거가 되는 횟수를 함께 적는다. */
import { CLASSIC_WAVES } from "./guide.js";
import { effectiveness, TYPE_NAMES } from "./types.js";

const MISS_GAP = 25;

function top(items) {
  const count = new Map();
  for (const i of items) count.set(i, (count.get(i) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
}

const decade = wave => Math.floor((wave - 1) / 10) * 10 + 1;
const money = v => `₽${v.toLocaleString("en-US")}`;

/** 쓰러진 기록 전부. 재도전으로 지워진 패배도 포함한다. */
export function allFaints(run) {
  const lost = run.losses.filter(l => run.result !== "loss" || l !== run.losses.at(-1));
  return [
    ...Object.entries(run.waves).flatMap(([w, e]) => e.faints.map(f => ({ ...f, wave: Number(w) }))),
    ...lost.flatMap(l => l.faints.map(f => ({ ...f, wave: l.wave }))),
  ].sort((a, b) => a.wave - b.wave);
}

export function shopStats(run) {
  const shops = Object.entries(run.waves).map(([w, e]) => ({ wave: Number(w), ...e.shop })).filter(s => s.options?.length && s.picked);
  const rated = shops.filter(s => s.picked.score !== null);
  const misses = rated
    .map(s => ({ wave: s.wave, picked: s.picked, best: s.options[0], gap: s.options[0].score - s.picked.score }))
    .filter(m => m.gap >= MISS_GAP).sort((a, b) => b.gap - a.gap);
  return { total: rated.length, followed: rated.filter(s => s.picked.score === s.options[0].score).length, misses, unrevived: shops.filter(s => s.unrevived > 0) };
}

/** [종류, 문장] 목록. 종류: good(잘한 점) / bad(아쉬운 점) / tip(다음에 해볼 것) */
export function review(run, runs = []) {
  const out = [];
  const faints = allFaints(run);
  const recorded = Object.keys(run.waves).length;

  // 쓰러진 원인
  const typed = faints.filter(f => f.type in TYPE_NAMES);
  const [type, hits] = top(typed.map(f => f.type));
  if (hits >= 2) {
    const weak = run.party.filter(p => effectiveness(type, p.types) > 1).length;
    out.push(["bad", `${TYPE_NAMES[type]} 타입 기술에 ${hits}번 쓰러졌습니다.${weak ? ` 마지막 파티에서 ${weak}마리가 이 타입에 약합니다.` : ""}`]);
    out.push(["tip", `${TYPE_NAMES[type]} 타입을 반감하거나 무효로 하는 멤버를 넣어 보세요.`]);
  }
  const [victim, times] = top(faints.map(f => f.name));
  if (times >= 3) out.push(["bad", `${victim}이(가) ${times}번으로 가장 많이 쓰러졌습니다. 일찍 교체하거나 회복 도구를 몰아주세요.`]);

  // 몰려 있는 구간
  const [start, cluster] = top(faints.map(f => decade(f.wave)));
  if (cluster >= 3) {
    const hard = run.mode === "classic" && CLASSIC_WAVES.find(w => w.hard && decade(w.wave) === start);
    out.push(["bad", `${start}~${start + 9}웨이브에서 ${cluster}번 쓰러졌습니다.${hard ? ` ${hard.wave}웨이브 ${hard.name} 구간입니다.` : ""}`]);
    if (hard) out.push(["tip", `${hard.wave}웨이브 직전 상점에서 회복과 능력치 강화 도구를 챙기세요.`]);
  }

  // 상점
  const shop = shopStats(run);
  for (const m of shop.misses.slice(0, 3)) {
    out.push(["bad", `${m.wave}웨이브 보상: ${m.picked.name}(${m.picked.score}점) 대신 ${m.best.name}(${m.best.score}점)이 있었습니다.`]);
  }
  if (shop.unrevived.length) {
    const waves = shop.unrevived.map(s => s.wave);
    out.push(["bad", `기절한 포켓몬을 살릴 돈이 있었는데 그대로 넘어간 적이 ${waves.length}번 있습니다(${waves.slice(0, 5).join("·")}${waves.length > 5 ? " 등" : ""}웨이브).`]);
  }
  if (shop.total >= 5 && shop.followed / shop.total >= 0.7) out.push(["good", `보상 ${shop.total}번 중 ${shop.followed}번 가장 높은 점수의 보상을 골랐습니다.`]);

  // 패배 시점의 파티
  if (run.result === "loss") {
    if (run.unit && run.money >= run.unit * 6) out.push(["bad", `${money(run.money)}을 남기고 끝났습니다. 고비 전에는 돈을 아끼지 말고 회복과 리롤에 쓰세요.`]);
    if (run.party.length < 6 && run.wave >= 30) out.push(["tip", `파티가 ${run.party.length}마리였습니다. 빈자리를 채우면 교체할 여유가 생깁니다.`]);
    const levels = run.party.filter(p => !p.carry).map(p => p.level).sort((a, b) => a - b);
    const carry = run.party.find(p => p.carry);
    const mid = levels[Math.floor(levels.length / 2)];
    if (carry && levels.length >= 2 && carry.level - mid >= 15) {
      out.push(["tip", `에이스 ${carry.name}(Lv.${carry.level})와 나머지(중간값 Lv.${mid})의 레벨 차이가 큽니다. 학습장치로 뒤를 받칠 멤버를 키워 보세요.`]);
    }
  }

  // 잘한 점
  if (run.result === "win") out.push(["good", `${run.wave}웨이브까지 클리어했습니다.${run.retries ? ` 재도전 ${run.retries}번.` : " 재도전 없이 성공했습니다."}`]);
  if (recorded >= 10 && faints.length <= recorded / 20) out.push(["good", `기록된 ${recorded}웨이브 동안 ${faints.length}번만 쓰러졌습니다.`]);

  // 지난 런과 비교
  const past = runs.filter(r => r !== run && r.mode === run.mode && r.result && r.started < run.started);
  if (past.length) {
    const best = Math.max(...past.map(r => r.wave));
    if (run.wave > best) out.push(["good", `이 모드의 최고 기록을 ${best}웨이브에서 ${run.wave}웨이브로 늘렸습니다.`]);
    const [spot, repeat] = top([...past, run].filter(r => r.result === "loss").map(r => decade(r.wave)));
    if (repeat >= 2) out.push(["bad", `${spot}~${spot + 9}웨이브에서 진 런이 ${repeat}번입니다. 이 구간을 미리 대비하세요.`]);
  }
  const order = { good: 0, bad: 1, tip: 2 };
  return out.sort((a, b) => order[a[0]] - order[b[0]]);
}
