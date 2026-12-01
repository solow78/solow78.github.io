(function () {
  'use strict';

  const E = window.FocusEngine;
  const fatalBanner = document.getElementById('fatal-banner');
  const appMain = document.getElementById('app-main');

  if (!E) {
    if (fatalBanner) {
      fatalBanner.textContent = 'focus-engine.js를 불러오지 못했어요';
      fatalBanner.hidden = false;
    }
    if (appMain) {
      appMain.hidden = true;
    }
    return;
  }

  const STORAGE_KEY = 'focus-gym-v1';
  const BROKEN_KEY = 'focus-gym-v1-broken';
  const TIMER_KEY = 'focus-gym-v1-timer';
  const LAST_SAVED_TOKEN_KEY = 'focus-gym-v1-last-saved-token';
  const BASE_TITLE = document.title || '집중 훈련장';

  const KIND_LABELS = {
    schulte: '슐테 표',
    stroop: '스트룹',
    nback: 'N-back',
  };

  let storageWarned = false;
  let storageWriteLocked = false;
  let unquarantinedRaw = null;
  let toastTimerId = null;
  let titleResetTimerId = null;
  let midnightTimerId = null;
  let sessionSeq = 0;
  const savedFocusTokens = new Set();

  let todayStr = E.todayString();
  let state = E.createEmpty();

  // 훈련 실행 상태
  let currentTrainMode = null; // 'schulte' | 'stroop' | 'nback' | null
  let lastFinishedKind = null;
  let schulteGame = null;
  let schulteIntervalId = null;

  let stroopList = [];
  let stroopAnswers = [];
  let stroopIdx = 0;
  let stroopAwaiting = false;
  let stroopShownAt = 0;
  let stroopTimeoutId = null;
  let stroopGapTimerId = null;
  let stroopKeyHandler = null;

  let nbackN = 2;
  let nbackSeq = [];
  let nbackResponses = [];
  let nbackIdx = 0;
  let nbackRunning = false;
  let nbackPressedThisStep = false;
  let nbackHideTimerId = null;
  let nbackStepTimerId = null;
  let nbackKeyHandler = null;

  // 집중 세션 상태
  let activeFocus = null; // { sessionToken, timer, task, distractions, plannedMin, pending }
  let pendingFocusResult = null; // { sessionToken, task, plannedMin, actualMin, distractions, completed }
  let focusIntervalId = null;

  // --- DOM 참조 ---

  function $(id) {
    return document.getElementById(id);
  }

  const dom = {
    headerToday: $('header-today'),
    storageBanner: $('storage-banner'),
    toastBanner: $('toast-banner'),
    tabButtons: Array.from(document.querySelectorAll('.tab-btn[role="tab"]')),
    panels: {
      train: $('panel-train'),
      focus: $('panel-focus'),
      records: $('panel-records'),
      settings: $('panel-settings'),
    },

    // 훈련 메뉴
    trainMenu: $('train-menu'),
    cardSchulteMeta: $('card-schulte-meta'),
    cardSchulteToday: $('card-schulte-today'),
    cardSchulteBest: $('card-schulte-best'),
    startSchulteBtn: $('start-schulte-btn'),

    cardStroopMeta: $('card-stroop-meta'),
    cardStroopToday: $('card-stroop-today'),
    cardStroopBest: $('card-stroop-best'),
    startStroopBtn: $('start-stroop-btn'),

    cardNbackMeta: $('card-nback-meta'),
    cardNbackToday: $('card-nback-today'),
    cardNbackBest: $('card-nback-best'),
    startNbackBtn: $('start-nback-btn'),

    // 슐테
    schulteStage: $('schulte-stage'),
    schulteNext: $('schulte-next'),
    schulteElapsed: $('schulte-elapsed'),
    schulteErrors: $('schulte-errors'),
    schulteQuitBtn: $('schulte-quit-btn'),
    schulteGrid: $('schulte-grid'),

    // 스트룹
    stroopStage: $('stroop-stage'),
    stroopProgress: $('stroop-progress'),
    stroopQuitBtn: $('stroop-quit-btn'),
    stroopWord: $('stroop-word'),
    stroopChoices: $('stroop-choices'),

    // N-back
    nbackIntro: $('nback-intro'),
    nbackIntroTitle: $('nback-intro-title'),
    nbackIntroRule: $('nback-intro-rule'),
    nbackIntroBackBtn: $('nback-intro-back-btn'),
    nbackBeginBtn: $('nback-begin-btn'),

    nbackStage: $('nback-stage'),
    nbackLevelLabel: $('nback-level-label'),
    nbackProgress: $('nback-progress'),
    nbackQuitBtn: $('nback-quit-btn'),
    nbackLetter: $('nback-letter'),
    nbackMatchBtn: $('nback-match-btn'),

    // 훈련 결과
    trainResult: $('train-result'),
    resultTitle: $('result-title'),
    resultBestBadge: $('result-best-badge'),
    resultScoreValue: $('result-score-value'),
    resultDetails: $('result-details'),
    resultExtraNote: $('result-extra-note'),
    resultRetryBtn: $('result-retry-btn'),
    resultBackBtn: $('result-back-btn'),

    // 집중 탭
    focusSetup: $('focus-setup'),
    focusSetupForm: $('focus-setup-form'),
    focusTaskInput: $('focus-task-input'),
    focusMinInput: $('focus-min-input'),
    focusRunning: $('focus-running'),
    focusActiveTask: $('focus-active-task'),
    focusTimeDisplay: $('focus-time-display'),
    focusProgressBar: $('focus-progress-bar'),
    focusProgressFill: $('focus-progress-fill'),
    focusStatusText: $('focus-status-text'),
    focusDistractionBtn: $('focus-distraction-btn'),
    focusDistractionCount: $('focus-distraction-count'),
    focusPauseBtn: $('focus-pause-btn'),
    focusStopBtn: $('focus-stop-btn'),

    focusRating: $('focus-rating'),
    focusRatingTitle: $('focus-rating-title'),
    focusRatingSummary: $('focus-rating-summary'),
    ratingButtons: Array.from(document.querySelectorAll('.rating-btn')),
    focusSkipRatingBtn: $('focus-skip-rating-btn'),

    // 기록 탭
    recordsEmpty: $('records-empty'),
    recordsContent: $('records-content'),
    statStreakCurrent: $('stat-streak-current'),
    statStreakBest: $('stat-streak-best'),
    statTodayFocus: $('stat-today-focus'),
    statTodayTrainings: $('stat-today-trainings'),
    statTodayDistractions: $('stat-today-distractions'),
    statDistractionRate: $('stat-distraction-rate'),
    pbSchulte: $('pb-schulte'),
    pbStroop: $('pb-stroop'),
    pbNback: $('pb-nback'),
    trendRangeSchulte: $('trend-range-schulte'),
    trendRangeStroop: $('trend-range-stroop'),
    trendRangeNback: $('trend-range-nback'),
    trendChartSchulte: $('trend-chart-schulte'),
    trendChartStroop: $('trend-chart-stroop'),
    trendChartNback: $('trend-chart-nback'),
    recentSessionsList: $('recent-sessions-list'),

    // 설정 탭
    settingsForm: $('settings-form'),
    settingSessionMin: $('setting-session-min'),
    settingSchulteSize: $('setting-schulte-size'),
    settingStroopCount: $('setting-stroop-count'),
    settingNback: $('setting-nback'),
    settingNbackLength: $('setting-nback-length'),
    btnLoadSample: $('btn-load-sample'),
    btnExportBackup: $('btn-export-backup'),
    importFileInput: $('import-file-input'),
    btnClearAll: $('btn-clear-all'),
    importErrors: $('import-errors'),
  };

  // --- 배너·저장소 ---

  function warnStorageOnce() {
    if (storageWarned) return;
    storageWarned = true;
    dom.storageBanner.textContent = '저장하지 못했어요';
    dom.storageBanner.hidden = false;
  }

  function showToast(message) {
    if (toastTimerId !== null) {
      clearTimeout(toastTimerId);
    }
    dom.toastBanner.textContent = message;
    dom.toastBanner.hidden = false;
    toastTimerId = setTimeout(function () {
      dom.toastBanner.hidden = true;
      toastTimerId = null;
    }, 3200);
  }

  function makeSessionToken(startedAt, plannedMs) {
    sessionSeq += 1;
    return String(startedAt) + '-' + String(plannedMs) + '-' + String(sessionSeq);
  }

  function tryQuarantineBroken() {
    if (!storageWriteLocked || unquarantinedRaw === null) return true;
    try {
      window.localStorage.setItem(BROKEN_KEY, unquarantinedRaw);
      storageWriteLocked = false;
      unquarantinedRaw = null;
      return true;
    } catch (_e) {
      warnStorageOnce();
      return false;
    }
  }

  function loadState() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (_e) {
      warnStorageOnce();
      return E.createEmpty();
    }

    if (raw === null) {
      return E.createEmpty();
    }

    const parsed = E.parseBackup(raw);
    if (parsed.ok) {
      return parsed.state;
    }

    // 손상된 데이터는 별도 키로 옮긴 뒤에만 원본 키를 덮을 수 있게 허용
    try {
      window.localStorage.setItem(BROKEN_KEY, raw);
    } catch (_e) {
      storageWriteLocked = true;
      unquarantinedRaw = raw;
      warnStorageOnce();
      return E.createEmpty();
    }

    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (_e) {
      warnStorageOnce();
    }
    showToast('저장된 데이터가 손상되어 새 기록으로 시작합니다.');
    return E.createEmpty();
  }

  function saveState() {
    if (!tryQuarantineBroken()) {
      return false;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, E.serialize(state));
      return true;
    } catch (_e) {
      warnStorageOnce();
      return false;
    }
  }

  function markTokenSaved(token) {
    if (!token) return;
    savedFocusTokens.add(token);
    try {
      window.localStorage.setItem(LAST_SAVED_TOKEN_KEY, token);
    } catch (_e) {
      // 보조 키 쓰기 실패는 무시
    }
  }

  function isTokenAlreadySaved(token) {
    if (!token) return false;
    if (savedFocusTokens.has(token)) return true;
    try {
      return window.localStorage.getItem(LAST_SAVED_TOKEN_KEY) === token;
    } catch (_e) {
      return false;
    }
  }

  function saveActiveTimer() {
    if (!activeFocus) return false;
    try {
      window.localStorage.setItem(TIMER_KEY, JSON.stringify(activeFocus));
      return true;
    } catch (_e) {
      warnStorageOnce();
      return false;
    }
  }

  function clearActiveTimer() {
    try {
      window.localStorage.removeItem(TIMER_KEY);
      return true;
    } catch (_e) {
      warnStorageOnce();
      return false;
    }
  }

  function isPlainObject(val) {
    return val !== null && typeof val === 'object' && !Array.isArray(val);
  }

  function isValidPendingResult(p) {
    if (!isPlainObject(p)) return false;
    if (typeof p.task !== 'string') return false;
    if (!Number.isInteger(p.plannedMin) || p.plannedMin < 1 || p.plannedMin > 180) return false;
    if (typeof p.actualMin !== 'number' || !Number.isFinite(p.actualMin) || p.actualMin < 0) return false;
    if (!Number.isInteger(p.distractions) || p.distractions < 0) return false;
    if (typeof p.completed !== 'boolean') return false;
    return true;
  }

  function loadActiveTimer() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(TIMER_KEY);
    } catch (_e) {
      warnStorageOnce();
      return null;
    }
    if (!raw) return null;

    let data;
    try {
      data = JSON.parse(raw);
    } catch (_e) {
      clearActiveTimer();
      return null;
    }

    if (!isPlainObject(data)) {
      clearActiveTimer();
      return null;
    }

    const token = typeof data.sessionToken === 'string' && data.sessionToken.length > 0
      ? data.sessionToken
      : '';

    if (data.saved === true || isTokenAlreadySaved(token)) {
      clearActiveTimer();
      return null;
    }

    if (
      !isPlainObject(data.timer) ||
      !Number.isInteger(data.plannedMin) ||
      data.plannedMin < 1 ||
      data.plannedMin > 180 ||
      data.timer.plannedMs !== data.plannedMin * 60000 ||
      typeof data.timer.startedAt !== 'number' ||
      !Number.isFinite(data.timer.startedAt) ||
      typeof data.timer.pausedTotal !== 'number' ||
      !Number.isFinite(data.timer.pausedTotal) ||
      data.timer.pausedTotal < 0 ||
      (data.timer.pausedAt !== null &&
        (typeof data.timer.pausedAt !== 'number' || !Number.isFinite(data.timer.pausedAt))) ||
      typeof data.task !== 'string' ||
      !Number.isInteger(data.distractions) ||
      data.distractions < 0
    ) {
      clearActiveTimer();
      return null;
    }

    let pending = null;
    if (data.pending !== null && data.pending !== undefined) {
      if (!isValidPendingResult(data.pending)) {
        clearActiveTimer();
        return null;
      }
      pending = {
        task: data.pending.task,
        plannedMin: data.pending.plannedMin,
        actualMin: data.pending.actualMin,
        distractions: data.pending.distractions,
        completed: data.pending.completed,
      };
    }

    return {
      sessionToken: token || makeSessionToken(data.timer.startedAt, data.timer.plannedMs),
      timer: {
        plannedMs: data.timer.plannedMs,
        startedAt: data.timer.startedAt,
        pausedAt: data.timer.pausedAt,
        pausedTotal: data.timer.pausedTotal,
      },
      task: data.task.trim().slice(0, 60),
      distractions: data.distractions,
      plannedMin: data.plannedMin,
      pending: pending,
    };
  }

  // --- 날짜 & 탭 ---

  function getCurrentToday() {
    const cur = E.todayString();
    if (cur !== todayStr) {
      todayStr = cur;
    }
    dom.headerToday.textContent = todayStr;
    return todayStr;
  }

  function scheduleMidnightRefresh() {
    if (midnightTimerId !== null) {
      clearTimeout(midnightTimerId);
      midnightTimerId = null;
    }
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 100);
    const delay = Math.max(1000, nextMidnight.getTime() - now.getTime());
    midnightTimerId = setTimeout(function () {
      midnightTimerId = null;
      getCurrentToday();
      renderTrainCards();
      renderRecords();
      scheduleMidnightRefresh();
    }, delay);
  }

  function switchTab(tabName) {
    if (currentTrainMode !== null && tabName !== 'train') {
      stopAllTrainings();
      showTrainView('menu');
    }

    for (let i = 0; i < dom.tabButtons.length; i++) {
      const btn = dom.tabButtons[i];
      const active = btn.dataset.tab === tabName;
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }

    const keys = Object.keys(dom.panels);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      dom.panels[k].hidden = k !== tabName;
    }

    if (tabName === 'train') {
      renderTrainCards();
      if (!dom.nbackIntro.hidden) {
        updateNbackIntroText();
      }
    } else if (tabName === 'focus') {
      if (!activeFocus && !pendingFocusResult) {
        dom.focusMinInput.value = String(state.settings.sessionMin);
      }
    } else if (tabName === 'records') {
      renderRecords();
    } else if (tabName === 'settings') {
      renderSettingsForm();
    }
  }

  function setupTabs() {
    for (let i = 0; i < dom.tabButtons.length; i++) {
      const btn = dom.tabButtons[i];
      btn.addEventListener('click', function () {
        switchTab(btn.dataset.tab);
      });
      btn.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const nextIdx = (i + dir + dom.tabButtons.length) % dom.tabButtons.length;
        dom.tabButtons[nextIdx].focus();
        switchTab(dom.tabButtons[nextIdx].dataset.tab);
      });
    }
  }

  // --- 훈련 공통 ---

  function stopAllTrainings() {
    currentTrainMode = null;

    if (schulteIntervalId !== null) {
      clearInterval(schulteIntervalId);
      schulteIntervalId = null;
    }
    schulteGame = null;

    if (stroopTimeoutId !== null) {
      clearTimeout(stroopTimeoutId);
      stroopTimeoutId = null;
    }
    if (stroopGapTimerId !== null) {
      clearTimeout(stroopGapTimerId);
      stroopGapTimerId = null;
    }
    if (stroopKeyHandler) {
      document.removeEventListener('keydown', stroopKeyHandler);
      stroopKeyHandler = null;
    }
    stroopAwaiting = false;

    if (nbackHideTimerId !== null) {
      clearTimeout(nbackHideTimerId);
      nbackHideTimerId = null;
    }
    if (nbackStepTimerId !== null) {
      clearTimeout(nbackStepTimerId);
      nbackStepTimerId = null;
    }
    if (nbackKeyHandler) {
      document.removeEventListener('keydown', nbackKeyHandler);
      nbackKeyHandler = null;
    }
    nbackRunning = false;
  }

  function showTrainView(view) {
    dom.trainMenu.hidden = view !== 'menu';
    dom.schulteStage.hidden = view !== 'schulte';
    dom.stroopStage.hidden = view !== 'stroop';
    dom.nbackIntro.hidden = view !== 'nback-intro';
    dom.nbackStage.hidden = view !== 'nback';
    dom.trainResult.hidden = view !== 'result';
  }

  function renderTrainCards() {
    const today = getCurrentToday();
    const summary = E.dailySummary(state, today);
    const pbSchulte = E.personalBest(state, 'schulte');
    const pbStroop = E.personalBest(state, 'stroop');
    const pbNback = E.personalBest(state, 'nback');

    dom.cardSchulteMeta.textContent = state.settings.schulteSize + '×' + state.settings.schulteSize;
    dom.cardSchulteToday.textContent = summary.best.schulte === null ? '-' : summary.best.schulte + '점';
    dom.cardSchulteBest.textContent = pbSchulte === null ? '-' : pbSchulte.score + '점';

    dom.cardStroopMeta.textContent = state.settings.stroopCount + '문항';
    dom.cardStroopToday.textContent = summary.best.stroop === null ? '-' : summary.best.stroop + '점';
    dom.cardStroopBest.textContent = pbStroop === null ? '-' : pbStroop.score + '점';

    dom.cardNbackMeta.textContent = 'N = ' + state.settings.nback;
    dom.cardNbackToday.textContent = summary.best.nback === null ? '-' : summary.best.nback + '점';
    dom.cardNbackBest.textContent = pbNback === null ? '-' : pbNback.score + '점';
  }

  function showTrainResult(kind, score, items, isNewBest, extraNote) {
    lastFinishedKind = kind;
    dom.resultTitle.textContent = KIND_LABELS[kind] + ' 완료';
    dom.resultBestBadge.hidden = !isNewBest;
    dom.resultScoreValue.textContent = String(score) + '점';

    dom.resultDetails.textContent = '';
    for (let i = 0; i < items.length; i++) {
      const wrap = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = items[i].label;
      dd.textContent = items[i].value;
      wrap.appendChild(dt);
      wrap.appendChild(dd);
      dom.resultDetails.appendChild(wrap);
    }

    if (extraNote) {
      dom.resultExtraNote.textContent = extraNote;
      dom.resultExtraNote.hidden = false;
    } else {
      dom.resultExtraNote.hidden = true;
    }

    showTrainView('result');
    renderTrainCards();
    renderRecords();
  }

  // --- 1-1. 슐테 표 ---

  function startSchulte() {
    stopAllTrainings();
    currentTrainMode = 'schulte';
    const now = Date.now();
    schulteGame = E.createSchulte(state.settings.schulteSize, now, now);

    dom.schulteNext.textContent = String(schulteGame.next);
    dom.schulteElapsed.textContent = '0.0초';
    dom.schulteErrors.textContent = '0';

    dom.schulteGrid.style.setProperty('--grid-size', String(schulteGame.size));
    dom.schulteGrid.textContent = '';

    for (let i = 0; i < schulteGame.board.length; i++) {
      const num = schulteGame.board[i];
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'schulte-cell';
      cell.textContent = String(num);
      cell.dataset.num = String(num);
      cell.addEventListener('click', function () {
        handleSchulteTap(num, cell);
      });
      dom.schulteGrid.appendChild(cell);
    }

    showTrainView('schulte');

    schulteIntervalId = setInterval(function () {
      if (!schulteGame || schulteGame.done) return;
      const sec = (Date.now() - schulteGame.startedAt) / 1000;
      dom.schulteElapsed.textContent = sec.toFixed(1) + '초';
    }, 100);
  }

  function handleSchulteTap(num, cell) {
    if (!schulteGame || schulteGame.done) return;
    const prevNext = schulteGame.next;
    const nextGame = E.schulteTap(schulteGame, num, Date.now());
    schulteGame = nextGame;

    if (nextGame.next > prevNext) {
      cell.classList.add('cell-done');
      cell.disabled = true;
    } else {
      cell.classList.remove('cell-wrong');
      void cell.offsetWidth;
      cell.classList.add('cell-wrong');
      setTimeout(function () {
        cell.classList.remove('cell-wrong');
      }, 280);
    }

    dom.schulteErrors.textContent = String(nextGame.errors);

    if (nextGame.done) {
      if (schulteIntervalId !== null) {
        clearInterval(schulteIntervalId);
        schulteIntervalId = null;
      }
      currentTrainMode = null;

      const res = E.schulteResult(nextGame);
      const prevBest = E.personalBest(state, 'schulte');
      const isNewBest = prevBest === null || res.score > prevBest.score;

      state = E.addTraining(state, {
        kind: 'schulte',
        date: getCurrentToday(),
        score: res.score,
        detail: res,
      });
      saveState();

      showTrainResult(
        'schulte',
        res.score,
        [
          { label: '걸린 시간', value: (res.ms / 1000).toFixed(1) + '초' },
          { label: '틀린 횟수', value: res.errors + '회' },
          { label: '표 크기', value: res.size + '×' + res.size },
        ],
        isNewBest,
        ''
      );
    } else {
      dom.schulteNext.textContent = String(nextGame.next);
    }
  }

  // --- 1-2. 스트룹 ---

  function buildStroopButtons() {
    dom.stroopChoices.textContent = '';
    for (let i = 0; i < E.COLORS.length; i++) {
      const color = E.COLORS[i];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'stroop-choice-btn';
      btn.dataset.colorKey = color.key;

      const hint = document.createElement('span');
      hint.className = 'key-hint';
      hint.textContent = String(i + 1);

      const label = document.createElement('span');
      label.textContent = color.label;

      btn.appendChild(hint);
      btn.appendChild(label);
      btn.addEventListener('click', function () {
        if (!stroopAwaiting) return;
        recordStroopAnswer(color.key, Date.now() - stroopShownAt);
      });
      dom.stroopChoices.appendChild(btn);
    }
  }

  function findColorByKey(key) {
    for (let i = 0; i < E.COLORS.length; i++) {
      if (E.COLORS[i].key === key) return E.COLORS[i];
    }
    return E.COLORS[0];
  }

  function startStroop() {
    stopAllTrainings();
    currentTrainMode = 'stroop';
    stroopList = E.stroopTrials(state.settings.stroopCount, Date.now());
    stroopAnswers = [];
    stroopIdx = 0;
    stroopAwaiting = false;

    stroopKeyHandler = function (e) {
      if (currentTrainMode !== 'stroop' || !stroopAwaiting) return;
      const idx = ['1', '2', '3', '4'].indexOf(e.key);
      if (idx === -1) return;
      e.preventDefault();
      recordStroopAnswer(E.COLORS[idx].key, Date.now() - stroopShownAt);
    };
    document.addEventListener('keydown', stroopKeyHandler);

    showTrainView('stroop');
    showNextStroopTrial();
  }

  function showNextStroopTrial() {
    if (currentTrainMode !== 'stroop') return;
    if (stroopIdx >= stroopList.length) {
      finishStroop();
      return;
    }

    const trial = stroopList[stroopIdx];
    const wordObj = findColorByKey(trial.word);
    const inkObj = findColorByKey(trial.ink);

    dom.stroopProgress.textContent = (stroopIdx + 1) + ' / ' + stroopList.length;
    dom.stroopWord.textContent = wordObj.label;
    dom.stroopWord.style.color = inkObj.hex;

    stroopShownAt = Date.now();
    stroopAwaiting = true;

    stroopTimeoutId = setTimeout(function () {
      recordStroopAnswer(null, 3000);
    }, 3000);
  }

  function recordStroopAnswer(choice, elapsedMs) {
    if (!stroopAwaiting || currentTrainMode !== 'stroop') return;
    stroopAwaiting = false;
    if (stroopTimeoutId !== null) {
      clearTimeout(stroopTimeoutId);
      stroopTimeoutId = null;
    }

    const elapsed = elapsedMs === undefined ? Date.now() - stroopShownAt : elapsedMs;
    const timedOut = choice === null || elapsed >= 3000;
    stroopAnswers.push({
      choice: timedOut ? null : choice,
      ms: timedOut ? 3000 : Math.max(1, elapsed),
    });
    dom.stroopWord.textContent = '';

    stroopGapTimerId = setTimeout(function () {
      stroopGapTimerId = null;
      stroopIdx += 1;
      showNextStroopTrial();
    }, 300);
  }

  function finishStroop() {
    const trialsCopy = stroopList.slice();
    const answersCopy = stroopAnswers.slice();
    stopAllTrainings();

    const res = E.stroopScore(trialsCopy, answersCopy);
    const prevBest = E.personalBest(state, 'stroop');
    const isNewBest = prevBest === null || res.score > prevBest.score;

    state = E.addTraining(state, {
      kind: 'stroop',
      date: getCurrentToday(),
      score: res.score,
      detail: res,
    });
    saveState();

    const interfText =
      res.interferenceMs === null
        ? '-'
        : (res.interferenceMs > 0 ? '+' : '') + res.interferenceMs + 'ms';

    showTrainResult(
      'stroop',
      res.score,
      [
        { label: '정답률', value: res.accuracy + '% (' + res.correct + '/' + res.total + ')' },
        { label: '평균 반응', value: res.avgMs === null ? '-' : res.avgMs + 'ms' },
        { label: '간섭 효과', value: interfText },
      ],
      isNewBest,
      ''
    );
  }

  // --- 1-3. N-back ---

  function updateNbackIntroText() {
    const n = state.settings.nback;
    dom.nbackIntroTitle.textContent = '이번 판 N = ' + n;
    dom.nbackIntroRule.textContent = n + '개 전에 나온 글자와 같으면 "같다"를 누르세요.';
  }

  function openNbackIntro() {
    stopAllTrainings();
    updateNbackIntroText();
    showTrainView('nback-intro');
  }

  function startNback() {
    stopAllTrainings();
    currentTrainMode = 'nback';
    nbackN = state.settings.nback;
    nbackSeq = E.nbackSequence(nbackN, state.settings.nbackLength, Date.now());
    nbackResponses = new Array(nbackSeq.length).fill(false);
    nbackIdx = 0;
    nbackRunning = true;
    nbackPressedThisStep = false;

    dom.nbackLevelLabel.textContent = 'N = ' + nbackN;
    showTrainView('nback');

    nbackKeyHandler = function (e) {
      if (!nbackRunning || currentTrainMode !== 'nback') return;
      if (e.code !== 'Space' && e.key !== ' ') return;

      const target = e.target;
      if (
        target &&
        target !== dom.nbackMatchBtn &&
        typeof target.closest === 'function' &&
        target.closest('button, a, input, textarea, select, [role="tab"], [role="button"]')
      ) {
        return;
      }

      e.preventDefault();
      if (e.repeat) return;
      pressNbackMatch();
    };
    document.addEventListener('keydown', nbackKeyHandler);

    runNbackStep();
  }

  function pressNbackMatch() {
    if (!nbackRunning || nbackPressedThisStep) return;
    nbackPressedThisStep = true;
    nbackResponses[nbackIdx] = true;
    dom.nbackMatchBtn.classList.add('is-pressed');
    dom.nbackMatchBtn.setAttribute('aria-pressed', 'true');
  }

  function runNbackStep() {
    if (!nbackRunning || currentTrainMode !== 'nback') return;
    if (nbackIdx >= nbackSeq.length) {
      finishNback();
      return;
    }

    nbackPressedThisStep = false;
    dom.nbackMatchBtn.classList.remove('is-pressed');
    dom.nbackMatchBtn.setAttribute('aria-pressed', 'false');
    dom.nbackProgress.textContent = (nbackIdx + 1) + ' / ' + nbackSeq.length;
    dom.nbackLetter.textContent = nbackSeq[nbackIdx];

    nbackHideTimerId = setTimeout(function () {
      dom.nbackLetter.textContent = '';
    }, 1500);

    nbackStepTimerId = setTimeout(function () {
      nbackIdx += 1;
      runNbackStep();
    }, 2000);
  }

  function finishNback() {
    const seqCopy = nbackSeq.slice();
    const resCopy = nbackResponses.slice();
    const usedN = nbackN;
    stopAllTrainings();

    const res = E.nbackScore(seqCopy, usedN, resCopy);
    const detail = Object.assign({ n: usedN }, res);
    const prevBest = E.personalBest(state, 'nback');
    const isNewBest = prevBest === null || res.score > prevBest.score;

    state = E.addTraining(state, {
      kind: 'nback',
      date: getCurrentToday(),
      score: res.score,
      detail: detail,
    });
    saveState();
    renderSettingsForm();

    showTrainResult(
      'nback',
      res.score,
      [
        { label: '적중 (Hit)', value: res.hits + '회' },
        { label: '놓침 (Miss)', value: res.misses + '회' },
        { label: '오경보', value: res.falseAlarms + '회' },
        { label: '정확도', value: res.accuracy + '%' },
      ],
      isNewBest,
      '다음 판 N = ' + state.settings.nback
    );
  }

  // --- 2. 집중 탭 ---

  function formatMmSs(ms) {
    const totalSec = Math.ceil(Math.max(0, ms) / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return String(min).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
  }

  function showFocusView(view) {
    dom.focusSetup.hidden = view !== 'setup';
    dom.focusRunning.hidden = view !== 'running';
    dom.focusRating.hidden = view !== 'rating';
  }

  function stopFocusInterval() {
    if (focusIntervalId !== null) {
      clearInterval(focusIntervalId);
      focusIntervalId = null;
    }
  }

  function restoreDocumentTitle() {
    if (titleResetTimerId !== null) {
      clearTimeout(titleResetTimerId);
      titleResetTimerId = null;
    }
    document.title = BASE_TITLE;
  }

  function flashFinishedTitle() {
    restoreDocumentTitle();
    document.title = '⏰ 끝! ' + BASE_TITLE;
    titleResetTimerId = setTimeout(function () {
      document.title = BASE_TITLE;
      titleResetTimerId = null;
    }, 10000);
  }

  function startFocusTimerLoop() {
    stopFocusInterval();
    tickFocusTimer();
    if (activeFocus && !pendingFocusResult) {
      focusIntervalId = setInterval(tickFocusTimer, 1000);
    }
  }

  function openFocusRating(resultObj, persistPending) {
    stopFocusInterval();
    const token = activeFocus ? activeFocus.sessionToken : '';
    pendingFocusResult = Object.assign({ sessionToken: token }, resultObj);
    if (activeFocus && persistPending !== false) {
      activeFocus.pending = {
        task: resultObj.task,
        plannedMin: resultObj.plannedMin,
        actualMin: resultObj.actualMin,
        distractions: resultObj.distractions,
        completed: resultObj.completed,
      };
      saveActiveTimer();
    }

    dom.focusRatingTitle.textContent = resultObj.completed ? '집중 세션 완료!' : '집중 세션 중단';
    dom.focusRatingSummary.textContent = '';
    if (resultObj.task) {
      const taskSpan = document.createElement('div');
      taskSpan.textContent = '「' + resultObj.task + '」';
      dom.focusRatingSummary.appendChild(taskSpan);
    }
    const statSpan = document.createElement('div');
    statSpan.textContent =
      resultObj.actualMin +
      '분 / ' +
      resultObj.plannedMin +
      '분 · 딴생각 ' +
      resultObj.distractions +
      '회';
    dom.focusRatingSummary.appendChild(statSpan);
    showFocusView('rating');
  }

  function finishOrStopFocus(nowMs) {
    if (!activeFocus || pendingFocusResult) return;
    const done = E.isTimerDone(activeFocus.timer, nowMs);
    const resultObj = {
      task: activeFocus.task,
      plannedMin: activeFocus.plannedMin,
      actualMin: E.elapsedMin(activeFocus.timer, nowMs),
      distractions: activeFocus.distractions,
      completed: done,
    };
    if (done) {
      flashFinishedTitle();
    }
    openFocusRating(resultObj, true);
  }

  function tickFocusTimer() {
    if (!activeFocus || pendingFocusResult) return;
    const now = Date.now();
    const rem = E.remainingMs(activeFocus.timer, now);
    const el = E.elapsedMs(activeFocus.timer, now);
    const pct = Math.min(100, Math.max(0, Math.round((el / activeFocus.timer.plannedMs) * 100)));

    dom.focusActiveTask.textContent = activeFocus.task || '(할 일 없음)';
    dom.focusTimeDisplay.textContent = formatMmSs(rem);
    dom.focusProgressFill.style.width = pct + '%';
    dom.focusProgressBar.setAttribute('aria-valuenow', String(pct));
    dom.focusDistractionCount.textContent = String(activeFocus.distractions);

    const isPaused = activeFocus.timer.pausedAt !== null;
    dom.focusPauseBtn.textContent = isPaused ? '계속' : '일시정지';
    dom.focusStatusText.textContent = isPaused ? '일시정지됨' : '집중 중';

    if (E.isTimerDone(activeFocus.timer, now)) {
      finishOrStopFocus(now);
    }
  }

  function finalizeFocusSession(rating) {
    if (!pendingFocusResult) return;
    const r = pendingFocusResult;
    const token = r.sessionToken || (activeFocus && activeFocus.sessionToken) || '';

    if (isTokenAlreadySaved(token)) {
      if (!clearActiveTimer()) {
        try {
          window.localStorage.setItem(TIMER_KEY, JSON.stringify({ saved: true, sessionToken: token }));
        } catch (_e) {
          // ignore
        }
      }
      activeFocus = null;
      pendingFocusResult = null;
      restoreDocumentTitle();
      dom.focusTaskInput.value = '';
      dom.focusMinInput.value = String(state.settings.sessionMin);
      showFocusView('setup');
      return;
    }

    const prevState = state;
    state = E.addSession(state, {
      date: getCurrentToday(),
      task: r.task,
      plannedMin: r.plannedMin,
      actualMin: r.actualMin,
      distractions: r.distractions,
      rating: rating,
      completed: r.completed,
    });

    if (!saveState()) {
      state = prevState;
      return;
    }

    markTokenSaved(token);
    if (!clearActiveTimer()) {
      try {
        window.localStorage.setItem(TIMER_KEY, JSON.stringify({ saved: true, sessionToken: token }));
      } catch (_e) {
        // ignore
      }
    }

    activeFocus = null;
    pendingFocusResult = null;
    restoreDocumentTitle();

    dom.focusTaskInput.value = '';
    dom.focusMinInput.value = String(state.settings.sessionMin);
    showFocusView('setup');
    showToast('집중 세션이 저장되었어요.');
    renderTrainCards();
    renderRecords();
  }

  function restoreFocusSessionIfAny() {
    const saved = loadActiveTimer();
    if (!saved) {
      dom.focusMinInput.value = String(state.settings.sessionMin);
      showFocusView('setup');
      return;
    }
    activeFocus = saved;
    if (saved.pending) {
      openFocusRating(saved.pending, false);
      return;
    }
    showFocusView('running');
    startFocusTimerLoop();
  }

  // --- 3. 기록 탭 ---

  function renderTrendChart(kind, chartEl, rangeEl, today) {
    const points = E.trend(state, kind, today, 14);
    if (points.length > 0) {
      rangeEl.textContent = points[0].date.slice(5) + ' ~ ' + points[points.length - 1].date.slice(5);
    } else {
      rangeEl.textContent = '';
    }

    let maxVal = 0;
    for (let i = 0; i < points.length; i++) {
      if (points[i].best !== null && points[i].best > maxVal) {
        maxVal = points[i].best;
      }
    }

    chartEl.textContent = '';
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const slot = document.createElement('div');
      slot.className = 'bar-slot';

      const bar = document.createElement('div');
      if (p.best === null) {
        bar.className = 'bar-empty';
        bar.title = p.date + ': 기록 없음';
      } else {
        bar.className = 'bar-fill';
        const pct = maxVal === 0 ? 15 : Math.max(12, Math.round((p.best / maxVal) * 100));
        bar.style.height = pct + '%';
        bar.title = p.date + ': ' + p.best + '점';
      }
      slot.appendChild(bar);
      chartEl.appendChild(slot);
    }
  }

  function formatPersonalBest(pb) {
    if (!pb) return '기록 없음';
    return pb.score + '점 (' + pb.date + ')';
  }

  function renderRecords() {
    const today = getCurrentToday();
    if (state.trainings.length === 0 && state.sessions.length === 0) {
      dom.recordsEmpty.hidden = false;
      dom.recordsContent.hidden = true;
      return;
    }

    dom.recordsEmpty.hidden = true;
    dom.recordsContent.hidden = false;

    const st = E.streak(state, today);
    const ds = E.dailySummary(state, today);
    const dr = E.distractionRate(state, today, 7);

    dom.statStreakCurrent.textContent = st.current + '일';
    dom.statStreakBest.textContent = st.best + '일';

    dom.statTodayFocus.textContent = ds.focusMin + '분';
    dom.statTodayTrainings.textContent = String(ds.trainings);
    dom.statTodayDistractions.textContent = String(ds.distractions);

    dom.statDistractionRate.textContent = dr === null ? '기록 없음' : '25분당 딴생각 ' + dr + '회';

    dom.pbSchulte.textContent = formatPersonalBest(E.personalBest(state, 'schulte'));
    dom.pbStroop.textContent = formatPersonalBest(E.personalBest(state, 'stroop'));
    dom.pbNback.textContent = formatPersonalBest(E.personalBest(state, 'nback'));

    renderTrendChart('schulte', dom.trendChartSchulte, dom.trendRangeSchulte, today);
    renderTrendChart('stroop', dom.trendChartStroop, dom.trendRangeStroop, today);
    renderTrendChart('nback', dom.trendChartNback, dom.trendRangeNback, today);

    dom.recentSessionsList.textContent = '';
    const recent = state.sessions.slice(-10).reverse();
    if (recent.length === 0) {
      const li = document.createElement('li');
      li.className = 'session-item';
      li.textContent = '아직 집중 세션 기록이 없어요.';
      dom.recentSessionsList.appendChild(li);
      return;
    }

    for (let i = 0; i < recent.length; i++) {
      const s = recent[i];
      const li = document.createElement('li');
      li.className = 'session-item';

      const top = document.createElement('div');
      top.className = 'session-item-top';

      const taskEl = document.createElement('span');
      taskEl.className = 'session-task';
      taskEl.textContent = s.task || '(할 일 없음)';

      const dateEl = document.createElement('span');
      dateEl.className = 'session-date';
      dateEl.textContent = s.date;

      top.appendChild(taskEl);
      top.appendChild(dateEl);

      const metaEl = document.createElement('div');
      metaEl.className = 'session-meta';
      const ratingStr = s.rating === null ? '-' : s.rating + '/5';
      const statusStr = s.completed ? '완료' : '중단';
      metaEl.textContent =
        s.actualMin +
        '/' +
        s.plannedMin +
        '분 (' +
        statusStr +
        ') · 딴생각 ' +
        s.distractions +
        '회 · 집중도 ' +
        ratingStr;

      li.appendChild(top);
      li.appendChild(metaEl);
      dom.recentSessionsList.appendChild(li);
    }
  }

  // --- 4. 설정 탭 ---

  function renderSettingsForm() {
    dom.settingSessionMin.value = String(state.settings.sessionMin);
    dom.settingSchulteSize.value = String(state.settings.schulteSize);
    dom.settingStroopCount.value = String(state.settings.stroopCount);
    dom.settingNback.value = String(state.settings.nback);
    dom.settingNbackLength.value = String(state.settings.nbackLength);
    if (!dom.nbackIntro.hidden) {
      updateNbackIntroText();
    }
  }

  function readOptionalSettingNumber(inputEl) {
    const trimmed = inputEl.value.trim();
    if (trimmed === '') return undefined;
    return Number(trimmed);
  }

  function showImportErrors(errors) {
    dom.importErrors.textContent = '';
    const ul = document.createElement('ul');
    for (let i = 0; i < errors.length; i++) {
      const li = document.createElement('li');
      li.textContent = errors[i];
      ul.appendChild(li);
    }
    dom.importErrors.appendChild(ul);
    dom.importErrors.hidden = false;
  }

  function bindEvents() {
    // 훈련 시작 및 종료
    dom.startSchulteBtn.addEventListener('click', startSchulte);
    dom.startStroopBtn.addEventListener('click', startStroop);
    dom.startNbackBtn.addEventListener('click', openNbackIntro);

    dom.schulteQuitBtn.addEventListener('click', function () {
      stopAllTrainings();
      showTrainView('menu');
    });
    dom.stroopQuitBtn.addEventListener('click', function () {
      stopAllTrainings();
      showTrainView('menu');
    });
    dom.nbackIntroBackBtn.addEventListener('click', function () {
      stopAllTrainings();
      showTrainView('menu');
    });
    dom.nbackBeginBtn.addEventListener('click', startNback);
    dom.nbackQuitBtn.addEventListener('click', function () {
      stopAllTrainings();
      showTrainView('menu');
    });
    dom.nbackMatchBtn.addEventListener('click', pressNbackMatch);

    dom.resultRetryBtn.addEventListener('click', function () {
      if (lastFinishedKind === 'schulte') startSchulte();
      else if (lastFinishedKind === 'stroop') startStroop();
      else if (lastFinishedKind === 'nback') openNbackIntro();
      else showTrainView('menu');
    });
    dom.resultBackBtn.addEventListener('click', function () {
      showTrainView('menu');
      renderTrainCards();
    });

    // 집중 세션
    dom.focusSetupForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const rawMin = Number(dom.focusMinInput.value);
      const plannedMin = Number.isFinite(rawMin)
        ? Math.max(5, Math.min(90, Math.round(rawMin)))
        : state.settings.sessionMin;
      dom.focusMinInput.value = String(plannedMin);

      const taskText = dom.focusTaskInput.value.trim().slice(0, 60);
      const now = Date.now();
      const timer = E.createTimer(plannedMin, now);
      activeFocus = {
        sessionToken: makeSessionToken(timer.startedAt, timer.plannedMs),
        timer: timer,
        task: taskText,
        distractions: 0,
        plannedMin: plannedMin,
        pending: null,
      };
      pendingFocusResult = null;
      saveActiveTimer();
      showFocusView('running');
      startFocusTimerLoop();
    });

    dom.focusDistractionBtn.addEventListener('click', function () {
      if (!activeFocus || pendingFocusResult) return;
      activeFocus.distractions += 1;
      saveActiveTimer();
      tickFocusTimer();
    });

    dom.focusPauseBtn.addEventListener('click', function () {
      if (!activeFocus || pendingFocusResult) return;
      const now = Date.now();
      if (activeFocus.timer.pausedAt === null) {
        activeFocus.timer = E.pauseTimer(activeFocus.timer, now);
      } else {
        activeFocus.timer = E.resumeTimer(activeFocus.timer, now);
      }
      saveActiveTimer();
      tickFocusTimer();
    });

    dom.focusStopBtn.addEventListener('click', function () {
      if (!activeFocus || pendingFocusResult) return;
      finishOrStopFocus(Date.now());
    });

    for (let i = 0; i < dom.ratingButtons.length; i++) {
      const btn = dom.ratingButtons[i];
      btn.addEventListener('click', function () {
        finalizeFocusSession(Number(btn.dataset.rating));
      });
    }

    dom.focusSkipRatingBtn.addEventListener('click', function () {
      finalizeFocusSession(null);
    });

    // 설정 저장
    dom.settingsForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const patch = {};
      const entries = [
        ['sessionMin', dom.settingSessionMin],
        ['schulteSize', dom.settingSchulteSize],
        ['stroopCount', dom.settingStroopCount],
        ['nback', dom.settingNback],
        ['nbackLength', dom.settingNbackLength],
      ];
      for (let i = 0; i < entries.length; i++) {
        const val = readOptionalSettingNumber(entries[i][1]);
        if (val !== undefined) {
          patch[entries[i][0]] = val;
        }
      }

      state = E.setSettings(state, patch);
      const saved = saveState();
      renderSettingsForm();
      renderTrainCards();
      if (!activeFocus && !pendingFocusResult) {
        dom.focusMinInput.value = String(state.settings.sessionMin);
      }
      if (saved) {
        showToast('설정이 적용되었어요.');
      }
    });

    // 예시 불러오기
    dom.btnLoadSample.addEventListener('click', function () {
      if (!window.confirm('현재 기록을 예시 데이터로 덮어쓸까요?')) return;
      dom.importErrors.hidden = true;
      const prevState = state;
      state = E.sampleState(getCurrentToday());
      if (!saveState()) {
        state = prevState;
        return;
      }
      renderTrainCards();
      renderRecords();
      renderSettingsForm();
      if (!activeFocus && !pendingFocusResult) {
        dom.focusMinInput.value = String(state.settings.sessionMin);
      }
      showToast('예시 데이터를 불러왔어요.');
    });

    // 백업 내보내기
    dom.btnExportBackup.addEventListener('click', function () {
      const today = getCurrentToday();
      const blob = new Blob([E.serialize(state)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'focus-gym-' + today + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('백업 파일을 내보냈어요.');
    });

    // 백업 불러오기
    dom.importFileInput.addEventListener('change', function () {
      const file = dom.importFileInput.files && dom.importFileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        const res = E.parseBackup(String(reader.result || ''));
        dom.importFileInput.value = '';
        if (!res.ok) {
          showImportErrors(res.errors);
          return;
        }
        dom.importErrors.hidden = true;
        const prevState = state;
        state = res.state;
        if (!saveState()) {
          state = prevState;
          return;
        }
        renderTrainCards();
        renderRecords();
        renderSettingsForm();
        if (!activeFocus && !pendingFocusResult) {
          dom.focusMinInput.value = String(state.settings.sessionMin);
        }
        showToast('백업을 불러왔어요.');
      };
      reader.onerror = function () {
        dom.importFileInput.value = '';
        showImportErrors(['파일을 읽지 못했습니다.']);
      };
      reader.readAsText(file);
    });

    // 모두 지우기 (확인 창 두 번)
    dom.btnClearAll.addEventListener('click', function () {
      if (!window.confirm('모든 훈련과 집중 세션 기록을 지울까요?')) return;
      if (!window.confirm('정말로 모든 데이터를 삭제할까요? 이 작업은 되돌릴 수 없습니다.')) return;

      const prevState = state;
      state = E.createEmpty();
      if (!saveState()) {
        state = prevState;
        return;
      }

      stopFocusInterval();
      clearActiveTimer();
      activeFocus = null;
      pendingFocusResult = null;
      restoreDocumentTitle();
      showFocusView('setup');

      dom.importErrors.hidden = true;
      renderTrainCards();
      renderRecords();
      renderSettingsForm();
      dom.focusMinInput.value = String(state.settings.sessionMin);
      showToast('모든 기록을 지웠어요.');
    });

    // 화면 복귀 시 오늘 날짜 갱신 및 타이머 동기화
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      getCurrentToday();
      renderTrainCards();
      renderRecords();
      if (activeFocus && !pendingFocusResult) {
        tickFocusTimer();
      }
      if (document.title !== BASE_TITLE && !pendingFocusResult) {
        restoreDocumentTitle();
      }
    });
  }

  // --- 초기화 ---

  function init() {
    getCurrentToday();
    scheduleMidnightRefresh();
    state = loadState();
    setupTabs();
    buildStroopButtons();
    bindEvents();
    renderTrainCards();
    renderRecords();
    renderSettingsForm();
    restoreFocusSessionIfAny();
    switchTab('train');
  }

  init();
})();
