(function (root, factory) {
  'use strict';
  const data = factory();
  if (typeof module === 'object' && module.exports) module.exports = data;
  else (root.MN || (root.MN = {})).DATA = data;
})(typeof window === 'undefined' ? null : window, function () {
  'use strict';

  const board = {
    width: 448, height: 384,
    originX: 64, originY: 64, cellSize: 64, cols: 5, rows: 4,
    path: [[32, 32], [416, 32], [416, 352], [32, 352]],
    pathLength: 1408, pathWidth: 64,
  };

  const enemies = {
    hound: { name: '안개 들개', hp: 30, armor: 0, speed: 82, radius: 10, gold: 2 },
    bat: { name: '동굴 박쥐', hp: 21, armor: 0, speed: 116, radius: 8, gold: 1 },
    beetle: { name: '갑각 딱정벌레', hp: 29, armor: 44, speed: 64, radius: 12, gold: 2 },
    troll: { name: '이끼 트롤', hp: 47, armor: 16, speed: 58, radius: 14, gold: 3 },
  };

  const bosses = {
    boss_ogre: {
      name: '오우거 족장', hp: 4000, armor: 60, speed: 64, radius: 21, timerMs: 60000,
      stones: 3, pattern: 'roar', intervalMs: 8000, telegraphMs: 900,
      range: 2, speedMul: 1.4, durationMs: 3000,
    },
    boss_scorpion: {
      name: '전갈 여왕', hp: 16500, armor: 32, speed: 80, radius: 21, timerMs: 60000,
      stones: 4, pattern: 'brood', intervalMs: 8000, telegraphMs: 900,
      range: 1, spawnKind: 'bat', spawnCount: 3,
    },
    boss_basilisk: {
      name: '늪 바실리스크', hp: 60000, armor: 38, speed: 73, radius: 23, timerMs: 60000,
      stones: 5, pattern: 'petrify', intervalMs: 7500, telegraphMs: 1200,
      range: 3.5, durationMs: 4000,
    },
    boss_drake: {
      name: '타락한 고룡', hp: 165000, armor: 40, speed: 80, radius: 26, timerMs: 90000,
      stones: 0, pattern: 'shield', intervalMs: 8500, telegraphMs: 900,
      range: 1, durationMs: 4000, damageMul: 0.5,
      enrageHp: 0.5, enrageSpeedMul: 1.3, enrageIntervalMul: 0.7,
    },
  };

  // Each group ends with one of the four bosses.
  const waves = [
    ['hound', 20, 1], ['bat', 21, 1.17], ['beetle', 22, 1.36], ['troll', 24, 1.59],
    ['hound', 26, 1.85, true], ['bat', 27, 2.26], ['beetle', 29, 2.75], ['troll', 31, 3.36],
    ['hound', 33, 4.1], ['hound', 0, 5, false, 'boss_ogre'],

    ['bat', 37, 6.14], ['beetle', 39, 7.55], ['troll', 41, 9.27], ['hound', 43, 11.39],
    ['bat', 46, 14, true], ['beetle', 48, 15.97], ['troll', 50, 18.21], ['hound', 53, 20.76],
    ['beetle', 55, 23.68], ['bat', 0, 27, false, 'boss_scorpion'],

    ['bat', 62, 31.46], ['troll', 67, 36.66], ['beetle', 72, 42.72], ['hound', 77, 49.78],
    ['troll', 82, 58, true], ['bat', 88, 65.92], ['beetle', 94, 74.92], ['troll', 97, 85.15],
    ['hound', 100, 96.78], ['hound', 0, 110, false, 'boss_basilisk'],

    ['beetle', 107, 119.29], ['troll', 110, 129.37], ['bat', 114, 140.3], ['hound', 117, 152.15],
    ['beetle', 121, 165, true], ['troll', 124, 175.56], ['bat', 128, 186.79], ['beetle', 131, 198.75],
    ['troll', 135, 211.47], ['hound', 0, 225, false, 'boss_drake'],
  ].map(([kind, count, hpMul, elite = false, boss = null]) => ({ kind, count, hpMul, elite, boss }));

  const economy = {
    startGold: 100, startStones: 0, firstWaveMs: 6000, waveIntervalMs: 20000,
    spawnDurationMs: 14000, afterBossMs: 3000, summonBase: 20, summonIncrease: 1,
    waveGold: 32, enemyLimit: 100, dangerRatio: 0.8, killsPerStone: 100,
    eliteHpMul: 8, eliteRadiusMul: 1.4, eliteGoldMul: 5, eliteStones: 1,
    escapeCount: 15, escapeIntervalMs: 200,
  };

  const text = {
    summon: '알이 흔들린다…', elite: '무리 뒤에 큰 놈이 온다.',
    bossEscape: '우두머리가 달아나며 무리를 불렀다.', danger: '무리가 둥지 가까이 몰렸다.',
    gambleWin: '행운석이 값을 했다.', gambleLose: '운이 없었다. 행운석만 사라졌다.',
    won: '새벽 안개가 걷혔다. 둥지는 무사하다.', lost: '무리가 둥지를 덮쳤다.',
  };

  return { board, enemies, bosses, waves, economy, text };
});
