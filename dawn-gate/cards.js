(function (root) {
  'use strict';

  var LEVEL_KEYS = [
    'damage', 'cooldownMs', 'range', 'splash', 'targets',
    'slowPct', 'slowMs', 'stunMs', 'oilMs', 'wetMs', 'puddleMs'
  ];

  function emptyLevel() {
    return {
      damage: 0, cooldownMs: 0, range: 0, splash: 0, targets: 0,
      slowPct: 0, slowMs: 0, stunMs: 0, oilMs: 0, wetMs: 0, puddleMs: 0
    };
  }

  function level(partial) {
    var out = emptyLevel();
    var k;
    for (k in partial) {
      if (Object.prototype.hasOwnProperty.call(partial, k)) out[k] = partial[k];
    }
    return out;
  }

  function copyLevel(src) {
    var out = emptyLevel();
    var i;
    for (i = 0; i < LEVEL_KEYS.length; i++) out[LEVEL_KEYS[i]] = src[LEVEL_KEYS[i]];
    return out;
  }

  function copyLevels(levels) {
    return [copyLevel(levels[0]), copyLevel(levels[1]), copyLevel(levels[2])];
  }

  var TOWERS = [
    {
      id: 'wall', name: '돌담', element: 'none', cost: 5, upgradeCost: [],
      hitsAir: false, icon: '墻', description: '값싼 벽. 길을 막는다.',
      levels: [emptyLevel(), emptyLevel(), emptyLevel()]
    },
    {
      id: 'archer', name: '궁수 망루', element: 'metal', cost: 40, upgradeCost: [35, 60],
      hitsAir: true, icon: '弓', description: '앞선 적 하나에 화살.',
      levels: [
        level({ damage: 8, cooldownMs: 600, range: 3, targets: 1 }),
        level({ damage: 12, cooldownMs: 540, range: 3.2, targets: 1 }),
        level({ damage: 15, cooldownMs: 480, range: 3.5, targets: 1 })
      ]
    },
    {
      id: 'cannon', name: '화포', element: 'fire', cost: 70, upgradeCost: [55, 90],
      hitsAir: false, icon: '砲', description: '포탄 범위 피해.',
      levels: [
        level({ damage: 22, cooldownMs: 1800, range: 3, splash: 1.0, targets: 1 }),
        level({ damage: 32, cooldownMs: 1550, range: 3.2, splash: 1.15, targets: 1 }),
        level({ damage: 42, cooldownMs: 1350, range: 3.5, splash: 1.3, targets: 1 })
      ]
    },
    {
      id: 'talisman', name: '결계 부적탑', element: 'charm', cost: 55, upgradeCost: [45, 75],
      hitsAir: true, icon: '符', description: '사거리 안 감속과 약한 지속 피해.',
      levels: [
        level({ damage: 2, cooldownMs: 500, range: 2, slowPct: 0.35, slowMs: 1000 }),
        level({ damage: 3, cooldownMs: 450, range: 2.2, slowPct: 0.4, slowMs: 1100 }),
        level({ damage: 4, cooldownMs: 400, range: 2.5, slowPct: 0.45, slowMs: 1200 })
      ]
    },
    {
      id: 'oil', name: '기름 단지', element: 'fire', cost: 50, upgradeCost: [40, 65],
      hitsAir: false, icon: '油', description: '기름을 뿌려 장판을 남긴다.',
      levels: [
        level({ damage: 0, cooldownMs: 2500, range: 2.5, splash: 1.0, oilMs: 4000, slowPct: 0.15, slowMs: 1000, puddleMs: 5000 }),
        level({ damage: 0, cooldownMs: 2200, range: 2.7, splash: 1.15, oilMs: 4800, slowPct: 0.18, slowMs: 1100, puddleMs: 6000 }),
        level({ damage: 0, cooldownMs: 1900, range: 3.0, splash: 1.3, oilMs: 5600, slowPct: 0.2, slowMs: 1200, puddleMs: 7000 })
      ]
    },
    {
      id: 'bell', name: '범종각', element: 'charm', cost: 90, upgradeCost: [70, 110],
      hitsAir: true, icon: '鐘', description: '둘레에 피해와 기절.',
      levels: [
        level({ damage: 10, cooldownMs: 3000, range: 2, stunMs: 400 }),
        level({ damage: 15, cooldownMs: 2650, range: 2.2, stunMs: 500 }),
        level({ damage: 20, cooldownMs: 2300, range: 2.5, stunMs: 600 })
      ]
    },
    {
      id: 'well', name: '우물 신당', element: 'water', cost: 45, upgradeCost: [35, 60],
      hitsAir: true, icon: '井', description: '물줄기로 적에게 젖음을.',
      levels: [
        level({ damage: 3, cooldownMs: 1200, range: 3, splash: 0.8, wetMs: 3000 }),
        level({ damage: 4.5, cooldownMs: 1050, range: 3.2, splash: 0.95, wetMs: 3500 }),
        level({ damage: 6, cooldownMs: 950, range: 3.5, splash: 1.1, wetMs: 4000 })
      ]
    }
  ];

  var BOOSTS = [
    { id: 'archer_power', tower: 'archer', name: '궁수 화력', description: '화살 피해가 세진다.', maxStacks: 3, icon: '矢' },
    { id: 'cannon_power', tower: 'cannon', name: '화포 화력', description: '포탄 피해가 세진다.', maxStacks: 3, icon: '爆' },
    { id: 'talisman_power', tower: 'talisman', name: '부적 화력', description: '결계 피해가 세진다.', maxStacks: 3, icon: '呪' },
    { id: 'oil_power', tower: 'oil', name: '기름 확산', description: '기름 범위가 넓어진다.', maxStacks: 3, icon: '焰' },
    { id: 'bell_power', tower: 'bell', name: '종 화력', description: '종소리 피해가 세진다.', maxStacks: 3, icon: '響' },
    { id: 'well_power', tower: 'well', name: '우물 화력', description: '물줄기 피해가 세진다.', maxStacks: 3, icon: '波' },
    { id: 'archer_volley', tower: 'archer', name: '연사', description: '화살이 다른 적도 노린다.', maxStacks: 3, icon: '連' },
    { id: 'cannon_blast', tower: 'cannon', name: '폭심', description: '폭발 범위가 넓어진다.', maxStacks: 3, icon: '裂' },
    { id: 'talisman_bind', tower: 'talisman', name: '결박', description: '감속이 더 깊어진다.', maxStacks: 3, icon: '縛' },
    { id: 'oil_slick', tower: 'oil', name: '잔유', description: '기름과 장판이 더 오래 남는다.', maxStacks: 3, icon: '滞' },
    { id: 'bell_toll', tower: 'bell', name: '여운', description: '기절이 조금 길어진다.', maxStacks: 3, icon: '震' },
    { id: 'well_flood', tower: 'well', name: '범람', description: '사거리와 젖음이 늘어난다.', maxStacks: 3, icon: '溢' }
  ];

  var RELICS = [
    { id: 'coin_purse', name: '복주머니', description: '처치 냥이 늘어난다.', icon: '福' },
    { id: 'bronze_mirror', name: '청동 거울', description: '모든 탑 사거리가 늘어난다.', icon: '鏡' },
    { id: 'red_bean', name: '팥 주머니', description: '적 이동이 느려진다.', icon: '豆' },
    { id: 'jangseung', name: '장승', description: '성문 내구도가 오른다.', icon: '柱' },
    { id: 'fire_seal', name: '화인', description: '불 속성 피해가 세진다.', icon: '火' },
    { id: 'long_talisman', name: '긴 부적', description: '상태이상이 더 오래 간다.', icon: '延' },
    { id: 'merchant_seal', name: '상단 도장', description: '판매 환급이 온전하다.', icon: '商' },
    { id: 'ink_brush', name: '먹붓', description: '업그레이드가 싸진다.', icon: '筆' }
  ];

  var SYNERGY = {
    infernoMul: 1.5,
    burnMs: 3000,
    burnDps: 6,
    snipeMul: 2,
    tollMul: 2
  };

  var GOLD_CARD = {
    id: 'gold',
    kind: 'gold',
    name: '군량',
    description: '냥 60을 얻는다.',
    icon: '糧',
    amount: 60,
    tower: null
  };

  var TOWER_BY_ID = Object.create(null);
  var BOOST_BY_ID = Object.create(null);
  var RELIC_BY_ID = Object.create(null);
  var VALID_TOWER_IDS = Object.create(null);
  var i;
  for (i = 0; i < TOWERS.length; i++) {
    TOWER_BY_ID[TOWERS[i].id] = TOWERS[i];
    VALID_TOWER_IDS[TOWERS[i].id] = true;
  }
  for (i = 0; i < BOOSTS.length; i++) BOOST_BY_ID[BOOSTS[i].id] = BOOSTS[i];
  for (i = 0; i < RELICS.length; i++) RELIC_BY_ID[RELICS[i].id] = RELICS[i];

  function cloneDeck(deck) {
    var boosts = {};
    var k;
    for (k in deck.boosts) {
      if (Object.prototype.hasOwnProperty.call(deck.boosts, k)) boosts[k] = deck.boosts[k];
    }
    return {
      unlocked: deck.unlocked.slice(),
      boosts: boosts,
      relics: deck.relics.slice()
    };
  }

  function newDeck(startUnlocks) {
    var unlocked = ['wall', 'archer'];
    var seen = Object.create(null);
    seen.wall = true;
    seen.archer = true;
    var list = Array.isArray(startUnlocks) ? startUnlocks : [];
    var j, id;
    for (j = 0; j < list.length; j++) {
      id = list[j];
      if (typeof id !== 'string' || !VALID_TOWER_IDS[id] || seen[id]) continue;
      seen[id] = true;
      unlocked.push(id);
    }
    return { unlocked: unlocked, boosts: {}, relics: [] };
  }

  function unlockedSet(deck) {
    var set = {};
    var j;
    for (j = 0; j < deck.unlocked.length; j++) set[deck.unlocked[j]] = true;
    return set;
  }

  function relicSet(deck) {
    var set = {};
    var j;
    for (j = 0; j < deck.relics.length; j++) set[deck.relics[j]] = true;
    return set;
  }

  function makeUnlockCard(tower) {
    return {
      id: 'unlock:' + tower.id,
      kind: 'unlock',
      name: tower.name + ' 해금',
      description: tower.description,
      icon: tower.icon,
      tower: tower.id
    };
  }

  function makeBoostCard(boost) {
    return {
      id: 'boost:' + boost.id,
      kind: 'boost',
      name: boost.name,
      description: boost.description,
      icon: boost.icon,
      tower: boost.tower
    };
  }

  function makeRelicCard(relic) {
    return {
      id: 'relic:' + relic.id,
      kind: 'relic',
      name: relic.name,
      description: relic.description,
      icon: relic.icon,
      tower: null
    };
  }

  function makeGoldCard() {
    return {
      id: GOLD_CARD.id,
      kind: GOLD_CARD.kind,
      name: GOLD_CARD.name,
      description: GOLD_CARD.description,
      icon: GOLD_CARD.icon,
      tower: null
    };
  }

  function collectCandidates(deck) {
    var unlocked = unlockedSet(deck);
    var ownedRelics = relicSet(deck);
    var unlocks = [];
    var others = [];
    var j, tower, boost, stacks;

    for (j = 0; j < TOWERS.length; j++) {
      tower = TOWERS[j];
      if (!unlocked[tower.id]) unlocks.push(makeUnlockCard(tower));
    }
    for (j = 0; j < BOOSTS.length; j++) {
      boost = BOOSTS[j];
      if (!unlocked[boost.tower]) continue;
      stacks = deck.boosts[boost.id] || 0;
      if (stacks >= boost.maxStacks) continue;
      others.push(makeBoostCard(boost));
    }
    for (j = 0; j < RELICS.length; j++) {
      if (ownedRelics[RELICS[j].id]) continue;
      others.push(makeRelicCard(RELICS[j]));
    }
    return { unlocks: unlocks, others: others };
  }

  function pickIndex(rng, length) {
    if (length <= 0) return 0;
    var r = rng();
    if (r < 0) r = 0;
    if (r >= 1) r = 0.9999999;
    var idx = Math.floor(r * length);
    if (idx >= length) idx = length - 1;
    if (idx < 0) idx = 0;
    return idx;
  }

  function takeRandom(list, rng) {
    var idx = pickIndex(rng, list.length);
    var card = list[idx];
    list.splice(idx, 1);
    return card;
  }

  function offer(deck, rng) {
    var parts = collectCandidates(deck);
    var unlocks = parts.unlocks.slice();
    var pool = parts.unlocks.concat(parts.others);
    var result = [];
    var needUnlock = unlocks.length > 0;
    var card, j, used;

    if (needUnlock) {
      card = takeRandom(unlocks, rng);
      result.push(card);
      used = {};
      used[card.id] = true;
      pool = [];
      for (j = 0; j < parts.unlocks.length; j++) {
        if (!used[parts.unlocks[j].id]) pool.push(parts.unlocks[j]);
      }
      for (j = 0; j < parts.others.length; j++) pool.push(parts.others[j]);
    }

    while (result.length < 3 && pool.length > 0) {
      result.push(takeRandom(pool, rng));
    }
    while (result.length < 3) {
      result.push(makeGoldCard());
    }
    return result;
  }

  function apply(deck, cardId) {
    var next = cloneDeck(deck);
    var parts, kind, rest, boost, stacks;

    if (typeof cardId !== 'string' || cardId === 'gold') return next;

    parts = cardId.split(':');
    if (parts.length !== 2) return next;
    kind = parts[0];
    rest = parts[1];

    if (kind === 'unlock') {
      if (!VALID_TOWER_IDS[rest]) return next;
      if (unlockedSet(next)[rest]) return next;
      next.unlocked.push(rest);
      return next;
    }

    if (kind === 'boost') {
      boost = BOOST_BY_ID[rest];
      if (!boost) return next;
      if (!unlockedSet(next)[boost.tower]) return next;
      stacks = next.boosts[rest] || 0;
      if (stacks >= boost.maxStacks) return next;
      next.boosts[rest] = stacks + 1;
      return next;
    }

    if (kind === 'relic') {
      if (!RELIC_BY_ID[rest]) return next;
      if (relicSet(next)[rest]) return next;
      next.relics.push(rest);
      return next;
    }

    return next;
  }

  function applyBoostsToLevel(towerId, lvl, boosts) {
    var out = copyLevel(lvl);
    var n;

    n = boosts.archer_power || 0;
    if (towerId === 'archer' && n) out.damage = out.damage * (1 + 0.25 * n);
    n = boosts.archer_volley || 0;
    if (towerId === 'archer' && n) out.targets = out.targets + n;

    n = boosts.cannon_power || 0;
    if (towerId === 'cannon' && n) out.damage = out.damage * (1 + 0.25 * n);
    n = boosts.cannon_blast || 0;
    if (towerId === 'cannon' && n) out.splash = out.splash + 0.3 * n;

    n = boosts.talisman_power || 0;
    if (towerId === 'talisman' && n) out.damage = out.damage * (1 + 0.25 * n);
    n = boosts.talisman_bind || 0;
    if (towerId === 'talisman' && n) {
      out.slowPct = out.slowPct + 0.08 * n;
      if (out.slowPct > 0.8) out.slowPct = 0.8;
    }

    n = boosts.oil_power || 0;
    if (towerId === 'oil' && n) out.splash = out.splash + 0.25 * n;
    n = boosts.oil_slick || 0;
    if (towerId === 'oil' && n) {
      out.oilMs = out.oilMs + 1500 * n;
      out.puddleMs = out.puddleMs + 1500 * n;
    }

    n = boosts.bell_power || 0;
    if (towerId === 'bell' && n) out.damage = out.damage * (1 + 0.25 * n);
    n = boosts.bell_toll || 0;
    if (towerId === 'bell' && n) out.stunMs = out.stunMs + 150 * n;

    n = boosts.well_power || 0;
    if (towerId === 'well' && n) out.damage = out.damage * (1 + 0.25 * n);
    n = boosts.well_flood || 0;
    if (towerId === 'well' && n) {
      out.range = out.range + 0.5 * n;
      out.wetMs = out.wetMs + 1000 * n;
    }

    return out;
  }

  function applyRelicsToLevel(lvl, hasMirror, hasFire, hasLong, towerId) {
    var out = copyLevel(lvl);
    if (hasMirror) out.range = out.range * 1.12;
    if (hasFire && towerId === 'cannon') out.damage = out.damage * 1.3;
    if (hasLong) {
      out.slowMs = out.slowMs * 1.5;
      out.stunMs = out.stunMs * 1.5;
      out.oilMs = out.oilMs * 1.5;
      out.wetMs = out.wetMs * 1.5;
    }
    return out;
  }

  function derive(deck, bonuses) {
    var b = bonuses || {};
    var unlocked = unlockedSet(deck);
    var owned = relicSet(deck);
    var towers = {};
    var j, tower, levels, li, lvl;
    var hasMirror = !!owned.bronze_mirror;
    var hasFire = !!owned.fire_seal;
    var hasLong = !!owned.long_talisman;
    var synergy = {
      infernoMul: SYNERGY.infernoMul,
      burnMs: SYNERGY.burnMs,
      burnDps: SYNERGY.burnDps,
      snipeMul: SYNERGY.snipeMul,
      tollMul: SYNERGY.tollMul
    };

    for (j = 0; j < TOWERS.length; j++) {
      tower = TOWERS[j];
      if (!unlocked[tower.id]) continue;
      levels = [];
      for (li = 0; li < 3; li++) {
        lvl = applyBoostsToLevel(tower.id, tower.levels[li], deck.boosts);
        lvl = applyRelicsToLevel(lvl, hasMirror, hasFire, hasLong, tower.id);
        if (lvl.stunMs > 0 && lvl.cooldownMs > 0) {
          var stunCap = lvl.cooldownMs * 0.45;
          if (lvl.stunMs > stunCap) lvl.stunMs = stunCap;
        }
        levels.push(lvl);
      }
      towers[tower.id] = levels;
    }

    if (hasFire) synergy.burnDps = synergy.burnDps * 1.3;

    return {
      towers: towers,
      goldMul: owned.coin_purse ? 1.25 : 1,
      enemySpeedMul: owned.red_bean ? 0.9 : 1,
      gateHpAdd: owned.jangseung ? 5 : 0,
      upgradeCostMul: owned.ink_brush ? 0.75 : 1,
      sellRate: owned.merchant_seal ? 1 : (b.sellRate != null ? b.sellRate : 0.7),
      synergy: synergy
    };
  }

  var Cards = {
    TOWERS: TOWERS,
    BOOSTS: BOOSTS,
    RELICS: RELICS,
    SYNERGY: SYNERGY,
    GOLD_CARD: GOLD_CARD,
    newDeck: newDeck,
    offer: offer,
    apply: apply,
    derive: derive
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Cards;
  }
  root.DG = root.DG || {};
  root.DG.Cards = Cards;
})(typeof window !== 'undefined' ? window : globalThis);
