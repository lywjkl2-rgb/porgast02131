import { endlessRole, FINAL_WAVE, milestones, readTokens, tokenMultipliers } from "./endless.js";
import { DRAGON, finalPrep, LAST_TERA_FROM } from "./boss.js";
import { analyzeTeam, bestPairing, MAX_SPLICED, PARTY_MAX, rankFusions, readMember, splicerPlan } from "./fusion.js";
import { CLASSIC, CLASSIC_WAVES, currentStage, ENDLESS, ENDLESS_BUILDS, ENDLESS_ROLES, nextDanger, SOURCES } from "./guide.js";
import { allFaints, review, shopStats } from "./review.js";
import { adviseLearn, adviseShop } from "./shop.js";
import css from "./style.css";
import { defenseProfile, TYPE_COLORS, TYPE_NAMES } from "./types.js";

const STORAGE_KEY = "pokerogue-assistant";
const REFRESH_MS = 700;

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const badge = t => (t in TYPE_NAMES ? `<span class="t" style="background:${TYPE_COLORS[t]}">${TYPE_NAMES[t]}</span>` : "");
const badges = types => types.map(badge).join(" ");

// ---------- 상점 ----------

const TIERS = ["커먼", "그레이트", "울트라", "로그", "마스터", "럭셔리"];
const won = v => `₽${v.toLocaleString("en-US")}`;

const moveLabel = m => `<b>${esc(m.name)}</b> ${badge(m.type)}${m.category === 2 ? " 변화" : m.power > 1 ? ` 위력 ${m.power}` : ""}`;

/** 상점에서 기술을 권할 때 붙는 한 줄 */
function swapLine(swap) {
  if (!swap) return "";
  if (!swap.forget) return `<div class="swap">빈 기술 칸에 배웁니다</div>`;
  return `<div class="swap">${swap.status ? "배운다면 잊을 기술" : "잊을 기술"}: ${moveLabel(swap.forget)}</div>`;
}

function learnView(data) {
  const verdict = data.status
    ? "변화 기술은 점수로 비교하기 어렵습니다. 효과가 필요할 때만 배우세요."
    : data.learn ? `배우는 편이 좋습니다 (공격 범위와 위력 ${Math.round(data.gain * 100)}% 상승).` : "배우지 않는 편이 낫습니다. 지금 기술보다 나은 점이 적습니다.";
  return `<h3>${esc(data.name)}의 새 기술</h3>
    <p>${moveLabel(data.move)}</p><p>${verdict}</p>
    ${data.forget ? `<p>${data.learn ? "잊을 기술" : "그래도 배운다면 잊을 기술"}: ${moveLabel(data.forget)}</p>` : ""}
    <p class="muted">위력, 명중률, 자기 타입, 공격 능력치, 타입 다양성으로 비교합니다. 특성과 추가 효과는 직접 확인하세요.</p>`;
}

const times = v => `×${Number(v.toFixed(2))}`;

/** 최종 보스 준비. from: 이 웨이브부터 보여 준다. */
function finalPrepView(scene, from = LAST_TERA_FROM - 1) {
  const prep = finalPrep(scene);
  if (!prep || prep.wave < from) return "";
  const { members, teraUsed, guarded, teraGuards } = prep;
  const tera = teraUsed === null
    ? `<p>테라스탈은 10웨이브마다 한 번입니다. <b>191~200웨이브에서도 한 번뿐</b>이라 195 라이벌에게 쓰면 200웨이브에서는 쓸 수 없습니다.</p>`
    : teraUsed
      ? `<p class="warn">이번 구간의 테라스탈을 이미 썼습니다. 200웨이브까지 다시 쓸 수 없습니다.</p>`
      : `<p class="warn"><b>테라스탈 1회 남음.</b> 200웨이브까지 회복되지 않습니다. ${prep.wave < 200 ? "최종 보스용으로 아끼세요." : "2페이즈의 다이맥스포에 맞춰 쓰세요."}</p>`;
  const advice = guarded ? ""
    : teraGuards.length && !teraUsed ? `<p>타입만으로 받아낼 멤버는 없습니다. ${esc(teraGuards.join("·"))}의 테라스탈이 유일한 대비책입니다.</p>`
      : `<p class="warn">다이맥스포를 반감·무효로 받을 방법이 없습니다. 강철·페어리 포켓몬을 넣거나${teraUsed ? "" : " 테라피스 페어리·강철을 고르고"} 스페셜가드를 챙기세요.</p>`;
  return `<h3>최종 보스 준비</h3>${tera}
    <p>2페이즈 주력기 <b>다이맥스포</b> ${badge(DRAGON)}를 받는 배율입니다.</p>
    ${members.map(m => `<div class="line"><b>${esc(m.name)}</b> ${times(m.plain * m.boost)}${m.boost > 1 ? ` <span class="muted">Lv.${m.level}</span>` : ""}${
      teraUsed ? "" : `<span class="end">테라 ${badge(m.tera)} ${times(m.withTera * m.boost)}</span>`}</div>`).join("")}
    ${advice}
    <p class="muted">레벨이 200을 넘으면 더 아프게 맞습니다. 2페이즈 보스는 턴마다 도구를 하나씩 빼앗으므로 부활의씨앗은 끝까지 남는다는 보장이 없습니다.</p>`;
}

