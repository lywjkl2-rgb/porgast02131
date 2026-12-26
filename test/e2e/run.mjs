// 사용법: npm run test:e2e -- <pokerogue dist 경로>
// 실제 게임 빌드를 모바일 화면으로 띄워 엔드리스를 시작하고, 오버레이의 예측 범위와 실제 데미지를 비교한다.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./harness.mjs";

const dist = process.argv[2];
assert(dist, "포켓로그 dist 경로가 필요합니다");
const landscape = process.argv.includes("--landscape");
const out = new URL("./out/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
// 게임이 켜진 뒤 북마클릿으로 실행하는 경우
const bookmarklet = process.argv.includes("--bookmarklet");
const { page, errors, inject, close } = await launch(dist, { landscape, bookmarklet });
const shot = name => page.screenshot({ path: `${out}${landscape ? "landscape-" : ""}${name}.png` });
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

  // 비교를 흔드는 요인을 없앤다: 상대는 튀어오르기만 쓰고, 특성은 확인된 것으로 둔다.
  const enemy = await page.evaluate(() => {
    const [target] = window.__scene.getEnemyField();
    for (let i = 0; i < 4; i++) target.setMove(i, 150);
    target.waveData.abilityRevealed = true;
    return `${target.name} / ${target.getAbility().name}`;
  });

  if (bookmarklet) {
    const nativeCall = await page.evaluateHandle(() => Function.prototype.call);
    await inject();
    await inject(); // 두 번 눌러도 하나만 뜬다
    await page.waitForFunction(call => Function.prototype.call === call, nativeCall, { timeout: 5000 });
    assert.equal(await page.locator("#pokerogue-assistant").count(), 1);
  }
  await page.getByRole("button", { name: "어시스턴트 열기" }).tap();
  const panel = page.locator("#pokerogue-assistant main");
  await panel.getByText("의 기술").first().waitFor();
  await shot("battle");
  const text = await panel.innerText();
  let [, low, high] = text.match(/몸통박치기[\s\S]*?\n(\d+)(?:~(\d+))? \(/).map(Number);
  high ||= low;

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
  for (const tab of ["융합", "최종 덱", "엔드리스"]) {
    await page.getByRole("tab", { name: tab }).tap();
    await page.waitForTimeout(150);
    await shot(tab);
    console.log(`--- ${tab}\n${await panel.innerText()}`);
  }
  assert.deepEqual(await cursor(), before);
  await page.getByRole("tab", { name: "전투" }).tap();

  // 실제로 몸통박치기를 쓴다. 급소가 아닐 때의 값을 비교한다.
  const dealt = await page.evaluate(() => new Promise(resolve => {
    const scene = window.__scene;
    const [target] = scene.getEnemyField();
    const original = target.getAttackDamage;
    target.getAttackDamage = function (args) {
      const result = original.call(this, args);
      if (args.simulated === false) {
        target.getAttackDamage = original;
        resolve({ damage: result.damage, crit: args.isCritical });
      }
      return result;
    };
    target.getCriticalHitResult = () => false;
    const phase = scene.phaseManager.getCurrentPhase();
    // 실패했을 때 원인을 볼 수 있도록 지나간 페이즈를 기록한다.
    window.__phases = [];
    let previous;
    setInterval(() => {
      const current = scene.phaseManager.getCurrentPhase();
      if (current !== previous) window.__phases.push((previous = current)?.phaseName);
    }, 30);
    phase.handleCommand(0, 0, 1);
    setTimeout(() => resolve(null), 25000);
  }));
  console.log(`${enemy}: 예측 ${low}~${high}, 실제`, dealt);
  if (!dealt) await shot("no-damage");
  assert(dealt, `제한 시간 안에 데미지가 계산되지 않음 (${await page.evaluate(() => window.__phases.join(" > "))})`);
  assert(dealt.damage >= low && dealt.damage <= high, "실제 데미지가 예측 범위를 벗어남");
  assert.deepEqual(errors, []);
  console.log("E2E 통과");
} finally {
  await close();
}
