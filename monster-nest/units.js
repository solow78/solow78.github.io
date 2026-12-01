(function (root) {
  'use strict';

  var MN = root.MN || (root.MN = {});

  var STAT_KEYS = [
    'dmgType', 'damage', 'cooldownMs', 'range', 'splash', 'targets',
    'critChance', 'critMul', 'slowPct', 'slowMs', 'stunMs',
    'poisonDps', 'poisonMs', 'armorShred', 'armorShredMs', 'bossMul',
    'buffAtkSpd', 'buffScope'
  ];

  var TIER_ORDER = ['common', 'rare', 'epic', 'legend'];
  var MERGE_NEXT = { common: 'rare', rare: 'epic', epic: 'legend' };

  var TIERS = [
    { id: 'common', name: '일반', color: '#d9d4c7', sell: 10 },
    { id: 'rare', name: '희귀', color: '#4f8fe8', sell: 25 },
    { id: 'epic', name: '영웅', color: '#a65fe6', sell: 60 },
    { id: 'legend', name: '전설', color: '#e8b445', sell: 150 },
    { id: 'mythic', name: '신화', color: '#e5483f', sell: 0 }
  ];

  function unit(base) {
    var u = {
      id: base.id,
      name: base.name,
      tier: base.tier,
      icon: base.icon,
      role: base.role,
      description: base.description,
      dmgType: base.dmgType,
      damage: base.damage || 0,
      cooldownMs: base.cooldownMs || 0,
      range: base.range || 0,
      splash: base.splash || 0,
      targets: base.targets != null ? base.targets : 1,
      critChance: base.critChance || 0,
      critMul: base.critMul != null ? base.critMul : 2,
      slowPct: base.slowPct || 0,
      slowMs: base.slowMs || 0,
      stunMs: base.stunMs || 0,
      poisonDps: base.poisonDps || 0,
      poisonMs: base.poisonMs || 0,
      armorShred: base.armorShred || 0,
      armorShredMs: base.armorShredMs || 0,
      bossMul: base.bossMul != null ? base.bossMul : 1,
      buffAtkSpd: base.buffAtkSpd || 0,
      buffScope: base.buffScope != null ? base.buffScope : null
    };
    return u;
  }

  var UNITS = [
    unit({ id: 'wolf', name: '회색늑대', tier: 'common', icon: '늑', role: '물리 단일', description: '낮게 웅크렸다가 가장 앞선 적의 목을 노린다', dmgType: 'phys', damage: 7, cooldownMs: 600, range: 2.2 }),
    unit({ id: 'boar', name: '멧돼지', tier: 'common', icon: '돼', role: '범위', description: '땅을 박차고 돌진해 주변까지 들이받는다', dmgType: 'phys', damage: 14, cooldownMs: 1400, range: 1.6, splash: 0.8 }),
    unit({ id: 'firefly', name: '반딧불 정령', tier: 'common', icon: '빛', role: '마법', description: '희미한 불씨로 먼 적을 가볍게 태운다', dmgType: 'magic', damage: 8, cooldownMs: 900, range: 2.6 }),
    unit({ id: 'turtle', name: '바위거북', tier: 'common', icon: '거', role: '감속', description: '묵직한 등딱지로 적을 붙잡아 발걸음을 늦춘다', dmgType: 'phys', damage: 6, cooldownMs: 1000, range: 2.2, slowPct: 0.2, slowMs: 1500 }),
    unit({ id: 'lynx', name: '스라소니', tier: 'rare', icon: '스', role: '치명타', description: '숨죽인 채 급소를 노려 한 번에 찢는다', dmgType: 'phys', damage: 16, cooldownMs: 550, range: 2.4, critChance: 0.25 }),
    unit({ id: 'golem', name: '진흙 골렘', tier: 'rare', icon: '골', role: '범위', description: '진흙 주먹을 내려찍어 주변을 멍들게 한다', dmgType: 'phys', damage: 40, cooldownMs: 1500, range: 1.8, splash: 1.0, stunMs: 300 }),
    unit({ id: 'harpy', name: '하피', tier: 'rare', icon: '하', role: '다중', description: '날개짓으로 가까운 적 둘을 동시에 후려친다', dmgType: 'phys', damage: 12, cooldownMs: 700, range: 2.8, targets: 2 }),
    unit({ id: 'toad', name: '독두꺼비', tier: 'rare', icon: '두', role: '독', description: '끈적한 독을 뱉어 적의 숨결을 서서히 끊는다', dmgType: 'magic', damage: 10, cooldownMs: 1000, range: 2.4, poisonDps: 20, poisonMs: 3000 }),
    unit({ id: 'griffin', name: '그리폰', tier: 'epic', icon: '그', role: '치명타', description: '하늘에서 내리꽂히며 급소를 쪼아 벤다', dmgType: 'phys', damage: 60, cooldownMs: 650, range: 3.0, critChance: 0.2 }),
    unit({ id: 'minotaur', name: '미노타우로스', tier: 'epic', icon: '미', role: '방어 깎기', description: '뿔로 방어를 부수고 주변을 함께 짓밟는다', dmgType: 'phys', damage: 120, cooldownMs: 1400, range: 1.8, splash: 1.0, armorShred: 15, armorShredMs: 4000 }),
    unit({ id: 'naga', name: '나가', tier: 'epic', icon: '나', role: '감속', description: '차가운 마법 물결로 무리를 늦춘다', dmgType: 'magic', damage: 50, cooldownMs: 1000, range: 2.6, splash: 1.2, slowPct: 0.35, slowMs: 2000 }),
    unit({ id: 'treant', name: '고목 트렌트', tier: 'epic', icon: '목', role: '버프', description: '뿌리로 이웃 몬스터의 숨결을 북돋운다', dmgType: 'magic', damage: 40, cooldownMs: 1200, range: 2.4, buffAtkSpd: 0.2, buffScope: 'adjacent' }),
    unit({ id: 'phoenix', name: '불사조', tier: 'legend', icon: '불', role: '독', description: '불꽃 재를 뿌려 오래도록 태운다', dmgType: 'magic', damage: 140, cooldownMs: 900, range: 2.8, splash: 1.2, poisonDps: 80, poisonMs: 3000 }),
    unit({ id: 'hydra', name: '히드라', tier: 'legend', icon: '히', role: '다중', description: '여러 머리가 각기 다른 적을 물어뜯는다', dmgType: 'phys', damage: 110, cooldownMs: 700, range: 2.6, targets: 3 }),
    unit({ id: 'manticore', name: '만티코어', tier: 'legend', icon: '만', role: '치명타', description: '독침을 박아 넣고 급소를 물어 찢는다', dmgType: 'phys', damage: 260, cooldownMs: 800, range: 2.8, critChance: 0.2, critMul: 2.5, poisonDps: 60, poisonMs: 3000 }),
    unit({ id: 'elder_dragon', name: '태고의 용', tier: 'mythic', icon: '용', role: '범위', description: '숨결로 넓은 길을 태우고 독을 남긴다', dmgType: 'magic', damage: 600, cooldownMs: 1500, range: 3.2, splash: 2.0, poisonDps: 200, poisonMs: 3000 }),
    unit({ id: 'kraken', name: '심해 크라켄', tier: 'mythic', icon: '크', role: '다중', description: '촉수로 여러 적을 붙잡아 물살을 늦춘다', dmgType: 'magic', damage: 420, cooldownMs: 900, range: 3.0, targets: 4, slowPct: 0.4, slowMs: 2000 }),
    unit({ id: 'behemoth', name: '베히모스', tier: 'mythic', icon: '베', role: '범위', description: '거대한 몸집으로 보스를 짓누르며 방어를 부순다', dmgType: 'phys', damage: 900, cooldownMs: 1600, range: 2.0, splash: 1.6, stunMs: 500, armorShred: 25, armorShredMs: 4000, bossMul: 2 }),
    unit({ id: 'world_spirit', name: '세계수 정령', tier: 'mythic', icon: '세', role: '버프', description: '둥지 전체의 숨결을 북돋우며 마법을 퍼붓는다', dmgType: 'magic', damage: 480, cooldownMs: 1000, range: 3.4, splash: 1.0, buffAtkSpd: 0.2, buffScope: 'all' })
  ];

  var UNIT_BY_ID = Object.create(null);
  for (var i = 0; i < UNITS.length; i++) UNIT_BY_ID[UNITS[i].id] = UNITS[i];

  var RECIPES = [
    { id: 'r_dragon', result: 'elder_dragon', ingredients: ['phoenix', 'griffin', 'harpy'] },
    { id: 'r_kraken', result: 'kraken', ingredients: ['hydra', 'naga', 'toad'] },
    { id: 'r_behemoth', result: 'behemoth', ingredients: ['manticore', 'minotaur', 'golem'] },
    { id: 'r_spirit', result: 'world_spirit', ingredients: ['hydra', 'treant', 'lynx'] }
  ];

  var SUMMON_ODDS = [
    { common: 0.70, rare: 0.25, epic: 0.05, legend: 0 },
    { common: 0.66, rare: 0.27, epic: 0.065, legend: 0.005 },
    { common: 0.62, rare: 0.29, epic: 0.08, legend: 0.01 },
    { common: 0.58, rare: 0.30, epic: 0.10, legend: 0.02 },
    { common: 0.54, rare: 0.31, epic: 0.12, legend: 0.03 },
    { common: 0.50, rare: 0.32, epic: 0.14, legend: 0.04 }
  ];

  var GAMBLE = [
    { tier: 'rare', stones: 1, chance: 0.55, pity: 0 },
    { tier: 'epic', stones: 2, chance: 0.25, pity: 6 },
    { tier: 'legend', stones: 3, chance: 0.08, pity: 15 }
  ];

  var LUCK_COSTS = [100, 200, 350, 550, 800];

  var UPGRADES = [
    { id: 'low', name: '일반·희귀 강화', currency: 'gold', maxLevel: 12, description: '일반·희귀 공격력 +10%' },
    { id: 'high', name: '영웅·전설 강화', currency: 'gold', maxLevel: 12, description: '영웅·전설 공격력 +10%' },
    { id: 'myth', name: '신화 강화', currency: 'stones', maxLevel: 10, description: '신화 공격력 +12%' },
    { id: 'luck', name: '소환 확률', currency: 'gold', maxLevel: 5, description: '소환 확률 표 레벨 +1' }
  ];

  function clampLevel(v, min, max) {
    var n = Number(v);
    if (!Number.isFinite(n)) return min;
    return Math.max(min, Math.min(max, Math.floor(n)));
  }

  function safeNum(v) {
    var n = Number(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return n;
  }

  function copyUnit(u) {
    var o = {
      id: u.id,
      name: u.name,
      tier: u.tier,
      icon: u.icon,
      role: u.role,
      description: u.description
    };
    for (var i = 0; i < STAT_KEYS.length; i++) {
      o[STAT_KEYS[i]] = u[STAT_KEYS[i]];
    }
    return o;
  }

  function copyStats(u) {
    var o = {};
    for (var i = 0; i < STAT_KEYS.length; i++) {
      o[STAT_KEYS[i]] = u[STAT_KEYS[i]];
    }
    return o;
  }

  function get(id) {
    var u = UNIT_BY_ID[id];
    return u ? copyUnit(u) : null;
  }

  function byTier(tier) {
    var out = [];
    for (var i = 0; i < UNITS.length; i++) {
      if (UNITS[i].tier === tier) out.push(copyUnit(UNITS[i]));
    }
    return out;
  }

  function summonOdds(luckLevel, bonuses) {
    var level = clampLevel(luckLevel, 0, 5);
    var base = SUMMON_ODDS[level];
    var luck = clampLevel(bonuses && bonuses.summonLuck, 0, 3);
    var common = Math.max(0, base.common - 0.01 * luck);
    var rare = base.rare;
    var epic = Math.max(0, base.epic + 0.01 * luck);
    var legend = Math.max(0, base.legend);
    var sum = common + rare + epic + legend;
    if (sum <= 0) {
      return { common: 1, rare: 0, epic: 0, legend: 0 };
    }
    return {
      common: common / sum,
      rare: rare / sum,
      epic: epic / sum,
      legend: legend / sum
    };
  }

  function pickTier(rng, odds) {
    var r = rng();
    var acc = 0;
    var last = null;
    for (var i = 0; i < TIER_ORDER.length; i++) {
      var t = TIER_ORDER[i];
      var p = odds[t];
      if (!(p > 0)) continue;
      last = t;
      acc += p;
      if (r < acc) return t;
    }
    return last || 'common';
  }

  function pickFromList(rng, list) {
    if (!list.length) return null;
    var idx = Math.floor(rng() * list.length);
    if (idx >= list.length) idx = list.length - 1;
    if (idx < 0) idx = 0;
    return list[idx].id;
  }

  function rollSummon(rng, luckLevel, bonuses) {
    var odds = summonOdds(luckLevel, bonuses);
    var tier = pickTier(rng, odds);
    var list = [];
    for (var i = 0; i < UNITS.length; i++) {
      if (UNITS[i].tier === tier) list.push(UNITS[i]);
    }
    return pickFromList(rng, list);
  }

  function mergeResult(tier, rng) {
    var next = MERGE_NEXT[tier];
    if (!next) return null;
    var list = [];
    for (var i = 0; i < UNITS.length; i++) {
      if (UNITS[i].tier === next) list.push(UNITS[i]);
    }
    return pickFromList(rng, list);
  }

  function gambleChance(tier, bonuses) {
    var entry = null;
    for (var i = 0; i < GAMBLE.length; i++) {
      if (GAMBLE[i].tier === tier) { entry = GAMBLE[i]; break; }
    }
    if (!entry) return null;
    var luck = Number(bonuses && bonuses.gambleLuck);
    if (!Number.isFinite(luck) || luck < 0) luck = 0;
    if (luck > 0.06) luck = 0.06;
    var chance = entry.chance + luck;
    if (chance > 1) chance = 1;
    if (chance < 0) chance = 0;
    return chance;
  }

  function rollGamble(tier, rng) {
    var list = [];
    for (var i = 0; i < UNITS.length; i++) {
      if (UNITS[i].tier === tier) list.push(UNITS[i]);
    }
    return pickFromList(rng, list);
  }

  function upgradeCost(trackId, level) {
    var track = null;
    for (var i = 0; i < UPGRADES.length; i++) {
      if (UPGRADES[i].id === trackId) { track = UPGRADES[i]; break; }
    }
    if (!track) return null;
    var L = Number(level);
    if (!Number.isFinite(L) || L < 0) L = 0;
    L = Math.floor(L);
    if (L >= track.maxLevel) return null;
    var cost;
    if (trackId === 'low') cost = 30 + 20 * L;
    else if (trackId === 'high') cost = 60 + 40 * L;
    else if (trackId === 'myth') cost = 1 + Math.floor(L / 2);
    else if (trackId === 'luck') cost = LUCK_COSTS[L];
    else return null;
    return { currency: track.currency, cost: cost };
  }

  function derive(upgrades, bonuses) {
    var low = safeNum(upgrades && upgrades.low);
    var high = safeNum(upgrades && upgrades.high);
    var myth = safeNum(upgrades && upgrades.myth);
    var mythicDmg = safeNum(bonuses && bonuses.mythicDmg);

    var lowMul = 1 + 0.1 * low;
    var highMul = 1 + 0.1 * high;
    var mythMul = (1 + 0.12 * myth) * (1 + mythicDmg);

    var out = {};
    for (var i = 0; i < UNITS.length; i++) {
      var u = UNITS[i];
      var stats = copyStats(u);
      var mul = 1;
      if (u.tier === 'common' || u.tier === 'rare') mul = lowMul;
      else if (u.tier === 'epic' || u.tier === 'legend') mul = highMul;
      else if (u.tier === 'mythic') mul = mythMul;
      stats.damage = u.damage * mul;
      stats.poisonDps = u.poisonDps * mul;
      out[u.id] = stats;
    }
    return out;
  }

  var Units = {
    TIERS: TIERS,
    UNITS: UNITS,
    RECIPES: RECIPES,
    SUMMON_ODDS: SUMMON_ODDS,
    GAMBLE: GAMBLE,
    UPGRADES: UPGRADES,
    get: get,
    byTier: byTier,
    summonOdds: summonOdds,
    rollSummon: rollSummon,
    mergeResult: mergeResult,
    gambleChance: gambleChance,
    rollGamble: rollGamble,
    upgradeCost: upgradeCost,
    derive: derive
  };

  MN.Units = Units;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Units;
  }
})(typeof window !== 'undefined' ? window : globalThis);
