(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game-data.js'), require('./cards.js'));
  } else {
    const dg = root.DG ||= {};
    Object.assign(dg, factory(dg.DATA, dg.Cards));
  }
})(typeof window === 'object' ? window : null, function (DATA, Cards) {
  'use strict';

  const { grid, economy, timing, visuals } = DATA;
  const { cols, rows, cell } = grid;
  const size = cols * rows;
  const index = (c, r) => r * cols + c;
  const cellOf = ({ c, r }) => index(c, r);
  const copyPoints = points => points.map(point => ({ ...point }));
  const centerX = i => (i % cols + 0.5) * cell;
  const centerY = i => (Math.floor(i / cols) + 0.5) * cell;
  const coord = i => ({ c: i % cols, r: Math.floor(i / cols) });
  const inBounds = (c, r) => Number.isInteger(c) && Number.isInteger(r) && c >= 0 && r >= 0 && c < cols && r < rows;
  const worldCell = (x, y) => index(Math.floor(x / cell), Math.floor(y / cell));
  const squared = (dx, dy) => dx * dx + dy * dy;
  const adjacent = Array.from({ length: size }, (_, i) => {
    const { c, r } = coord(i);
    return [[c + 1, r], [c, r + 1], [c, r - 1], [c - 1, r]]
      .filter(([c, r]) => inBounds(c, r)).map(([c, r]) => index(c, r));
  });
  const towerTypes = new Map(Cards?.TOWERS.map(tower => [tower.id, tower]));
  const internals = new WeakMap();
  const movement = new WeakMap();
  const flights = new WeakMap();
  let fallbackSeed = 0x5d6f8b13;

  function seedValue(seed) {
    if (seed === undefined) {
      if (typeof globalThis.crypto?.getRandomValues === 'function') {
        return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
      }
      fallbackSeed = (fallbackSeed + 0x6d2b79f5) >>> 0;
      return fallbackSeed;
    }
    if (typeof seed === 'number' && Number.isInteger(seed)) return seed >>> 0;
    let hash = 2166136261;
    for (const char of String(seed)) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
    return hash >>> 0;
  }

  function seededRandom(seed) {
    let value = seedValue(seed);
    return () => {
      value = (value + 0x6d2b79f5) >>> 0;
      let mixed = Math.imul(value ^ (value >>> 15), value | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }

  function distanceField(occupied, goalCell, extra = -1) {
    const distance = new Int16Array(size).fill(-1);
    const queue = new Int16Array(size);
    distance[goalCell] = 0;
    queue[0] = goalCell;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const i = queue[head];
      for (const next of adjacent[i]) {
        if (next === extra || occupied[next] || distance[next] >= 0) continue;
        distance[next] = distance[i] + 1;
        queue[tail++] = next;
      }
    }
    return distance;
  }

  function lowerNeighbor(distance, i) {
    if (distance[i] <= 0) return -1;
    for (const next of adjacent[i]) {
      if (distance[next] === distance[i] - 1) return next;
    }
    return -1;
  }

  function pathFrom(distance, spawnCell) {
    const path = [];
    for (let i = spawnCell; i !== -1; i = lowerNeighbor(distance, i)) path.push(coord(i));
    return path;
  }

  function makeRocks(spawnCell, goalCell, { min, max }, rng) {
    const excluded = new Set([spawnCell, goalCell, ...adjacent[spawnCell], ...adjacent[goalCell]]);
    const candidates = Array.from({ length: size }, (_, i) => i).filter(i => {
      const { c, r } = coord(i);
      return !excluded.has(i) && !(r >= 5 && r <= 7 && c >= 1 && c <= 11);
    });
    const wanted = min + Math.floor(rng() * (max - min + 1));
    const rocks = [];
    while (rocks.length < wanted && candidates.length) {
      const i = candidates.splice(Math.floor(rng() * candidates.length), 1)[0];
      rocks.push(coord(i));
    }
    return rocks;
  }

  function readBonuses(config) {
    const value = config?.bonuses ?? {};
    return {
      startGold: value.startGold ?? 0, gateHp: value.gateHp ?? 0, rerolls: value.rerolls ?? 0,
      startUnlocks: value.startUnlocks ?? [], sellRate: value.sellRate ?? economy.sellRate,
      interestRate: value.interestRate ?? 0
    };
  }

  function clockAt(waveOffset) {
    const minutes = (timing.firstHour * 60 + timing.waveMinutes * waveOffset) % (24 * 60);
    return { hh: Math.floor(minutes / 60), mm: minutes % 60 };
  }

  function createGame(config, seed) {
    const bonuses = readBonuses(config);
    const rng = seededRandom(seed);
    const map = DATA.maps.find(map => map.id === config?.map) ?? DATA.maps[0];
    const difficulty = typeof config?.difficulty === 'string' && Object.hasOwn(DATA.difficulties, config.difficulty)
      ? DATA.difficulties[config.difficulty] : DATA.difficulties.normal;
    const spawns = copyPoints(map.spawns);
    const spawnCells = spawns.map(cellOf);
    const goalCell = cellOf(map.goal);
    const rocks = map.randomRocks ? makeRocks(spawnCells[0], goalCell, map.randomRocks, rng) : copyPoints(map.rocks);
    const occupied = new Uint8Array(size);
    for (const rock of rocks) occupied[cellOf(rock)] = 1;
    const water = new Uint8Array(size);
    for (const point of map.water) water[cellOf(point)] = 1;
    const distance = distanceField(occupied, goalCell);
    const paths = spawnCells.map(start => pathFrom(distance, start));
    const deck = Cards.newDeck(bonuses.startUnlocks);
    const mods = Cards.derive(deck, bonuses);
    const gateHp = difficulty.gateHp + bonuses.gateHp + mods.gateHpAdd;
    const state = {
      phase: 'build', wave: 0, totalWaves: DATA.waves.length, clock: clockAt(0),
      map: map.id, difficulty: difficulty.id,
      grid: { cols, rows, cell, spawn: spawns[0], spawns, goal: { ...map.goal }, rocks,
        water: copyPoints(map.water), high: copyPoints(map.high) },
      paths, path: paths[0], gold: economy.startGold + bonuses.startGold,
      gateHp, gateHpMax: gateHp, rerolls: difficulty.baseRerolls + bonuses.rerolls, deck,
      towers: [], enemies: [], boss: null, projectiles: [], effects: [], hazards: [], telegraphs: [],
      cardOptions: [], stats: { kills: 0, leaks: 0, wavesCleared: 0, bossesDefeated: [],
        goldEarned: 0, synergies: { inferno: 0, snipe: 0, toll: 0 }, timeMs: 0 }
    };
    internals.set(state, { occupied, distance, rng, bonuses, mods, nextId: 1, wave: null,
      map, difficulty, spawnCells, goalCell, water, oil: Array(size).fill(null), boss: null });
    return state;
  }

  function buildPhase(state) {
    return state.phase === 'build' || state.phase === 'wave';
  }

  function topology(state, game, distance = distanceField(game.occupied, game.goalCell)) {
    game.distance = distance;
    state.paths = game.spawnCells.map(start => pathFrom(distance, start));
    state.path = state.paths[0];
    if (state.boss?.pattern === 'blink') {
      const boss = game.boss;
      if (blinkCell(game, boss.enemy, boss.type.blink.cells) !== boss.target.i) cancelPattern(state, boss);
    }
  }

  function placementField(state, game, i) {
    const distance = distanceField(game.occupied, game.goalCell, i);
    if (game.spawnCells.some(start => distance[start] < 0)) return null;
    for (const enemy of state.enemies) {
      if (!enemy.flying && distance[worldCell(enemy.x, enemy.y)] < 0) return null;
    }
    return distance;
  }

  function blockedByEnemy(state, i) {
    return state.enemies.some(enemy => !enemy.flying &&
      (worldCell(enemy.x, enemy.y) === i || movement.get(enemy)?.next === i));
  }

  function isEndpoint(game, i) {
    return game.spawnCells.includes(i) || i === game.goalCell;
  }

  function checkPlacement(state, game, c, r, towerId) {
    if (!buildPhase(state)) return { reason: 'phase' };
    if (!inBounds(c, r)) return { reason: 'bounds' };
    const i = index(c, r);
    if (isEndpoint(game, i) || game.occupied[i]) return { reason: 'occupied' };
    if (game.water[i]) return { reason: 'terrain' };
    if (blockedByEnemy(state, i)) return { reason: 'enemy' };
    const distance = placementField(state, game, i);
    if (!distance) return { reason: 'blocked' };
    const type = towerTypes.get(towerId);
    if (!type || !game.mods.towers[towerId]) return { reason: 'locked' };
    if (state.gold < type.cost) return { reason: 'gold' };
    return { reason: null, distance };
  }

  function canPlace(state, c, r, towerId) {
    const { reason } = checkPlacement(state, internals.get(state), c, r, towerId);
    return { ok: reason === null, reason };
  }

  function previewPaths(state, c, r) {
    if (!inBounds(c, r)) return state.paths.map(copyPoints);
    const game = internals.get(state);
    const i = index(c, r);
    if (isEndpoint(game, i)) return null;
    // Preview the hypothetical obstacle even on water or a cell reserved by an enemy.
    if (!buildPhase(state) || game.occupied[i] ||
        (!state.enemies.length && !state.paths.some(path => path.some(p => p.c === c && p.r === r)))) {
      return state.paths.map(copyPoints);
    }
    const distance = placementField(state, game, i);
    return distance ? game.spawnCells.map(start => pathFrom(distance, start)) : null;
  }

  function previewPath(state, c, r) {
    return previewPaths(state, c, r)?.[0] ?? null;
  }

  function place(state, c, r, kind) {
    const game = internals.get(state);
    const { reason, distance } = checkPlacement(state, game, c, r, kind);
    if (reason) return { ok: false, reason, events: [] };
    const uid = game.nextId++;
    const invested = towerTypes.get(kind).cost;
    state.gold -= invested;
    const high = state.grid.high.some(p => p.c === c && p.r === r);
    state.towers.push({ uid, kind, c, r, high, level: 1, invested, cooldownMs: 0, disabledMs: 0, angle: 0 });
    game.occupied[index(c, r)] = 1;
    topology(state, game, distance);
    return { ok: true, reason: null, events: [{ type: 'place', uid, kind, c, r }] };
  }

  function upgrade(state, uid) {
    if (!buildPhase(state)) return { ok: false, reason: 'phase', events: [] };
    const tower = state.towers.find(tower => tower.uid === uid);
    if (!tower) return { ok: false, reason: 'unknown', events: [] };
    const base = towerTypes.get(tower.kind).upgradeCost[tower.level - 1];
    if (base === undefined) return { ok: false, reason: 'max', events: [] };
    const cost = Math.round(base * internals.get(state).mods.upgradeCostMul);
    if (state.gold < cost) return { ok: false, reason: 'gold', events: [] };
    state.gold -= cost;
    tower.invested += cost;
    tower.level++;
    return { ok: true, reason: null, events: [{ type: 'upgrade', uid, level: tower.level }] };
  }

  function removeTower(state, game, tower, rate) {
    const refund = Math.floor(tower.invested * Math.round(rate * 100) / 100);
    state.gold += refund;
    state.towers.splice(state.towers.indexOf(tower), 1);
    game.occupied[index(tower.c, tower.r)] = 0;
    topology(state, game);
    return refund;
  }

  function sell(state, uid) {
    const tower = buildPhase(state) && state.towers.find(tower => tower.uid === uid);
    if (!tower) return { ok: false, refund: 0, events: [] };
    const game = internals.get(state);
    const refund = removeTower(state, game, tower, game.mods.sellRate);
    if (game.boss?.target?.uid === uid) cancelPattern(state, game.boss);
    return { ok: true, refund, events: [{ type: 'sell', uid, refund }] };
  }

  function waveGroups(state) {
    const groups = DATA.waves[state.wave] ?? [];
    const last = groups.at(-1);
    const extra = internals.get(state).difficulty.extraEliteWaves.includes(state.wave + 1);
    if (!extra || !last || last.elite) return groups;
    const result = groups.slice(0, -1);
    if (last.count > 1) result.push({ ...last, count: last.count - 1 });
    result.push({ ...last, count: 1, elite: true });
    return result;
  }

  function wavePreview(state) {
    return waveGroups(state).map(({ kind, count, elite }) =>
      ({ kind, count, elite: Boolean(elite), boss: Object.hasOwn(DATA.bosses, kind) }));
  }

  function startWave(state) {
    if (state.phase !== 'build' || state.wave >= state.totalWaves) return false;
    const game = internals.get(state);
    const groups = waveGroups(state);
    state.clock = clockAt(state.wave);
    state.wave++;
    state.phase = 'wave';
    game.wave = { groups, group: 0, remaining: groups[0]?.count ?? 0,
      spawnMs: timing.firstSpawnMs, spawned: 0, started: false };
    return true;
  }

  function pickCard(state, cardId) {
    if (state.phase !== 'card' || !state.cardOptions.some(card => card.id === cardId)) return false;
    const game = internals.get(state);
    if (cardId === Cards.GOLD_CARD.id) {
      state.gold += Cards.GOLD_CARD.amount;
      state.stats.goldEarned += Cards.GOLD_CARD.amount;
    }
    const oldGateHpAdd = game.mods.gateHpAdd;
    state.deck = Cards.apply(state.deck, cardId);
    game.mods = Cards.derive(state.deck, game.bonuses);
    const gateHpAdd = game.mods.gateHpAdd - oldGateHpAdd;
    state.gateHpMax += gateHpAdd;
    state.gateHp += gateHpAdd;
    state.cardOptions = [];
    state.phase = 'build';
    return true;
  }

  function rerollCards(state) {
    if (state.phase !== 'card' || state.rerolls <= 0) return false;
    state.rerolls--;
    state.cardOptions = Cards.offer(state.deck, internals.get(state).rng);
    return true;
  }

  function wetOnWater(game, enemy) {
    if (!enemy.flying && game.water[worldCell(enemy.x, enemy.y)]) enemy.wetMs = Math.max(enemy.wetMs, 500);
  }

  function spawnEnemy(state, game, kind, events, hpMul = 1, elite = false, parent = null, spawnCell = game.spawnCells[0]) {
    const isBoss = Object.hasOwn(DATA.bosses, kind);
    const type = isBoss ? DATA.bosses[kind] : DATA.enemies[kind];
    const maxHp = type.hp * hpMul * game.map.hpMul * game.difficulty.hpMul * (elite ? DATA.elite.hpMul : 1);
    const enemy = {
      id: game.nextId++, kind, x: parent?.x ?? centerX(spawnCell),
      y: parent?.y ?? centerY(spawnCell), hp: maxHp, maxHp,
      radius: type.radius * (elite ? DATA.elite.radiusMul : 1),
      flying: Boolean(type.flying), elite, isBoss, armor: type.armor ?? 0,
      slowMs: 0, oiledMs: 0, wetMs: 0, stunMs: 0, burnMs: 0, hitFlashMs: 0
    };
    const route = parent ? movement.get(parent) : null;
    movement.set(enemy, {
      type, hpMul, gold: type.gold, cell: route?.cell ?? spawnCell, next: route?.next ?? -1,
      remaining: route?.remaining ?? game.distance[spawnCell] * cell,
      slows: [], slowPct: 0, healMs: type.heal?.intervalMs ?? 0, burnTime: 0, synergyTimes: {}
    });
    state.enemies.push(enemy);
    wetOnWater(game, enemy);
    if (elite) events.push({ type: 'elite', kind });
    if (isBoss) {
      state.boss = { id: enemy.id, kind, name: type.name, hp: maxHp, maxHp, pattern: null, enraged: false };
      game.boss = { enemy, type, patternIndex: 0, restMs: type.initialMs, target: null, warning: null };
      events.push({ type: 'boss', kind, name: type.name });
    }
    return enemy;
  }

  function spawnDue(state, game, dt, events) {
    const wave = game.wave;
    wave.spawnMs -= dt;
    while (wave.group < wave.groups.length && wave.spawnMs <= 0) {
      const group = wave.groups[wave.group];
      const ordinal = Object.hasOwn(DATA.bosses, group.kind) ? Math.max(0, Math.floor(state.wave / 5) - 1) : wave.spawned;
      const start = game.spawnCells[ordinal % game.spawnCells.length];
      spawnEnemy(state, game, group.kind, events, group.hpMul, Boolean(group.elite), null, start);
      wave.spawned++;
      wave.spawnMs += group.intervalMs;
      if (--wave.remaining === 0) {
        wave.group++;
        wave.remaining = wave.groups[wave.group]?.count ?? 0;
      }
    }
  }

  function leak(state, enemy, route, events) {
    const damage = enemy.elite ? DATA.elite.leak : route.type.leak;
    state.gateHp = Math.max(0, state.gateHp - damage);
    state.stats.leaks++;
    events.push({ type: 'leak', kind: enemy.kind, damage });
    if (state.gateHp === 0) state.phase = 'lost';
  }

  // Return true on arrival. Ground movement finishes its current segment before reading the field again.
  function moveEnemy(enemy, route, game, dt, held) {
    const goalCell = game.goalCell;
    let travel = held ? 0 : route.type.speed * game.difficulty.speedMul * game.mods.enemySpeedMul *
      (1 - route.slowPct) * dt / 1000;
    if (enemy.flying) {
      const dx = centerX(goalCell) - enemy.x;
      const dy = centerY(goalCell) - enemy.y;
      const distance = Math.sqrt(squared(dx, dy));
      if (travel >= distance) return true;
      enemy.x += dx * travel / distance;
      enemy.y += dy * travel / distance;
      route.remaining = distance - travel;
      return false;
    }
    if (game.water[worldCell(enemy.x, enemy.y)]) travel *= DATA.terrain.waterSpeedMul;
    while (true) {
      if (route.next < 0) {
        if (route.cell === goalCell) return true;
        route.next = lowerNeighbor(game.distance, route.cell);
        if (route.next < 0) return false;
      }
      const x = centerX(route.next);
      const y = centerY(route.next);
      const dx = x - enemy.x;
      const dy = y - enemy.y;
      const distance = Math.abs(dx) + Math.abs(dy);
      if (travel < distance) {
        enemy.x += dx * travel / distance;
        enemy.y += dy * travel / distance;
        route.remaining = game.distance[route.next] * cell + distance - travel;
        return false;
      }
      enemy.x = x;
      enemy.y = y;
      travel -= distance;
      route.cell = route.next;
      route.next = -1;
    }
  }

  function effect(state, game, type, tower, x, y, radius, x2 = x, y2 = y) {
    const totalMs = visuals.effectMs[type];
    state.effects.push({ id: game.nextId++, type, tower, x, y, x2, y2, radius, ttlMs: totalMs, totalMs });
  }

  function inCircle(x, y, radius, enemy) {
    const reach = radius + enemy.radius;
    return squared(enemy.x - x, enemy.y - y) <= reach * reach;
  }

  function blinkCell(game, enemy, steps) {
    const from = worldCell(enemy.x, enemy.y);
    let next = from;
    for (let count = 0; count < steps; count++) {
      const lower = lowerNeighbor(game.distance, next);
      if (lower < 0 || lower === game.goalCell) break;
      next = lower;
    }
    return next === from ? -1 : next;
  }

  function patternTarget(state, game, boss, pattern) {
    const { enemy, type } = boss;
    if (pattern === 'blink') {
      const i = blinkCell(game, enemy, type.blink.cells);
      return i < 0 ? null : { i, x: centerX(i), y: centerY(i), radius: type.blink.radius * cell };
    }
    if (pattern === 'curse' || pattern === 'smash') {
      const i = worldCell(enemy.x, enemy.y);
      let closest = null;
      let distance = pattern === 'curse' ? (type.curse.radius * cell) ** 2 : Infinity;
      for (const tower of state.towers) {
        if (pattern === 'curse' && (tower.kind === 'wall' || tower.disabledMs > 0)) continue;
        const targetCell = index(tower.c, tower.r);
        if (pattern === 'smash' && !adjacent[i].includes(targetCell)) continue;
        const x = centerX(targetCell);
        const y = centerY(targetCell);
        const gap = squared(enemy.x - x, enemy.y - y);
        if (gap > distance || (closest && gap === distance)) continue;
        distance = gap;
        closest = { uid: tower.uid, x, y, radius: cell / 2 };
      }
      return closest;
    }
    return { x: enemy.x, y: enemy.y, radius: type[pattern].radius * cell };
  }

  function cancelPattern(state, boss) {
    const index = state.telegraphs.indexOf(boss.warning);
    if (index >= 0) state.telegraphs.splice(index, 1);
    boss.warning = null;
    boss.target = null;
    boss.restMs = DATA.bossTiming.retryMs;
    state.boss.pattern = null;
  }

  function clearBoss(state, game) {
    cancelPattern(state, game.boss);
    game.boss = null;
    state.boss = null;
  }

  function summonAllies(state, game, enemy, summon, events) {
    const route = movement.get(enemy);
    const canSpawnIn = i => i >= 0 && i !== game.goalCell && game.distance[i] >= 0;
    let from = route.cell;
    let to = route.next;
    if (to < 0 || game.distance[to] < 0 || (!canSpawnIn(from) && !canSpawnIn(to))) {
      const here = worldCell(enemy.x, enemy.y);
      from = canSpawnIn(here) ? here : adjacent[here]?.find(canSpawnIn) ?? game.spawnCells[0];
      to = lowerNeighbor(game.distance, from);
    }

    const fromX = centerX(from);
    const fromY = centerY(from);
    const dx = to >= 0 ? centerX(to) - fromX : 0;
    const dy = to >= 0 ? centerY(to) - fromY : 0;
    // Keep each spawn inside the open half of the segment when its other tile is blocked or is the gate.
    const minOffset = canSpawnIn(from) ? 0 : cell / 2 + 1;
    const maxOffset = to < 0 ? 0 : canSpawnIn(to) ? cell : cell / 2 - 1;
    const spacing = Math.min(summon.spacing * cell, (maxOffset - minOffset) / Math.max(1, summon.count - 1));
    const span = (summon.count - 1) * spacing;
    const along = Math.abs(enemy.x - fromX) + Math.abs(enemy.y - fromY);
    const first = Math.max(minOffset, Math.min(maxOffset - span, along - span / 2));
    for (let i = 0; i < summon.count; i++) {
      const ally = spawnEnemy(state, game, summon.kind, events, summon.hpMul ?? 1, false, enemy);
      const offset = first + i * spacing;
      ally.x = fromX + dx * offset / cell;
      ally.y = fromY + dy * offset / cell;
      wetOnWater(game, ally);
      const allyRoute = movement.get(ally);
      allyRoute.cell = from;
      allyRoute.next = to;
      allyRoute.remaining = to < 0 ? game.distance[from] * cell : game.distance[to] * cell + cell - offset;
      if (summon.gold !== undefined) allyRoute.gold = summon.gold;
    }
  }

  function bossAction(state, game, boss, events) {
    const { enemy, type, target } = boss;
    const pattern = state.boss.pattern;
    const tower = target.uid === undefined ? null : state.towers.find(t => t.uid === target.uid);
    if ((target.uid !== undefined && !tower) ||
        (pattern === 'curse' && tower.disabledMs > 0) ||
        (pattern === 'blink' && blinkCell(game, enemy, type.blink.cells) !== target.i)) {
      cancelPattern(state, boss);
      return;
    }
    events.push({ type: 'bossPattern', kind: enemy.kind, pattern });
    if (pattern === 'blink') {
      const route = movement.get(enemy);
      enemy.x = target.x;
      enemy.y = target.y;
      wetOnWater(game, enemy);
      route.cell = target.i;
      route.next = -1;
      route.remaining = game.distance[target.i] * cell;
    } else if (pattern === 'curse') {
      tower.disabledMs = type.curse.disabledMs;
      events.push({ type: 'towerDisabled', uid: tower.uid });
    } else if (pattern === 'smash') {
      const refund = removeTower(state, game, tower, type.smash.refundRate);
      events.push({ type: 'towerDestroyed', uid: tower.uid, refund });
    } else {
      summonAllies(state, game, enemy, type[pattern], events);
    }
    cancelPattern(state, boss);
    boss.patternIndex = (boss.patternIndex + 1) % type.patterns.length;
    boss.restMs = type.restMs * game.difficulty.bossRestMul * (state.boss.enraged ? type.enrage.intervalMul : 1);
  }

  function tickBoss(state, game, dt, events) {
    const boss = game.boss;
    if (!boss || boss.enemy.hp <= 0 || boss.enemy.stunMs > 0 || dt <= 0) return;
    if (boss.warning) {
      boss.warning.ttlMs = Math.max(0, boss.warning.ttlMs - dt);
      if (boss.warning.ttlMs === 0) bossAction(state, game, boss, events);
      return;
    }
    boss.restMs -= dt;
    if (boss.restMs > 0) return;
    const pattern = boss.type.patterns[boss.patternIndex];
    const target = patternTarget(state, game, boss, pattern);
    if (!target) {
      // A failed smash search must leave time for the summon and for a later smash opportunity.
      boss.patternIndex = (boss.patternIndex + 1) % boss.type.patterns.length;
      boss.restMs = DATA.bossTiming.retryMs;
      return;
    }
    const ttlMs = DATA.bossTiming.telegraphMs;
    boss.target = target;
    boss.warning = { id: game.nextId++, type: target.uid === undefined ? 'circle' : 'tower',
      x: target.x, y: target.y, radius: target.radius, targetUid: target.uid ?? null, ttlMs, totalMs: ttlMs };
    state.boss.pattern = pattern;
    state.telegraphs.push(boss.warning);
  }

  function updateBossHealth(state, game, enemy) {
    if (!enemy.isBoss) return;
    state.boss.hp = Math.max(0, enemy.hp);
    const boss = game.boss;
    if (!state.boss.enraged && boss.type.enrage && enemy.hp <= enemy.maxHp * boss.type.enrage.hpFraction) {
      state.boss.enraged = true;
      if (boss.restMs > 0) boss.restMs *= boss.type.enrage.intervalMul;
    }
  }

  function synergy(state, enemy, id, events) {
    const times = movement.get(enemy).synergyTimes;
    const now = state.stats.timeMs;
    const previous = times[id];
    if (previous !== undefined && now - previous < timing.synergyEventMs) return;
    if (previous === undefined) state.stats.synergies[id]++;
    times[id] = now;
    events.push({ type: 'synergy', id, x: enemy.x, y: enemy.y });
  }

  function damageEnemy(state, game, enemy, damage, source, events) {
    const mods = game.mods.synergy;
    const crit = source === 'archer' && enemy.slowMs > 0;
    if (crit) {
      damage *= mods.snipeMul;
      synergy(state, enemy, 'snipe', events);
    }
    if ((source === 'burn' || towerTypes.get(source)?.element === 'fire') && enemy.oiledMs > 0) {
      damage *= mods.infernoMul;
      if (source !== 'burn') {
        enemy.burnMs = Math.max(enemy.burnMs, mods.burnMs);
        synergy(state, enemy, 'inferno', events);
      }
    }
    damage = Math.max(1, damage - enemy.armor);
    enemy.hp = Math.max(0, enemy.hp - damage);
    enemy.hitFlashMs = timing.hitFlashMs;
    updateBossHealth(state, game, enemy);
    events.push({ type: 'hit', targetId: enemy.id, x: enemy.x, y: enemy.y, damage, crit });
  }

  function applyStrike(state, game, kind, stats, enemy, events) {
    if (stats.slowMs > 0 && stats.slowPct > 0) {
      const route = movement.get(enemy);
      const slow = route.slows.find(item => item.pct === stats.slowPct);
      if (slow) slow.ms = Math.max(slow.ms, stats.slowMs);
      else route.slows.push({ pct: stats.slowPct, ms: stats.slowMs });
      if (stats.slowPct >= route.slowPct) {
        route.slowPct = stats.slowPct;
        enemy.slowMs = slow?.ms ?? stats.slowMs;
      }
    }
    if (stats.oilMs > 0) enemy.oiledMs = Math.max(enemy.oiledMs, stats.oilMs);
    if (stats.wetMs > 0) enemy.wetMs = Math.max(enemy.wetMs, stats.wetMs);
    if (stats.stunMs > 0) {
      let stunMs = stats.stunMs;
      if (kind === 'bell' && enemy.wetMs > 0) {
        stunMs *= game.mods.synergy.tollMul;
        synergy(state, enemy, 'toll', events);
      }
      enemy.stunMs = Math.max(enemy.stunMs, stunMs);
    }
    if (stats.damage > 0) damageEnemy(state, game, enemy, stats.damage, kind, events);
  }

  function tickEnemyStatus(state, game, enemy, route, dt, events) {
    const slows = route.slows;
    route.slowPct = 0;
    enemy.slowMs = 0;
    let kept = 0;
    for (const slow of slows) {
      slow.ms -= dt;
      if (slow.ms <= 0) continue;
      slows[kept++] = slow;
      if (slow.pct > route.slowPct) {
        route.slowPct = slow.pct;
        enemy.slowMs = slow.ms;
      }
    }
    slows.length = kept;
    enemy.oiledMs = Math.max(0, enemy.oiledMs - dt);
    enemy.wetMs = Math.max(0, enemy.wetMs - dt);
    enemy.stunMs = Math.max(0, enemy.stunMs - dt);
    enemy.hitFlashMs = Math.max(0, enemy.hitFlashMs - dt);
    if (enemy.burnMs <= 0) return;
    route.burnTime += Math.min(enemy.burnMs, dt);
    enemy.burnMs = Math.max(0, enemy.burnMs - dt);
    if (route.burnTime >= timing.burnTickMs || enemy.burnMs === 0) {
      const tick = enemy.burnMs === 0 ? route.burnTime : timing.burnTickMs;
      route.burnTime -= tick;
      damageEnemy(state, game, enemy, game.mods.synergy.burnDps * tick / 1000, 'burn', events);
      effect(state, game, 'burn', null, enemy.x, enemy.y, enemy.radius);
    }
  }

  function tickHealer(state, game, enemy, route, dt) {
    const heal = route.type.heal;
    if (!heal) return;
    route.healMs -= dt;
    if (route.healMs > 0) return;
    route.healMs += heal.intervalMs;
    const radius = heal.radius * cell;
    let healed = false;
    for (const ally of state.enemies) {
      if (ally.hp <= 0 || ally.hp >= ally.maxHp ||
          squared(ally.x - enemy.x, ally.y - enemy.y) > radius * radius) continue;
      ally.hp = Math.min(ally.maxHp, ally.hp + ally.maxHp * heal.fraction);
      updateBossHealth(state, game, ally);
      healed = true;
    }
    if (healed) effect(state, game, 'heal', null, enemy.x, enemy.y, radius);
  }

  function collectKills(state, game, events) {
    const enemies = state.enemies;
    let kept = 0;
    // Iterate new split children too, so they survive compaction and are eligible next tick.
    for (const enemy of enemies) {
      if (enemy.hp > 0) {
        enemies[kept++] = enemy;
        continue;
      }
      const route = movement.get(enemy);
      const gold = Math.floor(route.gold * game.mods.goldMul * (enemy.elite ? DATA.elite.goldMul : 1) * game.difficulty.goldMul);
      state.gold += gold;
      state.stats.goldEarned += gold;
      state.stats.kills++;
      events.push({ type: 'kill', enemyId: enemy.id, kind: enemy.kind, x: enemy.x, y: enemy.y, gold });
      if (enemy.isBoss) {
        state.stats.bossesDefeated.push(enemy.kind);
        clearBoss(state, game);
        events.push({ type: 'bossDown', kind: enemy.kind, x: enemy.x, y: enemy.y });
      }
      const split = route.type.split;
      if (split) {
        for (let i = 0; i < split.count; i++) {
          spawnEnemy(state, game, split.kind, events, route.hpMul * split.hpMul, false, enemy);
        }
      }
    }
    enemies.length = kept;
  }

  function advanceEnemies(state, game, dt, events) {
    const enemies = state.enemies;
    let kept = 0;
    let bossMs = dt;
    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      const route = movement.get(enemy);
      const movementMs = Math.max(0, dt - enemy.stunMs);
      if (enemy.isBoss) bossMs = movementMs;
      tickEnemyStatus(state, game, enemy, route, dt, events);
      const held = enemy.isBoss && state.boss.pattern !== null;
      if (enemy.hp > 0 && moveEnemy(enemy, route, game, movementMs, held)) {
        route.leaked = true;
        if (enemy.isBoss) clearBoss(state, game);
        leak(state, enemy, route, events);
        if (state.phase === 'lost') {
          for (let j = i + 1; j < enemies.length; j++) enemies[kept++] = enemies[j];
          break;
        }
      } else {
        if (!enemy.flying) {
          const here = worldCell(enemy.x, enemy.y);
          if (game.oil[here]) enemy.oiledMs = Math.max(enemy.oiledMs, timing.oilContactMs);
          wetOnWater(game, enemy);
        }
        enemies[kept++] = enemy;
      }
    }
    enemies.length = kept;
    if (state.phase === 'lost') {
      events.push({ type: 'lost' });
      return 0;
    }
    collectKills(state, game, events);
    for (const enemy of enemies) tickHealer(state, game, enemy, movement.get(enemy), dt);
    return bossMs;
  }

  function leaveOil(state, game, x, y, radius, ttlMs) {
    const minC = Math.max(0, Math.floor((x - radius) / cell));
    const maxC = Math.min(cols - 1, Math.floor((x + radius) / cell));
    const minR = Math.max(0, Math.floor((y - radius) / cell));
    const maxR = Math.min(rows - 1, Math.floor((y + radius) / cell));
    const aimCell = worldCell(x, y);
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        const i = index(c, r);
        if (i !== aimCell && squared(centerX(i) - x, centerY(i) - y) > radius * radius) continue;
        const old = game.oil[i];
        if (old) old.ttlMs = Math.max(old.ttlMs, ttlMs);
        else {
          const hazard = { id: game.nextId++, type: 'oil', c, r, ttlMs };
          game.oil[i] = hazard;
          state.hazards.push(hazard);
        }
      }
    }
  }

  function areaStrike(state, game, kind, stats, x, y, radius, eventList) {
    const hitsAir = towerTypes.get(kind).hitsAir;
    for (const enemy of state.enemies) {
      if (enemy.hp > 0 && (hitsAir || !enemy.flying) && inCircle(x, y, radius, enemy)) {
        applyStrike(state, game, kind, stats, enemy, eventList);
      }
    }
  }

  function launch(state, game, kind, stats, x, y, target) {
    const { speed, radius } = visuals.projectile[kind];
    const dx = target.x - x;
    const dy = target.y - y;
    const distance = Math.sqrt(squared(dx, dy)) || 1;
    const projectile = { id: game.nextId++, tower: kind, x, y,
      vx: dx * speed / distance, vy: dy * speed / distance, radius };
    flights.set(projectile, { target, stats, speed, x: target.x, y: target.y });
    state.projectiles.push(projectile);
  }

  function advanceProjectiles(state, game, dt, events) {
    const list = state.projectiles;
    let kept = 0;
    for (const projectile of list) {
      const flight = flights.get(projectile);
      const { target, stats, speed } = flight;
      const kind = projectile.tower;
      if (target.hp > 0 && !movement.get(target).leaked) {
        flight.x = target.x;
        flight.y = target.y;
      } else if (kind === 'archer') continue;
      const dx = flight.x - projectile.x;
      const dy = flight.y - projectile.y;
      const distance = Math.sqrt(squared(dx, dy));
      const travel = speed * dt / 1000;
      if (distance <= travel + projectile.radius + target.radius) {
        if (kind === 'cannon') {
          const radius = stats.splash * cell;
          areaStrike(state, game, kind, stats, flight.x, flight.y, radius, events);
          effect(state, game, 'blast', kind, flight.x, flight.y, radius);
        } else {
          applyStrike(state, game, kind, stats, target, events);
          effect(state, game, 'arrow', kind, projectile.x, projectile.y, projectile.radius, target.x, target.y);
        }
      } else {
        projectile.vx = dx * speed / distance;
        projectile.vy = dy * speed / distance;
        projectile.x += projectile.vx * dt / 1000;
        projectile.y += projectile.vy * dt / 1000;
        list[kept++] = projectile;
      }
    }
    list.length = kept;
  }

  function fireTower(state, game, tower, stats, events) {
    if (tower.high) {
      stats = { ...stats, range: stats.range + DATA.terrain.highRange, damage: stats.damage * DATA.terrain.highDamageMul };
    }
    const kind = tower.kind;
    const hitsAir = towerTypes.get(kind).hitsAir;
    const x = (tower.c + 0.5) * cell;
    const y = (tower.r + 0.5) * cell;
    const range = stats.range * cell;
    const targets = [];
    const limit = Math.max(1, stats.targets);
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0 || (!hitsAir && enemy.flying) || !inCircle(x, y, range, enemy)) continue;
      const remaining = movement.get(enemy).remaining;
      let i = targets.length;
      while (i > 0 && remaining < movement.get(targets[i - 1]).remaining) i--;
      if (i === limit) continue;
      targets.splice(i, 0, enemy);
      if (targets.length > limit) targets.pop();
    }
    const first = targets[0];
    if (!first) return;

    tower.cooldownMs += stats.cooldownMs;
    tower.angle = Math.atan2(first.y - y, first.x - x);
    events.push({ type: 'shot', uid: tower.uid, kind });
    if (kind === 'archer' || kind === 'cannon') {
      for (const target of targets) launch(state, game, kind, stats, x, y, target);
    } else if (kind === 'talisman' || kind === 'bell') {
      areaStrike(state, game, kind, stats, x, y, range, events);
      effect(state, game, kind === 'bell' ? 'ring' : 'aura', kind, x, y, range);
    } else {
      const radius = stats.splash * cell;
      areaStrike(state, game, kind, stats, first.x, first.y, radius, events);
      if (kind === 'oil') leaveOil(state, game, first.x, first.y, radius, stats.puddleMs);
      effect(state, game, 'splash', kind, first.x, first.y, radius, x, y);
    }
  }

  function advanceTowers(state, game, dt, events) {
    for (const tower of state.towers) {
      if (tower.disabledMs > 0) {
        tower.disabledMs = Math.max(0, tower.disabledMs - dt);
        continue;
      }
      if (tower.kind === 'wall') continue;
      const stats = game.mods.towers[tower.kind][tower.level - 1];
      const wasReady = tower.cooldownMs <= 0;
      if (!wasReady) tower.cooldownMs -= dt;
      if (tower.cooldownMs <= 0 && state.enemies.length) fireTower(state, game, tower, stats, events);
      tower.cooldownMs = Math.max(0, tower.cooldownMs);
    }
  }

  function ageVisuals(state, game, dt) {
    let kept = 0;
    for (const fx of state.effects) {
      fx.ttlMs -= dt;
      if (fx.ttlMs > 0) state.effects[kept++] = fx;
    }
    state.effects.length = kept;
    kept = 0;
    for (const hazard of state.hazards) {
      hazard.ttlMs -= dt;
      if (hazard.ttlMs > 0) state.hazards[kept++] = hazard;
      else game.oil[index(hazard.c, hazard.r)] = null;
    }
    state.hazards.length = kept;
  }

  function clearWave(state, game, events) {
    const gold = economy.waveBase + economy.wavePerNumber * state.wave;
    const interest = Math.min(economy.interestCap, Math.floor(state.gold * game.bonuses.interestRate));
    state.gold += gold + interest;
    state.stats.goldEarned += gold + interest;
    state.stats.wavesCleared++;
    state.projectiles.length = 0;
    state.effects.length = 0;
    state.hazards.length = 0;
    game.oil.fill(null);
    for (const tower of state.towers) {
      tower.disabledMs = 0;
      tower.cooldownMs = 0;
    }
    game.wave = null;
    events.push({ type: 'waveClear', wave: state.wave, gold, interest });
    if (state.wave === state.totalWaves) {
      state.clock = clockAt(state.wave);
      state.phase = 'won';
      events.push({ type: 'won' });
    } else {
      state.phase = 'card';
      state.cardOptions = Cards.offer(state.deck, game.rng);
      events.push({ type: 'cards' });
    }
  }

  function step(state, dtMs) {
    const events = [];
    if (state.phase !== 'wave' || typeof dtMs !== 'number' || !(dtMs > 0)) return events;
    const dt = Math.min(dtMs, timing.maxStepMs);
    const game = internals.get(state);
    if (!game.wave.started) {
      game.wave.started = true;
      events.push({ type: 'waveStart', wave: state.wave });
    }
    state.stats.timeMs += dt;
    ageVisuals(state, game, dt);
    spawnDue(state, game, dt, events);
    const bossMs = advanceEnemies(state, game, dt, events);
    if (state.phase === 'lost') return events;
    advanceProjectiles(state, game, dt, events);
    advanceTowers(state, game, dt, events);
    collectKills(state, game, events);
    tickBoss(state, game, bossMs, events);
    if (game.wave.group === game.wave.groups.length && state.enemies.length === 0) clearWave(state, game, events);
    return events;
  }

  return { createGame, step, canPlace, previewPaths, previewPath, place, upgrade, sell, startWave, pickCard, rerollCards, wavePreview };
});
