// 사용법: npm run test:e2e -- <pokerogue dist 경로>
// 실제 게임 빌드를 모바일 화면으로 띄워 한 웨이브를 이긴 뒤, 보상 화면의 추천과 공략 탭을 확인한다.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { DEVICES, launch } from "./harness.mjs";

const dist = process.argv[2];
assert(dist, "포켓로그 dist 경로가 필요합니다");
const device = process.argv.find(a => a.startsWith("--device="))?.slice(9) ?? "phone";
assert(device in DEVICES, `--device는 ${Object.keys(DEVICES).join(", ")} 중 하나`);
const docks = !["phone", "landscape"].includes(device);
const out = new URL("./out/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
// 게임이 켜진 뒤 북마클릿으로 실행하는 경우
const bookmarklet = process.argv.includes("--bookmarklet");
const { page, errors, inject, close } = await launch(dist, { device, bookmarklet });
const shot = name => page.screenshot({ path: `${out}${device}-${name}.png` });
const phase = () => page.evaluate(() => window.__scene?.phaseManager?.getCurrentPhase?.()?.phaseName);

/** 원하는 페이즈가 될 때까지 A 버튼(대사 넘기기)을 누른다. */
async function advanceTo(name, ms = 60000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    last = await phase();
    if (last === name) return;
    if (!last) {
      // 로딩 중에 키를 누르면 게임 쪽 입력 초기화 전이라 오류가 난다.
      await page.waitForTimeout(200);
      continue;
    }
    // 교체 여부를 묻는 창에서는 B(취소)
    await page.keyboard.press(/Switch/.test(last) ? "Backspace" : "Space", { delay: 60 });
    await page.waitForTimeout(150);
  }
  await shot("stuck");
  throw new Error(`${name} 대기 시간 초과 (현재 ${last})`);
}

