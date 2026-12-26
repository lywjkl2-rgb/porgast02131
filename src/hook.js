/**
 * Phaser.Game 인스턴스를 얻는다.
 *
 * 게임은 전역으로 노출되지 않는다. Phaser.Game 생성자는 `this.isBooted = false`를 실행하므로,
 * Object.prototype에 같은 이름의 setter를 잠깐 두면 그 순간의 `this`를 받을 수 있다.
 * 게임을 찾으면 setter는 바로 제거한다.
 */
export function captureGame(onGame) {
  const KEY = "isBooted";
  Object.defineProperty(Object.prototype, KEY, {
    configurable: true,
    enumerable: false,
    set(value) {
      Object.defineProperty(this, KEY, { value, writable: true, configurable: true, enumerable: true });
      if (this.config && "sceneConfig" in this.config) {
        delete Object.prototype[KEY];
        onGame(this);
      }
    },
  });
}

/** 전투 씬. 아직 준비되지 않았으면 null. */
export function getBattleScene(game) {
  const scene = game?.scene?.getScene?.("battle");
  return scene?.gameMode && scene.phaseManager ? scene : null;
}
