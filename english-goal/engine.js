(function (root) {
  'use strict';

  const DAY_MS = 86400000;
  const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
  const EMPTY_TARGETS = { memorize: 0, streak: false, shadow: 0 };

  function emptyState() {
    return { version: 1, goals: [], videos: [], expressions: [], nextId: 1 };
  }

  function dateToTime(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
    const [year, month, day] = date.split('-').map(Number);
    const utc = new Date(Date.UTC(2000, 0, 1));
    utc.setUTCFullYear(year, month - 1, day);
    return utc.toISOString().slice(0, 10) === date ? utc.getTime() : NaN;
  }

  function isValidDate(date) {
    return Number.isFinite(dateToTime(date));
  }

  function addDays(date, n) {
    if (!Number.isInteger(n)) return null;
    const utc = new Date(dateToTime(date) + n * DAY_MS);
    if (!Number.isFinite(utc.getTime())) return null;
    const iso = utc.toISOString();
    return iso.length === 24 ? iso.slice(0, 10) : null;
  }

  function daysBetween(a, b) {
    return (dateToTime(b) - dateToTime(a)) / DAY_MS;
  }

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function normalizeScriptSentences(sentences) {
    if (!Array.isArray(sentences) || !sentences.every(sentence => typeof sentence === 'string')) return [];

    return sentences.map(sentence => {
      const normalized = sentence.trim().replace(/\s+/g, ' ');
      let end = normalized.length;
      while (end > 0 && (normalized[end - 1] === '/' || normalized[end - 1] === ' ')) {
        end -= 1;
      }
      return normalized.slice(0, end);
    }).filter(Boolean);
  }

  function idNumber(id, prefix) {
    if (typeof id !== 'string' || !/^[veg][1-9]\d*$/.test(id) || id[0] !== prefix) return NaN;
    return Number(id.slice(1));
  }

  function isTargetCount(value) {
    return Number.isInteger(value) && value >= 0;
  }

  function isGoalLength(days) {
    return Number.isInteger(days) && days >= 1 && days <= 30;
  }

  function validTargets({ memorize, streak, shadow }) {
    return isTargetCount(memorize) && typeof streak === 'boolean' && isTargetCount(shadow);
  }

  function videoTitle(title, youtubeId) {
    return trimmed(title) || `영상 ${youtubeId}`;
  }

  function goalTitle(title, days) {
    return trimmed(title) || `${days}일 목표`;
  }

  function loadState(jsonText) {
    if (typeof jsonText !== 'string') return emptyState();
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      return emptyState();
    }
    if (!isRecord(parsed)) return emptyState();

    const { version = 1, goals = [], videos = [], expressions = [], nextId = 1 } = parsed;
    if (version !== 1 || ![goals, videos, expressions].every(Array.isArray)) return emptyState();
    if (![goals, videos, expressions].every(items => items.every(isRecord))) return emptyState();

    const loadedVideos = videos.map(video => {
      const { title = videoTitle('', trimmed(video.youtubeId)) } = video;
      const watchedOn = video.watchedOn ?? [];
      const { script, newsDate } = video;
      const sentences = isRecord(script) && typeof script.ko === 'string'
        ? normalizeScriptSentences(script.en)
        : [];
      return {
        ...video, title, watchedOn: Array.isArray(watchedOn) ? [...new Set(watchedOn)] : watchedOn,
        script: sentences.length ? { ...script, en: sentences } : null,
        newsDate: isValidDate(newsDate) ? newsDate : null,
      };
    });
    const loadedExpressions = expressions.map(expression => {
      const { videoRef = null, note, quiz, shadow, memorizedOn = null } = expression;
      return { ...expression, videoRef, note: note ?? '', quiz: quiz ?? [], shadow: shadow ?? [], memorizedOn };
    });
    const loadedGoals = goals.map(goal => {
      const { title = Number.isInteger(goal.days) ? goalTitle('', goal.days) : '' } = goal;
      const createdOn = isValidDate(goal.createdOn) ? goal.createdOn : goal.startDate;
      const targets = goal.targets ?? {};
      return { ...goal, title, createdOn, targets: isRecord(targets) ? { ...EMPTY_TARGETS, ...targets } : targets };
    });

    const videoIds = new Set(loadedVideos.map(video => video.id));
    const validVideos = loadedVideos.every(video =>
      typeof video.youtubeId === 'string' && YOUTUBE_ID.test(video.youtubeId) &&
      typeof video.title === 'string' && isValidDate(video.addedOn) &&
      Array.isArray(video.watchedOn) && video.watchedOn.every(isValidDate));
    const validExpressions = loadedExpressions.every(expression =>
      (expression.videoRef === null || videoIds.has(expression.videoRef)) &&
      trimmed(expression.en) && trimmed(expression.ko) && typeof expression.note === 'string' &&
      isValidDate(expression.addedOn) &&
      Array.isArray(expression.quiz) && expression.quiz.every(entry =>
        isRecord(entry) && isValidDate(entry.date) && typeof entry.correct === 'boolean') &&
      Array.isArray(expression.shadow) && expression.shadow.every(entry =>
        isRecord(entry) && isValidDate(entry.date)) &&
      (expression.memorizedOn === null || isValidDate(expression.memorizedOn)));
    const validGoals = loadedGoals.every(goal =>
      typeof goal.title === 'string' && isGoalLength(goal.days) &&
      addDays(goal.startDate, goal.days - 1) !== null && isRecord(goal.targets) && validTargets(goal.targets));
    if (!validVideos || !validExpressions || !validGoals) return emptyState();

    let minimumNextId = 1;
    for (const [records, prefix] of [[loadedVideos, 'v'], [loadedExpressions, 'e'], [loadedGoals, 'g']]) {
      for (const { id } of records) {
        const number = idNumber(id, prefix);
        if (!Number.isSafeInteger(number + 1)) return emptyState();
        minimumNextId = Math.max(minimumNextId, number + 1);
      }
    }
    return {
      version, goals: loadedGoals, videos: loadedVideos, expressions: loadedExpressions,
      nextId: Math.max(Number.isSafeInteger(nextId) ? nextId : 1, minimumNextId),
    };
  }

  function trimmed(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function extractYoutubeId(text) {
    const value = trimmed(text);
    if (YOUTUBE_ID.test(value)) return value;
    if (!value) return null;

    let url;
    try {
      const address = value.startsWith('//') ? `https:${value}` : value;
      url = new URL(/^https?:\/\//i.test(address) ? address : `https://${address}`);
    } catch {
      return null;
    }
    if (url.username || url.password) return null;

    let id;
    if (url.hostname === 'youtu.be') {
      id = url.pathname.match(/^\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
    } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
      id = /^\/watch\/?$/.test(url.pathname)
        ? url.searchParams.get('v')
        : url.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
    } else if (['youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(url.hostname)) {
      id = url.pathname.match(/^\/embed\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
    }
    return typeof id === 'string' && YOUTUBE_ID.test(id) ? id : null;
  }

  function parseNote(jsonText) {
    let parsed;
    try {
      if (typeof jsonText === 'string') parsed = JSON.parse(jsonText);
    } catch {
      return { ok: false, error: '정리 파일의 JSON 형식이 올바르지 않습니다.' };
    }
    if (!isRecord(parsed) || parsed.format !== 'guiturami-note-v1') {
      return { ok: false, error: '귀뚜라미 영어 정리 파일 형식이 아닙니다.' };
    }

    const youtubeId = extractYoutubeId(parsed.youtubeId);
    if (youtubeId === null) return { ok: false, error: '정리 파일의 유튜브 영상 ID가 올바르지 않습니다.' };
    const sentences = normalizeScriptSentences(parsed.script?.en);
    if (sentences.length === 0) {
      return { ok: false, error: '정리 파일에 영어 대본 문장 목록이 필요합니다.' };
    }
    if (!Array.isArray(parsed.expressions)) {
      return { ok: false, error: '정리 파일에 표현 목록이 필요합니다.' };
    }

    const expressions = [];
    for (const expression of parsed.expressions) {
      if (!isRecord(expression)) continue;
      const en = trimmed(expression.en);
      const ko = trimmed(expression.ko);
      if (en && ko) {
        expressions.push({ en, ko, note: typeof expression.note === 'string' ? expression.note : '' });
      }
    }
    const script = {
      en: sentences,
      ko: typeof parsed.script.ko === 'string' ? parsed.script.ko : '',
    };
    return {
      ok: true,
      note: {
        format: parsed.format, youtubeId, title: videoTitle(parsed.title, youtubeId),
        newsDate: isValidDate(parsed.newsDate) ? parsed.newsDate : null,
        source: trimmed(parsed.source) || null, script, expressions,
      },
    };
  }

  function scriptChunks(sentence) {
    return sentence.split(' / ').map(chunk => chunk.trim()).filter(Boolean);
  }

  function failure(state, error) {
    return { ok: false, state, error };
  }

  function insert(state, key, prefix, fields) {
    const id = `${prefix}${state.nextId}`;
    return {
      ok: true,
      state: { ...state, [key]: [...state[key], { id, ...fields }], nextId: state.nextId + 1 },
      id,
    };
  }

  function replace(state, key, id, fields) {
    const items = state[key].map(item => item.id === id ? { ...item, ...fields } : item);
    return { ok: true, state: { ...state, [key]: items } };
  }

  function addVideo(state, { url, title }, today) {
    const youtubeId = extractYoutubeId(url);
    if (youtubeId === null) return failure(state, '올바른 유튜브 링크나 영상 ID를 입력해 주세요.');
    if (state.videos.some(video => video.youtubeId === youtubeId)) {
      return failure(state, '이미 추가한 영상입니다.');
    }
    if (!isValidDate(today)) return failure(state, '올바른 날짜를 입력해 주세요.');
    return insert(state, 'videos', 'v', {
      youtubeId, title: videoTitle(title, youtubeId), addedOn: today, watchedOn: [], script: null, newsDate: null,
    });
  }

  function importNote(state, note, today) {
    if (!isValidDate(today)) return failure(state, '올바른 날짜를 입력해 주세요.');
    const { youtubeId, title, newsDate } = note;
    const script = { en: [...note.script.en], ko: note.script.ko };
    const existing = state.videos.find(video => video.youtubeId === youtubeId);
    const video = existing
      ? replace(state, 'videos', existing.id, {
        title: existing.title === videoTitle('', youtubeId) ? title : existing.title, script, newsDate,
      })
      : insert(state, 'videos', 'v', { youtubeId, title, addedOn: today, watchedOn: [], script, newsDate });
    const id = existing ? existing.id : video.id;

    let updatedState = video.state;
    const knownExpressions = new Set(updatedState.expressions
      .filter(expression => expression.videoRef === id)
      .map(expression => expression.en.trim().toLowerCase()));
    let added = 0;
    for (const expression of note.expressions) {
      const key = expression.en.trim().toLowerCase();
      if (knownExpressions.has(key)) continue;
      const result = addExpression(updatedState, { ...expression, videoRef: id }, today);
      if (!result.ok) return failure(state, result.error);
      updatedState = result.state;
      knownExpressions.add(key);
      added += 1;
    }
    return { ok: true, state: updatedState, id, added, skipped: note.expressions.length - added };
  }

  function deleteVideo(state, id) {
    if (!state.videos.some(video => video.id === id)) return failure(state, '영상을 찾을 수 없습니다.');
    const expressions = state.expressions.some(expression => expression.videoRef === id)
      ? state.expressions.map(expression => expression.videoRef === id
        ? { ...expression, videoRef: null }
        : expression)
      : state.expressions;
    return {
      ok: true,
      state: { ...state, videos: state.videos.filter(video => video.id !== id), expressions },
    };
  }

  function markWatched(state, videoId, today) {
    const video = state.videos.find(item => item.id === videoId);
    if (!video) return failure(state, '영상을 찾을 수 없습니다.');
    if (!isValidDate(today)) return failure(state, '올바른 날짜를 입력해 주세요.');
    if (video.watchedOn.includes(today)) return { ok: true, state };
    return replace(state, 'videos', videoId, { watchedOn: [...video.watchedOn, today] });
  }

  function expressionError(state, { en, ko, videoRef }) {
    if (!en || !ko) return '영어 표현과 뜻을 모두 입력해 주세요.';
    if (videoRef !== null && !state.videos.some(video => video.id === videoRef)) {
      return '연결할 영상을 찾을 수 없습니다.';
    }
    return null;
  }

  function addExpression(state, { en, ko, note, videoRef = null }, today) {
    const fields = { videoRef, en: trimmed(en), ko: trimmed(ko), note: typeof note === 'string' ? note : '' };
    const error = expressionError(state, fields);
    if (error) return failure(state, error);
    if (!isValidDate(today)) return failure(state, '올바른 날짜를 입력해 주세요.');
    return insert(state, 'expressions', 'e', {
      ...fields, addedOn: today, quiz: [], shadow: [], memorizedOn: null,
    });
  }

  function updateExpression(state, id, patch) {
    const expression = state.expressions.find(item => item.id === id);
    if (!expression) return failure(state, '표현을 찾을 수 없습니다.');
    const {
      en = expression.en, ko = expression.ko, note = expression.note, videoRef = expression.videoRef,
    } = patch;
    const fields = { en: trimmed(en), ko: trimmed(ko), note: typeof note === 'string' ? note : '', videoRef };
    const error = expressionError(state, fields);
    if (error) return failure(state, error);
    return replace(state, 'expressions', id, fields);
  }

  function deleteExpression(state, id) {
    const expressions = state.expressions.filter(expression => expression.id !== id);
    if (expressions.length === state.expressions.length) return failure(state, '표현을 찾을 수 없습니다.');
    return { ok: true, state: { ...state, expressions } };
  }

  function logShadow(state, exprId, today) {
    const expression = state.expressions.find(item => item.id === exprId);
    if (!expression) return failure(state, '표현을 찾을 수 없습니다.');
    if (!isValidDate(today)) return failure(state, '올바른 날짜를 입력해 주세요.');
    return replace(state, 'expressions', exprId, { shadow: [...expression.shadow, { date: today }] });
  }

  function findMemorizedOn(quiz) {
    const lastAnswerByDate = new Map(quiz.map(({ date, correct }) => [date, correct]));
    let previousCorrect = false;
    for (const date of [...lastAnswerByDate.keys()].sort()) {
      const correct = lastAnswerByDate.get(date);
      if (correct && previousCorrect) return date;
      previousCorrect = correct;
    }
    return null;
  }

  function answerQuiz(state, exprId, correct, today) {
    const expression = state.expressions.find(item => item.id === exprId);
    if (!expression) return failure(state, '표현을 찾을 수 없습니다.');
    if (typeof correct !== 'boolean') return failure(state, '정답 여부를 선택해 주세요.');
    if (!isValidDate(today)) return failure(state, '올바른 날짜를 입력해 주세요.');
    const quiz = [...expression.quiz, { date: today, correct }];
    return replace(state, 'expressions', exprId, {
      quiz, memorizedOn: expression.memorizedOn ?? findMemorizedOn(quiz),
    });
  }

  function checkAnswer(input, en) {
    if (typeof input !== 'string' || typeof en !== 'string') return false;
    const normalize = text => text.toLowerCase().replace(/\p{P}/gu, '').trim().replace(/\s+/g, ' ');
    return normalize(input) === normalize(en);
  }

  function seededRandom(seed) {
    let value = seed >>> 0;
    return function () {
      value = (value + 0x6d2b79f5) >>> 0;
      let mixed = Math.imul(value ^ (value >>> 15), value | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pickQuiz(state, today, count, seed) {
    const newExpressions = [];
    const memorizedExpressions = [];
    const correctToday = [];
    for (const expression of state.expressions) {
      if (expression.quiz.some(answer => answer.date === today && answer.correct)) {
        correctToday.push(expression.id);
      } else if (expression.memorizedOn === null) {
        newExpressions.push(expression.id);
      } else {
        memorizedExpressions.push(expression.id);
      }
    }

    const random = seededRandom(seed);
    const groups = [newExpressions, memorizedExpressions, correctToday];
    for (const group of groups) {
      for (let index = group.length - 1; index > 0; index--) {
        const other = Math.floor(random() * (index + 1));
        [group[index], group[other]] = [group[other], group[index]];
      }
    }
    return groups.flat().slice(0, Math.max(0, count));
  }

  function createGoal(state, { title, startDate, days, targets }, today) {
    if (!isGoalLength(days)) return failure(state, '기간은 1~30일 사이의 정수로 입력해 주세요.');
    if (addDays(startDate, days - 1) === null) {
      return failure(state, '올바른 시작일과 목표 기간을 입력해 주세요.');
    }
    if (!isValidDate(today)) return failure(state, '올바른 날짜를 입력해 주세요.');
    if (targets !== undefined && !isRecord(targets)) return failure(state, '올바른 목표를 입력해 주세요.');
    const { memorize, streak, shadow } = { ...EMPTY_TARGETS, ...targets };
    const goalTargets = { memorize, streak, shadow };
    if (!validTargets(goalTargets)) return failure(state, '목표 횟수는 0 이상의 정수로 입력해 주세요.');
    if (!memorize && !streak && !shadow) return failure(state, '목표를 하나 이상 설정해 주세요.');
    return insert(state, 'goals', 'g', {
      title: goalTitle(title, days), startDate, days, targets: goalTargets, createdOn: today,
    });
  }

  function deleteGoal(state, id) {
    const goals = state.goals.filter(goal => goal.id !== id);
    if (goals.length === state.goals.length) return failure(state, '목표를 찾을 수 없습니다.');
    return { ok: true, state: { ...state, goals } };
  }

  function studiedDates(state) {
    const dates = new Set();
    for (const video of state.videos) {
      for (const date of video.watchedOn) dates.add(date);
    }
    for (const expression of state.expressions) {
      for (const { date } of expression.quiz) dates.add(date);
      for (const { date } of expression.shadow) dates.add(date);
    }
    return [...dates].sort();
  }

  function currentStreak(state, today) {
    if (!isValidDate(today)) return 0;
    const dates = new Set(studiedDates(state));
    let date = dates.has(today) ? today : addDays(today, -1);
    let streak = 0;
    while (dates.has(date)) {
      streak += 1;
      date = addDays(date, -1);
    }
    return streak;
  }

  function goalStatus(state, goalId, today) {
    const goal = state.goals.find(item => item.id === goalId);
    if (!goal || !isValidDate(today)) return null;

    const { title, startDate, days } = goal;
    const endDate = addDays(startDate, days - 1);
    const elapsed = daysBetween(startDate, today);
    const lastCountedDate = today < endDate ? today : endDate;
    const inPeriod = date => date !== null && date >= startDate && date <= lastCountedDate;
    const dates = new Set(studiedDates(state));
    const calendar = Array.from({ length: days }, (_, index) => {
      const date = addDays(startDate, index);
      return { date, studied: date <= today && dates.has(date) };
    });

    const targets = [];
    const { memorize, streak, shadow } = goal.targets;
    if (memorize) {
      const current = state.expressions.filter(expression => inPeriod(expression.memorizedOn)).length;
      targets.push({ key: 'memorize', label: `표현 ${memorize}개 외우기`,
        current, target: memorize, done: current >= memorize });
    }
    if (streak) {
      const current = calendar.filter(day => day.studied).length;
      targets.push({ key: 'streak', label: `${days}일 매일 공부`,
        current, target: days, done: current === days });
    }
    if (shadow) {
      const current = state.expressions.reduce((total, expression) =>
        total + expression.shadow.filter(entry => inPeriod(entry.date)).length, 0);
      targets.push({ key: 'shadow', label: `따라 말하기 ${shadow}회`,
        current, target: shadow, done: current >= shadow });
    }

    let status = 'active';
    if (elapsed < 0) status = 'upcoming';
    else if (targets.length > 0 && targets.every(target => target.done)) status = 'achieved';
    else if (elapsed >= days) status = 'failed';

    return {
      goalId, title, status, startDate, endDate,
      dayNumber: Math.max(0, Math.min(days, elapsed + 1)),
      daysLeft: Math.max(0, Math.min(days, days - elapsed)),
      targets, calendar,
    };
  }

  const api = { emptyState, loadState, extractYoutubeId, addVideo, deleteVideo, markWatched,
    addExpression, updateExpression, deleteExpression, logShadow, answerQuiz,
    checkAnswer, pickQuiz, createGoal, deleteGoal, goalStatus,
    studiedDates, currentStreak, addDays, daysBetween, parseNote, importNote, scriptChunks };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StudyEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
