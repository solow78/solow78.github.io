(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game-data.js'), require('./units.js'),
      () => require('node:crypto').randomBytes(4).readUInt32LE(0));
  } else {
    const mn = root.MN || (root.MN = {});
    if (mn.DATA && mn.Units) {
      Object.assign(mn, factory(mn.DATA, mn.Units, () => root.crypto.getRandomValues(new Uint32Array(1))[0]));
    }
  }
})(typeof window === 'undefined' ? null : window, function (DATA, Units, newSeed) {
  'use strict';

  const { board, enemies, bosses, waves, economy } = DATA;
  const centers = Array.from({ length: board.cols * board.rows }, (_, slot) => {
    const col = slot % board.cols;
    const row = Math.floor(slot / board.cols);
    return { col, row, x: board.originX + (col + 0.5) * board.cellSize,
      y: board.originY + (row + 0.5) * board.cellSize };
  });
  const tiers = Object.fromEntries(Units.TIERS.map((tier, rank) => [tier.id, { ...tier, rank }]));
  const unitById = Object.fromEntries(Units.UNITS.map((unit) => [unit.id, unit]));
  const [topLeft, topRight, bottomRight, bottomLeft] = board.path;
  const ringWidth = topRight[0] - topLeft[0];
  const ringHeight = bottomRight[1] - topRight[1];
  const bottomStart = ringWidth + ringHeight;
  const leftStart = bottomStart + ringWidth;
  const epsilon = 1e-7;

  function createGame(config, seed) {
    const input = config?.bonuses;
    const bonuses = { startGold: 0, startStones: 0, enemyLimit: 0, summonLuck: 0,
      gambleLuck: 0, mythicDmg: 0 };
    for (const key of Object.keys(bonuses)) {
      if (Number.isFinite(input?.[key])) bonuses[key] = Math.max(0, input[key]);
    }
    const upgrades = { low: 0, high: 0, myth: 0, luck: 0 };
    const rngState = seed === undefined ? newSeed() : seed >>> 0;
    return {
      phase: 'play', timeMs: 0, wave: 0, totalWaves: waves.length, nextWaveMs: economy.firstWaveMs,
      gold: economy.startGold + bonuses.startGold, stones: economy.startStones + bonuses.startStones,
      summonCost: economy.summonBase, enemyLimit: economy.enemyLimit + bonuses.enemyLimit,
      upgrades, gamblePity: { rare: 0, epic: 0, legend: 0 }, slots: Array(centers.length).fill(null),
      enemies: [], boss: null, effects: [], telegraphs: [],
      stats: { kills: 0, wavesCleared: 0, bossesDefeated: [], summons: 0, merges: 0,
        mythics: [], gambles: { tries: 0, wins: 0 }, goldEarned: 0, peakEnemies: 0, timeMs: 0 },
      _sim: {
        rngState, nextId: 1, bonuses, derived: Units.derive(upgrades, bonuses),
        waveAt: economy.firstWaveMs, spawn: null, escape: null, boss: null, roar: {},
        danger: false,
      },
    };
  }

  function random(state) {
    // Mulberry32 keeps the entire generator state in one unsigned integer.
    const sim = state._sim;
    sim.rngState = (sim.rngState + 0x6d2b79f5) >>> 0;
    let value = sim.rngState;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  function action(reason, event, extra) {
    return { ok: reason === null, reason, ...extra, events: event ? [event] : [] };
  }

  function validSlot(slot) {
    return Number.isInteger(slot) && slot >= 0 && slot < centers.length;
  }

  function placeUnit(state, slot, id) {
    const tier = unitById[id].tier;
    state.slots[slot] = { uid: state._sim.nextId++, id, tier, cooldownMs: 0,
      petrifiedMs: 0, targetX: null, targetY: null };
    return tier;
  }

  function addEffect(state, type, unitId, x, y, x2, y2, radius, totalMs) {
    state.effects.push({ id: state._sim.nextId++, type, unitId, x, y, x2, y2, radius,
      ttlMs: totalMs, totalMs });
  }

  function slotEffect(state, type, id, slot, source = slot) {
    const { x, y } = centers[slot];
    const from = centers[source];
    addEffect(state, type, id, x, y, from.x, from.y, board.cellSize / 2, 500);
  }

  function summon(state) {
    if (state.phase !== 'play') return action('phase', null, { slot: null });
    const slot = state.slots.indexOf(null);
    if (slot < 0) return action('full', null, { slot: null });
    if (state.gold < state.summonCost) return action('gold', null, { slot: null });
    const id = Units.rollSummon(() => random(state), state.upgrades.luck, state._sim.bonuses);
    state.gold -= state.summonCost;
    state.summonCost += economy.summonIncrease;
    state.stats.summons++;
    const tier = placeUnit(state, slot, id);
    slotEffect(state, 'summon', id, slot);
    return action(null, { type: 'summon', slot, id, tier }, { slot });
  }

  function canMerge(state, slot) {
    const unit = validSlot(slot) ? state.slots[slot] : null;
    let count = 0;
    if (unit) {
      for (const other of state.slots) if (other?.id === unit.id) count++;
    }
    if (state.phase !== 'play') return { ok: false, reason: 'phase', count };
    if (!unit) return { ok: false, reason: 'empty', count };
    if (unit.tier === 'legend' || unit.tier === 'mythic') return { ok: false, reason: 'max', count };
    if (count < 3) return { ok: false, reason: 'count', count };
    return { ok: true, reason: null, count };
  }

  function merge(state, slot) {
    const check = canMerge(state, slot);
    if (!check.ok) return action(check.reason);
    const unit = state.slots[slot];
    const id = Units.mergeResult(unit.tier, () => random(state));
    let needed = 2;
    for (let i = 0; i < state.slots.length && needed > 0; i++) {
      if (i === slot || state.slots[i]?.id !== unit.id) continue;
      state.slots[i] = null;
      slotEffect(state, 'merge', id, slot, i);
      needed--;
    }
    const tier = placeUnit(state, slot, id);
    cancelChangedTarget(state);
    state.stats.merges++;
    return action(null, { type: 'merge', slot, from: unit.id, id, tier });
  }

  function ingredientSlots(state, recipe) {
    return recipe.ingredients.map((id) => state.slots.findIndex((unit) => unit?.id === id));
  }

  function mythicStatus(state) {
    return Units.RECIPES.map((recipe) => {
      const slots = ingredientSlots(state, recipe);
      const ingredients = recipe.ingredients.map((id, index) => ({ id, have: slots[index] !== -1 }));
      return { recipeId: recipe.id, result: recipe.result, ingredients,
        ready: ingredients.every(({ have }) => have) };
    });
  }

  function craftMythic(state, recipeId) {
    if (state.phase !== 'play') return action('phase', null, { slot: null });
    const recipe = Units.RECIPES.find(({ id }) => id === recipeId);
    if (!recipe) return action('unknown', null, { slot: null });
    const slots = ingredientSlots(state, recipe);
    if (slots.includes(-1)) return action('missing', null, { slot: null });
    const [slot] = slots;
    for (const ingredient of slots) {
      state.slots[ingredient] = null;
      slotEffect(state, 'merge', recipe.result, slot, ingredient);
    }
    const id = recipe.result;
    placeUnit(state, slot, id);
    cancelChangedTarget(state);
    state.stats.mythics.push(id);
    return action(null, { type: 'mythic', slot, id }, { slot });
  }

  function gamble(state, tier) {
    const unavailable = { success: false, slot: null };
    if (state.phase !== 'play') return action('phase', null, unavailable);
    const option = Units.GAMBLE.find((entry) => entry.tier === tier);
    if (!option) return action('unknown', null, unavailable);
    const empty = state.slots.indexOf(null);
    if (empty < 0) return action('full', null, unavailable);
    if (state.stones < option.stones) return action('stones', null, unavailable);
    state.stones -= option.stones;
    state.stats.gambles.tries++;
    const chance = Units.gambleChance(tier, state._sim.bonuses);
    const guaranteed = option.pity > 0 && state.gamblePity[tier] >= option.pity;
    const success = guaranteed || random(state) < chance;
    let id = null;
    let slot = null;
    if (success) {
      id = Units.rollGamble(tier, () => random(state));
      slot = empty;
      placeUnit(state, slot, id);
      slotEffect(state, 'summon', id, slot);
      state.gamblePity[tier] = 0;
      state.stats.gambles.wins++;
    } else {
      state.gamblePity[tier]++;
    }
    return action(null, { type: 'gamble', tier, success, id, slot }, { success, slot });
  }

  function upgradeCost(state, trackId) {
    return Units.upgradeCost(trackId, state.upgrades[trackId]);
  }

  function upgrade(state, trackId) {
    if (state.phase !== 'play') return action('phase');
    if (!Units.UPGRADES.some(({ id }) => id === trackId)) return action('unknown');
    const price = upgradeCost(state, trackId);
    if (!price) return action('max');
    const { currency, cost } = price;
    if (state[currency] < cost) return action(currency);
    state[currency] -= cost;
    const level = ++state.upgrades[trackId];
    state._sim.derived = Units.derive(state.upgrades, state._sim.bonuses);
    return action(null, { type: 'upgrade', track: trackId, level });
  }

  function earnGold(state, amount) {
    state.gold += amount;
    state.stats.goldEarned += amount;
  }

  function sell(state, slot) {
    if (state.phase !== 'play') return action('phase', null, { refund: 0 });
    const unit = validSlot(slot) ? state.slots[slot] : null;
    if (!unit) return action('empty', null, { refund: 0 });
    if (unit.tier === 'mythic') return action('mythic', null, { refund: 0 });
    const refund = tiers[unit.tier].sell;
    state.slots[slot] = null;
    cancelChangedTarget(state);
    earnGold(state, refund);
    return action(null, { type: 'sell', slot, id: unit.id, refund }, { refund });
  }

  function swap(state, a, b) {
    if (state.phase !== 'play') return action('phase');
    if (!validSlot(a) || !validSlot(b)) return action('bounds');
    if (a === b) return action('same');
    const first = state.slots[a];
    const second = state.slots[b];
    if (!first && !second) return action('empty');
    state.slots[a] = second;
    state.slots[b] = first;
    cancelChangedTarget(state);
    return action(null, { type: 'swap', a, b });
  }

  function wavePreview(state) {
    const next = waves[state.wave];
    if (!next || state.phase !== 'play') return null;
    const { kind, count, elite, boss } = next;
    return { wave: state.wave + 1, kind, count, elite, boss };
  }

  function ringPosition(enemy) {
    const d = enemy.d % board.pathLength;
    if (d < ringWidth) {
      enemy.x = topLeft[0] + d;
      enemy.y = topLeft[1];
    } else if (d < bottomStart) {
      enemy.x = topRight[0];
      enemy.y = topRight[1] + d - ringWidth;
    } else if (d < leftStart) {
      enemy.x = bottomRight[0] - (d - bottomStart);
      enemy.y = bottomRight[1];
    } else {
      enemy.x = bottomLeft[0];
      enemy.y = bottomLeft[1] - (d - leftStart);
    }
  }

  function distanceSquared(x, y, x2, y2) {
    const dx = x - x2;
    const dy = y - y2;
    return dx * dx + dy * dy;
  }

  function finish(state, phase, events) {
    state.phase = phase;
    state.nextWaveMs = null;
    events.push({ type: phase });
  }

  function checkCrowd(state, events) {
    const count = state.enemies.length;
    const limit = state.enemyLimit;
    state.stats.peakEnemies = Math.max(state.stats.peakEnemies, count);
    const danger = count > limit * economy.dangerRatio;
    if (danger && !state._sim.danger) events.push({ type: 'danger', count, limit });
    state._sim.danger = danger;
    if (count >= limit) finish(state, 'lost', events);
  }

  function spawnEnemy(state, kind, hpMul, elite, d, events) {
    const boss = bosses[kind];
    const data = boss || enemies[kind];
    const hp = data.hp * hpMul * (elite ? economy.eliteHpMul : 1);
    const enemy = {
      id: state._sim.nextId++, kind, d, x: 0, y: 0, hp, maxHp: hp, armor: data.armor,
      radius: data.radius * (elite ? economy.eliteRadiusMul : 1), isBoss: Boolean(boss), elite,
      slowMs: 0, slowPct: 0, stunMs: 0, poisonMs: 0, poisonDps: 0, shredMs: 0, shred: 0, hitFlashMs: 0,
    };
    ringPosition(enemy);
    state.enemies.push(enemy);
    if (elite) events.push({ type: 'elite', kind });
    if (boss) {
      state.boss = { id: enemy.id, kind, name: data.name, hp, maxHp: hp, timerMs: data.timerMs,
        timerTotalMs: data.timerMs, pattern: null, shieldMs: 0, enraged: false };
      state._sim.boss = { deadline: state.timeMs + data.timerMs, at: state.timeMs + data.intervalMs,
        shieldUntil: 0, plan: null };
      events.push({ type: 'boss', kind, name: data.name });
    }
    checkCrowd(state, events);
  }

  function startWave(state, events) {
    const sim = state._sim;
    if (state.wave > 0 && !waves[state.wave - 1].boss) state.stats.wavesCleared++;
    const wave = waves[state.wave++];
    earnGold(state, economy.waveGold);
    events.push({ type: 'waveStart', wave: state.wave, boss: wave.boss });
    if (wave.boss) {
      sim.waveAt = null;
      spawnEnemy(state, wave.boss, 1, false, 0, events);
    } else {
      sim.waveAt = state.timeMs + economy.waveIntervalMs;
      sim.spawn = { start: state.timeMs, at: state.timeMs, emitted: 0 };
    }
  }

  function clearBoss(state) {
    state.boss = null;
    state._sim.boss = null;
    state.telegraphs.length = 0;
  }

  function escapeBoss(state, events) {
    if (state.wave === state.totalWaves) {
      finish(state, 'lost', events);
      return;
    }
    const enemy = state.enemies.find(({ id }) => id === state.boss.id);
    const { kind, d } = enemy;
    state.enemies.splice(state.enemies.indexOf(enemy), 1);
    delete state._sim.roar[enemy.id];
    checkCrowd(state, events);
    clearBoss(state);
    state.stats.wavesCleared++;
    const sim = state._sim;
    sim.escape = { at: state.timeMs, remaining: economy.escapeCount, d, hpMul: waves[state.wave - 1].hpMul };
    sim.waveAt = state.timeMs;
    events.push({ type: 'bossEscape', kind, added: economy.escapeCount });
  }

  function bossInterval(state, data) {
    return data.intervalMs * (state.boss.enraged ? data.enrageIntervalMul : 1);
  }

  function endPattern(state, data) {
    state.telegraphs.length = 0;
    state.boss.pattern = null;
    state._sim.boss.plan = null;
    state._sim.boss.at = state.timeMs + bossInterval(state, data);
  }

  function cancelChangedTarget(state) {
    const plan = state._sim.boss?.plan;
    if (plan?.slot != null && state.slots[plan.slot]?.uid !== plan.uid) {
      endPattern(state, bosses[state.boss.kind]);
    }
  }

  function basiliskTarget(state, enemy, radius) {
    let slot = null;
    let rank = -1;
    for (let i = 0; i < state.slots.length; i++) {
      const unit = state.slots[i];
      if (!unit || tiers[unit.tier].rank <= rank) continue;
      const { x, y } = centers[i];
      if (distanceSquared(enemy.x, enemy.y, x, y) > radius * radius) continue;
      slot = i;
      rank = tiers[unit.tier].rank;
    }
    return slot;
  }

  function advancePattern(state, events) {
    const boss = state.boss;
    const work = state._sim.boss;
    const enemy = state.enemies.find(({ id }) => id === boss.id);
    const data = bosses[boss.kind];
    const radius = data.range * board.cellSize;
    if (!work.plan) {
      const petrify = data.pattern === 'petrify';
      const slot = petrify ? basiliskTarget(state, enemy, radius) : null;
      if (petrify && slot === null) {
        endPattern(state, data);
        return;
      }
      const origin = petrify ? centers[slot] : enemy;
      const totalMs = data.telegraphMs;
      work.plan = { slot, uid: slot === null ? null : state.slots[slot].uid };
      work.at = state.timeMs + totalMs;
      boss.pattern = data.pattern;
      state.telegraphs.push({ id: state._sim.nextId++, type: petrify ? 'slot' : 'circle',
        x: origin.x, y: origin.y, radius: petrify ? board.cellSize / 2 : radius, slot,
        ttlMs: totalMs, totalMs });
      return;
    }

    cancelChangedTarget(state);
    if (!work.plan) return;
    const { slot } = work.plan;
    endPattern(state, data);
    events.push({ type: 'bossPattern', kind: boss.kind, pattern: data.pattern });
    switch (data.pattern) {
      case 'roar':
        for (const other of state.enemies) {
          if (distanceSquared(enemy.x, enemy.y, other.x, other.y) <= radius * radius) {
            state._sim.roar[other.id] = state.timeMs + data.durationMs;
          }
        }
        addEffect(state, 'roar', null, enemy.x, enemy.y, enemy.x, enemy.y, radius, 500);
        break;
      case 'brood':
        for (let i = 0; i < data.spawnCount && state.phase === 'play'; i++) {
          spawnEnemy(state, data.spawnKind, waves[state.wave - 1].hpMul, false, enemy.d, events);
        }
        break;
      case 'petrify':
        state.slots[slot].petrifiedMs = data.durationMs;
        events.push({ type: 'petrify', slot });
        break;
      case 'shield':
        work.shieldUntil = state.timeMs + data.durationMs;
        boss.shieldMs = data.durationMs;
        break;
    }
  }

  function updateBossHealth(state, enemy, events) {
    const boss = state.boss;
    if (!enemy.isBoss || !boss || boss.id !== enemy.id) return;
    boss.hp = Math.max(0, enemy.hp);
    const data = bosses[boss.kind];
    if (enemy.hp <= 0) {
      state.stats.bossesDefeated.push(boss.kind);
      state.stats.wavesCleared++;
      events.push({ type: 'bossDown', kind: boss.kind, x: enemy.x, y: enemy.y, stones: data.stones });
      clearBoss(state);
      if (state.wave === state.totalWaves) finish(state, 'won', events);
      else state._sim.waveAt = state.timeMs + economy.afterBossMs;
    } else if (data.enrageHp && !boss.enraged && enemy.hp <= enemy.maxHp * data.enrageHp) {
      boss.enraged = true;
      const work = state._sim.boss;
      if (!work.plan) work.at = state.timeMs + Math.max(0, work.at - state.timeMs) * data.enrageIntervalMul;
    }
  }

  function damageEnemy(state, enemy, damage, events) {
    enemy.hp -= damage;
    if (enemy.hp <= 0) {
      enemy.hp = 0;
      state.stats.kills++;
      const gold = enemy.isBoss ? 0 : enemies[enemy.kind].gold * (enemy.elite ? economy.eliteGoldMul : 1);
      let stones = enemy.isBoss ? bosses[enemy.kind].stones : (enemy.elite ? economy.eliteStones : 0);
      if (state.stats.kills % economy.killsPerStone === 0) stones++;
      earnGold(state, gold);
      state.stones += stones;
      delete state._sim.roar[enemy.id];
      events.push({ type: 'kill', enemyId: enemy.id, kind: enemy.kind, x: enemy.x, y: enemy.y, gold, stones });
    }
    if (enemy.isBoss) updateBossHealth(state, enemy, events);
  }

  function tickEnemy(state, enemy, dt, events) {
    const slowTime = Math.min(dt, enemy.slowMs);
    const stunTime = enemy.isBoss ? 0 : Math.min(dt, enemy.stunMs);
    const roarUntil = state._sim.roar[enemy.id];
    const roarTime = roarUntil > state.timeMs - dt ? Math.min(dt, roarUntil - (state.timeMs - dt)) : 0;
    const slow = enemy.slowPct * (enemy.isBoss ? 0.5 : 1);
    const roar = bosses.boss_ogre.speedMul - 1;
    const movingSlow = Math.max(0, slowTime - stunTime);
    const movingRoar = Math.max(0, roarTime - stunTime);
    // Integrate the overlapping portions so a status can expire between frames.
    const combined = Math.min(movingSlow, movingRoar);
    const movingMs = dt - stunTime - slow * movingSlow + roar * (movingRoar - slow * combined);
    const data = enemy.isBoss ? bosses[enemy.kind] : enemies[enemy.kind];
    const enrage = enemy.isBoss && state.boss?.enraged ? data.enrageSpeedMul : 1;
    enemy.d += data.speed * enrage * movingMs / 1000;
    ringPosition(enemy);
    if (enemy.slowMs > 0) {
      enemy.slowMs = Math.max(0, enemy.slowMs - dt);
      if (enemy.slowMs === 0) enemy.slowPct = 0;
    }
    if (enemy.stunMs > 0) enemy.stunMs = Math.max(0, enemy.stunMs - dt);
    if (enemy.shredMs > 0) {
      enemy.shredMs = Math.max(0, enemy.shredMs - dt);
      if (enemy.shredMs === 0) enemy.shred = 0;
    }
    if (enemy.hitFlashMs > 0) enemy.hitFlashMs = Math.max(0, enemy.hitFlashMs - dt);
    if (roarUntil <= state.timeMs) delete state._sim.roar[enemy.id];
    if (enemy.poisonMs > 0) {
      const poisoned = Math.min(dt, enemy.poisonMs);
      const shieldUntil = enemy.isBoss ? state._sim.boss.shieldUntil : 0;
      const shielded = Math.max(0, Math.min(poisoned, shieldUntil - (state.timeMs - dt)));
      const effectiveMs = poisoned - shielded * (1 - (data.damageMul ?? 1));
      damageEnemy(state, enemy, enemy.poisonDps * effectiveMs / 1000, events);
      enemy.poisonMs -= poisoned;
      if (enemy.poisonMs === 0) enemy.poisonDps = 0;
    }
  }

  function hitEnemy(state, enemy, id, unit, damage, crit, events) {
    if (enemy.isBoss) {
      damage *= unit.bossMul;
      if (state.boss.shieldMs > 0) damage *= bosses[enemy.kind].damageMul;
    }
    if (unit.dmgType === 'phys') {
      damage *= 1 - Math.min(0.8, Math.max(0, enemy.armor - enemy.shred) / 100);
    }
    enemy.hitFlashMs = 110;
    events.push({ type: 'hit', targetId: enemy.id, x: enemy.x, y: enemy.y, damage, crit });
    damageEnemy(state, enemy, damage, events);
    if (enemy.hp === 0) return;
    if (unit.slowPct > 0 && unit.slowPct >= enemy.slowPct) {
      enemy.slowPct = unit.slowPct;
      enemy.slowMs = unit.slowMs;
    }
    if (!enemy.isBoss && unit.stunMs > 0) enemy.stunMs = Math.max(enemy.stunMs, unit.stunMs);
    if (unit.poisonDps > 0 && unit.poisonDps >= enemy.poisonDps) {
      enemy.poisonDps = unit.poisonDps;
      enemy.poisonMs = unit.poisonMs;
      addEffect(state, 'poison', id, enemy.x, enemy.y, enemy.x, enemy.y, enemy.radius, 240);
    }
    if (unit.armorShred > 0 && unit.armorShred >= enemy.shred) {
      enemy.shred = unit.armorShred;
      enemy.shredMs = unit.armorShredMs;
    }
  }

  function targetList(state, position, unit) {
    const radius = unit.range * board.cellSize;
    const radiusSquared = radius * radius;
    const targets = [];
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0 || distanceSquared(enemy.x, enemy.y, position.x, position.y) > radiusSquared) continue;
      let index = 0;
      while (index < targets.length) {
        const other = targets[index];
        if (enemy.isBoss !== other.isBoss ? enemy.isBoss : enemy.d > other.d) break;
        index++;
      }
      if (index < unit.targets) {
        targets.splice(index, 0, enemy);
        if (targets.length > unit.targets) targets.pop();
      }
    }
    return targets;
  }

  function attackSpeedBuff(state, slot) {
    const { col, row } = centers[slot];
    let sum = 0;
    const counted = [];
    for (let i = 0; i < state.slots.length; i++) {
      const source = state.slots[i];
      if (i === slot || !source || source.petrifiedMs > 0) continue;
      const unit = state._sim.derived[source.id];
      if (!unit.buffAtkSpd || counted.includes(source.id)) continue;
      const other = centers[i];
      if (unit.buffScope === 'adjacent' && (Math.abs(other.col - col) > 1 || Math.abs(other.row - row) > 1)) continue;
      counted.push(source.id);
      sum += unit.buffAtkSpd;
    }
    return sum;
  }

  function attack(state, slot, unit, position, targets, events) {
    const id = position.id;
    events.push({ type: 'shot', slot, id });
    const { x, y } = centers[slot];
    position.targetX = targets[0].x;
    position.targetY = targets[0].y;
    const radius = unit.splash * board.cellSize;
    for (const target of targets) {
      if (target.hp <= 0 || state.phase !== 'play') continue;
      const crit = unit.critChance > 0 && random(state) < unit.critChance;
      const damage = unit.damage * (crit ? unit.critMul : 1);
      addEffect(state, 'shot', id, x, y, target.x, target.y, 0, 120);
      if (crit) addEffect(state, 'crit', id, target.x, target.y, target.x, target.y, target.radius, 340);
      hitEnemy(state, target, id, unit, damage, crit, events);
      if (radius > 0 && state.phase === 'play') {
        addEffect(state, 'splash', id, target.x, target.y, target.x, target.y, radius, 200);
        for (const other of state.enemies) {
          if (other !== target && other.hp > 0 &&
              distanceSquared(other.x, other.y, target.x, target.y) <= radius * radius) {
            hitEnemy(state, other, id, unit, damage, crit, events);
            if (state.phase !== 'play') break;
          }
        }
      }
    }
  }

  function advanceCombat(state, dt, events) {
    let end = 0;
    for (const effect of state.effects) {
      effect.ttlMs -= dt;
      if (effect.ttlMs > 0) state.effects[end++] = effect;
    }
    state.effects.length = end;
    if (state.boss) {
      const work = state._sim.boss;
      state.boss.timerMs = Math.max(0, work.deadline - state.timeMs);
      state.boss.shieldMs = Math.max(0, work.shieldUntil - state.timeMs);
      const telegraph = state.telegraphs[0];
      if (telegraph) telegraph.ttlMs = Math.max(0, work.at - state.timeMs);
    }
    const killsBefore = state.stats.kills;
    for (const enemy of state.enemies) {
      tickEnemy(state, enemy, dt, events);
      if (state.phase !== 'play') break;
      const telegraph = state.telegraphs[0];
      if (enemy.isBoss && telegraph?.type === 'circle') {
        telegraph.x = enemy.x;
        telegraph.y = enemy.y;
      }
    }
    if (state.phase === 'play') {
      // Update every source before any attack reads the board's buffs.
      for (const position of state.slots) {
        if (!position) continue;
        const frozen = Math.min(dt, position.petrifiedMs);
        position.petrifiedMs -= frozen;
        position.cooldownMs -= dt - frozen;
      }
    }
    for (let slot = 0; slot < state.slots.length && state.phase === 'play'; slot++) {
      const position = state.slots[slot];
      if (!position || position.petrifiedMs > 0 || position.cooldownMs > epsilon) continue;
      const unit = state._sim.derived[position.id];
      const targets = targetList(state, centers[slot], unit);
      if (targets.length === 0) {
        position.cooldownMs = 0;
        continue;
      }
      const buff = attackSpeedBuff(state, slot);
      position.cooldownMs += unit.cooldownMs / (1 + buff);
      if (buff > 0) {
        const { x, y } = centers[slot];
        addEffect(state, 'buff', position.id, x, y, x, y, board.cellSize / 2, 160);
      }
      attack(state, slot, unit, position, targets, events);
    }
    if (killsBefore !== state.stats.kills) {
      end = 0;
      for (const enemy of state.enemies) if (enemy.hp > 0) state.enemies[end++] = enemy;
      state.enemies.length = end;
      if (state.phase === 'play') checkCrowd(state, events);
    }
  }

  function processDue(state, events) {
    const sim = state._sim;
    const now = state.timeMs + epsilon;
    cancelChangedTarget(state);
    if (sim.boss && sim.boss.deadline <= now) escapeBoss(state, events);
    else if (sim.boss && sim.boss.at <= now) advancePattern(state, events);
    if (state.phase !== 'play') return;
    if (sim.waveAt !== null && sim.waveAt <= now) startWave(state, events);
    if (state.phase !== 'play') return;
    if (sim.escape && sim.escape.at <= now) {
      const escape = sim.escape;
      spawnEnemy(state, 'hound', escape.hpMul, false, escape.d, events);
      escape.remaining--;
      escape.at += economy.escapeIntervalMs;
      if (escape.remaining === 0) sim.escape = null;
    }
    if (state.phase !== 'play') return;
    if (sim.spawn && sim.spawn.at <= now) {
      const wave = waves[state.wave - 1];
      const spawn = sim.spawn;
      spawn.emitted++;
      spawnEnemy(state, wave.kind, wave.hpMul, wave.elite && spawn.emitted === wave.count, 0, events);
      spawn.at = spawn.start + spawn.emitted * economy.spawnDurationMs / wave.count;
      if (spawn.emitted === wave.count) sim.spawn = null;
    }
  }

  function step(state, dtMs) {
    const events = [];
    if (state.phase !== 'play') return events;
    const dt = Number.isNaN(dtMs) || typeof dtMs !== 'number' ? 0 : Math.min(100, Math.max(0, dtMs));
    if (dt === 0) return events;
    checkCrowd(state, events);
    const sim = state._sim;
    const end = state.timeMs + dt;
    while (state.phase === 'play' && state.timeMs < end) {
      processDue(state, events);
      if (state.phase !== 'play') break;
      // Split the frame at scheduled events so arrivals and deadlines occur at their own times.
      const next = Math.min(end, sim.waveAt ?? Infinity, sim.spawn?.at ?? Infinity,
        sim.escape?.at ?? Infinity, sim.boss?.at ?? Infinity, sim.boss?.deadline ?? Infinity);
      const elapsed = next - state.timeMs;
      state.timeMs = next;
      advanceCombat(state, elapsed, events);
    }
    if (state.phase === 'play') {
      processDue(state, events);
      if (state.phase === 'play') state.nextWaveMs = sim.waveAt === null ? null : sim.waveAt - state.timeMs;
    }
    state.stats.timeMs = state.timeMs;
    return events;
  }

  return { createGame, step, summon, canMerge, merge, mythicStatus, craftMythic, gamble,
    upgradeCost, upgrade, sell, swap, wavePreview };
});
