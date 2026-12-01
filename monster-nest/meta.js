(function (root) {
  'use strict';

  var MN = root.MN || (root.MN = {});

  var UPGRADE_IDS = ['gold', 'stones', 'limit', 'summon', 'gamble', 'mythic'];

  var UPGRADES = [
    { id: 'gold', name: '넉넉한 먹이', description: '시작 골드 +30', maxLevel: 5, costs: [30, 60, 100, 150, 220] },
    { id: 'stones', name: '행운의 부적', description: '시작 행운석 +1', maxLevel: 3, costs: [60, 140, 260] },
    { id: 'limit', name: '튼튼한 울타리', description: '적 한도 +5', maxLevel: 4, costs: [50, 110, 190, 300] },
    { id: 'summon', name: '좋은 알', description: '소환 확률 일반 −1%p, 영웅 +1%p', maxLevel: 3, costs: [80, 180, 320] },
    { id: 'gamble', name: '행운의 손', description: '도박 성공 확률 +2%p', maxLevel: 3, costs: [70, 160, 280] },
    { id: 'mythic', name: '전설의 혈통', description: '신화 피해 +10%', maxLevel: 3, costs: [90, 200, 350] }
  ];

  var UPGRADE_BY_ID = Object.create(null);
  for (var i = 0; i < UPGRADES.length; i++) {
    UPGRADE_BY_ID[UPGRADES[i].id] = UPGRADES[i];
  }

  function hasOwn(obj, key) {
    return obj != null && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function getUpgrade(id) {
    if (typeof id !== 'string') return null;
    return hasOwn(UPGRADE_BY_ID, id) ? UPGRADE_BY_ID[id] : null;
  }

  function toNonNegInt(v) {
    // 유한한 number만 인정. 문자열·boolean·배열·적대 객체는 Number() 변환/예외 없이 0
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 0;
    return Math.floor(v);
  }

  function clampLevel(v, maxLevel) {
    var n = toNonNegInt(v);
    if (n > maxLevel) n = maxLevel;
    return n;
  }

  function emptyUpgrades() {
    return { gold: 0, stones: 0, limit: 0, summon: 0, gamble: 0, mythic: 0 };
  }

  function newSave() {
    return {
      version: 1,
      dust: 0,
      runs: 0,
      upgrades: emptyUpgrades(),
      best: { waves: 0, kills: 0 }
    };
  }

  function copySave(save) {
    return {
      version: 1,
      dust: save.dust,
      runs: save.runs,
      upgrades: {
        gold: save.upgrades.gold,
        stones: save.upgrades.stones,
        limit: save.upgrades.limit,
        summon: save.upgrades.summon,
        gamble: save.upgrades.gamble,
        mythic: save.upgrades.mythic
      },
      best: { waves: save.best.waves, kills: save.best.kills }
    };
  }

  function normalize(raw) {
    var base = newSave();
    if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
      return base;
    }

    base.dust = toNonNegInt(raw.dust);
    base.runs = toNonNegInt(raw.runs);

    var srcUp = raw.upgrades;
    if (srcUp != null && typeof srcUp === 'object' && !Array.isArray(srcUp)) {
      for (var i = 0; i < UPGRADE_IDS.length; i++) {
        var id = UPGRADE_IDS[i];
        var track = UPGRADE_BY_ID[id];
        var level = hasOwn(srcUp, id) ? srcUp[id] : 0;
        base.upgrades[id] = clampLevel(level, track.maxLevel);
      }
    }

    var best = raw.best;
    if (best != null && typeof best === 'object' && !Array.isArray(best)) {
      base.best.waves = toNonNegInt(best.waves);
      base.best.kills = toNonNegInt(best.kills);
    }

    return base;
  }

  function cost(save, id) {
    var track = getUpgrade(id);
    if (!track) return null;
    var s = normalize(save);
    var level = s.upgrades[id];
    if (level >= track.maxLevel) return null;
    return track.costs[level];
  }

  function buy(save, id) {
    var track = getUpgrade(id);
    if (!track) {
      return { ok: false, save: copySave(normalize(save)), reason: 'unknown' };
    }
    var s = normalize(save);
    var level = s.upgrades[id];
    if (level >= track.maxLevel) {
      return { ok: false, save: copySave(s), reason: 'max' };
    }
    var price = track.costs[level];
    if (s.dust < price) {
      return { ok: false, save: copySave(s), reason: 'dust' };
    }
    var next = copySave(s);
    next.dust -= price;
    next.upgrades[id] = level + 1;
    return { ok: true, save: next, reason: null };
  }

  function bonuses(save) {
    var s = normalize(save);
    var u = s.upgrades;
    return {
      startGold: 30 * u.gold,
      startStones: u.stones,
      enemyLimit: 5 * u.limit,
      summonLuck: u.summon,
      gambleLuck: 0.02 * u.gamble,
      mythicDmg: 0.1 * u.mythic
    };
  }

  function runReward(result) {
    var r = result && typeof result === 'object' ? result : {};
    var waves = toNonNegInt(r.wavesCleared);
    var bosses = toNonNegInt(r.bossesDefeated);
    var won = !!r.won;
    return waves * 3 + bosses * 20 + (won ? 100 : 0);
  }

  function recordRun(save, result) {
    var s = copySave(normalize(save));
    var reward = runReward(result);
    s.dust += reward;
    s.runs += 1;

    var r = result && typeof result === 'object' ? result : {};
    var waves = toNonNegInt(r.wavesCleared);
    var kills = toNonNegInt(r.kills);
    if (waves > s.best.waves || (waves === s.best.waves && kills > s.best.kills)) {
      s.best.waves = waves;
      s.best.kills = kills;
    }
    return s;
  }

  function encode(save) {
    return JSON.stringify(normalize(save));
  }

  function decode(text) {
    if (typeof text !== 'string') return newSave();
    try {
      return normalize(JSON.parse(text));
    } catch (e) {
      return newSave();
    }
  }

  var Meta = {
    UPGRADES: UPGRADES,
    newSave: newSave,
    normalize: normalize,
    cost: cost,
    buy: buy,
    bonuses: bonuses,
    runReward: runReward,
    recordRun: recordRun,
    encode: encode,
    decode: decode
  };

  MN.Meta = Meta;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Meta;
  }
})(typeof window !== 'undefined' ? window : globalThis);