function shopView(scene) {
  const learning = adviseLearn(scene);
  if (learning) return learnView(learning);
  const data = adviseShop(scene);
  if (!data) return `${finalPrepView(scene)}<p class="muted">전투에서 이겨 보상을 고르는 화면이 되면 추천이 표시됩니다. 새 기술을 배울 때는 잊을 기술을 알려 줍니다.</p>`;
  const to = t => (t ? ` → ${esc(t)}` : "");
  return `<h3>보상 추천</h3>
    ${data.rewards.map((r, i) => `<div class="row"><div class="line">${i === 0 && r.score >= 30 ? `<span class="pick">추천</span>` : ""}
      <b>${esc(r.name)}</b>${to(r.target)}<span class="end">${r.score}점</span></div>
      <div class="muted">왼쪽에서 ${r.index + 1}번째 · ${TIERS[r.tier] ?? ""} · ${esc(r.reason)}</div>${swapLine(r.swap)}</div>`).join("")}
    ${data.reroll ? `<p class="${data.reroll.reroll ? "warn" : "muted"}">${data.reroll.text}</p>` : ""}
    <h3>유료 상점</h3>
    ${data.plan.map(p => `<div class="line"><b>${esc(p.name)}</b>${to(p.target)} <span class="muted">${esc(p.reason)}</span><span class="end">${won(p.cost)}</span></div>`).join("")
      || `<p>지금 꼭 살 것은 없습니다. 돈을 아끼세요.</p>`}
    ${data.plan.length ? `<p class="warn">보상을 고르면 상점이 닫힙니다. 유료 물건을 먼저 사세요.</p>` : ""}
    ${finalPrepView(scene)}
    <p class="muted">에이스는 레벨과 능력치가 가장 높은 ${esc(data.carry)} 기준입니다. 점수는 공략의 우선순위에 웨이브와 파티 상태를 더한 참고값입니다.</p>`;
}

// ---------- 공략 ----------

const tipList = tips => tips.map(([kind, text]) =>
  `<div class="row"><span class="src ${kind}">${kind === "game" ? "게임 확인" : "커뮤니티"}</span> ${esc(text)}</div>`).join("");

function stagesView(stages, wave) {
  const now = wave ? currentStage(stages, wave) : null;
  return stages.map(s => `<details data-key="${s.from}-${s.to}"${s === now || (!now && s === stages[0]) ? " open" : ""}>
    <summary>${s.from}~${s.to} ${esc(s.title)}${s === now ? ` <span class="pick">지금</span>` : ""}</summary>${tipList(s.tips)}</details>`).join("");
}

function classicView(scene, wave) {
  const next = wave ? CLASSIC_WAVES.filter(w => w.wave >= wave) : CLASSIC_WAVES;
  return `${wave ? finalPrepView(scene, 165) : ""}${stagesView(CLASSIC, wave)}
    <h3>${wave ? "남은 고정 배틀" : "고정 배틀"}</h3>
    ${next.map(w => `<div class="line"><span class="${w.hard ? "warn" : "muted"}">${w.wave}</span> ${esc(w.name)}
      <span class="end muted">${w.reward ? `보상 ${w.reward}` : ""}</span></div>`).join("")}`;
}

