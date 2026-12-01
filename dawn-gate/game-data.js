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
    boss_dokkaebi: { name: '대도깨비', icon: '魁', hp: 14750, speed: 32, radius: 28, leak: 10, gold: 140,
      initialMs: 650, restMs: 4700, patterns: ['smash', 'summon'],
      smash: { refundRate: 0.5 },
      summon: { kind: 'imp', count: 3, hpMul: 3, gold: 0, radius: 1.15, spacing: 0.25 },
      enrage: { hpFraction: 0.5, intervalMul: 0.7 } }
  };

  const group = (kind, count, intervalMs, hpMul, elite = false) =>
    ({ kind, count, intervalMs, hpMul, ...(elite ? { elite } : {}) });

  const waves = [
    [group('imp', 12, 2030, 1)],
    [group('imp', 9, 1525, 1.3), group('runner', 9, 1200, 1.25)],
    [group('imp', 9, 1450, 1.65), group('runner', 7, 1050, 1.6), group('brute', 4, 1700, 1.0)],
    [group('runner', 10, 1100, 2.1), group('brute', 5, 1500, 1.25), group('crow', 7, 1200, 1.45)],
    [group('imp', 11, 1050, 3.024), group('crow', 7, 1100, 2.016), group('brute', 4, 1400, 1.736), group('boss_fox', 1, 1400, 1)],
    [group('splitter', 10, 1350, 4.893), group('runner', 13, 850, 6.99), group('crow', 8, 1100, 4.81844)],
    [group('imp', 13, 900, 9.386), group('brute', 8, 1250, 5.434), group('crow', 8, 1050, 6.669), group('runner', 1, 1400, 8.645, true)],
    [group('armored', 12, 1400, 6.40157), group('splitter', 8, 1050, 7.68123), group('crow', 9, 900, 8.5347)],
    [group('healer', 6, 1200, 9.075), group('brute', 14, 1025, 8.3193), group('runner', 12, 775, 14.2175)],
    [group('armored', 12, 1050, 9.248), group('crow', 12, 850, 11.271), group('splitter', 8, 920, 10.982), group('boss_reaper', 1, 1600, 2.89)],
    [group('runner', 20, 715, 18.18), group('healer', 8, 1050, 14.544), group('brute', 14, 890, 11.514)],
    [group('armored', 18, 675, 21.75), group('brute', 16, 590, 18.85), group('crow', 12, 695, 17), group('brute', 1, 1350, 20.3, true)],
    [group('healer', 10, 600, 18), group('armored', 19, 615, 26.1), group('brute', 16, 670, 26.1), group('runner', 15, 560, 26)],
    [group('crow', 17, 735, 22.425), group('armored', 16, 900, 19.665), group('splitter', 14, 835, 21.735)],
    [group('healer', 12, 850, 24.771), group('brute', 16, 800, 21.54), group('crow', 13, 745, 25.13), group('boss_plague', 1, 1500, 3.59)],
    [group('runner', 23, 575, 37.673), group('splitter', 16, 755, 28.535), group('armored', 16, 830, 26.11)],
    [group('armored', 17, 697, 58.09), group('crow', 17, 680, 32.701), group('brute', 17, 638, 55.15), group('armored', 1, 1190, 58.09, true)],
    [group('healer', 14, 800, 37.093), group('runner', 24, 620, 50.526), group('splitter', 17, 750, 70.09)],
    [group('crow', 19, 640, 41.085), group('brute', 21, 612, 74.91), group('armored', 18, 655, 74.12)],
    [group('armored', 19, 621, 86.4), group('healer', 14, 735, 47.19), group('crow', 20, 640, 47.619), group('boss_dokkaebi', 1, 1600, 2.2)]
  ];

  return {
    grid, enemies, bosses, waves,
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
