import { predictBattle } from "./battle.js";
import { endlessRole, FINAL_WAVE, milestones, readTokens, tokenMultipliers } from "./endless.js";
import { analyzeTeam, bestPairing, MAX_SPLICED, PARTY_MAX, rankFusions, readMember, splicerPlan } from "./fusion.js";
import css from "./style.css";
import { defenseProfile, TYPE_COLORS, TYPE_NAMES } from "./types.js";

const STORAGE_KEY = "pokerogue-assistant";
const REFRESH_MS = 700;

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const badge = t => (t in TYPE_NAMES ? `<span class="t" style="background:${TYPE_COLORS[t]}">${TYPE_NAMES[t]}</span>` : "");
const badges = types => types.map(badge).join(" ");
const range = (a, b) => (a === b ? `${a}` : `${a}~${b}`);
const percent = (v, max) => {
  const p = (v / max) * 100;
  return p >= 1000 ? "999+" : p < 10 ? p.toFixed(1) : String(Math.round(p));
};

// ---------- 전투 ----------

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
    case "status": return `<span class="muted">변화 기술</span>`;
    case "random": return `<span class="muted">위력이 무작위라 예측 불가</span>`;
    case "immune": return `<span class="muted">효과 없음</span>`;
    case "counter": return `받은 피해의 ${r.multiplier}배`;
    case "ohko": return r.fails ? `<span class="warn">상대 레벨이 높아 실패</span>` : `<span class="maybe">일격기</span>`;
    case "error": return `<span class="warn">계산 실패</span>`;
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
  const targets = data.targets.map(t => {
    const p = defenseProfile(t.types);
    return `<div class="row"><div class="line"><b>${esc(t.name)}</b> Lv.${t.level} ${badges(t.types)}
      <span class="end">HP ${percent(t.hp, t.maxHp)}%${t.shields ? ` · 실드 ${t.shields}` : ""}</span></div>
      <div class="line"><span class="muted">약점</span> ${badges([...p.quad, ...p.weak]) || "없음"}</div>
      <div class="muted">${t.ability ? `특성 ${esc(t.ability)}` : "특성 미확인 (예측에 반영 안 됨)"}</div></div>`;
  });
  const users = data.users.map(u => `<h3>${esc(u.name)}의 기술</h3>${u.moves.map(m => `
    <div class="row"><div class="line">${badge(m.type)} <b>${esc(m.name)}</b>
      <span class="end muted">${m.accuracy > 0 ? `명중 ${m.accuracy} · ` : ""}PP ${m.ppLeft}</span></div>
      ${m.results.map((r, i) => `<div>${data.targets.length > 1 ? `<span class="muted">→ ${esc(data.targets[i].name)}</span> ` : ""}${resultLine(r, data.targets[i])}</div>`).join("")}
    </div>`).join("")}`);
  return targets.join("") + users.join("")
    + `<p class="muted">비율은 최대 HP 기준입니다. 빗나감과 급소는 N타 계산에 넣지 않았습니다.</p>`;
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
    <h3>약점을 찌를 기술이 없는 타입</h3>
    <p>${badges(uncovered) || "없음"}</p>
    <p class="muted">현재 파티가 가진 기술의 기본 타입 기준입니다. 융합하면 두 포켓몬의 기술 중 4개만 남깁니다.</p>`;
}

// ---------- 엔드리스 ----------

function endlessView(scene, members) {
  if (!scene.gameMode.isEndless) return `<p class="muted">엔드리스 모드에서만 표시됩니다.</p>`;
  const wave = scene.currentBattle?.waveIndex ?? 1;
  const next = milestones(wave);
  const tokens = readTokens(scene);
  const mult = tokenMultipliers(tokens);
  const roles = members.flatMap(m => m.moves.map(move => ({ m, move, role: endlessRole(move) }))).filter(x => x.role);
  return `<h3>${wave}웨이브</h3>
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

// ---------- 셸 ----------

const TABS = { battle: "전투", fusion: "융합", deck: "최종 덱", endless: "엔드리스" };

function loadState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}

export function mountOverlay(getScene) {
  const state = { tab: "battle", open: false, target: MAX_SPLICED, x: 8, y: 8, ...loadState() };
  if (!(state.tab in TABS)) state.tab = "battle";
  const save = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // 저장소를 못 쓰면 설정만 유지되지 않는다.
    }
  };

  const host = document.createElement("div");
  host.id = "pokerogue-assistant";
  host.style.cssText = "position:fixed;inset:0;z-index:2147483000;pointer-events:none;touch-action:auto";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${css}</style>
    <button class="fab" aria-label="어시스턴트 열기">도움</button>
    <section class="panel" hidden><nav role="tablist">${Object.entries(TABS)
      .map(([id, label]) => `<button role="tab" data-tab="${id}">${label}</button>`).join("")}
      <button class="close" aria-label="닫기">×</button></nav><main></main></section>`;
  document.body.append(host);

  // 패널 터치가 게임 입력으로 새지 않게 한다.
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel", "pointerdown", "pointerup", "pointermove",
    "mousedown", "mouseup", "mousemove", "click", "wheel"]) {
    host.addEventListener(type, e => e.stopPropagation());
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
    // 세로: 게임 화면 바로 아래 / 가로: 오른쪽 위
    const top = portrait && canvas && canvas.bottom < h * 0.6 ? canvas.bottom + 4 : 4;
    const width = portrait ? w - 8 : Math.min(330, w * 0.45);
    const left = w - 4 - width;
    // 열어 둔 채로 플레이할 수 있도록 조작 버튼 바로 위에서 끝낸다.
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
      // 턴이 진행되는 동안에는 마지막 예측을 그대로 보여준다.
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
    const step = Number(e.target.closest("[data-step]")?.dataset.step);
    if (step) {
      state.target = Math.max(1, Math.min(PARTY_MAX, state.target + step));
      sync();
    }
  });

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

  window.addEventListener("resize", layout);
  setInterval(() => {
    if (state.open && !document.hidden) {
      layout();
      render();
    }
  }, REFRESH_MS);
  sync();
}