const buildCard = b => `<details data-key="build-${b.id}"><summary>${esc(b.title)}</summary>
    <p><b>${esc(b.pick)}</b></p>
    <h4>만드는 법</h4>${tipList(b.steps)}
    <h4>최종 기술 배치와 얻는 법</h4>
    ${b.sets.map(s => `<div class="row"><b>${esc(s.name)}</b>${s.note ? ` <span class="muted">${esc(s.note)}</span>` : ""}
      ${s.moves.map(([name, , how]) => `<div class="line">${esc(name)}<span class="end muted">${esc(how)}</span></div>`).join("")}</div>`).join("")}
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
      ${ENDLESS_ROLES.map(r => `<div class="row"><div class="line"><b>${r.role}</b> ${esc(r.pick)}</div><div class="muted">${esc(r.detail)}</div></div>`).join("")}
      <h3>보스 처리·도주 포켓몬 만들기</h3>
      ${ENDLESS_BUILDS.map(buildCard).join("")}
      ${wave ? endlessStatus(scene, members) : ""}`}
    <h3>출처</h3>
    <p class="muted">‘게임 확인’은 게임 소스 v1.12 기준, ‘커뮤니티’는 아래 공략의 의견입니다. 공략별 승률 통계는 공개된 것이 없습니다.</p>
    ${SOURCES.map(([label, url]) => `<div><a href="${url}" target="_blank" rel="noreferrer">${esc(label)}</a></div>`).join("")}`;
}

// ---------- 융합 ----------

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
  // GREAT/MASTER 등급: 게임의 보상 풀 정의 기준
  const source = mode.isSplicedOnly
    ? "이 모드에서는 쐐기가 그레이트 등급 보상입니다."
    : mode.isEndless
      ? "이 모드에서는 쐐기가 마스터 등급 보상입니다."
      : "";
  return `<h3>유전자쐐기</h3>
    <div class="stepper"><span>목표 융합체</span><button data-step="-1" aria-label="줄이기">−</button>
      <output>${target}마리</output><button data-step="1" aria-label="늘리기">+</button></div>
    <p>현재 융합체 ${plan.fused}마리 · <b>더 필요한 쐐기 ${plan.splicers}개</b></p>
    ${plan.morePokemon ? `<p>재료로 미융합 포켓몬을 ${plan.morePokemon}마리 더 잡아야 합니다.</p>` : ""}
    ${plan.catches ? `<p class="warn">직접 융합은 ${MAX_SPLICED}마리가 한계입니다. 나머지 1마리는 이미 융합된 야생 포켓몬을 잡아야 합니다.</p>` : ""}
    <p class="${plan.canAppear ? "muted" : "warn"}">${
      plan.canAppear
        ? `파티에 미융합이 ${plan.free}마리 있어 보상에 쐐기가 나올 수 있습니다. ${source}`
        : "지금은 보상에 쐐기가 나오지 않습니다. 파티에 미융합 포켓몬이 2마리 이상 있어야 합니다."
    }</p>
    ${mode.isSplicedOnly ? `<p>이 모드는 스타터와 야생 포켓몬이 처음부터 융합되어 있습니다. 조합을 바꾸려면 파티 메뉴의 ‘융합 해제’로 미융합 2마리를 만든 뒤 쐐기를 쓰세요. 해제하면 재료 쪽 포켓몬은 사라집니다.</p>` : ""}
    <h3>융합 조합 순위</h3>
    <p class="muted">본체 ← 재료 순서입니다. 쐐기를 쓸 때 본체를 먼저 고르세요. 레벨·성격·패시브·첫 타입은 본체, 특성·둘째 타입은 재료를 따릅니다.</p>
    ${ranked.map(fusionRow).join("") || `<p class="muted">융합할 수 있는 포켓몬이 2마리 이상 필요합니다.</p>`}
    <p class="muted">점수는 종족값(낮은 쪽 공격 제외)과 방어 상성만으로 매긴 참고값입니다. 특성과 기술 궁합은 직접 확인하세요.</p>`;
}

// ---------- 최종 덱 ----------

function deckView(scene, members, target) {
  if (!members.length) return `<p class="muted">런을 시작하면 파티를 분석합니다.</p>`;
  const plan = splicerPlan(members, target);
  const count = Math.min(plan.splicers, Math.floor(plan.free / 2));
  const best = bestPairing(members, count, scene.gameMode.isSplicedOnly);
  const kept = members.filter(m => m.fused);
  const teamTypes = [...best.fusions.map(f => f.types), ...best.solos.map(m => m.types), ...kept.map(m => m.types)];
  const attacks = members.flatMap(m => m.moves).filter(m => m.category !== 2 && !m.hasAttr("FixedDamageAttr"));
  const { shared, uncovered } = analyzeTeam(teamTypes, attacks.map(m => m.type));
  const solo = m => `<div class="row line"><b>${esc(m.name)}</b> ${badges(m.types)}
    <span class="end muted">${m.fused ? "융합 완료" : "미융합"}</span></div>`;
  return `<h3>지금 파티로 만들 수 있는 최종 덱</h3>
    <p class="muted">쐐기 ${count}개를 쓰면 ${teamTypes.length}마리가 되고 ${PARTY_MAX - teamTypes.length}칸이 빕니다. 목표 수는 융합 탭에서 바꿉니다.</p>
    ${best.fusions.map(fusionRow).join("")}${kept.map(solo).join("")}${best.solos.map(solo).join("")}
    <h3>겹치는 약점</h3>
    ${shared.map(s => `<div class="line">${badge(s.type)} 약점 ${s.weak}마리 · 반감/무효 ${s.safe}마리</div>`).join("") || `<p>2마리 이상 겹치는 약점이 없습니다.</p>`}
    ${[...best.solos, ...kept].map(m => [m, defenseProfile(m.types).quad]).filter(([, q]) => q.length)
      .map(([m, q]) => `<div class="warn">${esc(m.name)} 4배 약점 ${badges(q)}</div>`).join("")}
    <h3>약점을 찌를 기술이 없는 타입</h3>
    <p>${badges(uncovered) || "없음"}</p>
    <p class="muted">현재 파티가 가진 기술의 기본 타입 기준입니다. 융합하면 두 포켓몬의 기술 중 4개만 남깁니다.</p>`;
}

// ---------- 엔드리스 ----------

function endlessStatus(scene, members) {
  const wave = scene.currentBattle?.waveIndex ?? 1;
  const next = milestones(wave);
  const tokens = readTokens(scene);
  const mult = tokenMultipliers(tokens);
  const roles = members.flatMap(m => m.moves.map(move => ({ m, move, role: endlessRole(move) }))).filter(x => x.role);
  return `<h3>다음 일정</h3>
    <div class="line">적 토큰 추가 <span class="end">${next.token.wave}웨이브 · ${next.token.draws}종 × ${next.token.stacks}개</span></div>
    <div class="line">무한다이노 보스 <span class="end">${next.minorBoss}웨이브</span></div>
    <div class="line">무한다이맥스 보스 <span class="end">${next.majorBoss}웨이브</span></div>
    <div class="line">엔드리스 종료 <span class="end">${FINAL_WAVE}웨이브</span></div>
    <h3>적 토큰</h3>
    <p>적이 주는 피해 ×${mult.enemyDamage.toFixed(2)} · <b>내 공격 피해 ×${mult.myDamage.toFixed(2)}</b></p>
    ${tokens.map(t => `<div class="line">${esc(t.name)}<span class="end">${t.stacks}개</span></div>`).join("") || `<p class="muted">아직 없습니다.</p>`}
    <h3>피해 감소 토큰을 무시하는 기술</h3>
    ${roles.map(x => `<div class="line"><b>${esc(x.move.name)}</b> ${esc(x.m.name)}<span class="end">${x.role}</span></div>`).join("")
      || `<p class="warn">파티에 없습니다. 웨이브가 오를수록 일반 공격은 약해지므로 HP 절반(분노의앞니 계열)이나 반사(메탈버스트 계열) 기술을 준비하세요.</p>`}`;
}

// ---------- 기록 ----------

const RESULTS = { win: "클리어", loss: "패배" };
const KINDS = { good: "잘한 점", bad: "아쉬운 점", tip: "다음에 해볼 것" };
const day = t => new Date(t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function waveRow([wave, e]) {
  const picked = e.shop?.picked;
  return `<div class="row"><div class="line"><b>${wave}</b> ${esc(e.trainer ?? (e.event ? "이벤트" : e.foes.join(", ") || "-"))}
      <span class="end muted">${e.turns ? `${e.turns}턴` : ""}</span></div>
    ${e.faints.map(f => `<div class="warn">${esc(f.name)} 쓰러짐${f.foe ? ` · ${esc(f.foe)}${f.move ? `의 ${esc(f.move)}` : ""}` : f.ally ? ` · 아군 ${esc(f.ally)}의 공격` : f.event ? " · 이벤트" : ""}</div>`).join("")}
    ${e.paid ? `<div class="muted">이벤트에서 ${won(e.paid)} 사용</div>` : ""}
    ${e.shop?.options.length && !picked ? `<div class="muted">보상을 고르지 않음</div>` : ""}
    ${picked ? `<div class="muted">보상 ${esc(picked.name)}${e.shop.rerolls ? ` · 리롤 ${e.shop.rerolls}번` : ""}</div>` : ""}
    ${e.shop?.fusion ? `<div class="muted">융합 ${esc(e.shop.fusion.base)} ← ${esc(e.shop.fusion.material)} ${badges(e.shop.fusion.after)}</div>` : ""}
    ${e.shop?.bought.length ? `<div class="muted">구매 ${e.shop.bought.map(b => `${esc(b.name)} ${won(b.cost)}`).join(", ")}</div>` : ""}</div>`;
}

function historyView(recorder, state) {
  if (!recorder) return `<p class="muted">기록을 불러오는 중입니다.</p>`;
  const runs = [...recorder.runs].sort((a, b) => b.updated - a.updated);
  if (!runs.length) return `<p class="muted">아직 기록이 없습니다. 어시스턴트를 켠 채로 플레이하면 자동으로 기록됩니다.</p>`;
  const run = runs.find(r => r.id === state.run) ?? recorder.current ?? runs[0];
  const status = r => (r.result ? RESULTS[r.result] : r === recorder.current ? "진행 중" : "중단");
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
      const list = notes.filter(n => n[0] === kind);
      return list.length ? `<h3>${title}</h3>${list.map(n => `<div class="row">${esc(n[1])}</div>`).join("")}` : "";
    }).join("") || `<p class="muted">피드백할 만큼 기록이 쌓이지 않았습니다.</p>`}
    <h3>마지막 파티</h3>
    ${run.party.map(p => `<div class="line"><b>${esc(p.name)}</b> ${badges(p.types)}${p.carry ? ` <span class="pick">에이스</span>` : ""}<span class="end">Lv.${p.level}</span></div>`).join("")}
    <details data-key="waves"><summary>웨이브별 기록 (${waves.length})</summary>${waves.map(waveRow).join("")}</details>
    <div class="toggle"><button data-act="copy" data-id="${run.id}">${state.note ?? "기록 복사"}</button>
      <button data-act="delete" data-id="${run.id}">${state.confirm === run.id ? "한 번 더 누르면 삭제" : "이 기록 삭제"}</button></div>
    <h3>모든 런 (${runs.length})</h3>
    ${runs.map(r => `<button class="run" data-run="${r.id}" aria-pressed="${r === run}">${esc(r.modeName)} ${r.wave}웨이브 · ${status(r)}<span>${day(r.updated)}</span></button>`).join("")}
    <p class="muted">어시스턴트가 켜져 있는 동안만 기록하며, 이 기기의 브라우저에만 저장합니다(최근 30런). 피드백의 보상 점수는 상점 탭과 같은 참고값입니다.</p>`;
}