try {
  await advanceTo("TitlePhase");
  // 엔드리스를 시작한다: 한카리아스, 핫삼, 리자몽, 잠만보
  await page.evaluate(() => {
    const scene = window.__scene;
    const phase = scene.phaseManager.getCurrentPhase();
    phase.gameMode = 1;
    phase.end();
  });
  await page.waitForFunction(() => window.__scene.phaseManager.getCurrentPhase()?.phaseName === "SelectStarterPhase");
  await page.evaluate(() => {
    const scene = window.__scene;
    // 대상 선택이 끼지 않도록 싱글 배틀로 고정
    scene.getDoubleBattleChance = () => 1e9;
    scene.gameSpeed = 5;
    scene.ui.setMode(0);
    scene.sessionSlotId = 4;
    scene.phaseManager.getCurrentPhase().initBattle([445, 212, 6, 143].map(speciesId => ({
      speciesId, shiny: false, variant: 0, formIndex: 0, abilityIndex: 0, passive: false, nature: 0, pokerus: false,
      ivs: [31, 31, 31, 31, 31, 31]
    })));
  });
  await advanceTo("CommandPhase");
  // 몸통박치기, 지진, 분노의앞니, 기관총
  await page.evaluate(() => {
    for (const p of window.__scene.getPlayerParty()) [33, 89, 162, 331].forEach((id, i) => p.setMove(i, id));
  });

  if (bookmarklet) {
    const nativeCall = await page.evaluateHandle(() => Function.prototype.call);
    await inject();
    await inject(); // 두 번 눌러도 하나만 뜬다
    await page.waitForFunction(call => Function.prototype.call === call, nativeCall, { timeout: 5000 });
    assert.equal(await page.locator("#pokerogue-assistant").count(), 1);
  }
  await page.getByRole("button", { name: "어시스턴트 열기" }).click();
  const panel = page.locator("#pokerogue-assistant main");
  await panel.getByText("보상을 고르는 화면이 되면").waitFor();

  // 넓은 화면에서는 게임과 나란히 놓이고, 닫으면 게임이 원래 크기로 돌아온다. H 키로 여닫는다.
  const boxes = () => page.evaluate(() => {
    const box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
    return { canvas: box(document.querySelector("#app canvas")), panel: box(document.querySelector("#pokerogue-assistant").shadowRoot.querySelector(".panel")) };
  });
  await page.waitForTimeout(800);
  const opened = await boxes();
  await page.keyboard.press("h");
  await page.waitForTimeout(800);
  assert.equal(await panel.isVisible(), false);
  const closed = await boxes();
  await page.keyboard.press("h");
  await page.waitForTimeout(800);
  assert.deepEqual(await boxes(), opened);
  console.log(`${device}: 열림 ${JSON.stringify(opened)} 닫힘 ${JSON.stringify(closed.canvas)}`);
  if (docks) {
    const [c, p] = [opened.canvas, opened.panel];
    assert(c[2] <= p[0] || c[3] <= p[1], "패널이 게임 화면을 가림");
    assert(c[0] >= 0 && c[1] >= 0 && c[2] - c[0] > 300, "게임 화면이 창을 벗어나거나 너무 작음");
    const { width, height } = page.viewportSize();
    const full = Math.min(width, (height * 16) / 9);
    assert(Math.abs(closed.canvas[2] - closed.canvas[0] - full) <= 2, "닫은 뒤 게임 크기가 복구되지 않음");
  }

  // 패널이 조작 버튼을 가리지 않는다
  const covered = await page.evaluate(() => {
    const p = document.querySelector("#pokerogue-assistant").shadowRoot.querySelector(".panel").getBoundingClientRect();
    return [...document.querySelectorAll("#touchControls [data-key]")].filter(b => {
      const r = b.getBoundingClientRect();
      return r.width && r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top;
    }).map(b => b.dataset.key);
  });
  assert.deepEqual(covered, []);

  // 패널을 눌러도 게임 입력으로 새지 않는다
  const cursor = () => page.evaluate(() => [window.__scene.ui.mode, window.__scene.ui.getCursor?.()]);
  const before = await cursor();
  for (const tab of ["공략", "융합", "최종 덱", "기록"]) {
    await page.getByRole("tab", { name: tab }).click();
    await page.waitForTimeout(150);
    await shot(tab);
    console.log(`--- ${tab}\n${await panel.innerText()}`);
  }
  assert.deepEqual(await cursor(), before);
  await page.getByRole("tab", { name: "공략" }).click();
  await page.getByRole("button", { name: "엔드리스" }).click();
  for (const title of ["소금절이몬", "저주몬", "합체형 보스 처리", "도주몬"]) {
    await panel.getByText(`${title} 만들기`, { exact: true }).click();
    await panel.locator("details[open]", { hasText: `${title} 만들기` }).getByText("최종 기술 배치와 얻는 법").scrollIntoViewIfNeeded();
    await shot(`build-${title}`);
  }
  await page.getByRole("button", { name: "클래식" }).click();
  await panel.getByText("라이벌 6").waitFor();
  await page.getByRole("tab", { name: "상점" }).click();

  // 클래식 막바지에는 최종 보스 준비를 보여 준다. 화면만 확인하고 되돌린다.
  // 가짜 웨이브가 플레이 기록에 섞이지 않도록 그동안 현재 페이즈를 숨긴다(기록기는 페이즈가 없으면 쉰다).
  await page.evaluate(() => {
    const { gameMode, currentBattle, phaseManager } = window.__scene;
    const { isClassic, isEndless } = gameMode;
    phaseManager.getCurrentPhase = () => undefined;
    Object.assign(gameMode, { isClassic: true, isEndless: false });
    currentBattle.waveIndex = 195;
    window.__restore = () => {
      Object.assign(gameMode, { isClassic, isEndless });
      currentBattle.waveIndex = 1;
      delete phaseManager.getCurrentPhase;
    };
  });
  await panel.getByText("테라스탈 1회 남음.").waitFor({ timeout: 5000 });
  await shot("final-prep");
  await page.evaluate(() => window.__restore());
  await panel.getByText("최종 보스 준비").waitFor({ state: "detached", timeout: 5000 });

  // 이긴 뒤 보상 화면: 부상과 기절을 만들어 두고 추천을 확인한다.
  await page.evaluate(() => {
    const scene = window.__scene;
    const party = scene.getPlayerParty();
    scene.money = 50000;
    party[2].hp = 0;
    party[2].doSetStatus?.(7);
    party[3].hp = 5;
    for (const e of scene.getEnemyField()) e.hp = 1;
    scene.phaseManager.getCurrentPhase().handleCommand(0, 0, 1);
  });
  await advanceTo("SelectModifierPhase");
  await panel.getByText("보상 추천").waitFor();
  await page.waitForTimeout(1500);
  await shot("shop");
  const text = await panel.innerText();
  console.log(`--- 상점\n${text}`);
  const names = await page.evaluate(() => window.__scene.phaseManager.getCurrentPhase().typeOptions.map(o => o.type.name));
  assert(names.length >= 3);
  for (const n of names) assert(text.includes(n), `보상 ${n}이(가) 추천 목록에 없음`);
  assert.match(text, /유료 상점[\s\S]*기절/);
  // 유료 상점에서 상처약을 사고 두 번째 보상을 고른다. 게임이 실제로 쓰는 함수를 부른다.
  const picked = await page.evaluate(() => {
    const scene = window.__scene;
    const phase = scene.phaseManager.getCurrentPhase();
    const party = scene.getPlayerParty();
    const potion = scene.ui.handlers[6].shopOptionsRows.flat()[0].modifierTypeOption;
    phase.applyModifier(potion.type.newModifier(party[3]), potion.cost, true);
    const { type } = phase.typeOptions[1];
    // 기술머신은 배우기 화면으로 넘어가므로 몬스터볼로 바꾼 뒤 고른다.
    const plain = typeof type.selectFilter === "function" ? null : type;
    const chosen = plain ?? phase.typeOptions.find(o => typeof o.type.selectFilter !== "function")?.type;
    if (chosen) phase.applyModifier(chosen.newModifier());
    else scene.ui.setMode(0).then(() => scene.phaseManager.shiftPhase());
    return chosen?.name ?? null;
  });
  await advanceTo("CommandPhase");
  assert.equal(await page.evaluate(() => window.__scene.currentBattle.waveIndex), 2);

  // 새 기술을 배우는 화면: 몸통박치기·지진·분노의앞니·기관총인 한카리아스가 드래곤크루를 배운다.
  await page.evaluate(() => {
    const scene = window.__scene;
    scene.phaseManager.unshiftNew("LearnMovePhase", 0, 337);
    scene.phaseManager.unshiftNew("CommandPhase", 0);
    scene.phaseManager.getCurrentPhase().end();
  });
  await panel.getByText("한카리아스의 새 기술").waitFor({ timeout: 10000 });
  await shot("learn");
  const learn = await panel.innerText();
  console.log(`--- 기술\n${learn}`);
  assert.match(learn, /배우는 편이 좋습니다/);
  assert.match(learn, /잊을 기술: 몸통박치기/);
  await page.evaluate(() => {
    const scene = window.__scene;
    const phase = scene.phaseManager.getCurrentPhase();
    scene.ui.setMode(0).then(() => phase.end());
  });
  await advanceTo("CommandPhase");

  // 2웨이브에서 모두 쓰러뜨려 런을 끝내고 기록을 확인한다.
  await page.evaluate(() => {
    const scene = window.__scene;
    const [foe] = scene.getEnemyField();
    for (let i = 0; i < 4; i++) foe.setMove(i, 33);
    foe.getAccuracyMultiplier = () => 100;
    for (const p of scene.getPlayerParty()) {
      for (let i = 0; i < 4; i++) p.setMove(i, 150);
      if (p !== scene.getPlayerPokemon()) p.hp = 0;
    }
    scene.getPlayerPokemon().hp = 1;
    scene.phaseManager.getCurrentPhase().handleCommand(0, 0, 1);
  });
  await advanceTo("GameOverPhase");
  await page.waitForTimeout(700);
  await page.getByRole("tab", { name: "기록" }).click();
  await panel.getByText("2웨이브 · 패배").first().waitFor();
  await panel.getByText("웨이브별 기록").click();
  await page.waitForTimeout(300);
  await shot("history");
  const log = await panel.innerText();
  console.log(`--- 기록\n${log}`);
  assert.match(log, /한카리아스 쓰러짐 · .+의 몸통박치기/);
  assert.match(log, /구매 상처약/);
  if (picked) assert(log.includes(`보상 ${picked}`), `고른 보상 ${picked}이(가) 기록에 없음`);
  // 새로고침해도 남는다
  const saved = await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("pokerogue-assistant");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const all = open.result.transaction("runs").objectStore("runs").getAll();
      all.onsuccess = () => resolve(all.result);
    };
  }));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].result, "loss");
  assert.deepEqual(errors, []);
  console.log("E2E 통과");
} finally {
  await close();
}
