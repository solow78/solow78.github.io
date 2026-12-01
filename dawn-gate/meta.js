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

  function hasUpgrade(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(UPGRADE_BY_ID, id);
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
      version: 1,
      coins: 0,
      runs: 0,
      upgrades: {
        gold: 0, gate: 0, reroll: 0, arsenal: 0, trade: 0, interest: 0
      },
      best: { waves: 0, kills: 0 }
    };
  }

  function cloneSave(save) {
    return {
      version: 1,
      coins: save.coins,
      runs: save.runs,
      upgrades: {
        gold: save.upgrades.gold,
        gate: save.upgrades.gate,
        reroll: save.upgrades.reroll,
        arsenal: save.upgrades.arsenal,
        trade: save.upgrades.trade,
        interest: save.upgrades.interest
      },
      best: { waves: save.best.waves, kills: save.best.kills }
    };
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
        version: 1,
        coins: toInt(raw.coins),
        runs: toInt(raw.runs),
        upgrades: {},
        best: {
          waves: toInt(srcBest.waves),
          kills: toInt(srcBest.kills)
        }
      };
      var i, id, def;
      for (i = 0; i < UPGRADE_IDS.length; i++) {
        id = UPGRADE_IDS[i];
        def = UPGRADE_BY_ID[id];
        out.upgrades[id] = clampLevel(srcUp[id], def.maxLevel);
      }
      return out;
    } catch (e) {
      return base;
    }
  }

  function cost(save, id) {
    if (!hasUpgrade(id)) return null;
    var def = UPGRADE_BY_ID[id];
    var level = save.upgrades[id] || 0;
    if (level >= def.maxLevel) return null;
    return def.costs[level];
  }

  function buy(save, id) {
    if (!hasUpgrade(id)) {
      return { ok: false, save: cloneSave(save), reason: 'unknown' };
    }
    var def = UPGRADE_BY_ID[id];
    var level = save.upgrades[id] || 0;
    if (level >= def.maxLevel) {
      return { ok: false, save: cloneSave(save), reason: 'max' };
    }
    var price = def.costs[level];
    if (save.coins < price) {
      return { ok: false, save: cloneSave(save), reason: 'coins' };
    }
    var next = cloneSave(save);
    next.coins = next.coins - price;
    next.upgrades[id] = level + 1;
    return { ok: true, save: next, reason: null };
  }

  function bonuses(save) {
    var u = save.upgrades;
    var unlocks = [];
    if (u.arsenal >= 1) unlocks.push('talisman');
    if (u.arsenal >= 2) unlocks.push('cannon');
    return {
      startGold: 20 * u.gold,
      gateHp: 3 * u.gate,
      rerolls: u.reroll,
      startUnlocks: unlocks,
      sellRate: Math.round((0.7 + 0.05 * u.trade) * 100) / 100,
      interestRate: 0.02 * u.interest
    };
  }

  function runReward(result) {
    var r = result || {};
    var waves = toInt(r.wavesCleared);
    var bosses = toInt(r.bossesDefeated);
    var bonus = r.won ? 60 : 0;
    return waves * 5 + bosses * 15 + bonus;
  }

  function recordRun(save, result) {
    var next = cloneSave(save);
    var reward = runReward(result);
    var r = result || {};
    var waves = toInt(r.wavesCleared);
    var kills = toInt(r.kills);
    next.coins = next.coins + reward;
    next.runs = next.runs + 1;
    if (waves > next.best.waves || (waves === next.best.waves && kills > next.best.kills)) {
      next.best.waves = waves;
      next.best.kills = kills;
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

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Meta;
  }
  root.DG = root.DG || {};
  root.DG.Meta = Meta;
})(typeof window !== 'undefined' ? window : globalThis);
