/** 게임의 PokemonType enum 순서와 같다. */
export const TYPE_NAMES = [
  "노말", "격투", "비행", "독", "땅", "바위", "벌레", "고스트", "강철",
  "불꽃", "물", "풀", "전기", "에스퍼", "얼음", "드래곤", "악", "페어리", "스텔라",
];

export const TYPE_COLORS = [
  "#8a8a6a", "#b8382e", "#7d6ad0", "#94419a", "#b08f3a", "#9a8430", "#7f8f1c", "#644e88", "#7a7a98",
  "#d9691f", "#4a78dd", "#55a236", "#c09a10", "#e0406f", "#4f9fa0", "#6231e0", "#5e4a3d", "#c86a88", "#3d8f8a",
];

export const TYPE_COUNT = 18;

// 공격 타입별 [2배, 0.5배, 0배] 방어 타입
const CHART = [
  /* 노말 */ [[], [5, 8], [7]],
  /* 격투 */ [[0, 5, 8, 14, 16], [2, 3, 6, 13, 17], [7]],
  /* 비행 */ [[1, 6, 11], [5, 8, 12], []],
  /* 독 */ [[11, 17], [3, 4, 5, 7], [8]],
  /* 땅 */ [[3, 5, 8, 9, 12], [6, 11], [2]],
  /* 바위 */ [[2, 6, 9, 14], [1, 4, 8], []],
  /* 벌레 */ [[11, 13, 16], [1, 2, 3, 7, 8, 9, 17], []],
  /* 고스트 */ [[7, 13], [16], [0]],
  /* 강철 */ [[5, 14, 17], [8, 9, 10, 12], []],
  /* 불꽃 */ [[6, 8, 11, 14], [5, 9, 10, 15], []],
  /* 물 */ [[4, 5, 9], [10, 11, 15], []],
  /* 풀 */ [[4, 5, 10], [2, 3, 6, 8, 9, 11, 15], []],
  /* 전기 */ [[2, 10], [11, 12, 15], [4]],
  /* 에스퍼 */ [[1, 3], [8, 13], [16]],
  /* 얼음 */ [[2, 4, 11, 15], [8, 9, 10, 14], []],
  /* 드래곤 */ [[15], [8], [17]],
  /* 악 */ [[7, 13], [1, 16, 17], []],
  /* 페어리 */ [[1, 15, 16], [3, 8, 9], []],
];

/** 공격 타입 하나가 방어 타입 조합에 주는 배율 */
export function effectiveness(attack, defenders) {
  const row = CHART[attack];
  if (!row) {
    return 1;
  }
  return defenders.reduce((m, d) => {
    if (row[2].includes(d)) return 0;
    if (row[0].includes(d)) return m * 2;
    if (row[1].includes(d)) return m * 0.5;
    return m;
  }, 1);
}

/** 방어 상성을 배율별로 묶는다. */
export function defenseProfile(types) {
  const profile = { quad: [], weak: [], resist: [], immune: [] };
  for (let t = 0; t < TYPE_COUNT; t++) {
    const m = effectiveness(t, types);
    if (m === 0) profile.immune.push(t);
    else if (m >= 4) profile.quad.push(t);
    else if (m > 1) profile.weak.push(t);
    else if (m < 1) profile.resist.push(t);
  }
  return profile;
}
