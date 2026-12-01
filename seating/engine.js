(function (root) {
  'use strict';

  function parsePeopleText(text) {
    const people = [];
    const names = new Set();
    const nextSuffix = new Map();

    for (const line of String(text ?? '').split(/\r\n?|\n/)) {
      const [rawName, ...rawTags] = line.split(/[,\t]/);
      const name = rawName.trim();
      if (!name) continue;

      let displayName = name;
      if (names.has(name)) {
        let suffix = nextSuffix.get(name) || 2;
        do {
          displayName = `${name}(${suffix++})`;
        } while (names.has(displayName));
        nextSuffix.set(name, suffix);
      }

      names.add(displayName);
      people.push({
        id: `p${people.length + 1}`,
        name: displayName,
        tags: [...new Set(rawTags.join(' ').split(/\s+/).filter(Boolean))],
      });
    }

    return people;
  }

  function inputLists(input) {
    return {
      people: input?.people ?? [],
      containers: input?.containers ?? [],
      constraints: input?.constraints ?? [],
    };
  }

  function containerName(container) {
    return container.name?.trim() || container.id;
  }

  function validateInput(input) {
    const { people, containers, constraints } = inputLists(input);
    const errors = [];
    const peopleById = new Map(people.map((person) => [person.id, person]));
    const containersById = new Map(containers.map((container) => [container.id, container]));
    let capacity = 0;
    let largest = 0;

    if (!containers.length) errors.push('배치할 칸을 하나 이상 추가해 주세요.');
    if (peopleById.size !== people.length) errors.push('사람 ID가 중복되었습니다.');
    if (containersById.size !== containers.length) errors.push('칸 ID가 중복되었습니다.');

    for (const container of containers) {
      if (!Number.isSafeInteger(container.capacity) || container.capacity <= 0) {
        errors.push(`${containerName(container)}의 정원은 양의 정수여야 합니다.`);
        continue;
      }
      capacity += container.capacity;
      largest = Math.max(largest, container.capacity);
    }
    if (people.length > capacity) {
      errors.push(`전체 정원(${capacity}명)이 배치할 인원(${people.length}명)보다 적습니다.`);
    }

    const pinnedSeats = new Map();
    constraints.forEach((constraint, index) => {
      const label = `${index + 1}번 조건`;
      const checkPerson = (id) => {
        if (!peopleById.has(id)) errors.push(`${label}에서 명단에 없는 사람(${id})을 지정했습니다.`);
      };

      switch (constraint.type) {
        case 'apart':
        case 'nextTo':
          new Set([constraint.a, constraint.b]).forEach(checkPerson);
          if (constraint.a === constraint.b) errors.push(`${label}에는 서로 다른 두 사람을 지정해 주세요.`);
          break;
        case 'together': {
          const members = new Set(constraint.ids);
          members.forEach(checkPerson);
          if (members.size > largest) {
            errors.push(`${label}에서 함께 앉을 인원(${members.size}명)이 가장 큰 칸의 정원(${largest}명)을 초과합니다.`);
          }
          break;
        }
        case 'pin': {
          checkPerson(constraint.person);
          const container = containersById.get(constraint.container);
          if (!container) {
            errors.push(`${label}에서 목록에 없는 칸(${constraint.container})을 지정했습니다.`);
            break;
          }
          if (constraint.seat == null) break;
          if (!Number.isInteger(constraint.seat) || constraint.seat < 0 || constraint.seat >= container.capacity) {
            errors.push(`${label}에서 ${containerName(container)}에 없는 자리 번호(${constraint.seat})를 지정했습니다.`);
            break;
          }
          if (!pinnedSeats.has(container.id)) pinnedSeats.set(container.id, new Map());
          const seats = pinnedSeats.get(container.id);
          if (seats.has(constraint.seat) && seats.get(constraint.seat) !== constraint.person) {
            errors.push(`${containerName(container)} ${constraint.seat}번 자리에 두 사람 이상이 고정되어 있습니다.`);
          }
          seats.set(constraint.seat, constraint.person);
          break;
        }
        case 'atLeastOne':
        case 'balance':
          break;
        default:
          errors.push(`${label}에 알 수 없는 조건 유형(${constraint.type})이 있습니다.`);
      }
    });

    return errors;
  }

  function adjacentSeats(container, seatIndex) {
    const { capacity, layout } = container;
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= capacity || capacity < 2) return [];

    if (layout === 'round') {
      const previous = (seatIndex + capacity - 1) % capacity;
      const next = (seatIndex + 1) % capacity;
      if (previous === next) return [previous];
      return [Math.min(previous, next), Math.max(previous, next)];
    }
    if (layout === 'rect') {
      const half = Math.ceil(capacity / 2);
      const start = seatIndex < half ? 0 : half;
      const end = seatIndex < half ? half : capacity;
      const neighbors = [];
      if (seatIndex > start) neighbors.push(seatIndex - 1);
      if (seatIndex + 1 < end) neighbors.push(seatIndex + 1);
      return neighbors;
    }
    return [];
  }

  function seededRandom(seed) {
    let state = (Number.isFinite(seed) ? seed : Math.random() * 2 ** 32) >>> 0;
    return (limit) => {
      state = (state + 0x6d2b79f5) | 0;
      let value = Math.imul(state ^ (state >>> 15), state | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return (((value ^ (value >>> 14)) >>> 0) / 2 ** 32) * limit;
    };
  }

  function shuffle(values, random) {
    for (let index = values.length - 1; index > 0; index--) {
      const other = Math.floor(random(index + 1));
      [values[index], values[other]] = [values[other], values[index]];
    }
    return values;
  }

  function connectedGroups(peopleCount, memberLists) {
    const parents = Array.from({ length: peopleCount }, (_, index) => index);
    function find(person) {
      while (parents[person] !== person) {
        parents[person] = parents[parents[person]];
        person = parents[person];
      }
      return person;
    }

    for (const members of memberLists) {
      for (let index = 1; index < members.length; index++) {
        parents[find(members[index])] = find(members[0]);
      }
    }
    const groups = new Map();
    parents.forEach((_, person) => {
      const leader = find(person);
      if (!groups.has(leader)) groups.set(leader, []);
      groups.get(leader).push(person);
    });
    return Array.from(groups.values());
  }

  function apartPlacementLimits(peopleCount, containers, pins, links) {
    const pinTargets = Array.from({ length: peopleCount }, () => new Set());
    for (const { person, table } of pins) pinTargets[person].add(table);

    const pinnedTable = new Int32Array(peopleCount).fill(-1);
    const reservations = [];
    const reserved = new Int32Array(containers.length);
    pinTargets.forEach((targets, person) => {
      if (targets.size !== 1) return;
      const [table] = targets;
      pinnedTable[person] = table;
      reservations.push({ person, table });
      reserved[table]++;
    });

    const groups = [];
    for (const members of connectedGroups(peopleCount, links)) {
      const targets = new Set(members.flatMap((person) => [...pinTargets[person]]));
      const eligible = [];
      const afterReservations = [];
      containers.forEach(({ capacity }, table) => {
        if (capacity < members.length || (targets.size && (targets.size > 1 || !targets.has(table)))) return;
        eligible.push(table);
        if (targets.size || capacity - reserved[table] >= members.length) afterReservations.push(table);
      });
      const group = {
        members,
        eligible,
        fixedTable: eligible.length === 1 ? eligible[0] : -1,
        remainingTable: afterReservations.length === 1 ? afterReservations[0] : -1,
      };
      for (const person of members) groups[person] = group;
    }
    return { groups, pinnedTable, reservations };
  }

  function startingSeats(containers, starts, seatCount, peopleCount, groupings, pins, random) {
    const seats = new Int32Array(seatCount).fill(-1);
    const positions = new Int32Array(peopleCount).fill(-1);
    const free = containers.map(({ capacity }, index) =>
      shuffle(Array.from({ length: capacity }, (_, offset) => starts[index] + offset), random));
    const tableOrder = shuffle(containers.map((_, index) => index), random);

    function place(person, seat) {
      seats[seat] = person;
      positions[person] = seat;
    }

    const shuffledPins = shuffle(pins.slice(), random);
    for (const { person, table, seat } of shuffledPins) {
      if (seat < 0 || positions[person] >= 0 || seats[seat] >= 0) continue;
      place(person, seat);
      free[table].splice(free[table].indexOf(seat), 1);
    }
    for (const { person, table } of shuffledPins) {
      if (positions[person] < 0 && free[table].length) place(person, free[table].pop());
    }
    const groups = shuffle(groupings.slice(), random).sort((a, b) => b.length - a.length);
    for (const group of groups) {
      const unplaced = group.filter((person) => positions[person] < 0);
      if (!unplaced.length) continue;
      let target = -1;
      let mostMembers = -1;
      for (const table of tableOrder) {
        if (free[table].length < unplaced.length) continue;
        let members = 0;
        for (const person of group) {
          if (positions[person] >= starts[table] && positions[person] < starts[table + 1]) members++;
        }
        if (members > mostMembers) {
          target = table;
          mostMembers = members;
        }
      }
      if (target >= 0) {
        for (const person of unplaced) place(person, free[target].pop());
      }
    }

    const unplaced = shuffle(Array.from(positions.keys()).filter((person) => positions[person] < 0), random);
    const available = shuffle(free.flat(), random);
    unplaced.forEach((person, index) => place(person, available[index]));
    return { seats, positions };
  }

  function arrange(input, options) {
    const errors = validateInput(input);
    if (errors.length) {
      return {
        ok: false,
        assignment: [],
        violations: errors.map((message) => ({ constraint: null, message })),
        score: Infinity,
      };
    }

    const { people, containers, constraints } = inputLists(input);
    const { seed, maxTries } = options ?? {};
    const personIndex = new Map(people.map(({ id }, index) => [id, index]));
    const tableIndex = new Map(containers.map(({ id }, index) => [id, index]));
    const tableCount = containers.length;
    const starts = [0];
    for (const { capacity } of containers) starts.push(starts.at(-1) + capacity);
    const seatCount = starts.at(-1);
    const seatTable = new Int32Array(seatCount);
    const neighborA = new Int32Array(seatCount).fill(-1);
    const neighborB = new Int32Array(seatCount).fill(-1);
    containers.forEach((container, table) => {
      const start = starts[table];
      seatTable.fill(table, start, starts[table + 1]);
      for (let offset = 0; offset < container.capacity; offset++) {
        const [first, second] = adjacentSeats(container, offset);
        if (first !== undefined) neighborA[start + offset] = start + first;
        if (second !== undefined) neighborB[start + offset] = start + second;
      }
    });

    const tags = new Map();
    for (const { type, tag } of constraints) {
      if ((type === 'atLeastOne' || type === 'balance') && !tags.has(tag)) {
        tags.set(tag, { people: [], counts: new Int32Array(tableCount) });
      }
    }
    const personTags = people.map(({ tags: labels }, person) => {
      const tracked = [];
      for (const label of new Set(labels)) {
        const tag = tags.get(label);
        if (!tag) continue;
        tag.people.push(person);
        tracked.push(tag.counts);
      }
      return tracked;
    });
    const rules = constraints.map((constraint) => {
      const { type } = constraint;
      const rule = { type, constraint };
      switch (type) {
        case 'apart':
        case 'nextTo':
          return { ...rule, a: personIndex.get(constraint.a), b: personIndex.get(constraint.b) };
        case 'together': {
          const members = new Set(constraint.ids.map((id) => personIndex.get(id)));
          return { ...rule, members: Array.from(members), membersSet: members };
        }
        case 'pin': {
          const table = tableIndex.get(constraint.container);
          const seat = constraint.seat == null ? -1 : starts[table] + constraint.seat;
          return { ...rule, person: personIndex.get(constraint.person), table, seat };
        }
        default: {
          const tag = tags.get(constraint.tag);
          const ideal = tag.people.length / tableCount;
          return { ...rule, tag, minimum: Math.floor(ideal), maximum: Math.ceil(ideal) };
        }
      }
    });

    const random = seededRandom(seed);
    const limit = Number.isFinite(maxTries) ? Math.max(0, Math.floor(maxTries)) : 12000;
    const restarts = Math.min(6, Math.max(1, Math.floor(limit / 500)));
    const together = rules.filter(({ type }) => type === 'together').map(({ members }) => members);
    const groups = connectedGroups(people.length, together).filter((group) => group.length > 1);
    const pins = rules.filter(({ type }) => type === 'pin');
    const apartLimits = tableCount > 1 && rules.some(({ type }) => type === 'apart')
      ? apartPlacementLimits(people.length, containers, pins, together.concat(
        rules.filter(({ type }) => type === 'nextTo').map(({ a, b }) => [a, b]),
      ))
      : null;
    const groupCounts = new Int32Array(tableCount);
    const minimumCost = rules.reduce((cost, rule) => rule.type === 'atLeastOne'
      ? cost + Math.max(0, tableCount - rule.tag.people.length) * 3
      : cost, 0);
    const tableOf = (positions, person) => seatTable[positions[person]];
    const neighbors = (a, b) => neighborA[a] === b || neighborB[a] === b;

    function mustShareTable(rule, positions, table) {
      if (tableCount === 1) return true;
      const { groups: cohorts, pinnedTable, reservations } = apartLimits;
      if (pinnedTable[rule.a] === table && pinnedTable[rule.b] === table) return true;
      const first = cohorts[rule.a];
      const second = cohorts[rule.b];
      const isHere = (person) => tableOf(positions, person) === table;
      if (!first.eligible.includes(table) || !first.members.every(isHere)) return false;
      if (first === second) return true;
      if (!second.eligible.includes(table) || !second.members.every(isHere)) return false;
      if (first.fixedTable === table && second.fixedTable === table) return true;
      // Seat reservations only prove a forced table while the relevant pins are honored.
      return first.remainingTable === table && second.remainingTable === table
        && reservations.every(({ person, table: reservedTable }) => tableOf(positions, person) === reservedTable);
    }

    function penalty(rule, positions) {
      switch (rule.type) {
        case 'apart': {
          const a = positions[rule.a];
          const b = positions[rule.b];
          const table = seatTable[a];
          if (table !== seatTable[b]) return 0;
          if (containers[table].layout === 'none' || neighbors(a, b)) return 4;
          return mustShareTable(rule, positions, table) ? 0 : 2;
        }
        case 'nextTo': {
          const a = positions[rule.a];
          const b = positions[rule.b];
          const table = seatTable[a];
          return table === seatTable[b] && (containers[table].layout === 'none' || neighbors(a, b))
            ? 0 : 4;
        }
        case 'together': {
          let largestGroup = 0;
          for (const person of rule.members) {
            const table = tableOf(positions, person);
            largestGroup = Math.max(largestGroup, ++groupCounts[table]);
          }
          for (const person of rule.members) groupCounts[tableOf(positions, person)] = 0;
          return (rule.members.length - largestGroup) * 5;
        }
        case 'pin': {
          const seat = positions[rule.person];
          return seatTable[seat] === rule.table && (rule.seat < 0 || rule.seat === seat) ? 0 : 12;
        }
        case 'atLeastOne': {
          let missing = 0;
          for (const count of rule.tag.counts) if (count === 0) missing++;
          return missing * 3;
        }
        case 'balance': {
          let imbalance = 0;
          for (const count of rule.tag.counts) {
            imbalance += Math.max(0, rule.minimum - count, count - rule.maximum);
          }
          return imbalance * 2;
        }
      }
    }

    function objective(positions, evaluation, previous, moved) {
      const { activeRules, values } = evaluation;
      let cost = 0;
      activeRules.length = 0;
      for (let index = 0; index < rules.length; index++) {
        const rule = rules[index];
        // A group count is unchanged if both or neither of the swapped seats hold a member.
        const sameGroupCounts = moved && rule.membersSet && (moved.sameTable
          || rule.membersSet.has(moved.first) === rule.membersSet.has(moved.second));
        const value = sameGroupCounts ? previous.values[index] : penalty(rule, positions);
        values[index] = value;
        cost += value;
        if (value && (!rule.tag || rule.tag.people.length)) activeRules.push(rule);
      }
      return cost;
    }

    function swap(state, a, b) {
      const { seats, positions } = state;
      const first = seats[a];
      const second = seats[b];
      const tableA = seatTable[a];
      const tableB = seatTable[b];
      seats[a] = second;
      seats[b] = first;
      if (first >= 0) {
        positions[first] = b;
        if (tableA !== tableB) {
          for (const counts of personTags[first]) {
            counts[tableA]--;
            counts[tableB]++;
          }
        }
      }
      if (second >= 0) {
        positions[second] = a;
        if (tableA !== tableB) {
          for (const counts of personTags[second]) {
            counts[tableB]--;
            counts[tableA]++;
          }
        }
      }
    }

    const pick = (items) => items[Math.floor(random(items.length))];
    const randomSeat = (table) => starts[table] + Math.floor(random(containers[table].capacity));

    function tagMove(rule, state) {
      const { counts, people: tagged } = rule.tag;
      const targets = [];
      const donors = [];
      if (rule.type === 'atLeastOne') {
        for (let table = 0; table < tableCount; table++) {
          if (counts[table] === 0) targets.push(table);
          if (counts[table] > 1) donors.push(table);
        }
      } else {
        const belowMinimum = counts.some((count) => count < rule.minimum);
        const threshold = belowMinimum ? rule.minimum : rule.maximum;
        for (let table = 0; table < tableCount; table++) {
          if (counts[table] < threshold) targets.push(table);
          if (counts[table] > threshold) donors.push(table);
        }
      }
      if (!targets.length || !donors.length) return null;

      const donor = pick(donors);
      const target = pick(targets);
      const members = tagged.filter((person) => tableOf(state.positions, person) === donor);
      const first = state.positions[pick(members)];
      const choices = [];
      for (let seat = starts[target]; seat < starts[target + 1]; seat++) {
        const person = state.seats[seat];
        if (person < 0 || !personTags[person].includes(counts)) choices.push(seat);
      }
      return choices.length ? [first, pick(choices)] : null;
    }

    function propose(state, activeRules) {
      const { positions } = state;
      if (activeRules.length && random(1) < 0.8) {
        const rule = pick(activeRules);
        switch (rule.type) {
          case 'apart': {
            const person = random(2) < 1 ? rule.a : rule.b;
            return [positions[person], Math.floor(random(seatCount))];
          }
          case 'nextTo': {
            const [moving, fixed] = random(2) < 1 ? [rule.a, rule.b] : [rule.b, rule.a];
            const seat = positions[fixed];
            const table = seatTable[seat];
            if (containers[table].layout === 'none') return [positions[moving], randomSeat(table)];
            if (neighborA[seat] >= 0) {
              const target = neighborB[seat] >= 0 && random(2) < 1 ? neighborB[seat] : neighborA[seat];
              return [positions[moving], target];
            }
            break;
          }
          case 'together':
            return [positions[pick(rule.members)], randomSeat(tableOf(positions, pick(rule.members)))];
          case 'pin':
            return [positions[rule.person], rule.seat >= 0 ? rule.seat : randomSeat(rule.table)];
          default: {
            const move = tagMove(rule, state);
            if (move) return move;
          }
        }
      }
      return [Math.floor(random(seatCount)), Math.floor(random(seatCount))];
    }

    function loadTagCounts(positions) {
      for (const tag of tags.values()) tag.counts.fill(0);
      positions.forEach((seat, person) => {
        for (const counts of personTags[person]) counts[seatTable[seat]]++;
      });
    }

    let best;
    let bestCost = Infinity;
    for (let restart = 0; restart < restarts && bestCost > minimumCost; restart++) {
      const state = startingSeats(containers, starts, seatCount, people.length, groups, pins, random);
      loadTagCounts(state.positions);
      let current = { activeRules: [], values: new Float64Array(rules.length) };
      let candidate = { activeRules: [], values: new Float64Array(rules.length) };
      let cost = objective(state.positions, current);
      if (cost < bestCost) {
        bestCost = cost;
        best = { seats: state.seats.slice(), positions: state.positions.slice() };
      }

      const steps = Math.floor((restart + 1) * limit / restarts) - Math.floor(restart * limit / restarts);
      for (let step = 0; step < steps && bestCost > minimumCost && people.length && seatCount > 1; step++) {
        const [a, b] = propose(state, current.activeRules);
        if (a === b || state.seats[a] === state.seats[b]) continue;
        const moved = { first: state.seats[a], second: state.seats[b], sameTable: seatTable[a] === seatTable[b] };
        swap(state, a, b);
        const nextCost = objective(state.positions, candidate, current, moved);
        // Cooling allows early uphill moves and favors improvement near the end of each run.
        const temperature = 0.12 + 2.5 * (1 - step / steps) ** 2;
        if (nextCost > cost && random(1) >= Math.exp((cost - nextCost) / temperature)) {
          swap(state, a, b);
          continue;
        }
        cost = nextCost;
        [current, candidate] = [candidate, current];
        if (cost < bestCost) {
          bestCost = cost;
          best = { seats: state.seats.slice(), positions: state.positions.slice() };
        }
      }
    }

    loadTagCounts(best.positions);
    const violations = [];
    for (const rule of rules) {
      if (!penalty(rule, best.positions)) continue;
      const { constraint } = rule;
      let message;
      switch (rule.type) {
        case 'apart': {
          const a = best.positions[rule.a];
          const b = best.positions[rule.b];
          const table = containerName(containers[seatTable[a]]);
          const location = neighbors(a, b) ? `${table}에서 이웃 자리에` : `같은 칸(${table})에`;
          message = `${people[rule.a].name} 님과 ${people[rule.b].name} 님이 ${location} 있습니다.`;
          break;
        }
        case 'nextTo': {
          const hasSeats = [rule.a, rule.b].some((person) =>
            containers[tableOf(best.positions, person)].layout !== 'none');
          const where = hasSeats ? '이웃 자리에' : '같은 칸에';
          message = `${people[rule.a].name} 님과 ${people[rule.b].name} 님이 ${where} 배치되지 않았습니다.`;
          break;
        }
        case 'together':
          message = `${rule.members.map((person) => people[person].name).join(', ')} 님이 같은 칸에 모이지 않았습니다.`;
          break;
        case 'pin': {
          const container = containers[rule.table];
          const headSeat = constraint.seat === 0 && container.layout !== 'none' ? '(상석)' : '';
          const target = rule.seat < 0 ? '' : ` ${constraint.seat}번 자리${headSeat}`;
          message = `${people[rule.person].name} 님이 지정한 ${containerName(container)}${target}에 배치되지 않았습니다.`;
          break;
        }
        case 'atLeastOne': {
          const missing = containers.filter((_, table) => !rule.tag.counts[table]).map(containerName);
          message = `${missing.join(', ')}에 '${constraint.tag}' 태그를 가진 사람이 없습니다.`;
          break;
        }
        case 'balance': {
          const counts = containers.map((container, table) => `${containerName(container)} ${rule.tag.counts[table]}명`);
          message = `'${constraint.tag}' 태그를 가진 인원에 2명 이상 차이가 납니다 (${counts.join(', ')}).`;
          break;
        }
      }
      violations.push({ constraint, message });
    }

    const assignment = containers.map(({ id }, table) => ({
      containerId: id,
      seats: Array.from(best.seats.subarray(starts[table], starts[table + 1]), (person) =>
        person < 0 ? null : people[person].id),
    }));
    return { ok: violations.length === 0, assignment, violations, score: bestCost };
  }

  const api = { parsePeopleText, validateInput, arrange, adjacentSeats };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SeatEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
