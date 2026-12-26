import { captureGame, captureRunningGame, getBattleScene } from "./hook.js";
import { mountOverlay } from "./ui.js";

// 북마크를 여러 번 눌러도 한 번만 띄운다.
if (!document.getElementById("pokerogue-assistant")) {
  let game = null;
  const onGame = g => {
    game = g;
  };
  const start = () => mountOverlay(() => getBattleScene(game));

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
