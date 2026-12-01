(function (root) {
  'use strict';

  var MAX_LEVEL = 5;

  var LIST = [
    {
      id: 'quill',
      type: 'weapon',
      name: '가시 발사',
      description: '가장 가까운 적에게 가시를 쏜다.',
      maxLevel: MAX_LEVEL,
      pair: 'honey',
      icon: '🌵'
    },
    {
      id: 'leaf',
      type: 'weapon',
      name: '나뭇잎 회전',
      description: '도치 주위를 도는 잎으로 적을 친다.',
      maxLevel: MAX_LEVEL,
      pair: 'wind',
      icon: '🍃'
    },
    {
      id: 'acorn_bomb',
      type: 'weapon',
      name: '도토리 폭탄',
      description: '근처 적 위치에 도토리를 떨어뜨려 폭발시킨다.',
      maxLevel: MAX_LEVEL,
      pair: 'apple',
      icon: '🌰'
    },
    {
      id: 'spore',
      type: 'weapon',
      name: '버섯 포자',
      description: '주변 적에게 지속 피해 오라를 만든다.',
      maxLevel: MAX_LEVEL,
      pair: 'moss',
      icon: '🍄'
    },
    {
      id: 'firefly',
      type: 'weapon',
      name: '반딧불 빛줄기',
      description: '바라보는 방향으로 빛줄기를 쏜다.',
      maxLevel: MAX_LEVEL,
      pair: 'clover',
      icon: '✨'
    },
    {
      id: 'apple',
      type: 'passive',
      name: '사과',
      description: '최대 체력과 초당 회복이 늘어난다.',
      maxLevel: MAX_LEVEL,
      pair: null,
      icon: '🍎'
    },
    {
      id: 'clover',
      type: 'passive',
      name: '네잎클로버',
      description: '줍기 반경과 경험치가 늘어난다.',
      maxLevel: MAX_LEVEL,
      pair: null,
      icon: '🍀'
    },
    {
      id: 'wind',
      type: 'passive',
      name: '산들바람',
      description: '이동 속도가 빨라진다.',
      maxLevel: MAX_LEVEL,
      pair: null,
      icon: '🌬️'
    },
    {
      id: 'moss',
      type: 'passive',
      name: '이끼 갑옷',
      description: '받는 피해가 줄어든다.',
      maxLevel: MAX_LEVEL,
      pair: null,
      icon: '🌿'
    },
    {
      id: 'honey',
      type: 'passive',
      name: '꿀',
      description: '무기 쿨타임이 줄어든다.',
      maxLevel: MAX_LEVEL,
      pair: null,
      icon: '🍯'
    }
  ];

  var EVOLUTIONS = [
    {
      from: 'quill',
      with: 'honey',
      to: 'quill_storm',
      name: '가시 폭풍',
      description: '사방 12발을 동시에 쏘고 쿨타임이 짧다.',
      icon: '🌪️'
    },
    {
      from: 'leaf',
      with: 'wind',
      to: 'leaf_cyclone',
      name: '회오리 잎',
      description: '잎 6장이 크게 돌며 적을 밀어낸다.',
      icon: '🌀'
    },
    {
      from: 'acorn_bomb',
      with: 'apple',
      to: 'oak_meteor',
      name: '참나무 운석',
      description: '큰 폭발과 파편 3개가 추가로 터진다.',
      icon: '☄️'
    },
    {
      from: 'spore',
      with: 'moss',
      to: 'fairy_ring',
      name: '요정의 버섯 고리',
      description: '오라가 2배 넓고 적을 크게 느리게 한다.',
      icon: '🧚'
    },
    {
      from: 'firefly',
      with: 'clover',
      to: 'starlight',
      name: '별빛',
      description: '네 방향으로 빛줄기를 쏜다.',
      icon: '🌟'
    }
  ];

  var HEAL = {
    id: 'heal',
    name: '산딸기',
    description: '체력을 30 회복한다.',
    amount: 30
  };

  // 레벨별 수치 [L1..L5]
  var WEAPON_LEVELS = {
    quill: [
      { damage: 10, cooldownMs: 900, count: 1, area: 6, speed: 520, pierce: 0 },
      { damage: 13, cooldownMs: 840, count: 1, area: 6, speed: 540, pierce: 0 },
      { damage: 17, cooldownMs: 780, count: 2, area: 7, speed: 560, pierce: 0 },
      { damage: 22, cooldownMs: 720, count: 2, area: 7, speed: 580, pierce: 1 },
      { damage: 28, cooldownMs: 660, count: 3, area: 8, speed: 600, pierce: 1 }
    ],
    leaf: [
      { damage: 8, cooldownMs: 500, count: 2, area: 70, speed: 180 },
      { damage: 11, cooldownMs: 470, count: 2, area: 78, speed: 190 },
      { damage: 14, cooldownMs: 440, count: 3, area: 86, speed: 200 },
      { damage: 18, cooldownMs: 410, count: 3, area: 94, speed: 210 },
      { damage: 22, cooldownMs: 380, count: 4, area: 105, speed: 220 }
    ],
    acorn_bomb: [
      { damage: 18, cooldownMs: 2200, count: 1, area: 60, range: 350 },
      { damage: 24, cooldownMs: 2000, count: 1, area: 68, range: 370 },
      { damage: 32, cooldownMs: 1850, count: 1, area: 76, range: 390 },
      { damage: 40, cooldownMs: 1700, count: 2, area: 84, range: 420 },
      { damage: 50, cooldownMs: 1550, count: 2, area: 95, range: 450 }
    ],
    spore: [
      { damage: 4, cooldownMs: 400, area: 90, slow: 0.15 },
      { damage: 6, cooldownMs: 370, area: 100, slow: 0.2 },
      { damage: 8, cooldownMs: 340, area: 112, slow: 0.25 },
      { damage: 10, cooldownMs: 310, area: 125, slow: 0.3 },
      { damage: 12, cooldownMs: 280, area: 140, slow: 0.35 }
    ],
    firefly: [
      { damage: 18, cooldownMs: 1400, area: 14, range: 420, durationMs: 250, pierce: 0 },
      { damage: 24, cooldownMs: 1280, area: 15, range: 450, durationMs: 270, pierce: 0 },
      { damage: 32, cooldownMs: 1160, area: 16, range: 480, durationMs: 290, pierce: 0 },
      { damage: 40, cooldownMs: 1050, area: 17, range: 520, durationMs: 320, pierce: 0 },
      { damage: 50, cooldownMs: 950, area: 18, range: 560, durationMs: 350, pierce: 0 }
    ]
  };

  // 진화 무기 (고정 1레벨)
  var EVO_STATS = {
    quill_storm: {
      damage: 32,
      cooldownMs: 340,
      count: 1,
      area: 8,
      speed: 640,
      pierce: 1,
      directions: 12
    },
    leaf_cyclone: {
      damage: 26,
      cooldownMs: 320,
      count: 6,
      area: 130,
      speed: 240,
      knockback: 40
    },
    oak_meteor: {
      damage: 120,
      cooldownMs: 1400,
      count: 1,
      area: 120,
      range: 480,
      fragments: 3
    },
    fairy_ring: {
      damage: 16,
      cooldownMs: 260,
      area: 280,
      slow: 0.5
    },
    starlight: {
      damage: 55,
      cooldownMs: 850,
      area: 20,
      range: 600,
      durationMs: 400,
      pierce: 0,
      directions: 4
    }
  };

  var WEAPON_KEYS = [
    'damage',
    'cooldownMs',
    'count',
    'area',
    'range',
    'speed',
    'pierce',
    'durationMs',
    'slow',
    'knockback',
    'directions',
    'fragments'
  ];

  var PASSIVE_BY_ID = {};
  var WEAPON_BY_ID = {};
  var LIST_BY_ID = {};
  var EVO_BY_TO = {};
  var EVO_BY_FROM = {};
  var i;
  for (i = 0; i < LIST.length; i++) {
    LIST_BY_ID[LIST[i].id] = LIST[i];
    if (LIST[i].type === 'passive') PASSIVE_BY_ID[LIST[i].id] = LIST[i];
    if (LIST[i].type === 'weapon') WEAPON_BY_ID[LIST[i].id] = LIST[i];
  }
  for (i = 0; i < EVOLUTIONS.length; i++) {
    EVO_BY_TO[EVOLUTIONS[i].to] = EVOLUTIONS[i];
    EVO_BY_FROM[EVOLUTIONS[i].from] = EVOLUTIONS[i];
  }

  function copySkills(skills) {
    var out = {};
    var k;
    if (!skills) return out;
    for (k in skills) {
      if (Object.prototype.hasOwnProperty.call(skills, k)) out[k] = skills[k];
    }
    return out;
  }

  function skillLevel(skills, id) {
    var n = skills && skills[id];
    return typeof n === 'number' && n > 0 ? n : 0;
  }

  function isEvoId(id) {
    return !!EVO_BY_TO[id];
  }

  function evolvedFromIds(skills) {
    var set = {};
    var k;
    for (k in skills) {
      if (!Object.prototype.hasOwnProperty.call(skills, k)) continue;
      if (EVO_BY_TO[k]) set[EVO_BY_TO[k].from] = true;
    }
    return set;
  }

  function descriptionFor(id, level) {
    var evo = EVO_BY_TO[id];
    if (evo) return evo.description;
    if (id === 'heal') return HEAL.description;
    var info = LIST_BY_ID[id];
    if (!info) return '';
    if (info.type === 'weapon') {
      var stats = WEAPON_LEVELS[id] && WEAPON_LEVELS[id][level - 1];
      if (!stats) return info.description;
      if (id === 'quill') {
        return (
          '피해 ' +
          stats.damage +
          ', 쿨 ' +
          stats.cooldownMs +
          'ms, ' +
          stats.count +
          '발'
        );
      }
      if (id === 'leaf') {
        return (
          '피해 ' +
          stats.damage +
          ', 잎 ' +
          stats.count +
          '장, 반경 ' +
          stats.area
        );
      }
      if (id === 'acorn_bomb') {
        return (
          '피해 ' +
          stats.damage +
          ', 폭발 ' +
          stats.area +
          ', ' +
          stats.count +
          '개'
        );
      }
      if (id === 'spore') {
        return (
          '틱 피해 ' +
          stats.damage +
          ', 반경 ' +
          stats.area +
          ', 감속 ' +
          Math.round(stats.slow * 100) +
          '%'
        );
      }
      if (id === 'firefly') {
        return (
          '피해 ' +
          stats.damage +
          ', 길이 ' +
          stats.range +
          ', 쿨 ' +
          stats.cooldownMs +
          'ms'
        );
      }
    }
    if (id === 'apple') {
      return '최대 체력 +' + 20 * level + ', 초당 회복 +' + (0.4 * level).toFixed(1);
    }
    if (id === 'clover') {
      return (
        '줍기 반경 +' +
        25 * level +
        '%, 경험치 +' +
        10 * level +
        '%'
      );
    }
    if (id === 'wind') {
      return '이동 속도 +' + 8 * level + '%';
    }
    if (id === 'moss') {
      return '받는 피해 -' + 8 * level + '%';
    }
    if (id === 'honey') {
      return '무기 쿨타임 -' + 8 * level + '%';
    }
    return info.description;
  }

  function canEvolveWeapon(skills, weaponId) {
    var evo = EVO_BY_FROM[weaponId];
    if (!evo) return false;
    if (skillLevel(skills, evo.to) > 0) return false;
    return skillLevel(skills, evo.from) >= 5 && skillLevel(skills, evo.with) >= 1;
  }

  function evolvable(skills) {
    var out = [];
    var w;
    for (w = 0; w < LIST.length; w++) {
      if (LIST[w].type !== 'weapon') continue;
      if (canEvolveWeapon(skills, LIST[w].id)) out.push(LIST[w].id);
    }
    return out;
  }

  function evolve(skills, weaponId) {
    if (!canEvolveWeapon(skills, weaponId)) return null;
    var evo = EVO_BY_FROM[weaponId];
    var next = copySkills(skills);
    delete next[evo.from];
    next[evo.to] = 1;
    return next;
  }

  function evolvesInto(skills, id) {
    if (!LIST_BY_ID[id]) return null;
    var cur = skillLevel(skills, id);
    if (cur >= MAX_LEVEL) return null;
    var before = {};
    var ev = evolvable(skills);
    var j;
    for (j = 0; j < ev.length; j++) before[ev[j]] = true;
    var simulated = copySkills(skills);
    simulated[id] = cur + 1;
    var after = evolvable(simulated);
    for (j = 0; j < after.length; j++) {
      if (!before[after[j]]) {
        var evo = EVO_BY_FROM[after[j]];
        return evo ? evo.to : null;
      }
    }
    return null;
  }

  function offer(skills, rng) {
    var owned = skills || {};
    var blocked = evolvedFromIds(owned);
    var candidates = [];
    var s;
    for (s = 0; s < LIST.length; s++) {
      var info = LIST[s];
      var id = info.id;
      if (blocked[id]) continue;
      var lv = skillLevel(owned, id);
      if (lv >= MAX_LEVEL) continue;
      if (lv === 0) {
        // 아직 없는 스킬 — 후보
        candidates.push(id);
      } else {
        // 진화 전 기존 스킬
        candidates.push(id);
      }
    }

    var picked = [];
    var pool = candidates.slice();
    while (picked.length < 3 && pool.length > 0) {
      var r = typeof rng === 'function' ? rng() : 0;
      if (r < 0) r = 0;
      if (r >= 1) r = 0.999999;
      var idx = Math.floor(r * pool.length);
      if (idx >= pool.length) idx = pool.length - 1;
      picked.push(pool[idx]);
      pool.splice(idx, 1);
    }
    while (picked.length < 3) picked.push('heal');

    var options = [];
    for (s = 0; s < 3; s++) {
      var pid = picked[s];
      if (pid === 'heal') {
        options.push({
          id: HEAL.id,
          name: HEAL.name,
          level: 1,
          description: HEAL.description,
          evolvesInto: null
        });
      } else {
        var nextLv = skillLevel(owned, pid) + 1;
        var meta = LIST_BY_ID[pid];
        options.push({
          id: pid,
          name: meta.name,
          level: nextLv,
          description: descriptionFor(pid, nextLv),
          evolvesInto: evolvesInto(owned, pid)
        });
      }
    }
    return options;
  }

  function apply(skills, id) {
    var cur = copySkills(skills);
    if (!id || id === 'heal') return cur;
    if (isEvoId(id)) return cur;
    var info = LIST_BY_ID[id];
    if (!info) return cur;
    // 이미 진화한 무기의 원래 id는 되살리지 않음
    if (evolvedFromIds(cur)[id]) return cur;
    var lv = skillLevel(cur, id);
    if (lv >= MAX_LEVEL) return cur;
    cur[id] = lv + 1;
    return cur;
  }

  function emptyWeapon() {
    var w = {};
    var k;
    for (k = 0; k < WEAPON_KEYS.length; k++) w[WEAPON_KEYS[k]] = 0;
    return w;
  }

  function fillWeapon(base) {
    var w = emptyWeapon();
    var k;
    for (k in base) {
      if (Object.prototype.hasOwnProperty.call(base, k) && w.hasOwnProperty(k)) {
        w[k] = base[k];
      }
    }
    return w;
  }

  function defaultBonuses(bonuses) {
    var b = bonuses || {};
    return {
      maxHp: typeof b.maxHp === 'number' ? b.maxHp : 0,
      damageMul: typeof b.damageMul === 'number' ? b.damageMul : 1,
      speedMul: typeof b.speedMul === 'number' ? b.speedMul : 1,
      magnetMul: typeof b.magnetMul === 'number' ? b.magnetMul : 1,
      xpMul: typeof b.xpMul === 'number' ? b.xpMul : 1,
      revives: typeof b.revives === 'number' ? b.revives : 0
    };
  }

  function derive(skills, bonuses) {
    var owned = skills || {};
    var b = defaultBonuses(bonuses);
    var apple = skillLevel(owned, 'apple');
    var clover = skillLevel(owned, 'clover');
    var wind = skillLevel(owned, 'wind');
    var moss = skillLevel(owned, 'moss');
    var honey = skillLevel(owned, 'honey');

    var damageTakenMul = 1 - 0.08 * moss;
    if (damageTakenMul < 0.6) damageTakenMul = 0.6;

    var cdMul = 1 - 0.08 * honey;
    if (cdMul < 0.2) cdMul = 0.2;

    var weapons = {};
    var id;
    for (id in owned) {
      if (!Object.prototype.hasOwnProperty.call(owned, id)) continue;
      var lv = skillLevel(owned, id);
      if (lv <= 0) continue;

      if (WEAPON_LEVELS[id]) {
        var base = WEAPON_LEVELS[id][Math.min(lv, MAX_LEVEL) - 1];
        var w = fillWeapon(base);
        w.damage = base.damage * b.damageMul;
        w.cooldownMs = base.cooldownMs * cdMul;
        weapons[id] = w;
      } else if (EVO_STATS[id]) {
        var ebase = EVO_STATS[id];
        var ew = fillWeapon(ebase);
        ew.damage = ebase.damage * b.damageMul;
        ew.cooldownMs = ebase.cooldownMs * cdMul;
        weapons[id] = ew;
      }
    }

    return {
      maxHpAdd: 20 * apple + b.maxHp,
      regenPerSec: 0.4 * apple,
      speedMul: (1 + 0.08 * wind) * b.speedMul,
      magnetMul: (1 + 0.25 * clover) * b.magnetMul,
      xpMul: (1 + 0.1 * clover) * b.xpMul,
      damageTakenMul: damageTakenMul,
      revives: b.revives,
      weapons: weapons
    };
  }

  var Skills = {
    LIST: LIST,
    EVOLUTIONS: EVOLUTIONS,
    HEAL: HEAL,
    offer: offer,
    apply: apply,
    evolvable: evolvable,
    evolve: evolve,
    evolvesInto: evolvesInto,
    derive: derive
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Skills;
  }
  var g = typeof root !== 'undefined' ? root : typeof window !== 'undefined' ? window : this;
  if (g) {
    if (!g.DF) g.DF = {};
    g.DF.Skills = Skills;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
