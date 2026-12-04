(function (root, factory) {
  'use strict';
  const data = factory();
  if (typeof module === 'object' && module.exports) module.exports = data;
  else (root.DG ||= {}).DATA = data;
})(typeof window === 'object' ? window : null, function () {
  'use strict';

  const grid = {
    cols: 13, rows: 13, cell: 48,
    spawn: { c: 0, r: 6 }, goal: { c: 12, r: 6 },
    minRocks: 4, maxRocks: 6
  };

  const point = (c, r) => ({ c, r });
  const maps = [
    { id: 'gate', name: '정문 앞 마당', tier: '초급', description: '귀문에서 성문까지 곧게 뻗은 마당이다.',
      spawns: [grid.spawn], goal: grid.goal, rocks: [], randomRocks: { min: 4, max: 6 },
      water: [], high: [], hpMul: 1, board: 'board' },
    { id: 'crossroads', name: '갈림길 서낭당', tier: '중급', description: '두 귀문에서 적이 번갈아 나온다.',
      spawns: [point(0, 2), point(0, 10)], goal: point(12, 6),
      rocks: [point(5, 5), point(5, 6), point(6, 6), point(5, 7), point(9, 2), point(9, 10)],
      randomRocks: null, water: [], high: [], hpMul: 1.14, board: 'board.crossroads' },
    { id: 'river', name: '물길 마을', tier: '중급', description: '가운데 물길을 건너는 적은 젖고 걸음이 느려진다.',
      spawns: [point(0, 1)], goal: point(12, 11), rocks: [point(3, 4), point(3, 8), point(9, 4), point(9, 8)],
      randomRocks: null, water: Array.from({ length: 13 }, (_, r) => point(6, r)),
      high: [], hpMul: 0.92, board: 'board.river' },
    { id: 'ridge', name: '봉수대 고개', tier: '고급', description: '무너진 성벽 위 고지대에서 더 멀리, 세게 공격한다.',
      spawns: [point(6, 12)], goal: point(6, 0),
      rocks: [...[0, 1, 2, 3, 4, 8, 9, 10, 11, 12].map(c => point(c, 4)),
        ...Array.from({ length: 9 }, (_, i) => point(i + 2, 8))], randomRocks: null, water: [],
      high: [point(2, 2), point(10, 2), point(5, 6), point(7, 6), point(3, 10), point(9, 10)],
      hpMul: 1.2, board: 'board.ridge' }
  ];
  const difficulties = {
    normal: { id: 'normal', name: '보통', hpMul: 1, speedMul: 1, goldMul: 1, gateHp: 20,
      extraEliteWaves: [], bossRestMul: 1, baseRerolls: 1, rewardMul: 1 },
    hard: { id: 'hard', name: '험한 밤', hpMul: 1.15, speedMul: 1.05, goldMul: 0.9, gateHp: 15,
      extraEliteWaves: [3, 9, 14, 19], bossRestMul: 0.85, baseRerolls: 1, rewardMul: 1.5 },
    nightmare: { id: 'nightmare', name: '백귀야행', hpMul: 1.2, speedMul: 1.07, goldMul: 0.8, gateHp: 10,
      extraEliteWaves: Array.from({ length: 20 }, (_, i) => i + 1).filter(n => n % 5 !== 0),
      bossRestMul: 0.7, baseRerolls: 0, rewardMul: 2 }
  };
  const terrain = { waterSpeedMul: 0.85, highRange: 1, highDamageMul: 1.15 };

  const enemies = {
    imp:      { name: '잡귀',       icon: '鬼', hp: 24, speed: 55, radius: 12, leak: 1, gold: 4 },
    runner:   { name: '달걀귀신',   icon: '卵', hp: 17, speed: 94, radius: 10, leak: 1, gold: 4 },
    brute:    { name: '그슨대',     icon: '影', hp: 69, speed: 40, radius: 17, leak: 2, gold: 9 },
    crow:     { name: '까마귀 사자', icon: '烏', hp: 20, speed: 84, radius: 11, leak: 1, gold: 5, flying: true },
    splitter: { name: '두억시니',   icon: '角', hp: 47, speed: 51, radius: 15, leak: 1, gold: 7,
      split: { kind: 'imp', count: 2, hpMul: 0.45 } },
    armored:  { name: '갑주귀',     icon: '甲', hp: 59, speed: 46, radius: 15, leak: 1, gold: 8, armor: 10 },
    healer:   { name: '무녀귀',     icon: '巫', hp: 41, speed: 49, radius: 13, leak: 1, gold: 7,
      heal: { intervalMs: 3000, radius: 1.5, fraction: 0.1 } },
    clone:    { name: '여우 분신',  icon: '幻', hp: 27, speed: 75, radius: 11, leak: 1, gold: 0 }
  };

  const bosses = {
    boss_fox: { name: '구미호', icon: '狐', hp: 510, speed: 40, radius: 23, leak: 10, gold: 40,
      initialMs: 1200, restMs: 5800, patterns: ['clone'],
      clone: { kind: 'clone', count: 2, radius: 1.15, spacing: 0.25 } },
    boss_reaper: { name: '저승사자', icon: '使', hp: 2250, speed: 35, radius: 24, leak: 10, gold: 65,
      initialMs: 1400, restMs: 6400, patterns: ['blink'],
      blink: { cells: 3, radius: 0.6 } },
    boss_plague: { name: '역병귀', icon: '疫', hp: 2900, speed: 32, radius: 25, leak: 10, gold: 90,
      initialMs: 1300, restMs: 5600, patterns: ['curse'],
      curse: { radius: 3, disabledMs: 4000 } },
    boss_dokkaebi: { name: '대도깨비', icon: '魁', hp: 7800, speed: 32, radius: 28, leak: 10, gold: 140,
      initialMs: 650, restMs: 4700, patterns: ['smash', 'summon'],
      smash: { refundRate: 0.5 },
      summon: { kind: 'imp', count: 3, hpMul: 3, gold: 0, radius: 1.15, spacing: 0.25 },
      enrage: { hpFraction: 0.5, intervalMul: 0.7 } }
  };

  const group = (kind, count, intervalMs, hpMul, elite = false) =>
    ({ kind, count, intervalMs, hpMul, ...(elite ? { elite } : {}) });

  const waves = [
    [group('imp', 12, 2030, 1)],
    [group('imp', 14, 984, 0.884), group('runner', 14, 774, 0.85)],
    [group('imp', 14, 935, 1.122), group('runner', 11, 677, 1.088), group('brute', 6, 1097, 0.68)],
    [group('runner', 16, 710, 1.428), group('brute', 8, 968, 0.85), group('crow', 11, 774, 0.986)],
    [group('imp', 17, 677, 2.05632), group('crow', 11, 710, 1.37088), group('brute', 6, 903, 1.18048), group('boss_fox', 1, 1400, 1)],
    [group('splitter', 10, 1350, 3.18045), group('runner', 13, 850, 3.8445), group('crow', 8, 1100, 4.81844)],
    [group('imp', 13, 900, 9.386), group('brute', 8, 1250, 5.434), group('crow', 8, 1050, 6.669), group('runner', 1, 1400, 8.645, true)],
    [group('armored', 12, 1400, 6.40157), group('splitter', 8, 1050, 7.68123), group('crow', 9, 900, 8.5347)],
    [group('healer', 6, 1200, 9.075), group('brute', 14, 1025, 8.3193), group('runner', 12, 775, 14.2175)],
    [group('armored', 12, 1050, 9.248), group('crow', 12, 850, 11.271), group('splitter', 8, 920, 10.982), group('boss_reaper', 1, 1600, 2.89)],
    [group('runner', 20, 715, 18.18), group('healer', 8, 1050, 14.544), group('brute', 14, 890, 11.514)],
    [group('armored', 14, 900, 58.725), group('brute', 12, 787, 25.4475), group('crow', 9, 927, 22.95), group('brute', 1, 1350, 20.3, true)],
    [group('healer', 8, 800, 24.3), group('armored', 14, 820, 35.235), group('brute', 12, 893, 35.235), group('runner', 11, 747, 35.1)],
    [group('crow', 13, 980, 30.27375), group('armored', 12, 1200, 26.54775), group('splitter', 11, 1113, 29.34225)],
    [group('healer', 9, 1133, 33.44085), group('brute', 12, 1067, 29.079), group('crow', 10, 993, 33.9255), group('boss_plague', 1, 1500, 3.59)],
    [group('runner', 17, 767, 50.85855), group('splitter', 12, 1007, 38.52225), group('armored', 12, 1107, 35.2485)],
    [group('armored', 13, 929, 95.67423), group('crow', 13, 907, 53.858547), group('brute', 13, 851, 90.83205), group('armored', 1, 1190, 58.09, true)],
    [group('healer', 11, 1067, 61.092171), group('runner', 18, 827, 83.216322), group('splitter', 13, 1000, 115.43823)],
    [group('crow', 14, 853, 67.666995), group('brute', 16, 816, 123.37677), group('armored', 14, 873, 122.07564)],
    [group('armored', 14, 828, 313.3728), group('healer', 11, 980, 171.15813), group('crow', 15, 853, 172.714113), group('boss_dokkaebi', 1, 1600, 2.2)]
  ];

  return {
    grid, maps, difficulties, terrain, enemies, bosses, waves,
    economy: { startGold: 120, gateHp: 20, rerolls: 1, sellRate: 0.7,
      waveBase: 20, wavePerNumber: 3, interestCap: 30 },
    elite: { hpMul: 6, radiusMul: 1.4, leak: 3, goldMul: 5 },
    bossTiming: { telegraphMs: 900, retryMs: 350 },
    timing: { maxStepMs: 100, firstSpawnMs: 350, firstHour: 19, waveMinutes: 30,
      synergyEventMs: 500, burnTickMs: 1000, oilContactMs: 500, hitFlashMs: 120 },
    visuals: {
      effectMs: { arrow: 120, blast: 340, aura: 240, ring: 525, splash: 360, heal: 500, burn: 550 },
      projectile: { archer: { speed: 1060, radius: 2 }, cannon: { speed: 620, radius: 5 } }
    },
    names: { inferno: '불바다', snipe: '결계 저격', toll: '젖은 종소리',
      won: '새벽이 왔다. 성문은 무사하다.', lost: '성문이 무너졌다. 다음 밤을 준비하라.' }
  };
});
