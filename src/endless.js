/** 엔드리스 규칙 (게임 소스의 AddEnemyBuffModifierPhase, GameMode, BattleEndPhase 기준) */
export const FINAL_WAVE = 5850;
export const DAMAGE_TOKEN = 1.05;
export const REDUCTION_TOKEN = 0.975;

/** 50웨이브마다 적이 받는 토큰: 뽑기 횟수 × 한 번에 쌓이는 개수 */
export function tokensAt(wave) {
  return { draws: Math.ceil(wave / 250), stacks: wave % 1000 === 0 ? 5 : wave % 250 === 0 ? 3 : 1 };
}

export function milestones(wave) {
  const next = step => Math.ceil(wave / step) * step;
  const token = next(50);
  return {
    token: { wave: token, ...tokensAt(token) },
    minorBoss: next(250),
    majorBoss: next(1000),
  };
}

export function readTokens(scene) {
  return scene
    .findModifiers(m => String(m.type?.id).startsWith("ENEMY_"), false)
    .map(m => ({ id: m.type.id, name: m.type.name, stacks: m.getStackCount() }));
}

export function tokenMultipliers(tokens) {
  const stacks = id => tokens.find(t => t.id === id)?.stacks ?? 0;
  return {
    enemyDamage: DAMAGE_TOKEN ** stacks("ENEMY_DAMAGE_BOOSTER"),
    myDamage: REDUCTION_TOKEN ** stacks("ENEMY_DAMAGE_REDUCTION"),
  };
}

/** 적의 피해 감소 토큰을 무시하는 기술 분류. 일반 공격이면 null. */
export function endlessRole(move) {
  if (move.hasAttr("CounterDamageAttr")) return "반사";
  if (move.hasAttr("TargetHalfHpDamageAttr")) return "HP 절반";
  if (move.hasAttr("MatchHpAttr")) return "HP 맞추기";
  if (move.hasAttr("FixedDamageAttr")) return "고정 피해";
  if (move.hasAttr("OneHitKOAttr")) return "일격기 (보스에게는 무효)";
  return null;
}
