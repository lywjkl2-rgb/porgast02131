/** 기록을 돌아보는 피드백. 지나간 일만 다루고, 근거가 되는 횟수를 함께 적는다. */
import { DRAGON, FINAL_BOSS_WAVE, LAST_TERA_FROM, teraDefense } from "./boss.js";
import { CLASSIC_WAVES } from "./guide.js";
import { defenseProfile, effectiveness, TYPE_NAMES } from "./types.js";

const MISS_GAP = 25;

function top(items) {
  const count = new Map();
  for (const i of items) count.set(i, (count.get(i) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
}

/** 받침에 맞는 조사: josa("미라이돈", "이", "가") */
export function josa(word, withFinal, without) {
  const code = String(word).charCodeAt(String(word).length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${word}${withFinal}(${without})`;
  const final = code % 28;
  // "로"는 받침이 없거나 ㄹ일 때 쓴다.
  return word + (final && !(without === "로" && final === 8) ? withFinal : without);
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
  const weakOffers = shops.filter(s => s.options[0].score < 50);
  return { weakOffers: weakOffers.length, rerolls: Object.values(run.waves).reduce((n, e) => n + (e.shop?.rerolls ?? 0), 0), total: rated.length, followed: rated.filter(s => s.picked.score === s.options[0].score).length, misses, unrevived: shops.filter(s => s.unrevived > 0) };
}

const names = list => list.map(p => p.name).join("·");
const typeNames = types => types.map(t => TYPE_NAMES[t]).join("/");

/** 진 전투 하나를 따로 본다. */
function reviewLoss(run, loss, out) {
  const { faints } = loss;
  const carry = run.party.find(p => p.carry);

  // 4배 약점: 가장 분명한 원인이므로 먼저 적는다.
  for (const f of faints) {
    const member = run.party.find(p => p.name === f.name);
    if (!member || !(f.type in TYPE_NAMES) || effectiveness(f.type, member.types) < 4) continue;
    out.push(["bad", `${f.name}(${typeNames(member.types)}): ${TYPE_NAMES[f.type]} 타입에 4배 약점인데 ${f.foe ? `${f.foe}의 ` : ""}${f.move}에 쓰러졌습니다.`]);
  }

  // 패배 직전의 융합
  const spliced = Object.entries(run.waves).map(([w, e]) => ({ wave: Number(w), ...e.shop }))
    .filter(s => s.wave < loss.wave && loss.wave - s.wave <= 5 && (s.fusion || s.picked?.id === "DNA_SPLICERS" || s.picked?.name === "유전자쐐기")).at(-1);
  if (spliced) {
    const { fusion } = spliced;
    const added = fusion ? defenseProfile(fusion.after).quad.filter(t => !defenseProfile(fusion.before).quad.includes(t)) : [];
    out.push(["bad", `${spliced.wave}웨이브에서 융합하고 ${loss.wave - spliced.wave}웨이브 뒤에 졌습니다. 융합하면 파티가 한 마리 줄어듭니다.${
      added.length ? ` ${fusion.base}에게 ${typeNames(added)} 4배 약점도 새로 생겼습니다.` : ""}`]);
    out.push(["tip", "융합 전에 융합 탭에서 결과 타입과 4배 약점을 확인하고, 큰 전투 직전은 피하세요. 줄어든 자리는 바로 포획으로 채우는 것이 좋습니다."]);
  }

  // 에이스가 먼저 쓰러지고 무너진 경우
  if (carry && faints.length >= 3 && faints[0].name === carry.name) {
    out.push(["bad", `에이스 ${josa(carry.name, "이", "가")} 가장 먼저 쓰러진 뒤 나머지 ${faints.length - 1}마리도 버티지 못했습니다.`]);
    out.push(["tip", "에이스가 불리한 상대가 나오면 교체하고, 에이스의 약점을 받아낼 두 번째 주력을 키워 보세요."]);
  }

  const [foe, kills] = top(faints.map(f => f.foe).filter(Boolean));
  if (kills >= 2) out.push(["bad", `${foe} 한 마리에게 ${kills}마리가 쓰러졌습니다.`]);

  // 남은 상대에게 통하는 공격이 있었는지
  const attacks = run.party.flatMap(p => p.moves ?? []).filter(m => m.attack);
  const stuck = attacks.length ? (loss.left ?? []).filter(e => !attacks.some(m => effectiveness(m.type, e.types) > 1)) : [];
  if (stuck.length) out.push(["bad", `${names(stuck)}의 약점을 찌를 공격 기술이 파티에 없었습니다.`]);
}

/** 최종 보스에게 졌을 때: 다이맥스포와 마지막 테라스탈을 본다. */
function reviewFinalBoss(run, loss, out) {
  const hits = loss.faints.filter(f => f.type === DRAGON).length;
  const teraWave = Object.keys(run.waves).map(Number).find(w => w >= LAST_TERA_FROM && w < FINAL_BOSS_WAVE && run.waves[w].tera);
  if (teraWave) {
    const { name, type } = run.waves[teraWave].tera;
    out.push(["bad", `${teraWave}웨이브에서 ${name}의 테라스탈(${TYPE_NAMES[type]})을 써서 최종 보스전에는 남지 않았습니다. 191~200웨이브에서는 한 번만 쓸 수 있습니다.`]);
  }
  if (!hits) return;
  if (!run.party.some(p => effectiveness(DRAGON, p.types) < 1)) {
    out.push(["bad", `최종 보스의 드래곤 타입 기술(다이맥스포)에 ${hits}마리가 쓰러졌습니다. 이 타입을 반감·무효로 받을 멤버가 없었습니다.`]);
  }
  // 고르지 않은 테라피스: 페어리는 무효, 강철은 반감
  const shards = Object.entries(run.waves).filter(([w, e]) => w >= 100 && e.shop?.picked).flatMap(([w, e]) =>
    e.shop.options.filter(o => o.id === "TERA_SHARD" && o.name !== e.shop.picked.name && [17, 8].some(t => o.name.endsWith(TYPE_NAMES[t]))).map(o => ({ w, name: o.name })));
  const carry = run.party.find(p => p.carry);
  if (shards.length && carry && effectiveness(DRAGON, teraDefense(carry.types, carry.tera)) >= 1) {
    out.push(["bad", `${shards.map(s => `${s.w}웨이브 ${s.name}`).join(", ")}를 고르지 않았습니다. 에이스의 테라 타입을 바꿨다면 다이맥스포를 무효·반감으로 받을 수 있었습니다.`]);
  }
  out.push(["tip", "195 라이벌에게는 부활의씨앗을 쓰더라도 테라스탈을 남기세요. 부활의씨앗은 2페이즈에서 빼앗길 수 있지만 테라스탈은 그렇지 않습니다."]);
  out.push(["tip", "강철·페어리 포켓몬을 한 마리 준비하거나, 에이스의 테라 타입을 페어리·강철로 바꿔 두세요. 196~199웨이브 상점의 스페셜가드도 도움이 됩니다."]);
}

/** [종류, 문장] 목록. 종류: good(잘한 점) / bad(아쉬운 점) / tip(다음에 해볼 것) */
export function review(run, runs = []) {
  const out = [];
  const faints = allFaints(run);
  const recorded = Object.keys(run.waves).length;

  const loss = run.result === "loss" ? run.losses.at(-1) : null;
  if (loss) reviewLoss(run, loss, out);
  const finalBoss = loss?.wave === FINAL_BOSS_WAVE && run.mode === "classic";
  if (finalBoss) reviewFinalBoss(run, loss, out);

  // 쓰러진 원인
  const typed = faints.filter(f => f.type in TYPE_NAMES);
  const [type, hits] = top(typed.map(f => f.type));
  if (hits >= (run.result === "win" ? 3 : 2) && !(finalBoss && type === DRAGON)) {
    const weak = run.party.filter(p => effectiveness(type, p.types) > 1).length;
    out.push(["bad", `${TYPE_NAMES[type]} 타입 기술에 ${hits}번 쓰러졌습니다.${weak ? ` 마지막 파티에서 ${weak}마리가 이 타입에 약합니다.` : ""}`]);
    const safe = run.party.filter(p => effectiveness(type, p.types) < 1);
    out.push(["tip", safe.length
      ? `${TYPE_NAMES[type]} 타입 공격에는 반감·무효인 ${josa(names(safe), "으로", "로")} 교체해 받아 보세요.`
      : `${TYPE_NAMES[type]} 타입을 반감하거나 무효로 하는 멤버를 넣어 보세요.`]);
  }
  const [victim, times] = top(faints.map(f => f.name));
  if (times >= 3 && times >= recorded * 0.03) out.push(["bad", `${josa(victim, "이", "가")} ${times}번으로 가장 많이 쓰러졌습니다. 일찍 교체하거나 회복 도구를 몰아주세요.`]);

  // 몰려 있는 구간
  const [start, cluster] = top(faints.map(f => decade(f.wave)));
  const waves = new Set(faints.filter(f => decade(f.wave) === start).map(f => f.wave));
  if (cluster >= 3 && !(finalBoss && waves.size === 1) && !(waves.size === 1 && !waves.has(loss?.wave))) {
    // 한 전투에서만 쓰러졌다면 그 전투가 무엇이었는지로 말한다.
    const hard = run.mode === "classic" && CLASSIC_WAVES.find(w => (waves.size === 1 ? waves.has(w.wave) : w.hard && decade(w.wave) === start));
    out.push(["bad", `${start}~${start + 9}웨이브에서 ${cluster}번 쓰러졌습니다.${hard ? ` ${hard.wave}웨이브 ${hard.name} 구간입니다.` : ""}`]);
    if (hard) out.push(["tip", `${hard.wave}웨이브 직전 상점에서 회복과 능력치 강화 도구를 챙기세요.`]);
  }

  // 이겼지만 위험했던 전투
  const risky = Object.entries(run.waves).filter(([w, e]) => e.faints.length >= 2 && Number(w) !== loss?.wave)
    .sort((a, b) => b[1].faints.length - a[1].faints.length)[0];
  if (risky) {
    const [wave, { faints: fallen, foes, trainer }] = risky;
    const killer = top(fallen.map(f => f.foe).filter(Boolean))[0] ?? trainer ?? foes[0];
    out.push(["bad", `가장 위험했던 전투는 ${wave}웨이브${killer ? `의 ${killer}` : ""}입니다. ${fallen.length}마리(${names(fallen)})가 쓰러졌습니다.`]);
  }
  const slow = Object.entries(run.waves).filter(([w, e]) => !e.trainer && e.turns >= 8 && e.foes.length && w !== risky?.[0] && Number(w) !== loss?.wave).sort((a, b) => b[1].turns - a[1].turns)[0];
  if (slow) out.push(["tip", `${slow[0]}웨이브 ${slow[1].foes[0]}에게 ${slow[1].turns}턴이 걸렸습니다. 이런 상대에게 통하는 공격 타입을 하나 더 갖추면 PP와 체력을 아낄 수 있습니다.`]);

  // 상점
  const shop = shopStats(run);
  for (const m of shop.misses.slice(0, 3)) {
    out.push(["bad", `${m.wave}웨이브 보상: ${m.picked.name}(${m.picked.score}점) 대신 ${m.best.name}(${m.best.score}점)이 있었습니다.`]);
  }
  if (shop.weakOffers >= 10 && shop.rerolls <= shop.weakOffers / 10 && run.unit && run.money >= run.unit * 6) {
    out.push(["bad", `50점 이상의 보상이 없던 상점이 ${shop.weakOffers}번이었는데 리롤은 ${shop.rerolls}번뿐이었습니다. 돈이 넉넉할 때는 리롤로 좋은 도구를 노리세요.`]);
  }
  const ignored = Object.values(run.waves).filter(e => e.shop?.advised && !e.shop.rerolls);
  const peak = Math.max(0, ...Object.values(run.waves).map(e => e.shop?.money ?? 0));
  if (ignored.length >= 10) out.push([run.result === "win" ? "tip" : "bad", `리롤을 권한 상점 ${ignored.length}번에서 리롤하지 않았습니다. 소지금은 최고 ${money(peak)}까지 쌓였으니, 중반부터 나눠 쓰면 더 안정적입니다.`]);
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
