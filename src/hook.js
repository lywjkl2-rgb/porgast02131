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

/**
 * 이미 실행 중인 게임을 얻는다 (북마클릿용).
 *
 * Phaser는 매 프레임 이벤트 리스너를 `fn.call(context)`로 부르고, context(씬·플러그인)는 `game`을 갖고 있다.
 * 게임을 찾을 때까지만 Function.prototype.call을 감싸고 바로 되돌린다.
 */
export function captureRunningGame(onGame, timeoutMs = 10000) {
  const original = Object.getOwnPropertyDescriptor(Function.prototype, "call");
  const { apply } = Reflect;
  let active = true;
  const restore = () => {
    if (active) Object.defineProperty(Function.prototype, "call", original);
    active = false;
  };
  Object.defineProperty(Function.prototype, "call", {
    ...original,
    value: function (context, ...args) {
      if (active) {
        try {
          const game = context?.game;
          if (game?.config && "sceneConfig" in game.config && game.scene?.getScene) {
            restore();
            onGame(game);
          }
        } catch {
          // 접근할 수 없는 객체는 건너뛴다.
        }
      }
      return apply(this, context, args);
    },
  });
  setTimeout(restore, timeoutMs);
}

/** 전투 씬. 아직 준비되지 않았으면 null. */
export function getBattleScene(game) {
  const scene = game?.scene?.getScene?.("battle");
  return scene?.gameMode && scene.phaseManager ? scene : null;
}
