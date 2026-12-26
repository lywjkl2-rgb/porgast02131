import { captureGame, getBattleScene } from "./hook.js";
import { mountOverlay } from "./ui.js";

let game = null;
captureGame(g => {
  game = g;
});

const start = () => mountOverlay(() => getBattleScene(game));
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start, { once: true });
} else {
  start();
}
