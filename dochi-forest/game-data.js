(function () {
  'use strict';

  const DATA = {
    WORLD: { width: 3000, height: 2000 },
    CLOCK: { msPerMinute: 1000, dawn: 600, maxStepMs: 100, tickMs: 25 },
    PLAYER: {
      maxHp: 100, speed: 200, radius: 14, magnetRadius: 80,
      invulnMs: 500, reviveHp: 0.5, reviveInvulnMs: 2000, reviveRadius: 250,
      startingSkills: { quill: 1 },
    },
    BONUSES: { maxHp: 0, damageMul: 1, speedMul: 1, magnetMul: 1, xpMul: 1, revives: 0 },
    XP: { base: 5, linear: 1.55, quadratic: 0.055 },
    PICKUPS: { speed: 660, collectRadius: 15, acornChance: 0.03, chestAcorns: 10, bossAcorns: 20 },
    DECOR: { kinds: ['tree', 'flower', 'mushroom', 'stump'], count: 210, margin: 35 },
    ENEMIES: {
      bag:    { name: '비닐봉지',   hp: 6,  speed: 75.44,  damage: 5,  radius: 15, xp: 3 },
      can:    { name: '깡통',       hp: 5,  speed: 122.36, damage: 5,  radius: 12, xp: 3 },
      bottle: { name: '페트병',     hp: 20, speed: 69.92,  damage: 12, radius: 19, xp: 7 },
      cap:    { name: '병뚜껑',     hp: 4,  speed: 132.48, damage: 4,  radius: 8,  xp: 2 },
      oil:    { name: '기름 웅덩이', hp: 13, speed: 90.16,  damage: 4,  radius: 20, xp: 7 },
      foam:   { name: '스티로폼 떼', hp: 6,  speed: 112.24, damage: 5,  radius: 10, xp: 3 },
    },
    SPAWN: {
      maxEnemies: 300, distance: 720, distanceJitter: 80, angleAttempts: 16,
      initialDelayMs: 350, intervalMs: 1600, minIntervalMs: 330,
      lateRampMinute: 360, earlyIntervalRamp: 1, intervalRamp: 4.1,
      hpRamp: 0.002, speedRamp: 0.00035, extraEnemyEvery: 250,
      bands: [
        { minute: 0,   weights: { bag: 7, can: 3 } },
        { minute: 32,  weights: { bag: 6, can: 4, bottle: 3 } },
        { minute: 105, weights: { bag: 6, can: 4, bottle: 3, foam: 3 } },
        { minute: 190, weights: { bag: 6, can: 5, bottle: 4, oil: 2, foam: 1 } },
        { minute: 240, weights: { bag: 5, can: 6, bottle: 4, oil: 3, foam: 2 } },
        { minute: 420, weights: { bag: 5, can: 6, bottle: 5, oil: 4, foam: 2 } },
      ],
      elite: { minutes: [90, 270, 450], hpMul: 10, radiusMul: 1.5, speedMul: 0.62 },
      splitCount: 2, splitOffset: 16,
      oil: {
        near: 195, far: 265, shootRange: 390, intervalMs: 2100,
        bullet: { speed: 185, radius: 7, damage: 6.24, ttlMs: 2450 },
      },
      foam: {
        minCount: 5, maxCount: 8, spacing: 23, rushMs: 3600, rushSpeed: 225,
        scatterMs: 850, scatter: 1.25,
      },
    },
    BOSSES: {
      boss_tire: {
        minute: 180, name: '타이어 대왕', hp: 1250, speed: 73.95, damage: 15, radius: 40,
        initialRestMs: 1600, restMs: 2600, patterns: ['charge', 'summon'],
        charge: { telegraphMs: 1100, speed: 540, durationMs: 1000, damage: 19 },
        summon: { telegraphMs: 900, kind: 'can', count: 5, radius: 92 },
      },
      boss_net: {
        minute: 360, name: '폐그물 마녀', hp: 2700, speed: 85, damage: 17, radius: 42,
        initialRestMs: 1600, restMs: 2650, patterns: ['ring', 'net'],
        ring: { telegraphMs: 950, radius: 100, count: 16, speed: 207, bulletRadius: 8, damage: 11, ttlMs: 3600 },
        net: { telegraphMs: 1050, radius: 105, durationMs: 5000, slowMul: 0.5 },
      },
      boss_smog: {
        minute: 540, name: '매연 거인', hp: 6800, speed: 93.5, damage: 20, radius: 47,
        initialRestMs: 1500, restMs: 2450, patterns: ['charge', 'spiral', 'summon'],
        enrageAt: 0.5, enragedIntervalMul: 0.7,
        charge: { telegraphMs: 1000, speed: 610, durationMs: 1050, damage: 23 },
        spiral: {
          telegraphMs: 950, radius: 120, count: 5, speed: 218, bulletRadius: 8, damage: 12,
          ttlMs: 3650, volleys: 7, volleyIntervalMs: 160, turn: 0.42,
        },
        summon: { telegraphMs: 900, kind: 'bag', count: 7, radius: 105 },
      },
    },
    COMBAT: { gridSize: 96, hitFlashMs: 105, bossWarningMinMs: 800, contactDepth: 2 },
    // Geometry and presentation shared by the core. Weapon stats come from DF.Skills.
    WEAPON_PHYSICS: {
      quillTtlMs: 1600, quillSpread: 0.11, leafHitRadius: 15,
      bombFlashMs: 250, fragmentAreaMul: 0.48, fragmentDamageMul: 0.55,
    },
  };

  if (typeof module === 'object' && module.exports) module.exports = DATA;
  if (typeof window === 'object') (window.DF ||= {}).DATA = DATA;
})();
