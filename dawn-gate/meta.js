(function (root) {
  'use strict';

  var UPGRADES = [
    {
      id: 'gold', name: '군자금', description: '시작 냥이 늘어난다.',
      maxLevel: 5, costs: [30, 60, 100, 150, 220]
    },
    {
      id: 'gate', name: '성벽 보수', description: '성문 내구도가 오른다.',
      maxLevel: 5, costs: [30, 60, 100, 150, 220]
    },
    {
      id: 'reroll', name: '점괘', description: '카드 다시 뽑기가 늘어난다.',
      maxLevel: 3, costs: [50, 120, 220]
    },
    {
      id: 'arsenal', name: '무기고', description: '시작 탑이 늘어난다.',
      maxLevel: 2, costs: [80, 200]
    },
    {
      id: 'trade', name: '이문', description: '판매 환급이 오른다.',
      maxLevel: 4, costs: [25, 50, 90, 140]
    },
    {
      id: 'interest', name: '이자', description: '보유 냥에 이자가 붙는다.',
      maxLevel: 5, costs: [40, 80, 130, 190, 260]
    }
  ];

  var UPGRADE_IDS = ['gold', 'gate', 'reroll', 'arsenal', 'trade', 'interest'];
  var UPGRADE_BY_ID = Object.create(null);
  var ui;
  for (ui = 0; ui < UPGRADES.length; ui++) {
    UPGRADE_BY_ID[UPGRADES[ui].id] = UPGRADES[ui];
  }

  var MAP_IDS = ['gate', 'crossroads', 'river', 'ridge'];
  var MAP_NAMES = {
    gate: '정문 앞 마당',
    crossroads: '갈림길 서낭당',
    river: '물길 마을',
    ridge: '봉수대 고개'
  };
  var MAP_INDEX = Object.create(null);
  var mi;
  for (mi = 0; mi < MAP_IDS.length; mi++) {
    MAP_INDEX[MAP_IDS[mi]] = mi;
  }

  var DIFFICULTIES = [
    { id: 'normal', name: '보통', rewardMul: 1 },
    { id: 'hard', name: '험한 밤', rewardMul: 1.5 },
    { id: 'nightmare', name: '백귀야행', rewardMul: 2 }
  ];
  var DIFF_BY_ID = Object.create(null);
  var di;
  for (di = 0; di < DIFFICULTIES.length; di++) {
    DIFF_BY_ID[DIFFICULTIES[di].id] = DIFFICULTIES[di];
  }

  var FIRST_CLEAR = { normal: 50, hard: 100, nightmare: 150 };

  function hasUpgrade(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(UPGRADE_BY_ID, id);
  }

  function isKnownMap(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(MAP_INDEX, id);
  }

  function difficultyDef(id) {
    if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(DIFF_BY_ID, id)) return null;
    return DIFF_BY_ID[id];
  }

  function toInt(v) {
    if (typeof v !== 'number' || !isFinite(v) || v < 0) return 0;
    return Math.floor(v);
  }

  function clampLevel(v, max) {
    var n = toInt(v);
    if (n > max) n = max;
    return n;
  }

  function newSave() {
    return {
      version: 2,
      coins: 0,
      runs: 0,
      upgrades: {
        gold: 0, gate: 0, reroll: 0, arsenal: 0, trade: 0, interest: 0
      },
      best: { waves: 0, kills: 0 },
      maps: {},
      last: { map: 'gate', difficulty: 'normal' }
    };
  }

  function cloneMaps(maps) {
    var out = {};
    if (!maps || typeof maps !== 'object' || Array.isArray(maps)) return out;
    var i, d, id, did, src, cell, bucket;
    for (i = 0; i < MAP_IDS.length; i++) {
      id = MAP_IDS[i];
      if (!Object.prototype.hasOwnProperty.call(maps, id)) continue;
      src = maps[id];
      if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
      bucket = null;
      for (d = 0; d < DIFFICULTIES.length; d++) {
        did = DIFFICULTIES[d].id;
        if (!Object.prototype.hasOwnProperty.call(src, did)) continue;
        cell = src[did];
        if (!cell || typeof cell !== 'object' || Array.isArray(cell)) continue;
        if (!bucket) bucket = {};
        bucket[did] = { stars: cell.stars, bestWaves: cell.bestWaves };
      }
      if (bucket) out[id] = bucket;
    }
    return out;
  }

  function plainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function ownNumber(obj, key) {
    if (!plainObject(obj) || typeof key !== 'string') return null;
    if (!Object.prototype.hasOwnProperty.call(obj, key)) return null;
    var v = obj[key];
    if (typeof v !== 'number' || !isFinite(v)) return null;
    return v;
  }

  function copyUpgradeLevels(src) {
    var out = { gold: 0, gate: 0, reroll: 0, arsenal: 0, trade: 0, interest: 0 };
    var i, id, n;
    for (i = 0; i < UPGRADE_IDS.length; i++) {
      id = UPGRADE_IDS[i];
      n = ownNumber(src, id);
      out[id] = n === null ? 0 : n;
    }
    return out;
  }

  function cloneSave(save) {
    if (!plainObject(save)) return newSave();
    var coins = ownNumber(save, 'coins');
    var runs = ownNumber(save, 'runs');
    var waves = ownNumber(save.best, 'waves');
    var kills = ownNumber(save.best, 'kills');
    return {
      version: 2,
      coins: coins === null ? 0 : coins,
      runs: runs === null ? 0 : runs,
      upgrades: copyUpgradeLevels(save.upgrades),
      best: {
        waves: waves === null ? 0 : waves,
        kills: kills === null ? 0 : kills
      },
      maps: cloneMaps(save.maps),
      last: readLast(save.last)
    };
  }

  function readCell(src) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) return null;
    return {
      stars: clampLevel(src.stars, 3),
      bestWaves: clampLevel(src.bestWaves, 20)
    };
  }

  function readMaps(rawMaps) {
    var out = {};
    if (!rawMaps || typeof rawMaps !== 'object' || Array.isArray(rawMaps)) return out;
    var i, d, id, did, srcBucket, cell, bucket;
    for (i = 0; i < MAP_IDS.length; i++) {
      id = MAP_IDS[i];
      if (!Object.prototype.hasOwnProperty.call(rawMaps, id)) continue;
      srcBucket = rawMaps[id];
      if (!srcBucket || typeof srcBucket !== 'object' || Array.isArray(srcBucket)) continue;
      bucket = null;
      for (d = 0; d < DIFFICULTIES.length; d++) {
        did = DIFFICULTIES[d].id;
        if (!Object.prototype.hasOwnProperty.call(srcBucket, did)) continue;
        cell = readCell(srcBucket[did]);
        if (!cell) continue;
        if (!bucket) bucket = {};
        bucket[did] = cell;
      }
      if (bucket) out[id] = bucket;
    }
    return out;
  }

  function readLast(rawLast) {
    var fallback = { map: 'gate', difficulty: 'normal' };
    if (!rawLast || typeof rawLast !== 'object' || Array.isArray(rawLast)) return fallback;
    if (!isKnownMap(rawLast.map) || !difficultyDef(rawLast.difficulty)) return fallback;
    return { map: rawLast.map, difficulty: rawLast.difficulty };
  }

  function normalize(raw) {
    var base = newSave();
    try {
      if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
        return base;
      }
      var srcUp = (raw.upgrades && typeof raw.upgrades === 'object' && !Array.isArray(raw.upgrades))
        ? raw.upgrades : {};
      var srcBest = (raw.best && typeof raw.best === 'object' && !Array.isArray(raw.best))
        ? raw.best : {};
      var out = {
        version: 2,
        coins: toInt(raw.coins),
        runs: toInt(raw.runs),
        upgrades: {},
        best: {
          waves: toInt(srcBest.waves),
          kills: toInt(srcBest.kills)
        },
        maps: {},
        last: { map: 'gate', difficulty: 'normal' }
      };
      var i, id, def;
      for (i = 0; i < UPGRADE_IDS.length; i++) {
        id = UPGRADE_IDS[i];
        def = UPGRADE_BY_ID[id];
        out.upgrades[id] = clampLevel(srcUp[id], def.maxLevel);
      }
      if (raw.version === 1) {
        var waves = out.best.waves;
        out.maps.gate = {
          normal: {
            stars: waves >= 20 ? 1 : 0,
            bestWaves: waves > 20 ? 20 : waves
          }
        };
      } else {
        out.maps = readMaps(raw.maps);
        out.last = readLast(raw.last);
      }
      return out;
    } catch (e) {
      return base;
    }
  }

  function upgradeLevel(save, id) {
    var level = ownNumber(plainObject(save) ? save.upgrades : null, id);
    return level === null ? 0 : level;
  }

  function cost(save, id) {
    if (!hasUpgrade(id)) return null;
    var def = UPGRADE_BY_ID[id];
    var level = upgradeLevel(save, id);
    if (level >= def.maxLevel) return null;
    return def.costs[level];
  }

  function buy(save, id) {
    if (!hasUpgrade(id)) {
      return { ok: false, save: cloneSave(save), reason: 'unknown' };
    }
    var def = UPGRADE_BY_ID[id];
    var level = upgradeLevel(save, id);
    if (level >= def.maxLevel) {
      return { ok: false, save: cloneSave(save), reason: 'max' };
    }
    var price = def.costs[level];
    var coins = ownNumber(save, 'coins');
    if (coins === null) coins = 0;
    if (typeof price !== 'number' || !isFinite(price) || !(coins >= price)) {
      return { ok: false, save: cloneSave(save), reason: 'coins' };
    }
    var next = cloneSave(save);
    next.coins = next.coins - price;
    next.upgrades[id] = level + 1;
    return { ok: true, save: next, reason: null };
  }

  function bonuses(save) {
    var gold = upgradeLevel(save, 'gold');
    var gate = upgradeLevel(save, 'gate');
    var reroll = upgradeLevel(save, 'reroll');
    var arsenal = upgradeLevel(save, 'arsenal');
    var trade = upgradeLevel(save, 'trade');
    var interest = upgradeLevel(save, 'interest');
    var unlocks = [];
    if (arsenal >= 1) unlocks.push('talisman');
    if (arsenal >= 2) unlocks.push('cannon');
    return {
      startGold: 20 * gold,
      gateHp: 3 * gate,
      rerolls: reroll,
      startUnlocks: unlocks,
      sellRate: Math.round((0.7 + 0.05 * trade) * 100) / 100,
      interestRate: 0.02 * interest
    };
  }

  function mapCell(save, mapId, diffId) {
    if (!plainObject(save) || !plainObject(save.maps)) return null;
    if (typeof mapId !== 'string' || !Object.prototype.hasOwnProperty.call(save.maps, mapId)) return null;
    var bucket = save.maps[mapId];
    if (!plainObject(bucket)) return null;
    if (typeof diffId !== 'string' || !Object.prototype.hasOwnProperty.call(bucket, diffId)) return null;
    var cell = bucket[diffId];
    if (!plainObject(cell)) return null;
    return cell;
  }

  function cellStars(cell) {
    if (!plainObject(cell) || !Object.prototype.hasOwnProperty.call(cell, 'stars')) return 0;
    return clampLevel(cell.stars, 3);
  }

  function cellWaves(cell) {
    if (!cell || typeof cell.bestWaves !== 'number' || !isFinite(cell.bestWaves)) return 0;
    return cell.bestWaves;
  }

  function isUnlocked(save, mapId, difficulty) {
    if (!isKnownMap(mapId) || !difficultyDef(difficulty)) return false;
    if (mapId === 'gate' && difficulty === 'normal') return true;
    if (difficulty === 'normal') {
      var prev = MAP_IDS[MAP_INDEX[mapId] - 1];
      return cellWaves(mapCell(save, prev, 'normal')) >= 10;
    }
    if (difficulty === 'hard') {
      return cellStars(mapCell(save, mapId, 'normal')) >= 1;
    }
    return cellStars(mapCell(save, mapId, 'hard')) >= 1;
  }

  function lockReason(save, mapId, difficulty) {
    if (!isKnownMap(mapId) || !difficultyDef(difficulty)) return '알 수 없는 전장';
    if (isUnlocked(save, mapId, difficulty)) return null;
    if (difficulty === 'normal') {
      var prev = MAP_IDS[MAP_INDEX[mapId] - 1];
      return MAP_NAMES[prev] + ' 보통에서 10웨이브를 막으면 열린다';
    }
    if (difficulty === 'hard') {
      return MAP_NAMES[mapId] + ' 보통에서 별을 받으면 열린다';
    }
    return MAP_NAMES[mapId] + ' 험한 밤에서 별을 받으면 열린다';
  }

  function stars(result) {
    var r = (result && typeof result === 'object') ? result : {};
    if (!r.won) return 0;
    var maxHp = r.gateHpMax;
    if (typeof maxHp !== 'number' || !isFinite(maxHp) || maxHp <= 0) return 1;
    var hp = (typeof r.gateHp === 'number' && isFinite(r.gateHp)) ? r.gateHp : 0;
    var n = 1;
    if (hp >= maxHp * 0.6) n += 1;
    if (hp >= maxHp * 0.9) n += 1;
    return n;
  }

  function recordedStars(save, mapId, diffId) {
    return cellStars(mapCell(save, mapId, diffId));
  }

  function runReward(result, save) {
    var r = (result && typeof result === 'object') ? result : {};
    var waves = toInt(r.wavesCleared);
    var bosses = toInt(r.bossesDefeated);
    var base = waves * 5 + bosses * 15 + (r.won ? 60 : 0);
    var diff = difficultyDef(r.difficulty);
    var mul = diff ? diff.rewardMul : 1;
    var coins = Math.floor(base * mul);
    var firstClear = false;
    if (r.won && plainObject(save) && diff && isKnownMap(r.map)) {
      if (recordedStars(save, r.map, diff.id) === 0) {
        coins += FIRST_CLEAR[diff.id];
        firstClear = true;
      }
    }
    return { coins: coins, firstClear: firstClear };
  }

  function recordRun(save, result) {
    var next = cloneSave(save);
    var reward = runReward(result, save);
    var r = (result && typeof result === 'object') ? result : {};
    var waves = toInt(r.wavesCleared);
    var kills = toInt(r.kills);
    next.coins = next.coins + reward.coins;
    next.runs = next.runs + 1;
    if (waves > next.best.waves || (waves === next.best.waves && kills > next.best.kills)) {
      next.best.waves = waves;
      next.best.kills = kills;
    }
    if (isKnownMap(r.map) && difficultyDef(r.difficulty)) {
      if (!next.maps[r.map]) next.maps[r.map] = {};
      var prev = next.maps[r.map][r.difficulty];
      var bw = waves > 20 ? 20 : waves;
      var earned = stars(r);
      if (earned > 3) earned = 3;
      var prevStars = cellStars(prev);
      if (prevStars > 3) prevStars = 3;
      var prevWaves = cellWaves(prev);
      if (prevWaves > 20) prevWaves = 20;
      next.maps[r.map][r.difficulty] = {
        stars: prevStars > earned ? prevStars : earned,
        bestWaves: prevWaves > bw ? prevWaves : bw
      };
    }
    return next;
  }

  function setLast(save, mapId, difficulty) {
    var next = cloneSave(save);
    if (isKnownMap(mapId) && difficultyDef(difficulty)) {
      next.last = { map: mapId, difficulty: difficulty };
    }
    return next;
  }

  function encode(save) {
    return JSON.stringify(cloneSave(save));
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
    MAP_IDS: MAP_IDS,
    MAP_NAMES: MAP_NAMES,
    DIFFICULTIES: DIFFICULTIES,
    newSave: newSave,
    normalize: normalize,
    cost: cost,
    buy: buy,
    bonuses: bonuses,
    isUnlocked: isUnlocked,
    lockReason: lockReason,
    stars: stars,
    runReward: runReward,
    recordRun: recordRun,
    setLast: setLast,
    encode: encode,
    decode: decode
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Meta;
  }
  root.DG = root.DG || {};
  root.DG.Meta = Meta;
})(typeof window !== 'undefined' ? window : globalThis);