// ---------- 셸 ----------

const TABS = { shop: "상점", guide: "공략", fusion: "융합", deck: "최종 덱", history: "기록" };

function loadState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}

/**
 * 화면 크기에 맞는 패널 위치.
 * - 넓은 가로 화면(태블릿, PC): 오른쪽에 자리를 만들어 게임과 나란히
 * - 터치 버튼이 없는 좁은 창: 아래쪽에 자리를 만든다
 * - 폰: 세로는 게임 화면과 조작 버튼 사이, 가로는 오른쪽 위에 겹친다
 */
export function planLayout(w, h, touchControls) {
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

export function mountOverlay(getScene, getRecorder) {
  const state = { tab: "shop", open: false, target: MAX_SPLICED, x: 8, y: 8, ...loadState() };
  if (!(state.tab in TABS)) state.tab = "shop";
  const save = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, guide: undefined, run: undefined, confirm: undefined, note: undefined }));
    } catch {
      // 저장소를 못 쓰면 설정만 유지되지 않는다.
    }
  };

  const host = document.createElement("div");
  host.id = "pokerogue-assistant";
  host.style.cssText = "position:fixed;inset:0;z-index:2147483000;pointer-events:none;touch-action:auto";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${css}</style>
    <button class="fab" aria-label="어시스턴트 열기" title="어시스턴트 (H)">도움</button>
    <section class="panel" hidden><nav role="tablist">${Object.entries(TABS)
      .map(([id, label]) => `<button role="tab" data-tab="${id}">${label}</button>`).join("")}
      <button class="close" aria-label="닫기" title="닫기 (H)">×</button></nav><main></main><footer></footer></section>`;
  document.body.append(host);

  // 패널 터치가 게임 입력으로 새지 않게 한다.
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel", "pointerdown", "pointerup", "pointermove",
    "mousedown", "mouseup", "mousemove", "click", "wheel"]) {
    host.addEventListener(type, e => e.stopPropagation());
  }

  const fab = root.querySelector(".fab");
  const panel = root.querySelector(".panel");
  const main = root.querySelector("main");
  const status = root.querySelector("footer");
  let lastHtml = "";

  // 패널 자리만큼 body에 여백을 두면 게임(Phaser FIT)이 남은 공간에 맞춰 다시 그려진다.
  let docked = "";
  function dock(side, size) {
    const next = side ? `${side}:${size}` : "";
    if (next === docked) return;
    docked = next;
    const { style } = document.body;
    for (const name of ["padding-right", "padding-bottom"]) style.removeProperty(name);
    if (side) style.setProperty(`padding-${side}`, `${size}px`, "important");
    window.dispatchEvent(new Event("resize"));
  }

  function layout() {
    const { innerWidth: w, innerHeight: h } = window;
    fab.style.left = `${Math.max(0, Math.min(state.x, w - 44))}px`;
    fab.style.top = `${Math.max(0, Math.min(state.y, h - 44))}px`;
    const buttons = [...document.querySelectorAll("#touchControls [data-key]")]
      .map(b => b.getBoundingClientRect()).filter(r => r.width);
    const place = planLayout(w, h, buttons.length > 0);
    dock(state.open ? place.dock : null, place.size);
    panel.classList.toggle("wide", place.dock !== null);

    let { left, top, width } = place;
    if (place.belowCanvas) {
      const canvas = document.querySelector("#app canvas")?.getBoundingClientRect();
      if (canvas && canvas.bottom < h * 0.6) top = canvas.bottom + 4;
    }
    // 열어 둔 채로 플레이할 수 있도록 조작 버튼 바로 위에서 끝낸다.
    let bottom = h - 4;
    for (const r of buttons) {
      if (r.right > left && r.left < left + width && r.top > top + 100) bottom = Math.min(bottom, r.top - 6);
    }
    Object.assign(panel.style, { left: `${left}px`, width: `${width}px`, top: `${top}px`, maxHeight: `${bottom - top}px` });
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

  // 게임이 멈췄을 때 스크린샷만으로 어디서 멈췄는지 알 수 있게 한다.
  let lastError = "";
  const noteError = e => {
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
      // 다시 그려도 사용자가 펼치거나 접은 구간은 유지한다.
      const opened = new Map([...main.querySelectorAll("details")].map(d => [d.dataset.key, d.open]));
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

  root.querySelector("nav").addEventListener("click", e => {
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
  main.addEventListener("click", e => {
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
    const { key, ...run } = recorder.runs.find(r => r.id === id);
    const show = note => {
      state.note = note;
      render();
      setTimeout(() => {
        state.note = null;
        render();
      }, 2000);
    };
    Promise.resolve(navigator.clipboard?.writeText(JSON.stringify(run)) ?? Promise.reject())
      .then(() => show("복사했습니다"), () => show("복사하지 못했습니다"));
  }

  // 버튼: 짧게 누르면 열기, 끌면 이동
  let drag = null;
  fab.addEventListener("pointerdown", e => {
    drag = { dx: e.clientX - fab.offsetLeft, dy: e.clientY - fab.offsetTop, x: e.clientX, y: e.clientY, moved: false };
    fab.setPointerCapture(e.pointerId);
  });
  fab.addEventListener("pointermove", e => {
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

  // 누른 버튼에 포커스가 남으면 게임용 스페이스·엔터가 그 버튼을 다시 누른다.
  root.addEventListener("click", () => root.activeElement?.blur());

  // H는 게임이 쓰지 않는 키다. 한글 입력 상태에서도 되도록 code로 비교한다.
  window.addEventListener("keydown", e => {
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
