(function (root) {
  'use strict';

  var UPGRADES = [
    {
      id: 'hp',
      name: '튼튼한 몸',
      description: '최대 체력 +10',
      maxLevel: 5,
      costs: [20, 40, 70, 110, 160]
    },
    {
      id: 'power',
      name: '단단한 가시',
      description: '피해 +8%',
      maxLevel: 5,
      costs: [25, 50, 85, 130, 190]
    },
    {
      id: 'speed',
      name: '날쌘 발',
      description: '이동 +5%',
      maxLevel: 5,
      costs: [20, 40, 70, 110, 160]
    },
    {
      id: 'magnet',
      name: '넓은 코',
      description: '줍기 반경 +15%',
      maxLevel: 5,
      costs: [15, 30, 55, 90, 130]
    },
    {
      id: 'growth',
      name: '숲의 지혜',
      description: '경험치 +8%',
      maxLevel: 5,
      costs: [25, 50, 85, 130, 190]
    },
    {
      id: 'revive',
      name: '두 번째 기회',
      description: '판마다 부활 1회',
      maxLevel: 1,
      costs: [200]
    }
  ];

  var UPGRADE_BY_ID = Object.create(null);
  var u;
  for (u = 0; u < UPGRADES.length; u++) {
    UPGRADE_BY_ID[UPGRADES[u].id] = UPGRADES[u];
  }

  function knownUpgrade(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(UPGRADE_BY_ID, id);
  }

  function intNonNeg(v) {
    if (typeof v !== 'number' || !isFinite(v)) return 0;
    if (v < 0) return 0;
    return Math.floor(v);
  }

  function clampLevel(v, maxLevel) {
    var n = intNonNeg(v);
    if (n > maxLevel) n = maxLevel;
    return n;
  }

  function newSave() {
    return {
      version: 1,
      acorns: 0,
      runs: 0,
      upgrades: {
        hp: 0,
        power: 0,
        speed: 0,
        magnet: 0,
        growth: 0,
        revive: 0
      },
      best: { minutes: 0, kills: 0 }
    };
  }

  function normalize(raw) {
    try {
      var base = newSave();
      if (raw === null || raw === undefined) return base;
      if (typeof raw !== 'object' || Array.isArray(raw)) return base;

      base.acorns = intNonNeg(raw.acorns);
      base.runs = intNonNeg(raw.runs);

      var srcUp = raw.upgrades && typeof raw.upgrades === 'object' && !Array.isArray(raw.upgrades)
        ? raw.upgrades
        : {};
      var i;
      for (i = 0; i < UPGRADES.length; i++) {
        var info = UPGRADES[i];
        base.upgrades[info.id] = clampLevel(srcUp[info.id], info.maxLevel);
      }

      var srcBest = raw.best && typeof raw.best === 'object' && !Array.isArray(raw.best)
        ? raw.best
        : {};
      base.best = {
        minutes: intNonNeg(srcBest.minutes),
        kills: intNonNeg(srcBest.kills)
      };

      base.version = 1;
      return base;
    } catch (e) {
      return newSave();
    }
  }

  function copySave(save) {
    return normalize(save);
  }

  function cost(save, id) {
    if (!knownUpgrade(id)) return null;
    var info = UPGRADE_BY_ID[id];
    var s = normalize(save);
    var lv = s.upgrades[id];
    if (lv >= info.maxLevel) return null;
    return info.costs[lv];
  }

  function buy(save, id) {
    var s = normalize(save);
    if (!knownUpgrade(id)) {
      return { ok: false, save: s, reason: 'unknown' };
    }
    var info = UPGRADE_BY_ID[id];
    var lv = s.upgrades[id];
    if (lv >= info.maxLevel) {
      return { ok: false, save: s, reason: 'max' };
    }
    var price = info.costs[lv];
    if (s.acorns < price) {
      return { ok: false, save: s, reason: 'acorns' };
    }
    var next = copySave(s);
    next.acorns -= price;
    next.upgrades[id] = lv + 1;
    return { ok: true, save: next, reason: null };
  }

  function bonuses(save) {
    var s = normalize(save);
    var up = s.upgrades;
    return {
      maxHp: 10 * up.hp,
      damageMul: 1 + 0.08 * up.power,
      speedMul: 1 + 0.05 * up.speed,
      magnetMul: 1 + 0.15 * up.magnet,
      xpMul: 1 + 0.08 * up.growth,
      revives: up.revive
    };
  }

  function runReward(result) {
    var r = result || {};
    var acorns = intNonNeg(r.acorns);
    return acorns + (r.won ? 30 : 0);
  }

  function recordRun(save, result) {
    var s = copySave(save);
    var r = result || {};
    var reward = runReward(r);
    s.acorns += reward;
    s.runs += 1;

    var minutes = intNonNeg(r.minutes);
    var kills = intNonNeg(r.kills);
    if (
      minutes > s.best.minutes ||
      (minutes === s.best.minutes && kills > s.best.kills)
    ) {
      s.best = { minutes: minutes, kills: kills };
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

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Meta;
  }
  var g = typeof root !== 'undefined' ? root : typeof window !== 'undefined' ? window : this;
  if (g) {
    if (!g.DF) g.DF = {};
    g.DF.Meta = Meta;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
