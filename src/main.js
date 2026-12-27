import { captureGame, captureRunningGame, getBattleScene } from "./hook.js";
import { createRecorder, openStore } from "./history.js";
import { mountOverlay } from "./ui.js";

// 북마크를 여러 번 눌러도 한 번만 띄운다.
if (!document.getElementById("pokerogue-assistant")) {
  let game = null;
  const onGame = g => {
    game = g;
  };
  const getScene = () => getBattleScene(game);
  let recorder = null;
  const start = () => {
    mountOverlay(getScene, () => recorder);
    startRecording();
  };

  async function startRecording() {
    let store = null;
    let runs = [];
    try {
      store = await openStore();
      runs = await store.all();
    } catch (error) {
      // 저장소를 못 쓰면(시크릿 모드 등) 이번 접속 동안만 기억한다.
      console.warn("[어시스턴트] 기록 저장소를 열 수 없음", error);
    }
    recorder = createRecorder(getScene, store, runs);
    let failed = false;
    setInterval(() => {
      try {
        recorder.tick();
      } catch (error) {
        if (!failed) console.error("[어시스턴트] 기록 오류", error);
        failed = true;
      }
    }, 250);
    setInterval(recorder.flush, 3000);
    document.addEventListener("visibilitychange", () => document.hidden && recorder.flush());
    window.addEventListener("pagehide", recorder.flush);
  }

  if (document.readyState === "loading") {
    // 유저스크립트: 게임이 생성되기 전
    captureGame(onGame);
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    // 북마클릿: 게임이 이미 실행 중
    captureRunningGame(onGame);
    start();
  }
}
