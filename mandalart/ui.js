(function () {
  'use strict';

  const E = window.MandalaEngine;
  if (!E) {
    const notice = document.createElement('p');
    notice.textContent = 'engine.js를 불러오지 못했어요';
    notice.style.padding = '20px';
    notice.style.textAlign = 'center';
    notice.style.fontWeight = '700';
    document.body.prepend(notice);
    return;
  }

  const STORAGE_KEY = 'mandalart-routine-v1';
  const BROKEN_STORAGE_KEY = 'mandalart-routine-v1-broken';
  const RING_POSITIONS = [0, 1, 2, 3, 5, 6, 7, 8];
  const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
  const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
  const wideQuery = window.matchMedia('(min-width: 600px)');

  const el = {
    appTitle: document.getElementById('app-title'),
    periodBanner: document.getElementById('period-banner'),
    tabBar: document.querySelector('[role="tablist"]'),
    tabs: {
      chart: document.getElementById('tab-chart'),
      today: document.getElementById('tab-today'),
      stats: document.getElementById('tab-stats'),
      settings: document.getElementById('tab-settings'),
    },
    panels: {
      chart: document.getElementById('panel-chart'),
      today: document.getElementById('panel-today'),
      stats: document.getElementById('panel-stats'),
      settings: document.getElementById('panel-settings'),
    },
    toast: document.getElementById('toast'),

    mandala: document.getElementById('mandala'),
    btnViewAll: document.getElementById('btn-view-all'),
    cellDialog: document.getElementById('cell-dialog'),
    cellDialogTitle: document.getElementById('cell-dialog-title'),
    cellInput: document.getElementById('cell-input'),
    routineFields: document.getElementById('routine-fields'),
    routineToggle: document.getElementById('routine-toggle'),
    weekdayInputs: Array.from(document.querySelectorAll('#routine-fields input[name="weekday"]')),
    cellSave: document.getElementById('cell-save'),
    cellClear: document.getElementById('cell-clear'),
    cellCancel: document.getElementById('cell-cancel'),

    dayPrev: document.getElementById('day-prev'),
    dayNext: document.getElementById('day-next'),
    todayDate: document.getElementById('today-date'),
    todayRate: document.getElementById('today-rate'),
    todayProgress: document.getElementById('today-progress'),
    todayList: document.getElementById('today-list'),
    todayEmpty: document.getElementById('today-empty'),
    dayNote: document.getElementById('day-note'),

    statsOverall: document.getElementById('stats-overall'),
    statsPerfect: document.getElementById('stats-perfect'),
    statsDays: document.getElementById('stats-days'),
    heatmap: document.getElementById('heatmap'),
    goalBars: document.getElementById('goal-bars'),
    streakList: document.getElementById('streak-list'),

    setStart: document.getElementById('set-start'),
    setDays: document.getElementById('set-days'),
    setApply: document.getElementById('set-apply'),
    btnSample: document.getElementById('btn-sample'),
    btnExport: document.getElementById('btn-export'),
    btnImport: document.getElementById('btn-import'),
    importFile: document.getElementById('import-file'),
    btnReset: document.getElementById('btn-reset'),
    settingsMsg: document.getElementById('settings-msg'),
  };

  let today = E.todayString();
  let storageWarned = false;
  let toastTimer = null;
  let noteTimer = null;
  let pendingNote = null;

  let state = loadState();
  let viewDate = defaultViewDate(state, today);
  let activeTab = hasAnyRoutine(state) ? 'today' : 'chart';
  let mandalaView = 'all';
  let mandalaBlock = null;
  let editingTarget = null;

  function showToast(message) {
    if (!el.toast) return;
    el.toast.textContent = message;
    el.toast.dataset.show = 'true';
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      delete el.toast.dataset.show;
      toastTimer = null;
    }, 2000);
  }

  function warnStorageOnce() {
    if (storageWarned) return;
    storageWarned = true;
    showToast('이 브라우저에서는 저장이 안 돼요');
  }

  function loadState() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (_err) {
      warnStorageOnce();
      return E.createEmpty(today);
    }
    if (!raw) return E.createEmpty(today);
    const parsed = E.parseBackup(raw);
    if (parsed.ok) return parsed.state;

    let preserved = false;
    try {
      window.localStorage.setItem(BROKEN_STORAGE_KEY, raw);
      preserved = true;
    } catch (_err) {
      warnStorageOnce();
    }
    if (preserved) {
      showToast('저장된 데이터가 손상되어 빈 표로 시작해요 (원본은 따로 보관했어요)');
    }
    return E.createEmpty(today);
  }

  function saveState(nextState) {
    try {
      window.localStorage.setItem(STORAGE_KEY, E.serialize(nextState));
      return true;
    } catch (_err) {
      warnStorageOnce();
      return false;
    }
  }

  function hasAnyRoutine(targetState) {
    return targetState.goals.some(function (goal) {
      return goal.actions.some(function (action) {
        return action.routine;
      });
    });
  }

  function hasAnyContent(targetState) {
    if (targetState.core) return true;
    if (Object.keys(targetState.checks).length > 0) return true;
    if (Object.keys(targetState.notes).length > 0) return true;
    return targetState.goals.some(function (goal) {
      if (goal.text) return true;
      return goal.actions.some(function (action) {
        return Boolean(action.text || action.routine);
      });
    });
  }

  function defaultViewDate(targetState, todayStr) {
    const info = E.periodInfo(targetState, todayStr);
    if (info.status === 'before') return targetState.startDate;
    if (info.status === 'finished') return info.endDate;
    return todayStr;
  }

  function clampViewDate(targetState, dateStr, todayStr) {
    const info = E.periodInfo(targetState, todayStr);
    if (info.status === 'before') return targetState.startDate;
    const maxDate = todayStr < info.endDate ? todayStr : info.endDate;
    if (dateStr < targetState.startDate) return targetState.startDate;
    if (dateStr > maxDate) return maxDate;
    return dateStr;
  }

  function formatMonthDay(dateStr) {
    const parts = dateStr.split('-');
    return Number(parts[1]) + '월 ' + Number(parts[2]) + '일';
  }

  function daysBetween(fromStr, toStr) {
    let count = 0;
    let cursor = fromStr;
    while (cursor < toStr && count < 10000) {
      cursor = E.addDays(cursor, 1);
      count += 1;
    }
    return count;
  }

  function rateToLevel(rate) {
    if (rate === null || rate <= 0) return '0';
    if (rate <= 0.25) return '1';
    if (rate <= 0.5) return '2';
    if (rate <= 0.75) return '3';
    return '4';
  }

  function posToRingIndex(pos) {
    return RING_POSITIONS.indexOf(pos);
  }

  function update(newState) {
    state = newState;
    const saved = saveState(state);
    viewDate = clampViewDate(state, viewDate, today);
    render();
    return saved;
  }

  function clearPendingNote() {
    if (noteTimer !== null) {
      window.clearTimeout(noteTimer);
      noteTimer = null;
    }
    pendingNote = null;
  }

  function flushNote() {
    if (noteTimer !== null) {
      window.clearTimeout(noteTimer);
      noteTimer = null;
    }
    if (!pendingNote) return;
    const target = pendingNote;
    pendingNote = null;
    const next = E.setNote(state, target.date, target.text);
    if ((next.notes[target.date] || '') !== (state.notes[target.date] || '')) {
      update(next);
    }
  }

  function refreshToday(shouldRender) {
    const now = E.todayString();
    if (now !== today) {
      flushNote();
      const wasViewingToday = viewDate === today;
      today = now;
      viewDate = clampViewDate(state, wasViewingToday ? today : viewDate, today);
      if (shouldRender) render();
    }
  }

  function syncMandalaView() {
    el.mandala.dataset.view = mandalaView;
    if (mandalaView === 'block' && mandalaBlock !== null) {
      el.mandala.dataset.block = String(mandalaBlock);
    } else {
      delete el.mandala.dataset.block;
    }
  }

  function syncWeekdayDisabled() {
    const enabled = el.routineToggle.checked;
    el.weekdayInputs.forEach(function (input) {
      input.disabled = !enabled;
    });
  }

  /* ===========================
     렌더링 함수들
     =========================== */
  function renderHeader() {
    el.appTitle.textContent = state.core || '만다라트 루틴';

    const info = E.periodInfo(state, today);
    if (info.status === 'before') {
      const remain = daysBetween(today, state.startDate);
      el.periodBanner.textContent = remain + '일 뒤 시작';
    } else if (info.status === 'finished') {
      const overall = E.overallProgress(state, today);
      const pctText = overall.rate === null ? '-' : Math.round(overall.rate * 100) + '%';
      el.periodBanner.textContent = '도전 완료! 최종 달성률 ' + pctText;
    } else {
      el.periodBanner.textContent =
        info.dayNumber + '일차 / ' + info.totalDays + '일 · ' + info.daysLeft + '일 남음';
    }
  }

  function renderTabs() {
    Object.keys(el.tabs).forEach(function (tabName) {
      const selected = tabName === activeTab;
      el.tabs[tabName].setAttribute('aria-selected', String(selected));
      el.panels[tabName].hidden = !selected;
    });
  }

  function createCellButton(options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = options.classes.join(' ');
    if (options.goalIndex !== undefined) btn.dataset.goal = String(options.goalIndex);
    if (options.actionIndex !== undefined) btn.dataset.action = String(options.actionIndex);
    if (options.progress !== undefined) {
      btn.style.setProperty('--progress', String(options.progress === null ? 0 : options.progress));
    }
    if (!options.text && options.ariaLabel) {
      btn.setAttribute('aria-label', options.ariaLabel);
    }
    btn.textContent = options.text;
    return btn;
  }

  function renderMandala() {
    syncMandalaView();
    const goalRates = state.goals.map(function (_goal, goalIndex) {
      return E.goalProgress(state, goalIndex, today);
    });

    const frag = document.createDocumentFragment();
    for (let blockPos = 0; blockPos < 9; blockPos += 1) {
      const blockEl = document.createElement('div');
      blockEl.className = blockPos === 4 ? 'block block--center' : 'block';
      blockEl.dataset.block = String(blockPos);

      if (blockPos === 4) {
        for (let cellPos = 0; cellPos < 9; cellPos += 1) {
          if (cellPos === 4) {
            const classes = ['cell', 'cell--core'];
            if (!state.core) classes.push('cell--empty');
            blockEl.appendChild(
              createCellButton({ classes: classes, text: state.core, ariaLabel: '핵심 목표' })
            );
          } else {
            const goalIndex = posToRingIndex(cellPos);
            const goal = state.goals[goalIndex];
            const classes = ['cell', 'cell--goal'];
            if (!goal.text) classes.push('cell--empty');
            blockEl.appendChild(
              createCellButton({
                classes: classes,
                goalIndex: goalIndex,
                progress: goalRates[goalIndex],
                text: goal.text,
                ariaLabel: '세부 목표 ' + (goalIndex + 1),
              })
            );
          }
        }
      } else {
        const goalIndex = posToRingIndex(blockPos);
        const goal = state.goals[goalIndex];
        for (let cellPos = 0; cellPos < 9; cellPos += 1) {
          if (cellPos === 4) {
            const classes = ['cell', 'cell--goal'];
            if (!goal.text) classes.push('cell--empty');
            blockEl.appendChild(
              createCellButton({
                classes: classes,
                goalIndex: goalIndex,
                progress: goalRates[goalIndex],
                text: goal.text,
                ariaLabel: '세부 목표 ' + (goalIndex + 1),
              })
            );
          } else {
            const actionIndex = posToRingIndex(cellPos);
            const action = goal.actions[actionIndex];
            const classes = ['cell', 'cell--action'];
            if (!action.text) classes.push('cell--empty');
            if (action.routine) classes.push('cell--routine');
            const progress = action.routine ? E.actionProgress(state, action.id, today) : undefined;
            blockEl.appendChild(
              createCellButton({
                classes: classes,
                goalIndex: goalIndex,
                actionIndex: actionIndex,
                progress: progress,
                text: action.text,
                ariaLabel: '세부 목표 ' + (goalIndex + 1) + ' · 실천 ' + (actionIndex + 1),
              })
            );
          }
        }
      }

      frag.appendChild(blockEl);
    }

    el.mandala.textContent = '';
    el.mandala.appendChild(frag);
  }

  function renderToday() {
    const info = E.periodInfo(state, today);
    const prevDate = E.addDays(viewDate, -1);
    const nextDate = E.addDays(viewDate, 1);

    el.dayPrev.disabled = prevDate < state.startDate;
    el.dayNext.disabled = nextDate > info.endDate || nextDate > today;

    const wd = WEEKDAY_NAMES[E.weekdayOf(viewDate)];
    const viewInfo = E.periodInfo(state, viewDate);
    const prefix = viewDate === today ? '오늘 ' : '';
    const daySuffix = viewInfo.dayNumber > 0 ? ' · ' + viewInfo.dayNumber + '일차' : '';
    el.todayDate.textContent = prefix + formatMonthDay(viewDate) + ' (' + wd + ')' + daySuffix;

    const rateInfo = E.dayRate(state, viewDate);
    if (rateInfo.total === 0) {
      el.todayRate.textContent = '예정된 루틴이 없어요';
      el.todayProgress.value = 0;
    } else {
      const pct = Math.round(rateInfo.rate * 100);
      el.todayRate.textContent = rateInfo.done + ' / ' + rateInfo.total + ' 완료 (' + pct + '%)';
      el.todayProgress.value = rateInfo.rate;
    }

    const activeEl = document.activeElement;
    const focusedActionId =
      activeEl &&
      activeEl.dataset &&
      activeEl.dataset.actionId &&
      typeof activeEl.closest === 'function' &&
      activeEl.closest('ul') === el.todayList
        ? activeEl.dataset.actionId
        : null;

    const routines = E.routinesFor(state, viewDate);
    const checkable = E.canCheck(state, viewDate, today);
    el.todayList.textContent = '';

    if (routines.length === 0) {
      el.todayList.hidden = true;
      el.todayEmpty.hidden = false;
      el.todayEmpty.textContent = hasAnyRoutine(state)
        ? '오늘은 쉬는 날이에요'
        : '만다라트 탭에서 실천 칸을 눌러 루틴을 정해 보세요';
    } else {
      el.todayList.hidden = false;
      el.todayEmpty.hidden = true;
      const frag = document.createDocumentFragment();
      let restoreCheckbox = null;

      routines.forEach(function (item) {
        const li = document.createElement('li');
        li.className = item.done ? 'routine-item is-done' : 'routine-item';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'routine-check';
        checkbox.dataset.actionId = item.actionId;
        checkbox.checked = item.done;
        checkbox.disabled = !checkable;
        checkbox.setAttribute('aria-label', item.text);
        if (focusedActionId && item.actionId === focusedActionId) {
          restoreCheckbox = checkbox;
        }

        const textSpan = document.createElement('span');
        textSpan.className = 'routine-text';
        textSpan.textContent = item.text;

        const goalSpan = document.createElement('span');
        goalSpan.className = 'routine-goal';
        goalSpan.textContent = item.goalText;

        const streakInfo = E.streak(state, item.actionId, today);
        const streakSpan = document.createElement('span');
        streakSpan.className = 'routine-streak';
        streakSpan.textContent = streakInfo.current > 0 ? '연속 ' + streakInfo.current + '일' : '';

        li.appendChild(checkbox);
        li.appendChild(textSpan);
        li.appendChild(goalSpan);
        li.appendChild(streakSpan);
        frag.appendChild(li);
      });

      el.todayList.appendChild(frag);
      if (restoreCheckbox && !restoreCheckbox.disabled) {
        restoreCheckbox.focus();
      }
    }

    if (el.dayNote.dataset.date !== viewDate || document.activeElement !== el.dayNote) {
      el.dayNote.value = state.notes[viewDate] || '';
      el.dayNote.dataset.date = viewDate;
    }
  }

  function renderStats() {
    const overall = E.overallProgress(state, today);
    const info = E.periodInfo(state, today);

    el.statsOverall.textContent = overall.rate === null ? '-' : Math.round(overall.rate * 100) + '%';
    el.statsPerfect.textContent = overall.perfectDays + '일';
    el.statsDays.textContent = info.dayNumber + ' / ' + info.totalDays + '일';

    /* 히트맵 */
    const days = E.calendar(state, today);
    const hmFrag = document.createDocumentFragment();
    if (days.length > 0) {
      for (let i = 0; i < days[0].weekday; i += 1) {
        const pad = document.createElement('div');
        pad.className = 'hm-pad';
        hmFrag.appendChild(pad);
      }
      days.forEach(function (day) {
        const tile = document.createElement('div');
        tile.className = 'hm-day';
        tile.dataset.status = day.status;
        tile.dataset.level = rateToLevel(day.rate);

        const dayNum = Number(day.date.split('-')[2]);
        const rateInfo = E.dayRate(state, day.date);
        tile.title = formatMonthDay(day.date) + ' ' + rateInfo.done + '/' + rateInfo.total;
        tile.textContent = String(dayNum);
        hmFrag.appendChild(tile);
      });
    }
    el.heatmap.textContent = '';
    el.heatmap.appendChild(hmFrag);

    /* 세부 목표별 달성률 막대 */
    const barsFrag = document.createDocumentFragment();
    state.goals.forEach(function (goal, goalIndex) {
      if (!goal.text) return;
      const rate = E.goalProgress(state, goalIndex, today);
      const pct = rate === null ? 0 : Math.round(rate * 100);

      const row = document.createElement('div');
      row.className = 'goal-bar';

      const label = document.createElement('span');
      label.className = 'goal-bar-label';
      label.textContent = goal.text;

      const track = document.createElement('div');
      track.className = 'goal-bar-track';

      const fill = document.createElement('div');
      fill.className = 'goal-bar-fill';
      fill.style.width = pct + '%';
      track.appendChild(fill);

      const value = document.createElement('span');
      value.className = 'goal-bar-value';
      value.textContent = rate === null ? '-' : pct + '%';

      row.appendChild(label);
      row.appendChild(track);
      row.appendChild(value);
      barsFrag.appendChild(row);
    });
    el.goalBars.textContent = '';
    el.goalBars.appendChild(barsFrag);

    /* 연속 일수 상위 5개 루틴 */
    const streaks = [];
    state.goals.forEach(function (goal, goalIndex) {
      goal.actions.forEach(function (action, actionIndex) {
        if (!action.routine) return;
        const st = E.streak(state, action.id, today);
        streaks.push({
          text: action.text,
          goalIndex: goalIndex,
          actionIndex: actionIndex,
          current: st.current,
          best: st.best,
        });
      });
    });

    streaks.sort(function (a, b) {
      if (b.current !== a.current) return b.current - a.current;
      if (b.best !== a.best) return b.best - a.best;
      if (a.goalIndex !== b.goalIndex) return a.goalIndex - b.goalIndex;
      return a.actionIndex - b.actionIndex;
    });

    const streakFrag = document.createDocumentFragment();
    streaks.slice(0, 5).forEach(function (item) {
      const li = document.createElement('li');
      const suffix =
        item.best > item.current
          ? ' · 연속 ' + item.current + '일 (최고 ' + item.best + '일)'
          : ' · 연속 ' + item.current + '일';
      li.textContent = item.text + suffix;
      streakFrag.appendChild(li);
    });
    el.streakList.textContent = '';
    el.streakList.appendChild(streakFrag);
  }

  function renderSettings() {
    if (document.activeElement !== el.setStart) {
      el.setStart.value = state.startDate;
    }
    if (document.activeElement !== el.setDays) {
      el.setDays.value = String(state.days);
    }
  }

  function render() {
    renderHeader();
    renderTabs();
    renderMandala();
    renderToday();
    renderStats();
    renderSettings();
  }

  /* ===========================
     칸 편집 모달
     =========================== */
  function openCellDialog(target) {
    editingTarget = target;

    if (target.type === 'core') {
      el.cellDialogTitle.textContent = '핵심 목표';
      el.cellInput.value = state.core;
      el.routineFields.hidden = true;
    } else if (target.type === 'goal') {
      el.cellDialogTitle.textContent = '세부 목표 ' + (target.goalIndex + 1);
      el.cellInput.value = state.goals[target.goalIndex].text;
      el.routineFields.hidden = true;
    } else {
      const action = state.goals[target.goalIndex].actions[target.actionIndex];
      el.cellDialogTitle.textContent =
        '세부 목표 ' + (target.goalIndex + 1) + ' · 실천 ' + (target.actionIndex + 1);
      el.cellInput.value = action.text;
      el.routineFields.hidden = false;
      el.routineToggle.checked = action.routine;
      el.weekdayInputs.forEach(function (input) {
        const day = Number(input.value);
        input.checked = action.routine && action.weekdays.includes(day);
      });
      syncWeekdayDisabled();
    }

    if (typeof el.cellDialog.showModal === 'function') {
      el.cellDialog.showModal();
    } else {
      el.cellDialog.setAttribute('open', '');
    }
    el.cellInput.focus();
  }

  function closeCellDialog() {
    editingTarget = null;
    if (el.cellDialog.open) {
      if (typeof el.cellDialog.close === 'function') {
        el.cellDialog.close();
      } else {
        el.cellDialog.removeAttribute('open');
      }
    }
  }

  /* ===========================
     이벤트 바인딩
     =========================== */
  /* 탭 전환 (클릭 + 키보드 좌우 이동) */
  const tabOrder = ['chart', 'today', 'stats', 'settings'];
  el.tabBar.addEventListener('click', function (event) {
    const btn = event.target.closest('button[data-tab]');
    if (!btn) return;
    flushNote();
    refreshToday(false);
    activeTab = btn.dataset.tab;
    render();
  });

  el.tabBar.addEventListener('keydown', function (event) {
    const btn = event.target.closest('button[data-tab]');
    if (!btn) return;
    const idx = tabOrder.indexOf(btn.dataset.tab);
    if (idx === -1) return;

    let nextIdx = null;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabOrder.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabOrder.length) % tabOrder.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = tabOrder.length - 1;

    if (nextIdx === null) return;
    event.preventDefault();
    flushNote();
    refreshToday(false);
    activeTab = tabOrder[nextIdx];
    render();
    el.tabs[activeTab].focus();
  });

  /* 만다라트 표 클릭 */
  el.mandala.addEventListener('click', function (event) {
    const cell = event.target.closest('button.cell');
    if (!cell) return;
    const blockEl = cell.closest('.block');
    if (!blockEl) return;

    const blockPos = Number(blockEl.dataset.block);
    if (!wideQuery.matches && mandalaView === 'all') {
      mandalaView = 'block';
      mandalaBlock = blockPos;
      syncMandalaView();
      return;
    }

    const hasGoal = cell.dataset.goal !== undefined;
    const hasAction = cell.dataset.action !== undefined;

    if (!hasGoal) {
      openCellDialog({ type: 'core' });
      return;
    }

    const goalIndex = Number(cell.dataset.goal);
    if (!hasAction) {
      openCellDialog({ type: 'goal', goalIndex: goalIndex });
      return;
    }

    if (!state.goals[goalIndex].text) {
      showToast('먼저 세부 목표를 적어주세요');
      return;
    }

    openCellDialog({
      type: 'action',
      goalIndex: goalIndex,
      actionIndex: Number(cell.dataset.action),
    });
  });

  el.btnViewAll.addEventListener('click', function () {
    mandalaView = 'all';
    mandalaBlock = null;
    syncMandalaView();
  });

  wideQuery.addEventListener('change', function (event) {
    if (event.matches && mandalaView === 'block') {
      mandalaView = 'all';
      mandalaBlock = null;
      syncMandalaView();
    }
  });

  /* 칸 편집 모달 이벤트 */
  el.routineToggle.addEventListener('change', function () {
    if (el.routineToggle.checked) {
      const anyChecked = el.weekdayInputs.some(function (input) {
        return input.checked;
      });
      if (!anyChecked) {
        el.weekdayInputs.forEach(function (input) {
          input.checked = true;
        });
      }
    }
    syncWeekdayDisabled();
  });

  el.cellSave.addEventListener('click', function () {
    if (!editingTarget) return;
    const text = el.cellInput.value;
    let next = state;

    if (editingTarget.type === 'core') {
      next = E.setCore(state, text);
    } else if (editingTarget.type === 'goal') {
      next = E.setGoalText(state, editingTarget.goalIndex, text);
    } else {
      const gIdx = editingTarget.goalIndex;
      const aIdx = editingTarget.actionIndex;
      const actionId = state.goals[gIdx].actions[aIdx].id;
      next = E.setActionText(state, gIdx, aIdx, text);
      const isRoutine = el.routineToggle.checked;
      const weekdays = el.weekdayInputs
        .filter(function (input) {
          return input.checked;
        })
        .map(function (input) {
          return Number(input.value);
        });
      next = E.setRoutine(next, actionId, isRoutine, weekdays);
    }

    closeCellDialog();
    if (update(next)) showToast('저장했어요');
  });

  el.cellClear.addEventListener('click', function () {
    if (!editingTarget) return;
    let next = state;

    if (editingTarget.type === 'core') {
      next = E.setCore(state, '');
    } else if (editingTarget.type === 'goal') {
      next = E.setGoalText(state, editingTarget.goalIndex, '');
    } else {
      next = E.setActionText(state, editingTarget.goalIndex, editingTarget.actionIndex, '');
    }

    closeCellDialog();
    if (update(next)) showToast('비웠어요');
  });

  el.cellCancel.addEventListener('click', function () {
    closeCellDialog();
  });

  el.cellDialog.addEventListener('click', function (event) {
    if (event.target === el.cellDialog) closeCellDialog();
  });

  el.cellDialog.addEventListener('cancel', function () {
    editingTarget = null;
  });

  /* 오늘 탭 이벤트 */
  el.dayPrev.addEventListener('click', function () {
    if (el.dayPrev.disabled) return;
    flushNote();
    viewDate = E.addDays(viewDate, -1);
    render();
  });

  el.dayNext.addEventListener('click', function () {
    if (el.dayNext.disabled) return;
    flushNote();
    viewDate = E.addDays(viewDate, 1);
    render();
  });

  el.todayList.addEventListener('change', function (event) {
    const checkbox = event.target.closest('input.routine-check');
    if (!checkbox) return;
    const next = E.toggleCheck(state, viewDate, checkbox.dataset.actionId, today);
    update(next);
  });

  el.todayList.addEventListener('click', function (event) {
    if (event.target.closest('input.routine-check')) return;
    const textEl = event.target.closest('.routine-text');
    if (!textEl) return;
    const item = textEl.closest('.routine-item');
    const checkbox = item ? item.querySelector('input.routine-check') : null;
    if (checkbox && !checkbox.disabled) checkbox.click();
  });

  el.dayNote.addEventListener('input', function () {
    pendingNote = { date: viewDate, text: el.dayNote.value };
    if (noteTimer !== null) window.clearTimeout(noteTimer);
    noteTimer = window.setTimeout(flushNote, 500);
  });

  el.dayNote.addEventListener('blur', function () {
    flushNote();
  });

  /* 설정 탭 이벤트 */
  el.setApply.addEventListener('click', function () {
    const startVal = el.setStart.value.trim();
    const daysVal = Number(el.setDays.value);
    if (!DATE_PATTERN.test(startVal) || E.addDays(startVal, 0) !== startVal) {
      el.settingsMsg.textContent = '올바른 시작일을 선택해 주세요.';
      return;
    }

    const next = E.setPeriod(state, startVal, daysVal);
    el.setStart.value = next.startDate;
    el.setDays.value = String(next.days);
    if (update(next)) {
      el.settingsMsg.textContent =
        '도전 기간을 ' + next.startDate + '부터 ' + next.days + '일로 적용했어요.';
      showToast('기간을 적용했어요');
    } else {
      el.settingsMsg.textContent =
        '도전 기간을 적용했지만 이 브라우저에서는 저장이 안 돼요.';
    }
  });

  el.btnSample.addEventListener('click', function () {
    if (hasAnyContent(state)) {
      const ok = window.confirm('지금 작성한 내용을 지우고 예시로 덮어쓸까요?');
      if (!ok) return;
    }
    clearPendingNote();
    const next = E.sampleState(today);
    mandalaView = 'all';
    mandalaBlock = null;
    viewDate = defaultViewDate(next, today);
    if (update(next)) {
      el.settingsMsg.textContent = '예시 만다라트를 불러왔어요.';
      showToast('예시를 불러왔어요');
    } else {
      el.settingsMsg.textContent = '예시 만다라트를 불러왔지만 이 브라우저에서는 저장이 안 돼요.';
    }
  });

  el.btnExport.addEventListener('click', function () {
    const json = E.serialize(state);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mandalart-' + today + '.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    el.settingsMsg.textContent = 'mandalart-' + today + '.json 파일을 내려받았어요.';
    showToast('백업 파일을 내려받았어요');
  });

  el.btnImport.addEventListener('click', function () {
    el.importFile.value = '';
    el.importFile.click();
  });

  el.importFile.addEventListener('change', function () {
    const file = el.importFile.files && el.importFile.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function () {
      const result = E.parseBackup(String(reader.result || ''));
      if (!result.ok) {
        el.settingsMsg.textContent = result.errors.join(' ');
        showToast('백업 파일을 불러오지 못했어요');
        return;
      }
      if (hasAnyContent(state)) {
        const ok = window.confirm('지금 작성한 내용을 지우고 백업 파일로 덮어쓸까요?');
        if (!ok) return;
      }
      clearPendingNote();
      mandalaView = 'all';
      mandalaBlock = null;
      viewDate = defaultViewDate(result.state, today);
      if (update(result.state)) {
        el.settingsMsg.textContent = '백업 파일을 불러왔어요.';
        showToast('백업을 불러왔어요');
      } else {
        el.settingsMsg.textContent = '백업 파일을 불러왔지만 이 브라우저에서는 저장이 안 돼요.';
      }
    };
    reader.onerror = function () {
      el.settingsMsg.textContent = '파일을 읽는 중 오류가 발생했어요.';
      showToast('파일을 읽지 못했어요');
    };
    reader.readAsText(file, 'utf-8');
  });

  el.btnReset.addEventListener('click', function () {
    if (!window.confirm('만다라트 표와 모든 체크 기록을 초기화할까요?')) return;
    if (!window.confirm('정말로 전부 지울까요? 백업하지 않은 기록은 되돌릴 수 없어요.')) return;
    clearPendingNote();
    const next = E.createEmpty(today);
    mandalaView = 'all';
    mandalaBlock = null;
    viewDate = defaultViewDate(next, today);
    if (update(next)) {
      el.settingsMsg.textContent = '모든 내용을 초기화했어요.';
      showToast('초기화했어요');
    } else {
      el.settingsMsg.textContent = '초기화했지만 이 브라우저에서는 저장이 안 돼요.';
    }
  });

  /* 자정 경과 대응 */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      refreshToday(true);
    }
  });

  render();
})();
