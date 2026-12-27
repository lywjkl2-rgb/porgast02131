/**
 * 플레이 기록.
 *
 * 게임 상태를 짧은 간격으로 읽어 런 단위로 모은다. 게임 세이브와 용량을 다투지 않도록
 * localStorage가 아니라 별도의 IndexedDB에 저장하며, 외부로 보내지 않는다.
 */
import { adviseShop, findCarry } from "./shop.js";

const MAX_RUNS = 30;
const MAX_WAVES = 400;
const BATTLE_WILD = 0;
const BATTLE_TRAINER = 1;
const REVIVES = ["REVIVE", "MAX_REVIVE", "SACRED_ASH"];

// ---------- 저장소 ----------

const request = r => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

export async function openStore() {
  const open = indexedDB.open("pokerogue-assistant", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("runs", { keyPath: "id" });
  const db = await request(open);
  const runs = mode => db.transaction("runs", mode).objectStore("runs");
  return {
    all: () => request(runs("readonly").getAll()),
    put: run => request(runs("readwrite").put(run)),
    remove: id => request(runs("readwrite").delete(id)),
  };
}

// ---------- 기록 ----------

/** 이어서 기록할 런을 찾는다. 같은 시드라도 끝난 뒤 처음부터 다시 하면(데일리) 새 런이다. */
export function matchRun(runs, key, wave) {
  const run = runs.filter(r => r.key === key).sort((a, b) => b.started - a.started)[0];
  if (!run) return null;
  const restarted = (run.result && wave < run.wave) || (wave === 1 && run.wave > 5);
  return restarted ? null : run;
}

/** 오래된 웨이브부터 지우되, 쓰러진 기록이 있는 웨이브를 먼저 남긴다. */
export function prune(waves) {
  const keys = Object.keys(waves).map(Number).sort((a, b) => a - b);
  let extra = keys.length - MAX_WAVES;
  for (const quietOnly of [true, false]) {
    for (const k of keys) {
      if (extra <= 0) return;
      if (waves[k] && (!quietOnly || !waves[k].faints.length)) {
        delete waves[k];
        extra--;
      }
    }
  }
}

function describeFaint(scene, pokemon) {
  const hit = pokemon.turnData?.attacksReceived?.[0];
  const faint = { name: pokemon.getNameToRender() };
  const source = hit && scene.getEnemyParty().find(e => e.id === hit.sourceId);
  if (source) {
    faint.foe = source.getNameToRender();
    const move = source.getMoveset().map(m => m.getMove()).find(m => m.id === hit.move);
    if (move) Object.assign(faint, { move: move.name, type: move.type });
  }
  return faint;
}

export function createRecorder(getScene, store, runs = []) {
  let run = null;
  let battle = null;
  let faintsSeen = 0;
  let shopPhase = null;
  let overPhase = null;
  let dirty = false;

  function begin(scene, wave) {
    const key = `${scene.seed}:${scene.gameMode.modeId}`;
    if (run?.key === key && matchRun([run], key, wave)) return;
    run = matchRun(runs, key, wave);
    if (run) return;
    const now = Date.now();
    run = {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`, key, started: now, updated: now, from: wave, wave,
      mode: scene.gameMode.isEndless ? "endless" : scene.gameMode.isClassic ? "classic" : "other",
      modeName: scene.gameMode.getName(), result: null, retries: 0, losses: [], waves: {}, party: [], money: 0,
    };
    runs.push(run);
    while (runs.length > MAX_RUNS) {
      const oldest = runs.reduce((a, b) => (a.updated < b.updated ? a : b));
      runs.splice(runs.indexOf(oldest), 1);
      store?.remove(oldest.id).catch(() => {});
    }
  }

  const waveOf = wave => (run.waves[wave] ??= { faints: [], foes: [], turns: 0 });

  function readFaints(scene, wave) {
    const history = scene.currentBattle.playerFaintsHistory ?? [];
    for (; faintsSeen < history.length; faintsSeen++) {
      waveOf(wave).faints.push(describeFaint(scene, history[faintsSeen].pokemon));
      dirty = true;
    }
  }

  /**
   * 고른 보상은 게임 상태에 남지 않으므로(회복약 등) 이 화면의 적용 함수가 불릴 때 함께 적는다.
   * 원래 함수는 인자와 반환값 그대로 실행하고, 기록 중 오류는 게임으로 새지 않게 한다.
   */
  function watchShop(scene, phase, entry) {
    // 기술머신을 취소하면 같은 상점이 복사되어 다시 열린다. 이때는 앞의 선택을 새 선택으로 바꾼다.
    if (!phase.isCopy || !entry.shop) {
      entry.shop = { rerolls: phase.rerollCount || 0, bought: entry.shop?.bought ?? [], options: [], picked: null, unrevived: 0 };
    }
    const { shop } = entry;
    const original = phase.applyModifier;
    if (typeof original !== "function") return;
    phase.applyModifier = function (modifier, cost = -1, ...rest) {
      const money = scene.money;
      let note = null;
      try {
        note = cost === -1 ? adviseShop(scene) : null;
      } catch {
        // 기록만 건너뛴다.
      }
      const result = original.call(this, modifier, cost, ...rest);
      try {
        if (cost !== -1) {
          if (scene.money < money) shop.bought.push({ name: modifier.type.name, cost: money - scene.money });
        } else if (note) {
          const index = phase.typeOptions.findIndex(o => o.type === modifier.type);
          const chosen = note.rewards.find(r => r.index === index);
          shop.options = note.rewards.map(r => ({ name: r.name, score: r.score }));
          shop.picked = chosen ? { name: chosen.name, score: chosen.score } : { name: modifier.type.name, score: null };
          shop.unrevived = REVIVES.includes(chosen?.id) ? 0 : note.plan.filter(p => p.fainted).length;
        }
        dirty = true;
      } catch {
        // 기록만 건너뛴다.
      }
      return result;
    };
  }

  function snapshot(scene, wave) {
    const party = scene.getPlayerParty();
    const carry = findCarry(party);
    run.party = party.map(p => ({
      name: p.getNameToRender(), level: p.level, carry: p === carry, fused: Boolean(p.fusionSpecies),
      types: p.getTypes({ includeTeraType: false, bypassSummonData: true }).filter(t => t >= 0),
    }));
    run.wave = Math.max(run.wave, wave);
    run.money = scene.money;
    run.unit = scene.getWaveMoneyAmount(1);
  }

  function tick() {
    const scene = getScene();
    const current = scene?.currentBattle;
    const phase = scene?.phaseManager.getCurrentPhase();
    if (!current || !phase || !scene.getPlayerParty().length) return;
    const wave = current.waveIndex;
    const { phaseName } = phase;

    if (current !== battle) {
      if (!["CommandPhase", "SelectModifierPhase", "MysteryEncounterPhase", "GameOverPhase"].includes(phaseName)) return;
      begin(scene, wave);
      battle = current;
      // 어시스턴트를 켜기 전에 쓰러진 것도 이 전투의 기록으로 읽는다. 새로 시작한 웨이브는 비운다.
      faintsSeen = 0;
      const entry = waveOf(wave);
      entry.faints = [];
      dirty = true;
    }
    const entry = waveOf(wave);
    readFaints(scene, wave);

    if (phaseName === "CommandPhase") {
      if (run.result === "loss") {
        // 재도전했거나, 져도 끝나지 않는 이벤트였다.
        if (run.losses.at(-1)?.wave === wave) run.retries++;
        else run.losses.pop();
        run.result = null;
        dirty = true;
      }
      if (entry.turns !== current.turn) {
        entry.turns = current.turn;
        entry.trainer = current.battleType === BATTLE_TRAINER ? current.trainer?.getName(0, true) : undefined;
        entry.event = current.battleType !== BATTLE_WILD && current.battleType !== BATTLE_TRAINER;
        snapshot(scene, wave);
        dirty = true;
      }
      // 아직 나오지 않은 상대는 적지 않는다.
      for (const foe of scene.getEnemyField()) {
        const label = foe.getNameToRender();
        if (!entry.foes.includes(label)) {
          entry.foes.push(label);
          dirty = true;
        }
      }
    }

    if (phaseName === "SelectModifierPhase" && phase !== shopPhase && phase.typeOptions) {
      shopPhase = phase;
      watchShop(scene, phase, entry);
      snapshot(scene, wave);
      dirty = true;
    }

    if (phaseName === "GameOverPhase" && phase !== overPhase) {
      overPhase = phase;
      snapshot(scene, wave);
      run.result = phase.isVictory ? "win" : "loss";
      if (run.result === "loss") run.losses.push({ wave, foes: [...entry.foes], trainer: entry.trainer, faints: [...entry.faints] });
      dirty = true;
      flush();
    }
  }

  function flush() {
    if (!dirty || !run) return;
    dirty = false;
    run.updated = Date.now();
    prune(run.waves);
    store?.put(run).catch(error => {
      console.warn("[어시스턴트] 기록 저장 실패", error);
    });
  }

  return {
    runs, tick, flush,
    get current() { return run; },
    remove(id) {
      const index = runs.findIndex(r => r.id === id);
      if (index < 0) return;
      runs.splice(index, 1);
      if (run?.id === id) {
        run = null;
        battle = null;
        dirty = false;
      }
      store?.remove(id).catch(() => {});
    },
  };
}
