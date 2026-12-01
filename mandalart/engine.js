(function (root) {
  'use strict';

  const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
  const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
  const ACTION_ID_PATTERN = /^g([1-8])a([1-8])$/;
  const DEFAULT_DAYS = 28;
  const BACKUP_KEYS = ['version', 'core', 'startDate', 'days', 'goals', 'checks', 'notes'];

  function todayString(date = new Date()) {
    const year = String(date.getFullYear()).padStart(4, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function localDate(dateStr) {
    const [year, month, day] = dateStr.split('-').map(Number);
    // The Date constructor otherwise treats years 0–99 as 1900–1999.
    if (year < 100) {
      const date = new Date(year + 400, month - 1, day);
      date.setFullYear(date.getFullYear() - 400);
      return date;
    }
    return new Date(year, month - 1, day);
  }

  function isDateString(value) {
    return typeof value === 'string' && value.length === 10 &&
      DATE_PATTERN.test(value) && todayString(localDate(value)) === value;
  }

  function addDays(dateStr, n) {
    const date = localDate(dateStr);
    date.setDate(date.getDate() + n);
    return todayString(date);
  }

  function weekdayOf(dateStr) {
    return localDate(dateStr).getDay();
  }

  function normalizeDays(days) {
    const value = Number(days);
    return Number.isFinite(value) ? Math.max(7, Math.min(90, Math.trunc(value))) : DEFAULT_DAYS;
  }

  function cleanText(text, limit) {
    return text.trim().slice(0, limit).replace(/[\uD800-\uDBFF]$/u, '').trimEnd();
  }

  function normalizeWeekdays(weekdays = []) {
    const selected = ALL_WEEKDAYS.filter((day) => weekdays.includes(day));
    return selected.length === 0 ? [...ALL_WEEKDAYS] : selected;
  }

  function createEmpty(startDate, days = DEFAULT_DAYS) {
    const goals = Array.from({ length: 8 }, (_, goalIndex) => {
      const id = `g${goalIndex + 1}`;
      const actions = Array.from({ length: 8 }, (_, actionIndex) => ({
        id: `${id}a${actionIndex + 1}`, text: '', routine: false, weekdays: [],
      }));
      return { id, text: '', actions };
    });

    return {
      version: 1,
      core: '',
      startDate: isDateString(startDate) ? startDate : todayString(),
      days: normalizeDays(days),
      goals,
      checks: {},
      notes: {},
    };
  }

  function sampleState(startDate) {
    const examples = [
      [
        '수면',
        '밤 11시 전에 침대에 눕기', '자기 30분 전 휴대폰 내려놓기', '아침 알람 한 개만 맞추기', '기상 후 커튼 열어 햇빛 보기',
        '오후에는 커피 대신 물 마시기', '잠들기 전에 방 온도 낮추기', '주말에도 비슷한 시간에 일어나기', '아침에 잠든 시각을 기록하기',
      ],
      [
        '운동',
        '점심 먹고 동네 20분 걷기', '저녁에 어깨와 목 10분 풀기', '가까운 층까지 계단으로 오르기', '저녁 산책길 하나 정해 두기',
        '다음 날 운동복을 미리 꺼내기', '앉아서 발목을 열 번 돌리기', '주말에 공원 한 바퀴 돌기', '운동한 시간을 달력에 적기',
      ],
      [
        '식사',
        '아침 식사 전에 물 한 컵 마시기', '채소 반찬 한 가지 곁들이기', '다음 날 먹을 과일 미리 씻기', '장 보러 가기 전에 목록 쓰기',
        '남은 반찬을 한 끼 분량씩 담기', '간식은 작은 접시에 덜어 먹기', '식사 중에는 휴대폰 멀리 두기', '주말에 다음 주 메뉴 세 개 정하기',
      ],
      [
        '공부',
        '저녁에 읽던 책 열 쪽 읽기', '새로 배운 내용을 한 줄로 적기', '내일 볼 책에 책갈피 꽂기', '모르는 단어 하나 찾아 적기',
        '공부 시작 전에 타이머 맞추기', '지난주 메모에서 질문 하나 고르기', '읽은 내용을 소리 내어 설명하기', '주말에 공부 시간을 돌아보기',
      ],
      [
        '정리',
        '잠들기 전에 책상 위 비우기', '벗은 옷을 바로 옷걸이에 걸기', '가방 안 영수증을 꺼내 두기', '현관에 나온 신발 한 켤레 넣기',
        '쓰지 않는 파일 하나 정리하기', '냉장고에서 먼저 먹을 음식 꺼내기', '안 쓰는 물건 하나 나눔 상자에 담기', '주말에 침구를 털어 햇볕에 말리기',
      ],
      [
        '마음',
        '저녁에 고마웠던 일 하나 적기', '창밖을 보며 천천히 숨 세 번 쉬기', '걱정을 종이에 쓰고 한 번 접기', '좋아하는 노래 한 곡 끝까지 듣기',
        '기분을 나타내는 단어 하나 적기', '힘들 때 자리를 옮겨 물 마시기', '밖에 나가 바람 소리 잠깐 듣기', '쉬는 시간에 어깨 힘 빼기',
      ],
      [
        '관계',
        '안부가 궁금한 사람에게 연락하기', '도움받은 일에 구체적으로 감사하기', '대화 중 상대의 말을 끝까지 듣기', '가까운 사람과 식사 날짜 정하기',
        '약속 시간 오 분 전에 도착하기', '함께한 사진 한 장 골라 보내기', '가족에게 이번 주 계획 물어보기', '미뤄 둔 답장 하나 보내기',
      ],
      [
        '돈',
        '하루 지출을 저녁에 한 줄로 적기', '장바구니를 결제 전에 다시 보기', '월 구독 서비스 사용 여부 확인하기', '이번 주 식비 한도를 적어 두기',
        '영수증을 항목별로 나눠 보기', '필요한 물건의 가격 두 곳 비교하기', '남은 생활비를 주말에 확인하기', '작은 저축 목표 금액을 정해 두기',
      ],
    ];
    const schedules = {
      g1a1: ALL_WEEKDAYS, g1a2: ALL_WEEKDAYS, g2a1: [1, 3, 5], g2a2: [2, 4],
      g3a1: ALL_WEEKDAYS, g4a1: [1, 2, 3, 4, 5], g5a1: ALL_WEEKDAYS,
      g6a1: ALL_WEEKDAYS, g7a1: [0], g8a1: ALL_WEEKDAYS,
    };

    const state = createEmpty(startDate);
    const goals = state.goals.map((goal, goalIndex) => ({
      ...goal,
      text: examples[goalIndex][0],
      actions: goal.actions.map((action, actionIndex) => ({
        ...action,
        text: examples[goalIndex][actionIndex + 1],
        routine: Object.hasOwn(schedules, action.id),
        weekdays: [...(schedules[action.id] ?? [])],
      })),
    }));
    return { ...state, core: '4주 동안 건강한 생활 리듬 만들기', goals };
  }

  function setCore(state, text) {
    return { ...state, core: cleanText(text, 40) };
  }

  function replaceGoal(state, goalIndex, goal) {
    const goals = state.goals.slice();
    goals[goalIndex] = goal;
    return { ...state, goals };
  }

  function isCellIndex(index) {
    return Number.isInteger(index) && index >= 0 && index < 8;
  }

  function setGoalText(state, goalIndex, text) {
    if (!isCellIndex(goalIndex)) return state;

    return replaceGoal(state, goalIndex, { ...state.goals[goalIndex], text: cleanText(text, 40) });
  }

  function replaceAction(state, goalIndex, actionIndex, action) {
    const goal = state.goals[goalIndex];
    const actions = goal.actions.slice();
    actions[actionIndex] = action;
    return replaceGoal(state, goalIndex, { ...goal, actions });
  }

  function setActionText(state, goalIndex, actionIndex, text) {
    if (!isCellIndex(goalIndex) || !isCellIndex(actionIndex)) return state;

    const action = state.goals[goalIndex].actions[actionIndex];
    const value = cleanText(text, 40);
    const updated = value ? { ...action, text: value } : { ...action, text: '', routine: false, weekdays: [] };
    return replaceAction(state, goalIndex, actionIndex, updated);
  }

  function actionPosition(actionId) {
    const match = typeof actionId === 'string' && actionId.length === 4 && ACTION_ID_PATTERN.exec(actionId);
    return match ? [Number(match[1]) - 1, Number(match[2]) - 1] : null;
  }

  function setRoutine(state, actionId, routine, weekdays) {
    const position = actionPosition(actionId);
    if (!position) return state;

    const [goalIndex, actionIndex] = position;
    const action = state.goals[goalIndex].actions[actionIndex];
    if (!action.text && routine) return state;

    const updated = { ...action, routine, weekdays: routine ? normalizeWeekdays(weekdays) : [] };
    return replaceAction(state, goalIndex, actionIndex, updated);
  }

  function setPeriod(state, startDate, days) {
    if (!isDateString(startDate)) return state;

    return { ...state, startDate, days: normalizeDays(days) };
  }

  function endOfPeriod(state) {
    return addDays(state.startDate, state.days - 1);
  }

  function periodInfo(state, todayStr) {
    const totalDays = state.days;
    const endDate = endOfPeriod(state);
    if (todayStr < state.startDate) {
      return { dayNumber: 0, totalDays, endDate, daysLeft: totalDays, status: 'before' };
    }
    if (todayStr > endDate) {
      return { dayNumber: totalDays, totalDays, endDate, daysLeft: 0, status: 'finished' };
    }

    let dayNumber = 1;
    for (let date = state.startDate; dayNumber < totalDays && date < todayStr; date = addDays(date, 1)) {
      dayNumber += 1;
    }
    return { dayNumber, totalDays, endDate, daysLeft: totalDays - dayNumber, status: 'active' };
  }

  function inPeriod(state, dateStr) {
    return isDateString(dateStr) && dateStr >= state.startDate && dateStr <= endOfPeriod(state);
  }

  function canCheck(state, dateStr, todayStr) {
    return dateStr <= todayStr && inPeriod(state, dateStr);
  }

  function isScheduled(action, weekday) {
    return action.routine && action.weekdays.includes(weekday);
  }

  function toggleCheck(state, dateStr, actionId, todayStr) {
    const position = actionPosition(actionId);
    if (!position || !canCheck(state, dateStr, todayStr)) return state;

    const [goalIndex, actionIndex] = position;
    if (!isScheduled(state.goals[goalIndex].actions[actionIndex], weekdayOf(dateStr))) return state;

    const checks = { ...state.checks };
    const completed = checks[dateStr] ?? [];
    const updated = completed.includes(actionId)
      ? completed.filter((id) => id !== actionId)
      : [...completed, actionId].sort();
    if (updated.length > 0) checks[dateStr] = updated;
    else delete checks[dateStr];
    return { ...state, checks };
  }

  function setNote(state, dateStr, text) {
    if (!isDateString(dateStr)) return state;

    const notes = { ...state.notes };
    const value = cleanText(text, 100);
    if (value) notes[dateStr] = value;
    else delete notes[dateStr];
    return { ...state, notes };
  }

  function routinesFor(state, dateStr) {
    if (!inPeriod(state, dateStr)) return [];

    const weekday = weekdayOf(dateStr);
    const completed = state.checks[dateStr] ?? [];
    const routines = [];
    state.goals.forEach((goal, goalIndex) => {
      goal.actions.forEach((action, actionIndex) => {
        if (isScheduled(action, weekday)) {
          routines.push({
            actionId: action.id, goalIndex, actionIndex, text: action.text,
            goalText: goal.text, done: completed.includes(action.id),
          });
        }
      });
    });
    return routines;
  }

  function rateOf(done, scheduled) {
    return scheduled === 0 ? null : done / scheduled;
  }

  function dayRate(state, dateStr) {
    const routines = routinesFor(state, dateStr);
    const done = routines.filter((routine) => routine.done).length;
    return { done, total: routines.length, rate: rateOf(done, routines.length) };
  }

  function* elapsedDates(state, todayStr) {
    if (!isDateString(state.startDate)) return;

    const endDate = endOfPeriod(state);
    const lastDate = todayStr < endDate ? todayStr : endDate;
    let date = state.startDate;
    for (let dayIndex = 0; dayIndex < state.days && date <= lastDate; dayIndex += 1) {
      yield date;
      date = addDays(date, 1);
    }
  }

  function streak(state, actionId, todayStr) {
    const position = actionPosition(actionId);
    if (!position) return { current: 0, best: 0 };

    const [goalIndex, actionIndex] = position;
    const action = state.goals[goalIndex].actions[actionIndex];
    if (!action.routine) return { current: 0, best: 0 };

    let current = 0;
    let best = 0;
    for (const date of elapsedDates(state, todayStr)) {
      if (!isScheduled(action, weekdayOf(date))) continue;

      if (state.checks[date]?.includes(actionId)) {
        current += 1;
        best = Math.max(best, current);
      } else if (date !== todayStr) {
        current = 0;
      }
    }
    return { current, best };
  }

  function summarizeProgress(state, todayStr, actions) {
    const routines = actions.filter((action) => action.routine);
    let done = 0;
    let scheduled = 0;
    let perfectDays = 0;

    for (const date of elapsedDates(state, todayStr)) {
      const weekday = weekdayOf(date);
      const scheduledToday = routines.filter((action) => isScheduled(action, weekday));
      const checks = state.checks[date] ?? [];
      const doneToday = scheduledToday.filter((action) => checks.includes(action.id)).length;
      done += doneToday;
      scheduled += scheduledToday.length;
      if (scheduledToday.length > 0 && doneToday === scheduledToday.length) perfectDays += 1;
    }
    return { rate: rateOf(done, scheduled), done, scheduled, perfectDays };
  }

  function goalProgress(state, goalIndex, todayStr) {
    return summarizeProgress(state, todayStr, state.goals[goalIndex]?.actions ?? []).rate;
  }

  function actionProgress(state, actionId, todayStr) {
    const position = actionPosition(actionId);
    if (!position) return null;

    const [goalIndex, actionIndex] = position;
    return summarizeProgress(state, todayStr, [state.goals[goalIndex].actions[actionIndex]]).rate;
  }

  function overallProgress(state, todayStr) {
    return summarizeProgress(state, todayStr, state.goals.flatMap((goal) => goal.actions));
  }

  function calendar(state, todayStr) {
    return Array.from({ length: state.days }, (_, index) => {
      const date = addDays(state.startDate, index);
      const { total, rate } = dayRate(state, date);
      let status = 'rest';
      if (total > 0) {
        status = 'past';
        if (date === todayStr) status = 'today';
        if (date > todayStr) status = 'future';
      }
      return { date, weekday: weekdayOf(date), dayNumber: index + 1, status, rate: date > todayStr ? null : rate };
    });
  }

  function serialize(state) {
    return JSON.stringify(state, null, 2);
  }

  function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function validateBackupGoal(goal, goalIndex, errors) {
    const label = `세부 목표 ${goalIndex + 1}`;
    if (!isObject(goal) || (goal.text !== undefined && typeof goal.text !== 'string')) {
      errors.push(`${label}의 형식이 올바르지 않습니다.`);
      return;
    }
    if (goal.actions === undefined) return;
    if (!Array.isArray(goal.actions)) {
      errors.push(`${label}의 실천 행동은 목록이어야 합니다.`);
      return;
    }

    goal.actions.slice(0, 8).forEach((action, actionIndex) => {
      if (!isObject(action) || (action.text !== undefined && typeof action.text !== 'string') ||
          (action.routine !== undefined && typeof action.routine !== 'boolean') ||
          (action.weekdays !== undefined && !Array.isArray(action.weekdays))) {
        errors.push(`${label}의 실천 행동 ${actionIndex + 1}의 형식이 올바르지 않습니다.`);
      }
    });
  }

  function validateBackup(data) {
    if (!isObject(data)) return ['백업의 최상위 항목은 객체여야 합니다.'];
    if (!BACKUP_KEYS.some((key) => Object.hasOwn(data, key))) {
      return ['백업에 만다라트 항목이 하나 이상 있어야 합니다.'];
    }

    const errors = [];
    if (data.version !== undefined && data.version !== 1) errors.push('지원하지 않는 백업 버전입니다.');
    if (data.core !== undefined && typeof data.core !== 'string') errors.push('핵심 목표는 글자여야 합니다.');
    if (data.startDate !== undefined && !isDateString(data.startDate)) errors.push('시작일은 올바른 날짜여야 합니다.');
    if (data.days !== undefined && !Number.isFinite(data.days)) errors.push('도전 기간은 숫자여야 합니다.');

    if (Array.isArray(data.goals)) {
      data.goals.slice(0, 8).forEach((goal, index) => validateBackupGoal(goal, index, errors));
    } else if (data.goals !== undefined) {
      errors.push('세부 목표는 목록이어야 합니다.');
    }

    if (data.checks !== undefined && (!isObject(data.checks) ||
        !Object.entries(data.checks).every(([date, ids]) => isDateString(date) && Array.isArray(ids)))) {
      errors.push('완료 기록은 날짜별 실천 행동 목록이어야 합니다.');
    }
    if (data.notes !== undefined && (!isObject(data.notes) ||
        !Object.entries(data.notes).every(([date, note]) => isDateString(date) && typeof note === 'string'))) {
      errors.push('회고 기록은 날짜별 글자여야 합니다.');
    }
    return errors;
  }

  function parseBackup(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, state: null, errors: ['백업 파일을 JSON으로 읽을 수 없습니다.'] };
    }

    const errors = validateBackup(data);
    if (errors.length > 0) return { ok: false, state: null, errors };

    const state = createEmpty(data.startDate, data.days);
    state.core = cleanText(data.core ?? '', 40);
    state.goals.forEach((goal, goalIndex) => {
      const saved = data.goals?.[goalIndex];
      goal.text = cleanText(saved?.text ?? '', 40);
      goal.actions.forEach((action, actionIndex) => {
        const savedAction = saved?.actions?.[actionIndex];
        action.text = cleanText(savedAction?.text ?? '', 40);
        action.routine = action.text !== '' && savedAction?.routine === true;
        if (action.routine) action.weekdays = normalizeWeekdays(savedAction?.weekdays);
      });
    });

    for (const [date, checks] of Object.entries(data.checks ?? {})) {
      const ids = [...new Set(checks.filter(actionPosition))].sort();
      if (ids.length > 0) state.checks[date] = ids;
    }
    for (const [date, note] of Object.entries(data.notes ?? {})) {
      const value = cleanText(note, 100);
      if (value) state.notes[date] = value;
    }
    return { ok: true, state, errors };
  }

  const api = {
    todayString, addDays, weekdayOf, createEmpty, sampleState, setCore, setGoalText,
    setActionText, setRoutine, setPeriod, periodInfo, canCheck, toggleCheck, setNote,
    routinesFor, dayRate, streak, goalProgress, actionProgress, overallProgress, calendar,
    serialize, parseBackup,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MandalaEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
