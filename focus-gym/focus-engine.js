(function (root) {
  'use strict';

  const COLORS = Object.freeze([
    Object.freeze({ key: 'red', label: '빨강', hex: '#d62828' }),
    Object.freeze({ key: 'blue', label: '파랑', hex: '#1d4ed8' }),
    Object.freeze({ key: 'green', label: '초록', hex: '#15803d' }),
    Object.freeze({ key: 'yellow', label: '노랑', hex: '#ca8a04' }),
  ]);

  const LETTERS = Object.freeze(['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ']);

  const DEFAULT_SETTINGS = Object.freeze({
    sessionMin: 25,
    schulteSize: 5,
    stroopCount: 24,
    nback: 2,
    nbackLength: 20,
  });

  const SETTING_RANGES = {
    sessionMin: [5, 90],
    schulteSize: [3, 7],
    stroopCount: [8, 60],
    nback: [1, 5],
    nbackLength: [15, 40],
  };

  const VALID_KINDS = new Set(['schulte', 'stroop', 'nback']);

  // --- 내부 도우미 ---

  function isIntInRange(value, min, max) {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function isValidDateStr(str) {
    if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
    const parts = str.split('-').map(Number);
    const y = parts[0];
    const m = parts[1];
    const d = parts[2];
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(2000, 0, 1, 12, 0, 0);
    dt.setFullYear(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  function cloneValue(val) {
    if (val === null || typeof val !== 'object') return val;
    if (Array.isArray(val)) return val.map(cloneValue);
    const copy = {};
    const keys = Object.keys(val);
    for (let i = 0; i < keys.length; i++) {
      copy[keys[i]] = cloneValue(val[keys[i]]);
    }
    return copy;
  }

  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  // --- 날짜·난수 ---

  function todayString(date) {
    const d = date === undefined ? new Date() : date;
    const y = String(d.getFullYear()).padStart(4, '0');
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function addDays(dateStr, n) {
    const parts = dateStr.split('-').map(Number);
    const dt = new Date(2000, 0, 1, 12, 0, 0);
    dt.setFullYear(parts[0], parts[1] - 1, parts[2] + n);
    return todayString(dt);
  }

  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rng) {
    const b = arr.slice();
    for (let i = b.length - 1; i >= 1; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = b[i];
      b[i] = b[j];
      b[j] = tmp;
    }
    return b;
  }

  // --- 슐테 표 ---

  function createSchulte(size, seed, nowMs) {
    if (!isIntInRange(size, 3, 7)) {
      throw new RangeError('size must be an integer between 3 and 7');
    }
    const total = size * size;
    const nums = [];
    for (let i = 1; i <= total; i++) {
      nums.push(i);
    }
    const board = shuffle(nums, makeRng(seed));
    return {
      size: size,
      board: board,
      next: 1,
      errors: 0,
      startedAt: nowMs,
      finishedAt: null,
      done: false,
    };
  }

  function schulteTap(game, number, nowMs) {
    const boardCopy = game.board.slice();
    if (game.done) {
      return {
        size: game.size,
        board: boardCopy,
        next: game.next,
        errors: game.errors,
        startedAt: game.startedAt,
        finishedAt: game.finishedAt,
        done: true,
      };
    }
    const total = game.size * game.size;
    if (number === game.next) {
      const isLast = game.next === total;
      return {
        size: game.size,
        board: boardCopy,
        next: game.next + 1,
        errors: game.errors,
        startedAt: game.startedAt,
        finishedAt: isLast ? nowMs : game.finishedAt,
        done: isLast,
      };
    }
    return {
      size: game.size,
      board: boardCopy,
      next: game.next,
      errors: game.errors + 1,
      startedAt: game.startedAt,
      finishedAt: game.finishedAt,
      done: false,
    };
  }

  function schulteResult(game) {
    if (!game.done) return null;
    const ms = game.finishedAt - game.startedAt;
    const score = Math.round((game.size * game.size * 60000) / (ms + game.errors * 2000));
    return {
      size: game.size,
      ms: ms,
      errors: game.errors,
      score: score,
    };
  }

  // --- 스트룹 ---

  function stroopTrials(count, seed, congruentRatio) {
    const ratio = congruentRatio === undefined ? 0.25 : congruentRatio;
    if (!isIntInRange(count, 4, 100)) {
      throw new RangeError('count must be an integer between 4 and 100');
    }
    const rng = makeRng(seed);
    const keys = COLORS.map(function (c) { return c.key; });
    const congruentCount = clamp(Math.round(count * ratio), 0, count);
    const rawFlags = [];
    for (let i = 0; i < count; i++) {
      rawFlags.push(i < congruentCount);
    }
    const flags = shuffle(rawFlags, rng);
    const trials = [];
    for (let i = 0; i < count; i++) {
      const isCongruent = flags[i];
      const word = keys[Math.floor(rng() * keys.length)];
      let ink;
      if (isCongruent) {
        ink = word;
      } else {
        const others = keys.filter(function (k) { return k !== word; });
        ink = others[Math.floor(rng() * others.length)];
      }
      trials.push({
        word: word,
        ink: ink,
        congruent: isCongruent,
      });
    }
    return trials;
  }

  function stroopScore(trials, answers) {
    const total = trials.length;
    let correct = 0;
    let correctMsSum = 0;
    let congCorrect = 0;
    let congMsSum = 0;
    let incongCorrect = 0;
    let incongMsSum = 0;

    for (let i = 0; i < total; i++) {
      const trial = trials[i];
      const ans = answers && i < answers.length && answers[i] ? answers[i] : { choice: null, ms: 0 };
      if (ans.choice === trial.ink) {
        correct += 1;
        correctMsSum += ans.ms;
        if (trial.congruent) {
          congCorrect += 1;
          congMsSum += ans.ms;
        } else {
          incongCorrect += 1;
          incongMsSum += ans.ms;
        }
      }
    }

    const accuracy = total === 0 ? 0 : Math.round((correct / total) * 100);
    const avgMs = correct === 0 ? null : Math.round(correctMsSum / correct);
    const interferenceMs =
      incongCorrect === 0 || congCorrect === 0
        ? null
        : Math.round(incongMsSum / incongCorrect - congMsSum / congCorrect);
    const score = avgMs === null ? 0 : Math.round((accuracy * 6000) / Math.max(avgMs, 300));

    return {
      total: total,
      correct: correct,
      accuracy: accuracy,
      avgMs: avgMs,
      interferenceMs: interferenceMs,
      score: score,
    };
  }

  // --- N-back ---

  function nbackSequence(n, length, seed, targetRatio) {
    const ratio = targetRatio === undefined ? 0.3 : targetRatio;
    if (!isIntInRange(n, 1, 5)) {
      throw new RangeError('n must be an integer between 1 and 5');
    }
    if (!isIntInRange(length, n + 1, 100)) {
      throw new RangeError('length must be an integer between n+1 and 100');
    }
    const rng = makeRng(seed);
    const eligible = length - n;
    const targetCount = clamp(Math.round(eligible * ratio), 0, eligible);
    const rawFlags = [];
    for (let i = 0; i < eligible; i++) {
      rawFlags.push(i < targetCount);
    }
    const flags = shuffle(rawFlags, rng);
    const seq = [];
    for (let i = 0; i < n; i++) {
      seq.push(LETTERS[Math.floor(rng() * LETTERS.length)]);
    }
    for (let i = n; i < length; i++) {
      if (flags[i - n]) {
        seq.push(seq[i - n]);
      } else {
        const prev = seq[i - n];
        const others = LETTERS.filter(function (ch) { return ch !== prev; });
        seq.push(others[Math.floor(rng() * others.length)]);
      }
    }
    return seq;
  }

  function nbackTargets(seq, n) {
    const result = [];
    for (let i = 0; i < seq.length; i++) {
      result.push(i >= n && seq[i] === seq[i - n]);
    }
    return result;
  }

  function nbackScore(seq, n, responses) {
    let hits = 0;
    let misses = 0;
    let falseAlarms = 0;
    let correctRejections = 0;

    for (let i = n; i < seq.length; i++) {
      const isTarget = seq[i] === seq[i - n];
      const pressed = Boolean(responses && i < responses.length && responses[i]);
      if (isTarget) {
        if (pressed) hits += 1;
        else misses += 1;
      } else {
        if (pressed) falseAlarms += 1;
        else correctRejections += 1;
      }
    }

    const eligible = seq.length - n;
    const accuracy = eligible <= 0 ? 0 : Math.round(((hits + correctRejections) / eligible) * 100);
    const targetTotal = hits + misses;
    const score =
      targetTotal === 0
        ? 0
        : Math.max(0, Math.round((100 * n * (hits - falseAlarms)) / targetTotal));

    return {
      hits: hits,
      misses: misses,
      falseAlarms: falseAlarms,
      correctRejections: correctRejections,
      accuracy: accuracy,
      score: score,
    };
  }

  function nextLevel(n, accuracy) {
    if (accuracy >= 90) return Math.min(n + 1, 5);
    if (accuracy < 70) return Math.max(n - 1, 1);
    return n;
  }

  // --- 집중 세션 타이머 ---

  function createTimer(plannedMin, nowMs) {
    if (!isIntInRange(plannedMin, 1, 180)) {
      throw new RangeError('plannedMin must be an integer between 1 and 180');
    }
    return {
      plannedMs: plannedMin * 60000,
      startedAt: nowMs,
      pausedAt: null,
      pausedTotal: 0,
    };
  }

  function pauseTimer(t, nowMs) {
    if (t.pausedAt !== null) {
      return {
        plannedMs: t.plannedMs,
        startedAt: t.startedAt,
        pausedAt: t.pausedAt,
        pausedTotal: t.pausedTotal,
      };
    }
    return {
      plannedMs: t.plannedMs,
      startedAt: t.startedAt,
      pausedAt: nowMs,
      pausedTotal: t.pausedTotal,
    };
  }

  function resumeTimer(t, nowMs) {
    if (t.pausedAt === null) {
      return {
        plannedMs: t.plannedMs,
        startedAt: t.startedAt,
        pausedAt: null,
        pausedTotal: t.pausedTotal,
      };
    }
    return {
      plannedMs: t.plannedMs,
      startedAt: t.startedAt,
      pausedAt: null,
      pausedTotal: t.pausedTotal + (nowMs - t.pausedAt),
    };
  }

  function elapsedMs(t, nowMs) {
    const raw =
      nowMs -
      t.startedAt -
      t.pausedTotal -
      (t.pausedAt !== null ? nowMs - t.pausedAt : 0);
    return clamp(raw, 0, t.plannedMs);
  }

  function remainingMs(t, nowMs) {
    return t.plannedMs - elapsedMs(t, nowMs);
  }

  function isTimerDone(t, nowMs) {
    return remainingMs(t, nowMs) === 0;
  }

  function elapsedMin(t, nowMs) {
    return Math.floor(elapsedMs(t, nowMs) / 60000);
  }

  // --- 앱 데이터 ---

  function createEmpty() {
    return {
      version: 1,
      settings: {
        sessionMin: DEFAULT_SETTINGS.sessionMin,
        schulteSize: DEFAULT_SETTINGS.schulteSize,
        stroopCount: DEFAULT_SETTINGS.stroopCount,
        nback: DEFAULT_SETTINGS.nback,
        nbackLength: DEFAULT_SETTINGS.nbackLength,
      },
      trainings: [],
      sessions: [],
    };
  }

  function setSettings(state, patch) {
    const nextSettings = Object.assign({}, state.settings);
    if (patch && typeof patch === 'object') {
      const keys = Object.keys(SETTING_RANGES);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
        const raw = patch[key];
        if (typeof raw !== 'number' || Number.isNaN(raw)) continue;
        const range = SETTING_RANGES[key];
        nextSettings[key] = clamp(Math.round(raw), range[0], range[1]);
      }
    }
    return {
      version: state.version,
      settings: nextSettings,
      trainings: state.trainings.slice(),
      sessions: state.sessions.slice(),
    };
  }

  function addTraining(state, rec) {
    if (!rec || typeof rec !== 'object') {
      throw new TypeError('training record must be an object');
    }
    if (!VALID_KINDS.has(rec.kind)) {
      throw new TypeError('invalid training kind');
    }
    if (!isValidDateStr(rec.date)) {
      throw new TypeError('invalid training date');
    }
    if (typeof rec.score !== 'number' || !Number.isFinite(rec.score)) {
      throw new TypeError('invalid training score');
    }
    if (rec.kind === 'nback') {
      if (
        !rec.detail ||
        typeof rec.detail !== 'object' ||
        typeof rec.detail.n !== 'number' ||
        !Number.isFinite(rec.detail.n) ||
        typeof rec.detail.accuracy !== 'number' ||
        !Number.isFinite(rec.detail.accuracy)
      ) {
        throw new TypeError('nback detail must include finite n and accuracy');
      }
    }

    const entry = {
      id: 't' + (state.trainings.length + 1),
      kind: rec.kind,
      date: rec.date,
      score: rec.score,
      detail: rec.detail !== undefined ? cloneValue(rec.detail) : {},
    };

    const nextSettings = Object.assign({}, state.settings);
    if (rec.kind === 'nback') {
      nextSettings.nback = nextLevel(rec.detail.n, rec.detail.accuracy);
    }

    return {
      version: state.version,
      settings: nextSettings,
      trainings: state.trainings.concat([entry]),
      sessions: state.sessions.slice(),
    };
  }

  function addSession(state, rec) {
    if (!rec || typeof rec !== 'object') {
      throw new TypeError('session record must be an object');
    }
    if (!isValidDateStr(rec.date)) {
      throw new TypeError('invalid session date');
    }
    if (typeof rec.actualMin !== 'number' || !Number.isFinite(rec.actualMin) || rec.actualMin < 0) {
      throw new TypeError('invalid session actualMin');
    }
    if (
      typeof rec.distractions !== 'number' ||
      !Number.isInteger(rec.distractions) ||
      rec.distractions < 0
    ) {
      throw new TypeError('invalid session distractions');
    }

    const task = typeof rec.task === 'string' ? rec.task.trim().slice(0, 60) : '';
    const plannedMin =
      typeof rec.plannedMin === 'number' && Number.isFinite(rec.plannedMin)
        ? rec.plannedMin
        : state.settings.sessionMin;
    const rating = rec.rating === undefined ? null : rec.rating;

    const entry = {
      id: 's' + (state.sessions.length + 1),
      date: rec.date,
      task: task,
      plannedMin: plannedMin,
      actualMin: rec.actualMin,
      distractions: rec.distractions,
      rating: rating,
      completed: Boolean(rec.completed),
    };

    return {
      version: state.version,
      settings: Object.assign({}, state.settings),
      trainings: state.trainings.slice(),
      sessions: state.sessions.concat([entry]),
    };
  }

  function isActiveDay(state, dateStr) {
    for (let i = 0; i < state.trainings.length; i++) {
      if (state.trainings[i].date === dateStr) return true;
    }
    for (let i = 0; i < state.sessions.length; i++) {
      if (state.sessions[i].date === dateStr && state.sessions[i].completed === true) return true;
    }
    return false;
  }

  function streak(state, todayStr) {
    const activeSet = new Set();
    for (let i = 0; i < state.trainings.length; i++) {
      activeSet.add(state.trainings[i].date);
    }
    for (let i = 0; i < state.sessions.length; i++) {
      if (state.sessions[i].completed === true) {
        activeSet.add(state.sessions[i].date);
      }
    }

    let current = 0;
    let cursor = activeSet.has(todayStr) ? todayStr : addDays(todayStr, -1);
    while (activeSet.has(cursor)) {
      current += 1;
      cursor = addDays(cursor, -1);
    }

    const dates = Array.from(activeSet).sort();
    let best = 0;
    let run = 0;
    for (let i = 0; i < dates.length; i++) {
      if (i === 0) {
        run = 1;
      } else if (addDays(dates[i - 1], 1) === dates[i]) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > best) best = run;
    }

    if (current > best) best = current;
    return { current: current, best: best };
  }

  function dailySummary(state, dateStr) {
    let trainings = 0;
    const best = { schulte: null, stroop: null, nback: null };

    for (let i = 0; i < state.trainings.length; i++) {
      const t = state.trainings[i];
      if (t.date !== dateStr) continue;
      trainings += 1;
      if (best[t.kind] === null || t.score > best[t.kind]) {
        best[t.kind] = t.score;
      }
    }

    let sessions = 0;
    let focusMin = 0;
    let distractions = 0;
    for (let i = 0; i < state.sessions.length; i++) {
      const s = state.sessions[i];
      if (s.date !== dateStr) continue;
      sessions += 1;
      focusMin += s.actualMin;
      distractions += s.distractions;
    }

    return {
      trainings: trainings,
      best: best,
      sessions: sessions,
      focusMin: focusMin,
      distractions: distractions,
    };
  }

  function trend(state, kind, todayStr, days) {
    const count = days === undefined ? 14 : days;
    const bestByDate = {};
    for (let i = 0; i < state.trainings.length; i++) {
      const t = state.trainings[i];
      if (t.kind !== kind) continue;
      if (bestByDate[t.date] === undefined || t.score > bestByDate[t.date]) {
        bestByDate[t.date] = t.score;
      }
    }
    const result = [];
    for (let offset = count - 1; offset >= 0; offset--) {
      const d = addDays(todayStr, -offset);
      result.push({
        date: d,
        best: bestByDate[d] === undefined ? null : bestByDate[d],
      });
    }
    return result;
  }

  function personalBest(state, kind) {
    let best = null;
    for (let i = 0; i < state.trainings.length; i++) {
      const t = state.trainings[i];
      if (t.kind !== kind) continue;
      if (best === null || t.score > best.score) {
        best = t;
      }
    }
    return best === null ? null : cloneValue(best);
  }

  function distractionRate(state, todayStr, days) {
    const count = days === undefined ? 7 : days;
    if (count <= 0) return null;
    const startDate = addDays(todayStr, -(count - 1));
    let totalDistractions = 0;
    let totalActualMin = 0;

    for (let i = 0; i < state.sessions.length; i++) {
      const s = state.sessions[i];
      if (s.date >= startDate && s.date <= todayStr) {
        totalDistractions += s.distractions;
        totalActualMin += s.actualMin;
      }
    }

    if (totalActualMin === 0) return null;
    return Math.round(((totalDistractions / totalActualMin) * 25) * 10) / 10;
  }

  function sampleState(todayStr) {
    const rng = makeRng(hashString('focus-gym-sample-' + todayStr));
    const sampleTasks = [
      '주간 보고서 초안 작성',
      '기획 문서 구조 다듬기',
      '코드 리뷰 코멘트 정리',
      '참고 자료 핵심 요약',
      '발표 슬라이드 구성',
      '영어 기술 글 정독',
      '알고리즘 연습 문제 풀이',
      '회의 안건 사전 정리',
      '데이터 분석 메모 작성',
      '개인 학습 노트 정리',
      '기능 명세서 세부 검토',
      '월간 회고 기록 작성',
    ];

    let state = createEmpty();
    const skipOffsets = new Set([10, 5]); // 14일 중 12일 활동 (10일 이상)

    for (let offset = 13; offset >= 0; offset--) {
      if (skipOffsets.has(offset)) continue;
      const dateStr = addDays(todayStr, -offset);
      const progress = (13 - offset) / 13;

      // 슐테 훈련
      const schulteMs = Math.round(32000 - progress * 8500 + (rng() - 0.5) * 4000);
      const schulteErrors = Math.floor(rng() * 3);
      const schulteScore = Math.round((5 * 5 * 60000) / (schulteMs + schulteErrors * 2000));
      state = addTraining(state, {
        kind: 'schulte',
        date: dateStr,
        score: schulteScore,
        detail: { size: 5, ms: schulteMs, errors: schulteErrors, score: schulteScore },
      });

      // 스트룹 훈련 (대부분의 활동일, stroopTrials·stroopScore 재사용)
      if (offset % 3 !== 1) {
        const trialSeed = Math.floor(rng() * 0x100000000);
        const trials = stroopTrials(24, trialSeed);
        const targetAcc = clamp(0.82 + progress * 0.12, 0.7, 0.96);
        const baseCongMs = Math.round(760 - progress * 140 + (rng() - 0.5) * 60);
        const baseIncongMs = baseCongMs + Math.round(90 + (rng() - 0.5) * 50);
        const answers = [];
        for (let ti = 0; ti < trials.length; ti++) {
          const tr = trials[ti];
          const isHit = rng() < targetAcc;
          const baseMs = tr.congruent ? baseCongMs : baseIncongMs;
          const ms = clamp(Math.round(baseMs + (rng() - 0.5) * 140), 320, 2500);
          if (isHit) {
            answers.push({ choice: tr.ink, ms: ms });
          } else {
            const wrongKey = COLORS.find(function (c) { return c.key !== tr.ink; }).key;
            answers.push({ choice: wrongKey, ms: ms });
          }
        }
        const stroopDetail = stroopScore(trials, answers);
        state = addTraining(state, {
          kind: 'stroop',
          date: dateStr,
          score: stroopDetail.score,
          detail: stroopDetail,
        });
      }

      // N-back 훈련 (짝수 날 또는 오늘)
      if (offset % 2 === 0 || offset === 0) {
        const curN = state.settings.nback;
        const eligible = 20 - curN;
        const targets = Math.round(eligible * 0.3);
        const hits = clamp(Math.round(targets * (0.65 + progress * 0.28 + (rng() - 0.5) * 0.2)), 1, targets);
        const misses = targets - hits;
        const falseAlarms = Math.floor(rng() * 2);
        const correctRejections = eligible - targets - falseAlarms;
        const nbAcc = Math.round(((hits + correctRejections) / eligible) * 100);
        const nbScore = Math.max(0, Math.round((100 * curN * (hits - falseAlarms)) / targets));
        state = addTraining(state, {
          kind: 'nback',
          date: dateStr,
          score: nbScore,
          detail: {
            n: curN,
            hits: hits,
            misses: misses,
            falseAlarms: falseAlarms,
            correctRejections: correctRejections,
            accuracy: nbAcc,
            score: nbScore,
          },
        });
      }

      // 집중 세션
      const task = sampleTasks[Math.floor(rng() * sampleTasks.length)];
      const plannedMin = 25;
      const completed = offset !== 8;
      const actualMin = completed ? plannedMin : 14;
      const distractions = clamp(Math.round(4 - progress * 2 + (rng() - 0.5) * 2), 0, 7);
      const rating = clamp(Math.round(3 + progress * 1.5 + (rng() - 0.5)), 1, 5);
      state = addSession(state, {
        date: dateStr,
        task: task,
        plannedMin: plannedMin,
        actualMin: actualMin,
        distractions: distractions,
        rating: rating,
        completed: completed,
      });
    }

    return state;
  }

  function serialize(state) {
    return JSON.stringify(state);
  }

  function parseBackup(text) {
    if (typeof text !== 'string') {
      return { ok: false, state: null, errors: ['백업 데이터는 문자열이어야 합니다.'] };
    }
    let raw;
    try {
      raw = JSON.parse(text);
    } catch (_e) {
      return { ok: false, state: null, errors: ['JSON 형식을 해석하지 못했습니다.'] };
    }

    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, state: null, errors: ['백업 데이터는 객체 형식이어야 합니다.'] };
    }

    const errors = [];
    if (raw.version !== 1) {
      errors.push('지원하지 않는 백업 버전입니다. (version은 1이어야 합니다)');
    }
    if (!Array.isArray(raw.trainings)) {
      errors.push('훈련 기록(trainings)이 배열 형식이 아닙니다.');
    }
    if (!Array.isArray(raw.sessions)) {
      errors.push('집중 세션 기록(sessions)이 배열 형식이 아닙니다.');
    }

    if (errors.length > 0) {
      return { ok: false, state: null, errors: errors };
    }

    let state = createEmpty();
    for (let i = 0; i < raw.trainings.length; i++) {
      const rec = raw.trainings[i];
      try {
        state = addTraining(state, rec);
        if (typeof rec.id === 'string' && rec.id.length > 0) {
          state.trainings[state.trainings.length - 1].id = rec.id;
        }
      } catch (_e) {
        errors.push((i + 1) + '번째 훈련 기록 형식이 올바르지 않습니다.');
      }
    }

    for (let i = 0; i < raw.sessions.length; i++) {
      const rec = raw.sessions[i];
      try {
        state = addSession(state, rec);
        if (typeof rec.id === 'string' && rec.id.length > 0) {
          state.sessions[state.sessions.length - 1].id = rec.id;
        }
      } catch (_e) {
        errors.push((i + 1) + '번째 집중 세션 기록 형식이 올바르지 않습니다.');
      }
    }

    if (errors.length > 0) {
      return { ok: false, state: null, errors: errors };
    }

    const normalizedSettings = setSettings(
      createEmpty(),
      raw.settings && typeof raw.settings === 'object' ? raw.settings : {}
    ).settings;

    return {
      ok: true,
      state: {
        version: 1,
        settings: normalizedSettings,
        trainings: state.trainings,
        sessions: state.sessions,
      },
      errors: [],
    };
  }

  const api = {
    COLORS: COLORS,
    LETTERS: LETTERS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    todayString: todayString,
    addDays: addDays,
    makeRng: makeRng,
    shuffle: shuffle,
    createSchulte: createSchulte,
    schulteTap: schulteTap,
    schulteResult: schulteResult,
    stroopTrials: stroopTrials,
    stroopScore: stroopScore,
    nbackSequence: nbackSequence,
    nbackTargets: nbackTargets,
    nbackScore: nbackScore,
    nextLevel: nextLevel,
    createTimer: createTimer,
    pauseTimer: pauseTimer,
    resumeTimer: resumeTimer,
    elapsedMs: elapsedMs,
    remainingMs: remainingMs,
    isTimerDone: isTimerDone,
    elapsedMin: elapsedMin,
    createEmpty: createEmpty,
    setSettings: setSettings,
    addTraining: addTraining,
    addSession: addSession,
    isActiveDay: isActiveDay,
    streak: streak,
    dailySummary: dailySummary,
    trend: trend,
    personalBest: personalBest,
    distractionRate: distractionRate,
    sampleState: sampleState,
    serialize: serialize,
    parseBackup: parseBackup,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FocusEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
