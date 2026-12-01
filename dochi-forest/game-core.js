(function () {
  'use strict';

  const isNode = typeof module === 'object' && module.exports;
  const DATA = isNode ? require('./game-data.js') : window.DF?.DATA;
  const Skills = isNode ? require('./skills.js') : window.DF?.Skills;
  const { WORLD, CLOCK, PLAYER, PICKUPS, SPAWN, BOSSES, COMBAT, WEAPON_PHYSICS } = DATA ?? {};
  const bossKinds = BOSSES && Object.keys(BOSSES);
  const TAU = 2 * Math.PI;
  const gridColumns = WORLD && Math.ceil(WORLD.width / COMBAT.gridSize);
  const gridRows = WORLD && Math.ceil(WORLD.height / COMBAT.gridSize);
  const games = new WeakMap();

  function makeRng(seed) {
    let value = typeof seed === 'number' && Number.isFinite(seed) ? seed >>> 0 : 2166136261;
    if (seed === undefined) {
      const entropy = globalThis.crypto || (isNode ? require('node:crypto').webcrypto : null);
      if (entropy) value = entropy.getRandomValues(new Uint32Array(1))[0];
    } else if (typeof seed !== 'number') {
      for (const character of String(seed)) {
        value = Math.imul(value ^ character.codePointAt(0), 16777619);
      }
    }

    return function random() {
      value = (value + 0x6d2b79f5) >>> 0;
      let mixed = Math.imul(value ^ (value >>> 15), value | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }

  function nextXp(level) {
    const { base, linear, quadratic } = DATA.XP;
    return Math.round(base + linear * level + quadratic * level * level);
  }

  function createGame(config, seed) {
    if (!DATA) throw new Error('game-data.js must be loaded before starting a game');
    const rng = makeRng(seed);
    const world = { ...WORLD };
    const { kinds, count, margin } = DATA.DECOR;
    const decor = Array.from({ length: count }, () => ({
      kind: kinds[Math.floor(rng() * kinds.length)],
      x: margin + rng() * (world.width - 2 * margin),
      y: margin + rng() * (world.height - 2 * margin),
    }));
    const bonuses = { ...DATA.BONUSES, ...config?.bonuses };
    const skills = { ...PLAYER.startingSkills };
    const derived = Skills.derive(skills, bonuses);
    const maxHp = PLAYER.maxHp + derived.maxHpAdd;
    const state = {
      phase: 'playing', clock: { minutes: 0 }, world, decor,
      player: {
        x: world.width / 2, y: world.height / 2, hp: maxHp, maxHp,
        level: 1, xp: 0, xpNext: nextXp(1), facing: { x: 1, y: 0 },
        invulnMs: 0, slowMs: 0, revives: derived.revives,
        magnetRadius: PLAYER.magnetRadius * derived.magnetMul, skills,
      },
      enemies: [], boss: null, projectiles: [], effects: [], telegraphs: [],
      hazards: [], pickups: [], levelUpOptions: [],
      stats: { kills: 0, acorns: 0, timeMs: 0, evolutions: [], bossesDefeated: [] },
    };
    games.set(state, {
      rng, bonuses, skills, derived, nextId: 1, nextSpawnMs: SPAWN.initialDelayMs,
      eliteIndex: 0, bossIndex: 0, bandIndex: 0, bossAction: null,
      motion: new WeakMap(), bullets: new WeakMap(), weaponTimers: new Map(),
      orbitHits: new WeakMap(), visuals: new Map(),
      grid: Array.from({ length: gridColumns * gridRows }, () => []),
      occupiedCells: [], gridDirty: true, largestRadius: 0,
    });
    return state;
  }

  function refreshSkills(state, game) {
    const player = state.player;
    game.skills = player.skills;
    game.derived = Skills.derive(player.skills, game.bonuses);
    const maxHp = PLAYER.maxHp + game.derived.maxHpAdd;
    player.hp = Math.min(maxHp, player.hp + Math.max(0, maxHp - player.maxHp));
    player.maxHp = maxHp;
    player.magnetRadius = PLAYER.magnetRadius * game.derived.magnetMul;

    for (const id of game.weaponTimers.keys()) {
      if (!game.derived.weapons[id]) game.weaponTimers.delete(id);
    }
    for (const [id, visuals] of game.visuals) {
      if (game.derived.weapons[id]) continue;
      for (const effect of visuals) effect.ttlMs = 0;
      game.visuals.delete(id);
    }
    compact(state.effects, (effect) => effect.ttlMs > 0);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function distanceSquared(x, y, target) {
    return (x - target.x) ** 2 + (y - target.y) ** 2;
  }

  function overlaps(x, y, radius, target) {
    return distanceSquared(x, y, target) <= (radius + target.radius) ** 2;
  }

  function moveWithin(world, entity, dx, dy, radius) {
    entity.x = clamp(entity.x + dx, radius, world.width - radius);
    entity.y = clamp(entity.y + dy, radius, world.height - radius);
  }

  function compact(items, keep) {
    let kept = 0;
    for (const item of items) {
      if (keep(item)) items[kept++] = item;
    }
    items.length = kept;
  }

  function rebuildGrid(state, game) {
    for (const cell of game.occupiedCells) cell.length = 0;
    game.occupiedCells.length = 0;
    game.largestRadius = 0;
    function insert(target) {
      if (target.hp <= 0) return;
      const column = clamp(Math.floor(target.x / COMBAT.gridSize), 0, gridColumns - 1);
      const row = clamp(Math.floor(target.y / COMBAT.gridSize), 0, gridRows - 1);
      const cell = game.grid[row * gridColumns + column];
      if (!cell.length) game.occupiedCells.push(cell);
      cell.push(target);
      game.largestRadius = Math.max(game.largestRadius, target.radius);
    }
    for (const enemy of state.enemies) insert(enemy);
    if (state.boss) insert(state.boss);
    game.gridDirty = false;
  }

  function visitTargets(state, game, left, top, right, bottom, visit) {
    if (game.gridDirty) rebuildGrid(state, game);
    const padding = game.largestRadius;
    const minColumn = Math.max(0, Math.floor((left - padding) / COMBAT.gridSize));
    const maxColumn = Math.min(gridColumns - 1, Math.floor((right + padding) / COMBAT.gridSize));
    const minRow = Math.max(0, Math.floor((top - padding) / COMBAT.gridSize));
    const maxRow = Math.min(gridRows - 1, Math.floor((bottom + padding) / COMBAT.gridSize));
    for (let row = minRow; row <= maxRow; row++) {
      for (let column = minColumn; column <= maxColumn; column++) {
        for (const target of game.grid[row * gridColumns + column]) {
          if (target.hp > 0) visit(target);
        }
      }
    }
  }

  function targetsInCircle(state, game, x, y, radius) {
    const targets = [];
    visitTargets(state, game, x - radius, y - radius, x + radius, y + radius, (target) => {
      if (overlaps(x, y, radius, target)) targets.push(target);
    });
    return targets;
  }

  // First contact along a moving circle's segment, as a fraction of its travel.
  function contactTime(x, y, dx, dy, radius, target) {
    const offsetX = x - target.x;
    const offsetY = y - target.y;
    const gap = offsetX * offsetX + offsetY * offsetY - (radius + target.radius) ** 2;
    if (gap <= 0) return 0;
    const lengthSquared = dx * dx + dy * dy;
    const projection = offsetX * dx + offsetY * dy;
    const discriminant = projection * projection - lengthSquared * gap;
    if (projection >= 0 || discriminant < 0) return Infinity;
    const time = (-projection - Math.sqrt(discriminant)) / lengthSquared;
    return time <= 1 ? time : Infinity;
  }

  function targetsAlongSegment(state, game, x, y, dx, dy, radius) {
    const contacts = [];
    visitTargets(state, game,
      Math.min(x, x + dx) - radius, Math.min(y, y + dy) - radius,
      Math.max(x, x + dx) + radius, Math.max(y, y + dy) + radius, (target) => {
        const time = contactTime(x, y, dx, dy, radius, target);
        if (time !== Infinity) contacts.push({ target, time });
      });
    if (contacts.length > 1) contacts.sort((a, b) => a.time - b.time || a.target.id - b.target.id);
    return contacts;
  }

  function spawnPosition(state, game, radius) {
    const distance = SPAWN.distance + game.rng() * SPAWN.distanceJitter;
    const start = game.rng() * TAU;
    const { world, player } = state;
    let furthest;
    let bestDistance = -1;
    for (let index = 0; index < SPAWN.angleAttempts; index++) {
      const angle = start + TAU * index / SPAWN.angleAttempts;
      const x = player.x + Math.cos(angle) * distance;
      const y = player.y + Math.sin(angle) * distance;
      if (x >= radius && x <= world.width - radius && y >= radius && y <= world.height - radius) {
        return { x, y };
      }
      const candidate = {
        x: clamp(x, radius, world.width - radius), y: clamp(y, radius, world.height - radius),
      };
      const separation = distanceSquared(candidate.x, candidate.y, player);
      if (separation > bestDistance) {
        bestDistance = separation;
        furthest = candidate;
      }
    }
    return furthest;
  }

  function addEnemy(state, game, kind, x, y, elite = false) {
    if (state.enemies.length >= SPAWN.maxEnemies) return null;
    const data = DATA.ENEMIES[kind];
    const radius = data.radius * (elite ? SPAWN.elite.radiusMul : 1);
    const hp = Math.round(data.hp * (1 + state.clock.minutes * SPAWN.hpRamp))
      * (elite ? SPAWN.elite.hpMul : 1);
    const enemy = {
      id: game.nextId++, kind, x, y, hp, maxHp: hp, radius, elite, hitFlashMs: 0,
    };
    moveWithin(state.world, enemy, 0, 0, radius);
    state.enemies.push(enemy);
    game.gridDirty = true;
    return enemy;
  }

  function spawnWaveEnemy(state, game, weights) {
    if (state.enemies.length >= SPAWN.maxEnemies) return;
    let roll = game.rng() * weights.total;
    let kind;
    for (const [candidate, weight] of weights.entries) {
      kind = candidate;
      roll -= weight;
      if (roll < 0) break;
    }
    const point = spawnPosition(state, game, DATA.ENEMIES[kind].radius);
    if (kind !== 'foam') {
      addEnemy(state, game, kind, point.x, point.y);
      return;
    }

    const { foam } = SPAWN;
    const angle = Math.atan2(state.player.y - point.y, state.player.x - point.x);
    const count = foam.minCount + Math.floor(game.rng() * (foam.maxCount - foam.minCount + 1));
    for (let index = 0; index < count; index++) {
      const offset = (index - (count - 1) / 2) * foam.spacing;
      const enemy = addEnemy(state, game, kind,
        point.x - Math.sin(angle) * offset, point.y + Math.cos(angle) * offset);
      if (!enemy) break;
      const motion = enemyMotion(game, enemy);
      motion.rushX = Math.cos(angle);
      motion.rushY = Math.sin(angle);
      motion.rushMs = foam.rushMs;
      motion.scatterAngle = angle + (game.rng() - 0.5) * foam.scatter;
    }
  }

  const waveWeights = SPAWN?.bands.map(({ weights }) => ({
    entries: Object.entries(weights),
    total: Object.values(weights).reduce((sum, weight) => sum + weight, 0),
  }));

  function spawnScheduled(state, game, events) {
    const { minutes } = state.clock;
    if (minutes >= SPAWN.elite.minutes[game.eliteIndex]) {
      game.eliteIndex++;
      if (state.enemies.length >= SPAWN.maxEnemies) {
        let furthestIndex = -1;
        let distance = -1;
        for (let index = 0; index < state.enemies.length; index++) {
          const enemy = state.enemies[index];
          const separation = distanceSquared(enemy.x, enemy.y, state.player);
          if (!enemy.elite && separation > distance) {
            distance = separation;
            furthestIndex = index;
          }
        }
        if (furthestIndex >= 0) state.enemies.splice(furthestIndex, 1);
      }
      const point = spawnPosition(state, game, DATA.ENEMIES.bottle.radius * SPAWN.elite.radiusMul);
      const elite = addEnemy(state, game, 'bottle', point.x, point.y, true);
      if (elite) events.push({ type: 'elite', x: elite.x, y: elite.y });
    }

    const bossKind = bossKinds[game.bossIndex];
    if (!state.boss && bossKind && minutes >= BOSSES[bossKind].minute) {
      game.bossIndex++;
      const data = BOSSES[bossKind];
      state.boss = {
        id: game.nextId++, kind: bossKind, name: data.name,
        ...spawnPosition(state, game, data.radius), hp: data.hp, maxHp: data.hp,
        radius: data.radius, pattern: null, enraged: false, hitFlashMs: 0,
      };
      game.bossAction = { stage: 'rest', remainingMs: data.initialRestMs, index: 0 };
      events.push({ type: 'boss', kind: bossKind, name: data.name });
    }

    if (state.stats.timeMs < game.nextSpawnMs) return;
    const earlyMinutes = Math.min(minutes, SPAWN.lateRampMinute);
    const reduction = earlyMinutes * SPAWN.earlyIntervalRamp
      + (minutes - earlyMinutes) * SPAWN.intervalRamp;
    const interval = Math.max(SPAWN.minIntervalMs, SPAWN.intervalMs - reduction);
    game.nextSpawnMs += interval;
    while (minutes >= SPAWN.bands[game.bandIndex + 1]?.minute) game.bandIndex++;
    const count = 1 + Math.floor(minutes / SPAWN.extraEnemyEvery);
    for (let index = 0; index < count; index++) {
      spawnWaveEnemy(state, game, waveWeights[game.bandIndex]);
    }
  }

  function enemyMotion(game, enemy) {
    let motion = game.motion.get(enemy);
    if (!motion) {
      motion = { shotMs: 0, slowUntil: 0, slow: 0, rushMs: 0, scatterAngle: null };
      game.motion.set(enemy, motion);
    }
    return motion;
  }

  function addProjectile(state, game, owner, skill, x, y, angle, data) {
    const bullet = {
      id: game.nextId++, owner, skill, x, y,
      vx: Math.cos(angle) * data.speed, vy: Math.sin(angle) * data.speed, radius: data.radius,
    };
    game.bullets.set(bullet, {
      damage: data.damage, ttlMs: data.ttlMs, remainingHits: (data.pierce || 0) + 1,
      hitIds: data.pierce > 0 ? new Set() : null,
    });
    state.projectiles.push(bullet);
  }

  function updateEnemies(state, game, dt) {
    const { player, world } = state;
    const speedMultiplier = 1 + state.clock.minutes * SPAWN.speedRamp;
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      enemy.hitFlashMs = Math.max(0, enemy.hitFlashMs - dt);
      const data = DATA.ENEMIES[enemy.kind];
      const motion = enemyMotion(game, enemy);
      const dx = player.x - enemy.x;
      const dy = player.y - enemy.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const slowMultiplier = state.stats.timeMs < motion.slowUntil ? 1 - motion.slow : 1;
      let travel = data.speed * speedMultiplier * slowMultiplier * dt / 1000;
      if (enemy.elite) travel *= SPAWN.elite.speedMul;
      if (motion.rushMs <= 0 && motion.scatterAngle !== null) {
        motion.rushX = Math.cos(motion.scatterAngle);
        motion.rushY = Math.sin(motion.scatterAngle);
        motion.scatterAngle = null;
        motion.rushMs = SPAWN.foam.scatterMs;
      }
      if (motion.rushMs > 0) {
        travel = SPAWN.foam.rushSpeed * slowMultiplier * Math.min(motion.rushMs, dt) / 1000;
        moveWithin(world, enemy, motion.rushX * travel, motion.rushY * travel, enemy.radius);
        motion.rushMs -= dt;
        continue;
      }
      if (enemy.kind === 'oil') {
        const oil = SPAWN.oil;
        motion.shotMs = Math.max(0, motion.shotMs - dt);
        if (!motion.shotMs && distance <= oil.shootRange) {
          addProjectile(state, game, 'enemy', null, enemy.x, enemy.y, Math.atan2(dy, dx), oil.bullet);
          motion.shotMs = oil.intervalMs;
        }
        if (distance < oil.near) travel = -travel;
        else if (distance < oil.far) travel = 0;
      }
      if (distance > 0) {
        const approach = Math.max(0, distance - PLAYER.radius - enemy.radius + COMBAT.contactDepth);
        const ratio = Math.min(travel, approach) / distance;
        moveWithin(world, enemy, dx * ratio, dy * ratio, enemy.radius);
      }
    }
    game.gridDirty = true;
  }

  function knockAway(state, game, target, origin, distance) {
    // Keep committed attacks on the line or circle shown in the warning.
    if (target === state.boss && game.bossAction?.stage !== 'rest') return;
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const magnitude = Math.sqrt(dx * dx + dy * dy);
    const facing = state.player.facing;
    const x = magnitude ? dx / magnitude : -facing.x;
    const y = magnitude ? dy / magnitude : -facing.y;
    moveWithin(state.world, target, x * distance, y * distance, target.radius);
    game.gridDirty = true;
  }

  function hurtPlayer(state, game, events, damage) {
    const { player } = state;
    if (player.invulnMs > 0 || state.phase !== 'playing') return;
    const actualDamage = damage * game.derived.damageTakenMul;
    player.hp = Math.max(0, player.hp - actualDamage);
    player.invulnMs = PLAYER.invulnMs;
    events.push({ type: 'playerHurt', damage: actualDamage });
    if (player.hp > 0) return;
    if (player.revives <= 0) {
      state.phase = 'lost';
      events.push({ type: 'lost' });
      return;
    }
    player.revives--;
    player.hp = player.maxHp * PLAYER.reviveHp;
    player.invulnMs = PLAYER.reviveInvulnMs;
    const radius = PLAYER.reviveRadius;
    for (const target of targetsInCircle(state, game, player.x, player.y, radius)) {
      const distance = Math.sqrt(distanceSquared(player.x, player.y, target));
      if (distance <= radius) knockAway(state, game, target, player, radius - distance + target.radius);
    }
    events.push({ type: 'revive' });
  }

  function addEffect(state, game, type, skill, x, y, angle, radius, length, ttlMs) {
    const effect = { id: game.nextId++, type, skill, x, y, angle, radius, length, ttlMs };
    state.effects.push(effect);
    return effect;
  }

  function updateEnrage(boss, data) {
    if (data.enrageAt !== undefined && boss.hp <= boss.maxHp * data.enrageAt) boss.enraged = true;
  }

  function startWarning(state, game, boss, data, action) {
    const pattern = data.patterns[action.index];
    const attack = data[pattern];
    const { player, world } = state;
    const aimX = player.x - boss.x;
    const aimY = player.y - boss.y;
    const aimLength = Math.sqrt(aimX * aimX + aimY * aimY);
    const angle = Math.atan2(aimY, aimX);
    const dx = aimLength ? aimX / aimLength : 1;
    const dy = aimLength ? aimY / aimLength : 0;
    let length = 0;
    if (pattern === 'charge') {
      const wallX = dx < 0 ? boss.radius : world.width - boss.radius;
      const wallY = dy < 0 ? boss.radius : world.height - boss.radius;
      length = Math.max(0, Math.min(
        attack.speed * attack.durationMs / 1000,
        dx ? (wallX - boss.x) / dx : Infinity,
        dy ? (wallY - boss.y) / dy : Infinity,
      ));
    }
    const duration = Math.max(COMBAT.bossWarningMinMs, attack.telegraphMs);
    const warning = {
      id: game.nextId++, type: pattern === 'charge' ? 'line' : 'circle',
      x: pattern === 'net' ? player.x : boss.x, y: pattern === 'net' ? player.y : boss.y,
      angle, length, radius: attack.radius ?? boss.radius, ttlMs: duration, totalMs: duration,
    };
    state.telegraphs.push(warning);
    boss.pattern = pattern;
    Object.assign(action, { stage: 'warning', remainingMs: duration, warning, dx, dy });
  }

  function restBoss(boss, data, action) {
    boss.pattern = null;
    action.stage = 'rest';
    action.remainingMs = data.restMs;
    action.index = (action.index + 1) % data.patterns.length;
  }

  function fireBossVolley(state, game, boss, attack, angle) {
    const bullet = { ...attack, radius: attack.bulletRadius };
    for (let index = 0; index < attack.count; index++) {
      const direction = angle + TAU * index / attack.count;
      addProjectile(state, game, 'enemy', null,
        boss.x + Math.cos(direction) * boss.radius,
        boss.y + Math.sin(direction) * boss.radius, direction, bullet);
    }
  }

  function beginBossAttack(state, game, boss, data, action, events) {
    const pattern = boss.pattern;
    const attack = data[pattern];
    const { warning } = action;
    warning.ttlMs = 0;
    events.push({ type: 'bossPattern', kind: boss.kind, pattern });
    if (pattern === 'charge') {
      action.stage = 'charge';
      action.distance = warning.length;
      action.effect = addEffect(state, game, 'charge', null, boss.x, boss.y,
        warning.angle, boss.radius, warning.length, attack.durationMs);
      return;
    }
    if (pattern === 'ring' || pattern === 'spiral') {
      fireBossVolley(state, game, boss, attack, warning.angle);
      if (pattern === 'spiral') {
        action.stage = 'spiral';
        action.remainingMs = attack.volleyIntervalMs;
        action.volley = 1;
        return;
      }
    } else if (pattern === 'net') {
      state.hazards.push({
        id: game.nextId++, type: 'net', x: warning.x, y: warning.y,
        radius: attack.radius, ttlMs: attack.durationMs,
      });
    } else if (pattern === 'summon') {
      for (let index = 0; index < attack.count; index++) {
        const angle = warning.angle + TAU * index / attack.count;
        addEnemy(state, game, attack.kind,
          boss.x + Math.cos(angle) * attack.radius, boss.y + Math.sin(angle) * attack.radius);
      }
    }
    restBoss(boss, data, action);
  }

  function updateBoss(state, game, dt, events) {
    const boss = state.boss;
    if (!boss || boss.hp <= 0) return;
    const data = BOSSES[boss.kind];
    const action = game.bossAction;
    const { player, world } = state;
    boss.hitFlashMs = Math.max(0, boss.hitFlashMs - dt);
    updateEnrage(boss, data);
    if (action.stage === 'rest') {
      const dx = player.x - boss.x;
      const dy = player.y - boss.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const motion = enemyMotion(game, boss);
      const slow = state.stats.timeMs < motion.slowUntil ? motion.slow : 0;
      if (distance) {
        const approach = Math.max(0, distance - PLAYER.radius - boss.radius + COMBAT.contactDepth);
        const travel = Math.min(approach, data.speed * (1 - slow) * dt / 1000) / distance;
        moveWithin(world, boss, dx * travel, dy * travel, boss.radius);
      }
      action.remainingMs -= dt / (boss.enraged ? data.enragedIntervalMul : 1);
      if (action.remainingMs <= 0) startWarning(state, game, boss, data, action);
    } else if (action.stage === 'warning') {
      action.remainingMs -= dt;
      action.warning.ttlMs = Math.max(0, action.remainingMs);
      if (action.remainingMs <= 0) beginBossAttack(state, game, boss, data, action, events);
    } else if (action.stage === 'charge') {
      const attack = data.charge;
      const distance = Math.min(action.distance, attack.speed * dt / 1000);
      const dx = action.dx * distance;
      const dy = action.dy * distance;
      const hit = contactTime(boss.x, boss.y, dx, dy, boss.radius,
        { x: player.x, y: player.y, radius: PLAYER.radius });
      moveWithin(world, boss, dx, dy, boss.radius);
      action.effect.x = boss.x;
      action.effect.y = boss.y;
      action.distance -= distance;
      action.effect.length = action.distance;
      if (hit !== Infinity) hurtPlayer(state, game, events, attack.damage);
      if (action.distance <= 0) {
        action.effect.ttlMs = 0;
        restBoss(boss, data, action);
      }
    } else if (action.stage === 'spiral') {
      const attack = data.spiral;
      action.remainingMs -= dt;
      if (action.remainingMs <= 0) {
        fireBossVolley(state, game, boss, attack, action.warning.angle + action.volley * attack.turn);
        action.remainingMs += attack.volleyIntervalMs;
        if (++action.volley >= attack.volleys) restBoss(boss, data, action);
      }
    }
  }

  function hitTarget(state, target, damage, events) {
    if (target.hp <= 0) return;
    target.hp = Math.max(0, target.hp - damage);
    target.hitFlashMs = COMBAT.hitFlashMs;
    if (target === state.boss) updateEnrage(target, BOSSES[target.kind]);
    events.push({ type: 'hit', targetId: target.id, x: target.x, y: target.y, damage });
  }

  function fireQuills(state, game, id, weapon) {
    const { player } = state;
    let nearest;
    let distance = Infinity;
    function consider(target) {
      if (target.hp <= 0) return;
      const candidate = distanceSquared(player.x, player.y, target);
      if (candidate < distance) {
        nearest = target;
        distance = candidate;
      }
    }
    for (const enemy of state.enemies) consider(enemy);
    if (state.boss) consider(state.boss);
    if (!nearest && !weapon.directions) return false;

    const angle = nearest
      ? Math.atan2(nearest.y - player.y, nearest.x - player.x)
      : Math.atan2(player.facing.y, player.facing.x);

    const bullet = {
      speed: weapon.speed, radius: weapon.area, pierce: weapon.pierce,
      damage: weapon.damage, ttlMs: WEAPON_PHYSICS.quillTtlMs,
    };
    const directions = weapon.directions || 1;
    for (let direction = 0; direction < directions; direction++) {
      for (let index = 0; index < weapon.count; index++) {
        const offset = index % 2 ? Math.ceil(index / 2) : -index / 2;
        const aim = angle + TAU * direction / directions + offset * WEAPON_PHYSICS.quillSpread;
        addProjectile(state, game, 'player', id, player.x, player.y, aim, bullet);
      }
    }
    return true;
  }

  function persistentEffects(state, game, id, type, count) {
    let effects = game.visuals.get(id);
    if (!effects) {
      effects = [];
      game.visuals.set(id, effects);
    }
    while (effects.length < count) {
      effects.push(addEffect(state, game, type, id, 0, 0, 0, 0, 0, CLOCK.tickMs * 2));
    }
    while (effects.length > count) effects.pop().ttlMs = 0;
    return effects;
  }

  function orbitLeaves(state, game, id, weapon, dt, events) {
    const { player } = state;
    const leaves = persistentEffects(state, game, id, 'orbit', weapon.count);
    const rotation = ((game.weaponTimers.get(id) || 0) + weapon.speed * Math.PI / 180 * dt / 1000) % TAU;
    game.weaponTimers.set(id, rotation);
    let hit = false;
    for (let index = 0; index < leaves.length; index++) {
      const effect = leaves[index];
      effect.angle = rotation + TAU * index / leaves.length;
      effect.x = player.x + Math.cos(effect.angle) * weapon.area;
      effect.y = player.y + Math.sin(effect.angle) * weapon.area;
      effect.radius = WEAPON_PHYSICS.leafHitRadius;
      effect.ttlMs = CLOCK.tickMs * 2;
      for (const target of targetsInCircle(state, game, effect.x, effect.y, effect.radius)) {
        if (state.stats.timeMs < (game.orbitHits.get(target) || 0)) continue;
        game.orbitHits.set(target, state.stats.timeMs + weapon.cooldownMs);
        hitTarget(state, target, weapon.damage, events);
        if (weapon.knockback && target.hp > 0) {
          knockAway(state, game, target, player, weapon.knockback);
        }
        hit = true;
      }
    }
    if (hit) events.push({ type: 'skill', id });
  }

  function explode(state, game, id, x, y, radius, damage, events) {
    addEffect(state, game, 'explosion', id, x, y, 0, radius, 0, WEAPON_PHYSICS.bombFlashMs);
    for (const target of targetsInCircle(state, game, x, y, radius)) {
      hitTarget(state, target, damage, events);
    }
  }

  function dropBombs(state, game, id, weapon, events) {
    const { player } = state;
    const targets = targetsInCircle(state, game, player.x, player.y, weapon.range)
      .filter((target) => distanceSquared(player.x, player.y, target) <= weapon.range ** 2);
    if (!targets.length) return false;
    for (let index = 0; index < weapon.count; index++) {
      const target = targets[Math.floor(game.rng() * targets.length)];
      explode(state, game, id, target.x, target.y, weapon.area, weapon.damage, events);
      if (!weapon.fragments) continue;
      const angle = game.rng() * TAU;
      for (let fragment = 0; fragment < weapon.fragments; fragment++) {
        const direction = angle + TAU * fragment / weapon.fragments;
        explode(state, game, id,
          target.x + Math.cos(direction) * weapon.area, target.y + Math.sin(direction) * weapon.area,
          weapon.area * WEAPON_PHYSICS.fragmentAreaMul, weapon.damage * WEAPON_PHYSICS.fragmentDamageMul,
          events);
      }
    }
    return true;
  }

  function tickAura(state, game, weapon, events) {
    const { player } = state;
    for (const target of targetsInCircle(state, game, player.x, player.y, weapon.area)) {
      hitTarget(state, target, weapon.damage, events);
      const motion = enemyMotion(game, target);
      motion.slow = weapon.slow;
      motion.slowUntil = state.stats.timeMs + weapon.cooldownMs + CLOCK.tickMs;
    }
  }

  function fireBeams(state, game, id, weapon, events) {
    const { player } = state;
    const directions = weapon.directions || 1;
    const facing = Math.atan2(player.facing.y, player.facing.x);
    for (let index = 0; index < directions; index++) {
      const angle = facing + TAU * index / directions;
      const radius = weapon.area / 2;
      addEffect(state, game, 'beam', id, player.x, player.y, angle, radius, weapon.range, weapon.durationMs);
      const contacts = targetsAlongSegment(state, game, player.x, player.y,
        Math.cos(angle) * weapon.range, Math.sin(angle) * weapon.range, radius);
      const count = weapon.pierce ? Math.min(contacts.length, weapon.pierce + 1) : contacts.length;
      for (let hit = 0; hit < count; hit++) hitTarget(state, contacts[hit].target, weapon.damage, events);
    }
  }

  function updateWeapons(state, game, dt, events) {
    for (const [id, weapon] of Object.entries(game.derived.weapons)) {
      if (id === 'leaf' || id === 'leaf_cyclone') {
        orbitLeaves(state, game, id, weapon, dt, events);
        continue;
      }
      const aura = id === 'spore' || id === 'fairy_ring';
      if (aura) {
        const [effect] = persistentEffects(state, game, id, 'aura', 1);
        effect.x = state.player.x;
        effect.y = state.player.y;
        effect.radius = weapon.area;
        effect.ttlMs = CLOCK.tickMs * 2;
      }

      const readyAt = game.weaponTimers.get(id) || 0;
      if (state.stats.timeMs < readyAt) continue;
      let fired = true;
      if (id === 'quill' || id === 'quill_storm') {
        fired = fireQuills(state, game, id, weapon);
      } else if (id === 'acorn_bomb' || id === 'oak_meteor') {
        fired = dropBombs(state, game, id, weapon, events);
      } else if (aura) {
        tickAura(state, game, weapon, events);
      } else if (id === 'firefly' || id === 'starlight') {
        fireBeams(state, game, id, weapon, events);
      }
      if (fired) {
        game.weaponTimers.set(id, state.stats.timeMs + weapon.cooldownMs);
        events.push({ type: 'skill', id });
      }
    }
  }

  function updateProjectiles(state, game, dt, events) {
    const { world, player } = state;
    const playerCircle = { x: player.x, y: player.y, radius: PLAYER.radius };
    compact(state.projectiles, (bullet) => {
      if (state.phase !== 'playing') return true;
      let data = game.bullets.get(bullet);
      if (!data) {
        const weapon = game.derived.weapons[bullet.skill];
        const pierce = weapon?.pierce || 0;
        data = {
          damage: bullet.owner === 'enemy' ? SPAWN.oil.bullet.damage : weapon?.damage || 0,
          ttlMs: WEAPON_PHYSICS.quillTtlMs, remainingHits: pierce + 1,
          hitIds: pierce ? new Set() : null,
        };
        game.bullets.set(bullet, data);
      }
      const duration = Math.min(data.ttlMs, dt);
      const dx = bullet.vx * duration / 1000;
      const dy = bullet.vy * duration / 1000;
      if (bullet.owner === 'enemy') {
        if (contactTime(bullet.x, bullet.y, dx, dy, bullet.radius, playerCircle) !== Infinity) {
          hurtPlayer(state, game, events, data.damage);
          return false;
        }
      } else {
        const hits = targetsAlongSegment(state, game, bullet.x, bullet.y, dx, dy, bullet.radius);
        for (const { target } of hits) {
          if (data.hitIds?.has(target.id)) continue;
          hitTarget(state, target, data.damage, events);
          if (--data.remainingHits <= 0) return false;
          data.hitIds.add(target.id);
        }
      }
      bullet.x += dx;
      bullet.y += dy;
      data.ttlMs -= duration;
      return data.ttlMs > 0
        && bullet.x >= 0 && bullet.x <= world.width && bullet.y >= 0 && bullet.y <= world.height;
    });
  }

  function dropPickup(state, game, kind, x, y, value) {
    state.pickups.push({ id: game.nextId++, kind, x, y, value });
  }

  function recordKill(state, target, events) {
    state.stats.kills++;
    events.push({ type: 'kill', enemyId: target.id, kind: target.kind, x: target.x, y: target.y });
  }

  function collectDefeated(state, game, events) {
    const bottles = [];
    compact(state.enemies, (enemy) => {
      if (enemy.hp > 0) return true;
      recordKill(state, enemy, events);
      dropPickup(state, game, 'dew', enemy.x, enemy.y, DATA.ENEMIES[enemy.kind].xp);
      if (game.rng() < PICKUPS.acornChance) dropPickup(state, game, 'acorn', enemy.x, enemy.y, 1);
      if (enemy.elite) dropPickup(state, game, 'chest', enemy.x, enemy.y, PICKUPS.chestAcorns);
      if (enemy.kind === 'bottle') bottles.push(enemy);
      return false;
    });
    for (const enemy of bottles) {
      const angle = game.rng() * TAU;
      for (let index = 0; index < SPAWN.splitCount; index++) {
        const direction = angle + TAU * index / SPAWN.splitCount;
        addEnemy(state, game, 'cap', enemy.x + Math.cos(direction) * SPAWN.splitOffset,
          enemy.y + Math.sin(direction) * SPAWN.splitOffset);
      }
    }

    const boss = state.boss;
    if (!boss || boss.hp > 0) return;
    recordKill(state, boss, events);
    state.stats.bossesDefeated.push(boss.kind);
    events.push({ type: 'bossDown', kind: boss.kind, x: boss.x, y: boss.y });
    dropPickup(state, game, 'chest', boss.x, boss.y, PICKUPS.chestAcorns);
    dropPickup(state, game, 'acorn', boss.x, boss.y, PICKUPS.bossAcorns);
    state.telegraphs.length = 0;
    if (game.bossAction.effect) game.bossAction.effect.ttlMs = 0;
    state.boss = null;
    game.bossAction = null;
    game.gridDirty = true;
  }

  function heal(player, amount) {
    player.hp = Math.min(player.maxHp, player.hp + amount);
  }

  function openChest(state, game, events) {
    const { player } = state;
    const [from] = Skills.evolvable(player.skills);
    if (from) {
      const evolved = Skills.evolve(player.skills, from);
      const { to } = Skills.EVOLUTIONS.find((entry) => entry.from === from);
      if (evolved) {
        player.skills = evolved;
        refreshSkills(state, game);
        state.stats.evolutions.push(to);
        events.push({ type: 'evolve', from, to }, { type: 'chest', result: 'evolve' });
        return;
      }
    }
    state.stats.acorns += PICKUPS.chestAcorns;
    heal(player, Skills.HEAL.amount);
    events.push({ type: 'chest', result: 'reward' });
  }

  function collectPickups(state, game, dt, events) {
    const { player } = state;
    compact(state.pickups, (pickup) => {
      const squared = distanceSquared(pickup.x, pickup.y, player);
      if (squared > player.magnetRadius ** 2) return true;
      const distance = Math.sqrt(squared);
      const travel = PICKUPS.speed * dt / 1000;
      if (distance > PICKUPS.collectRadius + travel) {
        pickup.x += (player.x - pickup.x) * travel / distance;
        pickup.y += (player.y - pickup.y) * travel / distance;
        return true;
      }

      events.push({ type: 'pickup', kind: pickup.kind, value: pickup.value });
      if (pickup.kind === 'dew') player.xp += pickup.value * game.derived.xpMul;
      if (pickup.kind === 'acorn') state.stats.acorns += pickup.value;
      if (pickup.kind === 'chest') openChest(state, game, events);
      return false;
    });
  }

  function enterLevelUp(state, game) {
    const { player } = state;
    if (player.xp < player.xpNext) return false;
    player.xp -= player.xpNext;
    player.level++;
    player.xpNext = nextXp(player.level);
    state.levelUpOptions = Skills.offer(player.skills, game.rng);
    state.phase = 'levelup';
    return true;
  }

  function chooseUpgrade(state, optionId) {
    if (state.phase !== 'levelup' || !state.levelUpOptions.some((option) => option.id === optionId)) {
      return false;
    }
    const game = games.get(state);
    if (optionId === Skills.HEAL.id) {
      heal(state.player, Skills.HEAL.amount);
    } else {
      state.player.skills = Skills.apply(state.player.skills, optionId);
      refreshSkills(state, game);
    }
    state.phase = 'playing';
    state.levelUpOptions = [];
    enterLevelUp(state, game);
    return true;
  }

  function movePlayer(state, game, x, y, dt) {
    const { player } = state;
    player.invulnMs = Math.max(0, player.invulnMs - dt);
    player.slowMs = 0;
    let slowMultiplier = 1;
    for (const hazard of state.hazards) {
      if (hazard.ttlMs > 0 && overlaps(player.x, player.y, PLAYER.radius, hazard)) {
        slowMultiplier = BOSSES.boss_net.net.slowMul;
        player.slowMs = Math.max(player.slowMs, hazard.ttlMs);
      }
    }
    const distanceSquared = x * x + y * y;
    if (distanceSquared) {
      const length = Math.sqrt(distanceSquared);
      player.facing.x = x / length;
      player.facing.y = y / length;
      const travel = PLAYER.speed * game.derived.speedMul * slowMultiplier * dt / 1000;
      const ratio = travel / Math.max(1, length);
      moveWithin(state.world, player, x * ratio, y * ratio, PLAYER.radius);
    }
    heal(player, game.derived.regenPerSec * dt / 1000);
  }

  function resolveContact(state, game, events) {
    const { boss, player } = state;
    if (player.invulnMs > 0 || state.phase !== 'playing') return;
    if (boss && overlaps(player.x, player.y, PLAYER.radius, boss)) {
      hurtPlayer(state, game, events, BOSSES[boss.kind].damage);
      return;
    }
    for (const enemy of state.enemies) {
      if (overlaps(player.x, player.y, PLAYER.radius, enemy)) {
        hurtPlayer(state, game, events, DATA.ENEMIES[enemy.kind].damage);
        return;
      }
    }
  }

  function advance(state, game, x, y, dt, events) {
    state.stats.timeMs += dt;
    state.clock.minutes = Math.min(CLOCK.dawn, state.stats.timeMs / CLOCK.msPerMinute);
    if (state.clock.minutes >= CLOCK.dawn) {
      for (const enemy of state.enemies) recordKill(state, enemy, events);
      if (state.boss) recordKill(state, state.boss, events);
      state.enemies.length = 0;
      state.boss = null;
      for (const list of [state.projectiles, state.effects, state.telegraphs, state.hazards]) list.length = 0;
      state.phase = 'won';
      events.push({ type: 'won' });
      return;
    }

    movePlayer(state, game, x, y, dt);
    compact(state.hazards, (hazard) => (hazard.ttlMs -= dt) > 0);
    compact(state.effects, (effect) => (effect.ttlMs -= dt) > 0);
    spawnScheduled(state, game, events);
    updateEnemies(state, game, dt);
    updateBoss(state, game, dt, events);
    if (state.phase !== 'playing') return;
    compact(state.telegraphs, (warning) => warning.ttlMs > 0);
    updateWeapons(state, game, dt, events);
    updateProjectiles(state, game, dt, events);
    if (state.phase !== 'playing') return;
    collectDefeated(state, game, events);
    resolveContact(state, game, events);
    if (state.phase !== 'playing') return;
    collectPickups(state, game, dt, events);
    if (enterLevelUp(state, game)) events.push({ type: 'levelup', level: state.player.level });
  }

  function step(state, input, dtMs) {
    const events = [];
    if (state.phase !== 'playing' || !Number.isFinite(dtMs) || dtMs <= 0) return events;
    const game = games.get(state);
    if (game.skills !== state.player.skills) refreshSkills(state, game);
    const x = Number.isFinite(input?.moveX) ? clamp(input.moveX, -1, 1) : 0;
    const y = Number.isFinite(input?.moveY) ? clamp(input.moveY, -1, 1) : 0;
    let remaining = Math.min(CLOCK.maxStepMs, dtMs);
    while (remaining > 0 && state.phase === 'playing') {
      const untilDawn = CLOCK.dawn * CLOCK.msPerMinute - state.stats.timeMs;
      const dt = Math.max(0, Math.min(remaining, CLOCK.tickMs, untilDawn));
      advance(state, game, x, y, dt, events);
      remaining -= dt;
    }
    return events;
  }

  const core = { createGame, step, chooseUpgrade };
  if (isNode) module.exports = core;
  if (typeof window === 'object') Object.assign(window.DF ||= {}, core);
})();
