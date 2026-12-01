(function () {
  'use strict';

  var STORAGE_KEY = 'guiturami-study-v1';
  var BROKEN_STORAGE_KEY = 'guiturami-study-v1-broken';
  var CELEBRATED_KEY = 'guiturami-celebrated-goals-v1';
  var REF_SUNDAY = '2026-01-04'; // 요일 정렬 기준 일요일
  var WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];
  var STATUS_LABELS = {
    upcoming: '예정',
    active: '진행 중',
    achieved: '달성',
    failed: '실패'
  };

  var engine = window.StudyEngine;
  var today = getTodayString();

  var uiState = {
    tab: 'today',
    state: null,
    storageFailed: false,
    selectedVideoId: null,
    mountedYoutubeId: null,
    scriptVideoId: null,
    scriptOpen: true,
    scriptShowKo: false,
    scriptShadowMode: false,
    scriptSentenceIndex: 0,
    editingExprId: null,
    editError: '',
    celebratedIds: new Set(),
    quiz: null,
    toastTimer: null
  };

  /* -------------------- 날짜 (오늘 날짜 문자열 생성만 담당) -------------------- */
  function getTodayString() {
    var params = new URLSearchParams(window.location.search);
    var override = params.get('today');
    if (override && /^\d{4}-\d{2}-\d{2}$/.test(override)) {
      var parts = override.split('-').map(Number);
      var check = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
      if (
        check.getUTCFullYear() === parts[0] &&
        check.getUTCMonth() === parts[1] - 1 &&
        check.getUTCDate() === parts[2]
      ) {
        return override;
      }
    }
    var now = new Date();
    var y = now.getFullYear();
    var m = String(now.getMonth() + 1).padStart(2, '0');
    var d = String(now.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function refreshToday(shouldRender) {
    var next = getTodayString();
    if (next === today) return false;
    var prevToday = today;
    today = next;
    var badge = $('today-badge');
    if (badge) badge.textContent = today;
    var startInput = $('goal-start-input');
    if (startInput && (!startInput.value || startInput.value === prevToday)) {
      startInput.value = today;
    }
    if (shouldRender && engine && uiState.state) {
      checkGoalCelebrations();
      render();
    }
    return true;
  }

  function isStateEmpty(st) {
    return (
      st.videos.length === 0 &&
      st.expressions.length === 0 &&
      st.goals.length === 0
    );
  }

  function hasOriginalItems(rawText) {
    if (typeof rawText !== 'string' || !rawText.trim()) return false;
    var parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (_err) {
      return true;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return true;
    return (
      (Array.isArray(parsed.videos) && parsed.videos.length > 0) ||
      (Array.isArray(parsed.expressions) && parsed.expressions.length > 0) ||
      (Array.isArray(parsed.goals) && parsed.goals.length > 0)
    );
  }

  function validateBackupData(rawText) {
    var parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (_err) {
      return { ok: false, error: '올바른 백업 파일이 아닙니다.' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: '올바른 백업 파일이 아닙니다.' };
    }
    if (parsed.version !== undefined && parsed.version !== 1) {
      return { ok: false, error: '올바른 백업 파일이 아닙니다.' };
    }
    if (
      !Array.isArray(parsed.videos) ||
      !Array.isArray(parsed.expressions) ||
      !Array.isArray(parsed.goals)
    ) {
      return { ok: false, error: '올바른 백업 파일이 아닙니다.' };
    }

    var loaded = engine.loadState(rawText);
    var rawHasItems =
      parsed.videos.length > 0 ||
      parsed.expressions.length > 0 ||
      parsed.goals.length > 0;
    if (rawHasItems && isStateEmpty(loaded)) {
      return { ok: false, error: '올바른 백업 파일이 아닙니다.' };
    }
    return { ok: true, state: loaded };
  }

  /* -------------------- DOM 헬퍼 (사용자 입력은 항상 textContent) -------------------- */
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var val = attrs[key];
        if (val === undefined || val === null || val === false) return;
        if (key === 'className') {
          node.className = val;
        } else if (key === 'text') {
          node.textContent = String(val);
        } else if (key === 'dataset') {
          Object.keys(val).forEach(function (dk) {
            node.dataset[dk] = val[dk];
          });
        } else if (key === 'on' && typeof val === 'object') {
          Object.keys(val).forEach(function (ev) {
            node.addEventListener(ev, val[ev]);
          });
        } else if (key === 'style' && typeof val === 'object') {
          Object.keys(val).forEach(function (sk) {
            node.style[sk] = val[sk];
          });
        } else if (key === 'value') {
          node.value = val;
        } else if (key === 'checked') {
          node.checked = Boolean(val);
        } else if (key === 'disabled') {
          node.disabled = Boolean(val);
        } else {
          node.setAttribute(key, String(val));
        }
      });
    }
    if (children !== undefined && children !== null) {
      var list = Array.isArray(children) ? children : [children];
      list.forEach(function (child) {
        if (child === undefined || child === null || child === false) return;
        if (typeof child === 'string' || typeof child === 'number') {
          node.appendChild(document.createTextNode(String(child)));
        } else {
          node.appendChild(child);
        }
      });
    }
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function $(id) {
    return document.getElementById(id);
  }

  /* -------------------- localStorage (항상 try/catch) -------------------- */
  function markStorageFailed() {
    uiState.storageFailed = true;
    var banner = $('storage-error-banner');
    if (banner) banner.hidden = false;
  }

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_err) {
      markStorageFailed();
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch (_err) {
      markStorageFailed();
      return false;
    }
  }

  function loadCelebratedIds() {
    var raw = readStorage(CELEBRATED_KEY);
    if (!raw) return;
    try {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        parsed.forEach(function (id) {
          if (typeof id === 'string') uiState.celebratedIds.add(id);
        });
      }
    } catch (_err) {
      // 손상된 값은 무시하고 빈 집합으로 진행
    }
  }

  function saveCelebratedIds() {
    writeStorage(CELEBRATED_KEY, JSON.stringify(Array.from(uiState.celebratedIds)));
  }

  function saveAppState() {
    if (!uiState.state) return;
    writeStorage(STORAGE_KEY, JSON.stringify(uiState.state));
  }

  /* -------------------- 상태 변경 & 축하 확인 -------------------- */
  function commitState(nextState, toastMsg) {
    uiState.state = nextState;
    saveAppState();
    checkGoalCelebrations();
    render();
    if (toastMsg) showToast(toastMsg);
  }

  function checkGoalCelebrations() {
    if (!engine || !uiState.state) return;
    var newlyAchieved = [];
    uiState.state.goals.forEach(function (g) {
      var gs = engine.goalStatus(uiState.state, g.id, today);
      if (gs && gs.status === 'achieved' && !uiState.celebratedIds.has(gs.goalId)) {
        newlyAchieved.push(gs);
        uiState.celebratedIds.add(gs.goalId);
      }
    });
    if (newlyAchieved.length > 0) {
      saveCelebratedIds();
      showCelebrationModal(newlyAchieved);
    }
  }

  function showCelebrationModal(goals) {
    var modal = $('celebration-modal');
    var list = $('celebration-list');
    clearNode(list);
    goals.forEach(function (gs) {
      list.appendChild(
        el('li', { text: gs.title + ' (' + gs.startDate + ' ~ ' + gs.endDate + ')' })
      );
    });
    modal.hidden = false;
  }

  function showToast(message) {
    var region = $('toast-region');
    if (!region) return;
    clearNode(region);
    region.appendChild(el('div', { className: 'toast', text: message }));
    if (uiState.toastTimer) window.clearTimeout(uiState.toastTimer);
    uiState.toastTimer = window.setTimeout(function () {
      clearNode(region);
    }, 2400);
  }

  /* -------------------- 탭 전환 -------------------- */
  function switchTab(tabName) {
    refreshToday(false);
    uiState.tab = tabName;
    var tabs = document.querySelectorAll('.tab-btn');
    tabs.forEach(function (btn) {
      var active = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    ['today', 'goals', 'expressions', 'records'].forEach(function (name) {
      var panel = $('panel-' + name);
      if (panel) panel.hidden = name !== tabName;
    });
    render();
  }

  /* -------------------- 공통 조각: 목표 진행 막대 -------------------- */
  function buildTargetBars(targets) {
    var wrap = el('div', { className: 'target-bars' });
    targets.forEach(function (t) {
      var pct = t.target > 0 ? Math.min(100, Math.round((t.current / t.target) * 100)) : 100;
      var valueText = t.current + ' / ' + t.target + (t.done ? ' ✓' : '');
      wrap.appendChild(
        el('div', { className: 'target-bar' }, [
          el('div', { className: 'target-bar__row' }, [
            el('span', { className: 'target-bar__label', text: t.label }),
            el('span', {
              className: 'target-bar__value' + (t.done ? ' is-done' : ''),
              text: valueText
            })
          ]),
          el('div', { className: 'progress-track' }, [
            el('div', {
              className: 'progress-fill' + (t.done ? ' is-done' : ''),
              style: { width: pct + '%' }
            })
          ])
        ])
      );
    });
    return wrap;
  }

  function formatShortDate(dateStr, showMonth) {
    var parts = dateStr.split('-');
    var m = Number(parts[1]);
    var d = Number(parts[2]);
    if (showMonth || d === 1) return m + '/' + d;
    return String(d);
  }

  /* -------------------- 탭 1: 오늘 -------------------- */
  function renderTodayTab() {
    var st = uiState.state;

    // 1) 처음 열었을 때 안내 카드 (데이터가 전혀 없을 때)
    var onboardingSlot = $('today-onboarding-slot');
    clearNode(onboardingSlot);
    if (st.goals.length === 0 && st.videos.length === 0 && st.expressions.length === 0) {
      onboardingSlot.appendChild(
        el('section', { className: 'onboarding-card', 'aria-label': '시작 안내' }, [
          el('h2', { className: 'onboarding-card__title', text: '오늘의 귀뚜라미 영어 루틴 시작하기' }),
          el('p', {
            className: 'onboarding-card__flow',
            text: '① 귀뚜라미 영어 채널에서 오늘 뉴스 링크를 복사해 붙여넣기 → ② 듣고 표현 적기 → ③ 따라 말하기 → ④ 퀴즈'
          }),
          el('div', { className: 'onboarding-card__actions' }, [
            el('button', {
              type: 'button',
              className: 'btn btn--primary',
              text: '목표 세우기',
              on: {
                click: function () {
                  switchTab('goals');
                  var titleInput = $('goal-title-input');
                  if (titleInput) titleInput.focus();
                }
              }
            }),
            el('a', {
              className: 'btn btn--secondary',
              href: 'https://www.youtube.com/@0579_Guiturami',
              target: '_blank',
              rel: 'noopener noreferrer',
              text: '채널에서 오늘 뉴스 찾기 ↗'
            })
          ])
        ])
      );
    }

    // 2) 연속 공부 일수 (엔진 currentStreak)
    var streak = engine.currentStreak(st, today);
    $('today-streak-num').textContent = String(streak);
    var studiedList = engine.studiedDates(st);
    var studiedToday = studiedList.indexOf(today) !== -1;
    if (studiedToday) {
      $('today-streak-note').textContent = '오늘도 공부 완료! 내일도 이어가 봐요.';
    } else if (streak > 0) {
      $('today-streak-note').textContent = '오늘 하나만 기록하면 ' + (streak + 1) + '일 연속이에요.';
    } else {
      $('today-streak-note').textContent = '듣기·따라 말하기·퀴즈 중 하나로 첫날을 열어보세요.';
    }

    // 3) 오늘 루틴 체크리스트 4개 (오늘 실제 기록으로 자동 체크)
    var didWatch = st.videos.some(function (v) {
      return v.watchedOn.indexOf(today) !== -1;
    });
    var didAddExpr = st.expressions.some(function (e) {
      return e.addedOn === today;
    });
    var didShadow = st.expressions.some(function (e) {
      return e.shadow.some(function (s) {
        return s.date === today;
      });
    });
    var didQuiz = st.expressions.some(function (e) {
      return e.quiz.some(function (q) {
        return q.date === today;
      });
    });

    var routines = [
      { label: '① 뉴스 듣기', done: didWatch },
      { label: '② 표현 적기', done: didAddExpr },
      { label: '③ 따라 말하기', done: didShadow },
      { label: '④ 퀴즈', done: didQuiz }
    ];
    var doneCount = routines.filter(function (r) { return r.done; }).length;
    $('today-routine-summary').textContent = doneCount + ' / 4';

    var routineList = $('today-routine-list');
    clearNode(routineList);
    routines.forEach(function (item) {
      routineList.appendChild(
        el('li', { className: 'routine-item' + (item.done ? ' is-done' : '') }, [
          el('span', { className: 'routine-check', text: item.done ? '✓' : '' }),
          el('span', { text: item.label })
        ])
      );
    });

    // 4) 진행 중(active) 목표 카드
    var goalsSlot = $('today-goals-slot');
    clearNode(goalsSlot);
    var activeGoals = [];
    st.goals.forEach(function (g) {
      var gs = engine.goalStatus(st, g.id, today);
      if (gs && gs.status === 'active') activeGoals.push(gs);
    });

    if (activeGoals.length === 0) {
      goalsSlot.appendChild(
        el('div', { className: 'empty-box' }, [
          el('p', { text: '지금 진행 중인 목표가 없어요. 3일이나 7일 목표부터 가볍게 시작해 볼까요?' }),
          el('button', {
            type: 'button',
            className: 'btn btn--primary',
            text: '목표 세우기',
            on: {
              click: function () {
                switchTab('goals');
                var titleInput = $('goal-title-input');
                if (titleInput) titleInput.focus();
              }
            }
          })
        ])
      );
    } else {
      var stack = el('div', { className: 'goal-cards-stack' });
      activeGoals.forEach(function (gs) {
        stack.appendChild(
          el('article', { className: 'goal-card' }, [
            el('div', { className: 'goal-card__top' }, [
              el('div', { className: 'goal-card__title-wrap' }, [
                el('h3', { className: 'goal-card__title', text: gs.title }),
                el('p', {
                  className: 'goal-card__dates',
                  text: gs.startDate + ' ~ ' + gs.endDate + ' · ' + gs.dayNumber + '/' + gs.calendar.length + '일째'
                })
              ]),
              el('div', { className: 'goal-card__badges' }, [
                el('span', { className: 'dday-badge', text: 'D-' + gs.daysLeft })
              ])
            ]),
            buildTargetBars(gs.targets)
          ])
        );
      });
      goalsSlot.appendChild(stack);
    }

    // 5) 영상 목록 & 선택된 플레이어
    renderTodayVideos();
  }

  function renderTodayVideos() {
    var st = uiState.state;
    $('today-video-count').textContent = '총 ' + st.videos.length + '개';

    // 선택된 영상 유효성 확인
    var selectedVideo = null;
    if (uiState.selectedVideoId) {
      selectedVideo = st.videos.find(function (v) {
        return v.id === uiState.selectedVideoId;
      }) || null;
      if (!selectedVideo) uiState.selectedVideoId = null;
    }

    // 플레이어 영역
    var playerShell = $('video-player-shell');
    var embedSlot = $('player-embed-slot');
    var scriptSlot = $('player-script-slot');
    if (!selectedVideo) {
      playerShell.hidden = true;
      if (scriptSlot) {
        scriptSlot.hidden = true;
        clearNode(scriptSlot);
      }
      uiState.scriptVideoId = null;
      if (uiState.mountedYoutubeId !== null) {
        clearNode(embedSlot);
        uiState.mountedYoutubeId = null;
      }
    } else {
      playerShell.hidden = false;

      if (uiState.scriptVideoId !== selectedVideo.id) {
        uiState.scriptVideoId = selectedVideo.id;
        uiState.scriptOpen = true;
        uiState.scriptShowKo = false;
        uiState.scriptShadowMode = false;
        uiState.scriptSentenceIndex = 0;
      }

      // 메타 정보
      var metaSlot = $('player-meta-slot');
      clearNode(metaSlot);
      metaSlot.appendChild(
        el('div', { className: 'video-row__title-line' }, [
          el('h3', { className: 'player-meta__title', text: selectedVideo.title }),
          selectedVideo.newsDate
            ? el('span', { className: 'video-row__news-date', text: selectedVideo.newsDate })
            : null
        ])
      );
      metaSlot.appendChild(
        el('a', {
          className: 'btn btn--ghost btn--sm',
          href: 'https://www.youtube.com/watch?v=' + encodeURIComponent(selectedVideo.youtubeId),
          target: '_blank',
          rel: 'noopener noreferrer',
          text: '유튜브에서 열기 ↗'
        })
      );

      // iframe은 youtubeId가 달라졌을 때만 다시 생성 (시청 중 끊김 방지)
      // file://에서는 유튜브가 출처(referrer) 부재로 오류 153을 내므로 iframe 대신 안내 카드 표시
      if (uiState.mountedYoutubeId !== selectedVideo.youtubeId) {
        clearNode(embedSlot);
        if (window.location.protocol === 'file:') {
          embedSlot.classList.add('player-embed--notice');
          embedSlot.appendChild(
            el('div', { className: 'player-file-notice' }, [
              el('div', { className: 'player-file-notice__body' }, [
                el('h4', {
                  className: 'player-file-notice__title',
                  text: '더블클릭으로 연 화면에서는 유튜브가 재생을 막아요 (오류 153)'
                }),
                el('p', {
                  className: 'player-file-notice__step',
                  text: '폴더의 start.bat을 더블클릭해서 열어주세요'
                }),
                el('p', {
                  className: 'player-file-notice__note',
                  text: '기록은 주소마다 따로 저장돼요 — 옮기려면 기록 탭에서 JSON 내려받기 → start.bat 화면에서 불러오기'
                })
              ]),
              el('a', {
                className: 'btn btn--accent btn--lg player-file-notice__cta',
                href: 'https://www.youtube.com/watch?v=' + encodeURIComponent(selectedVideo.youtubeId),
                target: '_blank',
                rel: 'noopener noreferrer',
                text: '유튜브에서 열기'
              })
            ])
          );
        } else {
          embedSlot.classList.remove('player-embed--notice');
          embedSlot.appendChild(
            el('iframe', {
              src: 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(selectedVideo.youtubeId),
              title: selectedVideo.title,
              allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
              allowfullscreen: 'true',
              referrerpolicy: 'strict-origin-when-cross-origin'
            })
          );
        }
        uiState.mountedYoutubeId = selectedVideo.youtubeId;
      }

      // 대본 패널 (플레이어 아래, '다 들었어요' 위 — file://에서도 표시)
      renderScriptPanel(selectedVideo);

      // 컨트롤 (다 들었어요 / 영상 삭제)
      var watchedToday = selectedVideo.watchedOn.indexOf(today) !== -1;
      var controlsSlot = $('player-controls-slot');
      clearNode(controlsSlot);
      controlsSlot.appendChild(
        el('div', { className: 'player-controls__group' }, [
          el('button', {
            type: 'button',
            className: watchedToday ? 'btn btn--done' : 'btn btn--primary',
            text: watchedToday ? '오늘 다 들었어요 ✓' : '다 들었어요',
            on: {
              click: function () {
                var dateChanged = refreshToday(false);
                var alreadyWatched = selectedVideo.watchedOn.indexOf(today) !== -1;
                var res = engine.markWatched(uiState.state, selectedVideo.id, today);
                if (!res.ok) {
                  if (dateChanged) render();
                  showToast(res.error || '기록하지 못했습니다.');
                  return;
                }
                commitState(res.state, alreadyWatched ? '오늘 시청 기록이 이미 저장되어 있어요.' : '오늘 뉴스 듣기 완료!');
              }
            }
          }),
          el('span', {
            className: 'muted-text',
            text: '누적 ' + selectedVideo.watchedOn.length + '일 시청'
          })
        ])
      );
      controlsSlot.appendChild(
        el('button', {
          type: 'button',
          className: 'btn btn--danger-ghost btn--sm',
          text: '영상 삭제',
          on: {
            click: function () {
              handleDeleteVideo(selectedVideo);
            }
          }
        })
      );

      // 이 영상에 표현 추가하는 작은 입력칸
      renderQuickExprBox(selectedVideo);
    }

    // 영상 목록 (최근 추가 먼저)
    var listSlot = $('video-list-slot');
    clearNode(listSlot);
    if (st.videos.length === 0) {
      listSlot.appendChild(
        el('div', { className: 'empty-box' }, [
          el('p', { text: '아직 추가한 영상이 없어요. 위 입력칸에 귀뚜라미 영어 링크를 붙여넣어 보세요.' })
        ])
      );
      return;
    }

    if (!selectedVideo) {
      listSlot.appendChild(
        el('p', {
          className: 'muted-text',
          style: { margin: '0 0 8px' },
          text: '아래 목록에서 영상을 누르면 플레이어와 표현 입력칸이 열려요.'
        })
      );
    }

    var ul = el('ul', { className: 'video-list' });
    var reversed = st.videos.slice().reverse();
    reversed.forEach(function (video) {
      var isSelected = uiState.selectedVideoId === video.id;
      var isWatchedToday = video.watchedOn.indexOf(today) !== -1;
      var hasScript = Boolean(video.script && Array.isArray(video.script.en) && video.script.en.length > 0);
      var metaChildren = [
        el('span', { text: '추가 ' + video.addedOn })
      ];
      if (hasScript) {
        metaChildren.push(el('span', { className: 'script-badge', text: '대본' }));
      }
      if (isWatchedToday) {
        metaChildren.push(el('span', { className: 'watched-tag', text: '오늘 들음 ✓' }));
      } else if (video.watchedOn.length > 0) {
        metaChildren.push(el('span', { text: video.watchedOn.length + '일 들음' }));
      }

      ul.appendChild(
        el('li', { className: 'video-row' + (isSelected ? ' is-selected' : '') }, [
          el('button', {
            type: 'button',
            className: 'video-row__select',
            on: {
              click: function () {
                uiState.selectedVideoId = video.id;
                renderTodayVideos();
              }
            }
          }, [
            el('span', { className: 'video-row__title-line' }, [
              el('span', { className: 'video-row__title', text: video.title }),
              video.newsDate
                ? el('span', { className: 'video-row__news-date', text: video.newsDate })
                : null
            ]),
            el('span', { className: 'video-row__meta' }, metaChildren)
          ]),
          el('button', {
            type: 'button',
            className: 'btn btn--danger-ghost btn--sm',
            text: '삭제',
            on: {
              click: function () {
                handleDeleteVideo(video);
              }
            }
          })
        ])
      );
    });
    listSlot.appendChild(ul);
  }

  function buildScriptChunkNodes(sentence) {
    var chunks =
      typeof engine.scriptChunks === 'function'
        ? engine.scriptChunks(sentence)
        : [sentence];
    var wrap = el('div', { className: 'script-chunks' });
    chunks.forEach(function (chunk, idx) {
      if (idx > 0) {
        wrap.appendChild(el('span', { className: 'script-sep', 'aria-hidden': 'true', text: '/' }));
      }
      wrap.appendChild(el('span', { className: 'script-chunk', text: chunk }));
    });
    return wrap;
  }

  function renderScriptPanel(video) {
    var slot = $('player-script-slot');
    if (!slot) return;
    clearNode(slot);

    var script = video && video.script;
    if (!script || !Array.isArray(script.en) || script.en.length === 0) {
      slot.hidden = true;
      return;
    }

    slot.hidden = false;
    var sentences = script.en;
    if (uiState.scriptSentenceIndex >= sentences.length) {
      uiState.scriptSentenceIndex = sentences.length - 1;
    }
    if (uiState.scriptSentenceIndex < 0) {
      uiState.scriptSentenceIndex = 0;
    }

    // 헤더 (접기/펼치기)
    slot.appendChild(
      el('div', { className: 'script-panel__header' }, [
        el('div', { className: 'script-panel__title-group' }, [
          el('h4', { className: 'script-panel__title', text: '대본' }),
          el('span', { className: 'muted-text', text: sentences.length + '문장' })
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn--secondary btn--sm',
          'aria-expanded': uiState.scriptOpen ? 'true' : 'false',
          text: uiState.scriptOpen ? '접기' : '펼치기',
          on: {
            click: function () {
              uiState.scriptOpen = !uiState.scriptOpen;
              renderScriptPanel(video);
            }
          }
        })
      ])
    );

    if (!uiState.scriptOpen) return;

    // 도구 막대 (번역 보기 / 따라 말하기 모드 토글)
    slot.appendChild(
      el('div', { className: 'script-panel__toolbar' }, [
        el('button', {
          type: 'button',
          className: 'btn btn--chip' + (uiState.scriptShowKo ? ' is-selected' : ''),
          'aria-pressed': uiState.scriptShowKo ? 'true' : 'false',
          text: uiState.scriptShowKo ? '번역 숨기기' : '번역 보기',
          on: {
            click: function () {
              uiState.scriptShowKo = !uiState.scriptShowKo;
              renderScriptPanel(video);
            }
          }
        }),
        el('button', {
          type: 'button',
          className: 'btn btn--chip' + (uiState.scriptShadowMode ? ' is-selected' : ''),
          'aria-pressed': uiState.scriptShadowMode ? 'true' : 'false',
          text: uiState.scriptShadowMode ? '전체 대본 보기' : '따라 말하기 모드',
          on: {
            click: function () {
              uiState.scriptShadowMode = !uiState.scriptShadowMode;
              renderScriptPanel(video);
            }
          }
        })
      ])
    );

    // 대본 본문 (따라 말하기 모드 vs 전체 보기)
    if (uiState.scriptShadowMode) {
      var idx = uiState.scriptSentenceIndex;
      slot.appendChild(
        el('div', { className: 'script-shadow-stage' }, [
          el('div', { className: 'script-shadow-stage__top' }, [
            el('span', { text: '따라 말하기 모드' }),
            el('span', { text: (idx + 1) + ' / ' + sentences.length })
          ]),
          buildScriptChunkNodes(sentences[idx]),
          el('div', { className: 'script-shadow-nav' }, [
            el('button', {
              type: 'button',
              className: 'btn btn--secondary btn--sm',
              disabled: idx === 0,
              text: '← 이전',
              on: {
                click: function () {
                  if (uiState.scriptSentenceIndex > 0) {
                    uiState.scriptSentenceIndex -= 1;
                    renderScriptPanel(video);
                  }
                }
              }
            }),
            el('button', {
              type: 'button',
              className: 'btn btn--primary btn--sm',
              disabled: idx >= sentences.length - 1,
              text: '다음 →',
              on: {
                click: function () {
                  if (uiState.scriptSentenceIndex < sentences.length - 1) {
                    uiState.scriptSentenceIndex += 1;
                    renderScriptPanel(video);
                  }
                }
              }
            })
          ])
        ])
      );
    } else {
      var ol = el('ol', { className: 'script-list' });
      sentences.forEach(function (sentence, i) {
        ol.appendChild(
          el('li', { className: 'script-sentence' }, [
            el('span', { className: 'script-sentence__num', text: String(i + 1) }),
            buildScriptChunkNodes(sentence)
          ])
        );
      });
      slot.appendChild(ol);
    }

    // 한국어 번역 (토글 시 표시, 기본 숨김)
    if (uiState.scriptShowKo) {
      var koText = typeof script.ko === 'string' && script.ko.trim()
        ? script.ko
        : '이 영상에는 한국어 번역이 없어요.';
      slot.appendChild(
        el('div', { className: 'script-ko-box' }, [
          el('span', { className: 'script-ko-box__label', text: '한국어 번역' }),
          el('span', { text: koText })
        ])
      );
    }
  }

  function renderQuickExprBox(video) {
    var slot = $('player-quick-expr-slot');
    clearNode(slot);

    var enInput = el('input', {
      type: 'text',
      className: 'input',
      placeholder: '영어 표현 (예: go public)',
      autocomplete: 'off',
      'aria-label': '이 영상의 영어 표현'
    });
    var koInput = el('input', {
      type: 'text',
      className: 'input',
      placeholder: '뜻 (예: 상장하다)',
      autocomplete: 'off',
      'aria-label': '이 영상의 표현 뜻'
    });
    var errorEl = el('span', { className: 'form-error', role: 'alert' });

    var form = el('form', {
      className: 'form-stack',
      novalidate: 'true',
      on: {
        submit: function (e) {
          e.preventDefault();
          errorEl.textContent = '';
          refreshToday(false);
          var res = engine.addExpression(
            uiState.state,
            { en: enInput.value, ko: koInput.value, note: '', videoRef: video.id },
            today
          );
          if (!res.ok) {
            errorEl.textContent = res.error || '표현을 추가하지 못했습니다.';
            return;
          }
          commitState(res.state, '표현을 저장했어요!');
        }
      }
    }, [
      el('div', { className: 'form-row-2' }, [enInput, koInput]),
      el('div', { className: 'form-actions' }, [
        el('button', { type: 'submit', className: 'btn btn--primary btn--sm', text: '이 영상에 표현 추가' }),
        errorEl
      ])
    ]);

    slot.appendChild(el('h4', { className: 'quick-expr-box__title', text: '들으면서 바로 표현 적기' }));
    slot.appendChild(form);

    // 이 영상에 달린 표현 간단 미리보기
    var linkedExprs = uiState.state.expressions.filter(function (expr) {
      return expr.videoRef === video.id;
    });
    if (linkedExprs.length > 0) {
      var previewList = el('ul', { className: 'quick-expr-list' });
      linkedExprs.slice().reverse().forEach(function (expr) {
        previewList.appendChild(
          el('li', { className: 'quick-expr-item' }, [
            el('span', null, [
              el('strong', { text: expr.en }),
              ' — ',
              expr.ko
            ]),
            expr.memorizedOn ? el('span', { className: 'memorized-badge', text: '외움 ✓' }) : null
          ])
        );
      });
      slot.appendChild(previewList);
    }
  }

  function handleDeleteVideo(video) {
    var ok = window.confirm('"' + video.title + '" 영상을 삭제할까요?\n(이 영상에 적은 표현은 지워지지 않고 "영상 없음"으로 남아요)');
    if (!ok) return;
    var res = engine.deleteVideo(uiState.state, video.id);
    if (!res.ok) {
      showToast(res.error || '영상을 삭제하지 못했습니다.');
      return;
    }
    if (uiState.selectedVideoId === video.id) {
      uiState.selectedVideoId = null;
    }
    commitState(res.state, '영상을 삭제했어요.');
  }

  /* -------------------- 탭 2: 목표 -------------------- */
  function renderGoalsTab() {
    var st = uiState.state;
    $('goals-total-count').textContent = '총 ' + st.goals.length + '개';

    var slot = $('goals-list-slot');
    clearNode(slot);

    if (st.goals.length === 0) {
      slot.appendChild(
        el('div', { className: 'empty-box' }, [
          el('p', { text: '아직 세운 목표가 없어요. 위에서 3일·7일 목표를 만들어 보세요!' })
        ])
      );
      return;
    }

    var order = { active: 0, upcoming: 1, achieved: 2, failed: 3 };
    var list = st.goals
      .map(function (g, idx) {
        return { goal: g, status: engine.goalStatus(st, g.id, today), idx: idx };
      })
      .filter(function (item) { return Boolean(item.status); });

    list.sort(function (a, b) {
      var diff = order[a.status.status] - order[b.status.status];
      if (diff !== 0) return diff;
      return b.idx - a.idx;
    });

    var stack = el('div', { className: 'goal-cards-stack' });
    list.forEach(function (item) {
      var gs = item.status;
      var badges = [
        el('span', {
          className: 'status-badge status-badge--' + gs.status,
          text: STATUS_LABELS[gs.status] || gs.status
        })
      ];
      if (gs.status === 'active') {
        badges.push(el('span', { className: 'dday-badge', text: 'D-' + gs.daysLeft }));
      }
      badges.push(
        el('button', {
          type: 'button',
          className: 'btn btn--danger-ghost btn--sm',
          text: '삭제',
          on: {
            click: function () {
              var ok = window.confirm('"' + gs.title + '" 목표를 삭제할까요?');
              if (!ok) return;
              var res = engine.deleteGoal(uiState.state, gs.goalId);
              if (!res.ok) {
                showToast(res.error || '목표를 삭제하지 못했습니다.');
                return;
              }
              commitState(res.state, '목표를 삭제했어요.');
            }
          }
        })
      );

      // 기간 달력
      var cal = el('div', { className: 'goal-calendar', 'aria-label': '목표 기간 달력' });
      gs.calendar.forEach(function (day, i) {
        var classes = ['cal-cell'];
        if (day.studied) classes.push('is-studied');
        if (day.date === today) classes.push('is-today');
        if (engine.daysBetween(today, day.date) > 0) classes.push('is-future');

        var label = day.date + (day.studied ? ' (공부함)' : '') + (day.date === today ? ' [오늘]' : '');
        cal.appendChild(
          el('div', { className: classes.join(' '), title: label, 'aria-label': label }, [
            el('span', { text: formatShortDate(day.date, i === 0) })
          ])
        );
      });

      stack.appendChild(
        el('article', {
          className: 'goal-card' + (gs.status === 'achieved' ? ' goal-card--achieved' : '')
        }, [
          el('div', { className: 'goal-card__top' }, [
            el('div', { className: 'goal-card__title-wrap' }, [
              el('h3', { className: 'goal-card__title', text: gs.title }),
              el('p', {
                className: 'goal-card__dates',
                text: gs.startDate + ' ~ ' + gs.endDate + ' (' + gs.calendar.length + '일)'
              })
            ]),
            el('div', { className: 'goal-card__badges' }, badges)
          ]),
          buildTargetBars(gs.targets),
          cal
        ])
      );
    });
    slot.appendChild(stack);
  }

  /* -------------------- 탭 3: 표현장 & 퀴즈 -------------------- */
  function syncVideoSelectOptions(selectEl, currentValue) {
    clearNode(selectEl);
    selectEl.appendChild(el('option', { value: '', text: '영상 없음' }));
    uiState.state.videos.slice().reverse().forEach(function (v) {
      selectEl.appendChild(el('option', { value: v.id, text: v.title }));
    });
    selectEl.value = currentValue || '';
  }

  function renderExpressionsTab() {
    var st = uiState.state;
    var selectEl = $('expr-video-select');
    var prevVal = selectEl.value;
    syncVideoSelectOptions(selectEl, prevVal);

    $('expr-total-count').textContent = '총 ' + st.expressions.length + '개';

    renderQuizStage();
    renderExpressionGroups();
  }

  function renderExpressionGroups() {
    var st = uiState.state;
    var slot = $('expr-groups-slot');
    clearNode(slot);

    if (st.expressions.length === 0) {
      slot.appendChild(
        el('div', { className: 'empty-box' }, [
          el('p', { text: '아직 저장한 표현이 없어요. 위 입력칸이나 오늘 탭 영상 아래에서 표현을 적어보세요.' })
        ])
      );
      return;
    }

    var videoMap = {};
    st.videos.forEach(function (v) {
      videoMap[v.id] = v;
    });

    // 영상별 묶음 생성 (최근 추가 영상 우선 + 영상 없음 묶음)
    var groups = [];
    st.videos.slice().reverse().forEach(function (v) {
      var items = st.expressions.filter(function (e) { return e.videoRef === v.id; });
      if (items.length > 0) {
        groups.push({ title: v.title, items: items });
      }
    });
    var unlinked = st.expressions.filter(function (e) {
      return !e.videoRef || !videoMap[e.videoRef];
    });
    if (unlinked.length > 0) {
      groups.push({ title: '영상 없음', items: unlinked });
    }

    groups.forEach(function (group) {
      var list = el('ul', { className: 'expr-list' });
      group.items.slice().reverse().forEach(function (expr) {
        list.appendChild(buildExpressionCard(expr));
      });

      slot.appendChild(
        el('section', { className: 'expr-group' }, [
          el('h3', { className: 'expr-group__title' }, [
            el('span', { text: group.title }),
            el('span', { className: 'muted-text', text: group.items.length + '개' })
          ]),
          list
        ])
      );
    });
  }

  function buildExpressionCard(expr) {
    var todayShadows = expr.shadow.filter(function (s) {
      return s.date === today;
    }).length;
    var totalShadows = expr.shadow.length;
    var isEditing = uiState.editingExprId === expr.id;

    var cardChildren = [
      el('div', { className: 'expr-card__head' }, [
        el('span', { className: 'expr-card__en', text: expr.en }),
        expr.memorizedOn
          ? el('span', {
              className: 'memorized-badge',
              title: '외운 날짜: ' + expr.memorizedOn,
              text: '외움 ✓'
            })
          : null
      ]),
      el('div', { className: 'expr-card__ko', text: expr.ko }),
      expr.note ? el('div', { className: 'expr-card__note', text: expr.note }) : null,
      el('div', { className: 'expr-card__actions' }, [
        el('div', { className: 'expr-card__shadow-wrap' }, [
          el('button', {
            type: 'button',
            className: 'btn btn--ghost btn--sm',
            text: '따라 말했어요',
            on: {
              click: function () {
                var dateChanged = refreshToday(false);
                var res = engine.logShadow(uiState.state, expr.id, today);
                if (!res.ok) {
                  if (dateChanged) render();
                  showToast(res.error || '기록하지 못했습니다.');
                  return;
                }
                commitState(res.state, '따라 말하기 +1회!');
              }
            }
          }),
          el('span', {
            className: 'shadow-count',
            text: '오늘 ' + todayShadows + '회' + (totalShadows > todayShadows ? ' · 누적 ' + totalShadows + '회' : '')
          })
        ]),
        el('div', { className: 'expr-card__edit-btns' }, [
          el('button', {
            type: 'button',
            className: 'btn btn--secondary btn--sm',
            text: isEditing ? '닫기' : '수정',
            on: {
              click: function () {
                uiState.editingExprId = isEditing ? null : expr.id;
                uiState.editError = '';
                renderExpressionGroups();
              }
            }
          }),
          el('button', {
            type: 'button',
            className: 'btn btn--danger-ghost btn--sm',
            text: '삭제',
            on: {
              click: function () {
                var ok = window.confirm('"' + expr.en + '" 표현을 삭제할까요?');
                if (!ok) return;
                var res = engine.deleteExpression(uiState.state, expr.id);
                if (!res.ok) {
                  showToast(res.error || '삭제하지 못했습니다.');
                  return;
                }
                if (uiState.editingExprId === expr.id) uiState.editingExprId = null;
                if (uiState.quiz) uiState.quiz = null;
                commitState(res.state, '표현을 삭제했어요.');
              }
            }
          })
        ])
      ])
    ];

    if (isEditing) {
      var enIn = el('input', { type: 'text', className: 'input', value: expr.en, placeholder: '영어 표현' });
      var koIn = el('input', { type: 'text', className: 'input', value: expr.ko, placeholder: '뜻' });
      var noteIn = el('input', { type: 'text', className: 'input', value: expr.note || '', placeholder: '메모 (선택)' });
      var vidSel = el('select', { className: 'input' });
      syncVideoSelectOptions(vidSel, expr.videoRef || '');
      var errEl = el('span', { className: 'form-error', role: 'alert', text: uiState.editError });

      cardChildren.push(
        el('form', {
          className: 'expr-edit-form',
          novalidate: 'true',
          on: {
            submit: function (e) {
              e.preventDefault();
              var patch = {
                en: enIn.value,
                ko: koIn.value,
                note: noteIn.value,
                videoRef: vidSel.value ? vidSel.value : null
              };
              var res = engine.updateExpression(uiState.state, expr.id, patch);
              if (!res.ok) {
                uiState.editError = res.error || '수정하지 못했습니다.';
                errEl.textContent = uiState.editError;
                return;
              }
              uiState.editingExprId = null;
              uiState.editError = '';
              commitState(res.state, '표현을 수정했어요.');
            }
          }
        }, [
          el('div', { className: 'form-row-2' }, [enIn, koIn]),
          el('div', { className: 'form-row-2' }, [noteIn, vidSel]),
          el('div', { className: 'form-actions' }, [
            el('button', { type: 'submit', className: 'btn btn--primary btn--sm', text: '저장' }),
            el('button', {
              type: 'button',
              className: 'btn btn--secondary btn--sm',
              text: '취소',
              on: {
                click: function () {
                  uiState.editingExprId = null;
                  uiState.editError = '';
                  renderExpressionGroups();
                }
              }
            }),
            errEl
          ])
        ])
      );
    }

    return el('li', { className: 'expr-card' + (expr.memorizedOn ? ' is-memorized' : '') }, cardChildren);
  }

  /* -------------------- 퀴즈 흐름 -------------------- */
  function startQuiz() {
    refreshToday(true);
    var msgEl = $('quiz-start-message');
    msgEl.textContent = '';

    if (uiState.state.expressions.length === 0) {
      msgEl.textContent = '먼저 표현을 적어주세요.';
      uiState.quiz = null;
      renderQuizStage();
      return;
    }

    var seed = Math.floor(Math.random() * 2147483647) + 1;
    var ids = engine.pickQuiz(uiState.state, today, 10, seed);
    if (!ids || ids.length === 0) {
      msgEl.textContent = '먼저 표현을 적어주세요.';
      uiState.quiz = null;
      renderQuizStage();
      return;
    }

    uiState.quiz = {
      ids: ids,
      index: 0,
      phase: 'ask', // 'ask' | 'reveal-auto' | 'reveal-self' | 'done'
      userInput: '',
      autoCorrect: false,
      results: []
    };
    renderQuizStage();
  }

  function findExprById(id) {
    return uiState.state.expressions.find(function (e) {
      return e.id === id;
    }) || null;
  }

  function recordQuizAnswer(expr, correct) {
    var dateChanged = refreshToday(false);
    var beforeMem = Boolean(expr.memorizedOn);
    var res = engine.answerQuiz(uiState.state, expr.id, correct, today);
    if (!res.ok) {
      if (dateChanged) render();
      showToast(res.error || '퀴즈 결과를 저장하지 못했습니다.');
      return false;
    }
    var updatedExpr = res.state.expressions.find(function (e) { return e.id === expr.id; });
    var afterMem = Boolean(updatedExpr && updatedExpr.memorizedOn);
    uiState.quiz.results.push({
      exprId: expr.id,
      en: expr.en,
      ko: expr.ko,
      correct: correct,
      newlyMemorized: !beforeMem && afterMem
    });
    uiState.state = res.state;
    saveAppState();
    checkGoalCelebrations();
    return true;
  }

  function advanceQuiz() {
    if (!uiState.quiz) return;
    if (uiState.quiz.index + 1 >= uiState.quiz.ids.length) {
      uiState.quiz.phase = 'done';
    } else {
      uiState.quiz.index += 1;
      uiState.quiz.phase = 'ask';
      uiState.quiz.userInput = '';
      uiState.quiz.autoCorrect = false;
    }
    render();
  }

  function renderQuizStage() {
    var slot = $('quiz-stage-slot');
    clearNode(slot);

    var q = uiState.quiz;
    if (!q) return;

    if (q.phase === 'done') {
      var correctCount = q.results.filter(function (r) { return r.correct; }).length;
      var newlyMem = q.results.filter(function (r) { return r.newlyMemorized; });

      var summaryChildren = [
        el('div', { className: 'quiz-stage__top' }, [
          el('span', { text: '퀴즈 완료' }),
          el('span', { text: q.results.length + '문제' })
        ]),
        el('div', {
          className: 'quiz-prompt',
          text: q.results.length + '문제 중 ' + correctCount + '개 맞혔어요!'
        })
      ];

      if (newlyMem.length > 0) {
        var memUl = el('ul', { className: 'quiz-summary-list' });
        newlyMem.forEach(function (item) {
          memUl.appendChild(
            el('li', { className: 'quiz-summary-item', text: '새로 외움 ✓  ' + item.en + ' — ' + item.ko })
          );
        });
        summaryChildren.push(el('div', null, [
          el('strong', { text: '이번에 새로 외운 표현 (' + newlyMem.length + '개)' }),
          memUl
        ]));
      } else {
        summaryChildren.push(
          el('p', { className: 'muted-text', text: '서로 다른 날 연속 2번 맞히면 외운 표현으로 올라가요.' })
        );
      }

      summaryChildren.push(
        el('div', { className: 'form-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn btn--accent',
            text: '다시 풀기',
            on: { click: startQuiz }
          }),
          el('button', {
            type: 'button',
            className: 'btn btn--secondary',
            text: '닫기',
            on: {
              click: function () {
                uiState.quiz = null;
                renderQuizStage();
              }
            }
          })
        ])
      );

      slot.appendChild(el('div', { className: 'quiz-stage' }, summaryChildren));
      return;
    }

    var expr = findExprById(q.ids[q.index]);
    if (!expr) {
      advanceQuiz();
      return;
    }

    var stageChildren = [
      el('div', { className: 'quiz-stage__top' }, [
        el('span', { text: '문제 ' + (q.index + 1) + ' / ' + q.ids.length }),
        el('button', {
          type: 'button',
          className: 'btn btn--secondary btn--sm',
          text: '퀴즈 종료',
          on: {
            click: function () {
              uiState.quiz = null;
              renderQuizStage();
            }
          }
        })
      ]),
      el('div', { className: 'quiz-prompt', text: expr.ko })
    ];

    if (q.phase === 'ask') {
      var ansInput = el('input', {
        type: 'text',
        className: 'input',
        placeholder: '영어로 입력 (비우고 바로 정답을 봐도 돼요)',
        autocomplete: 'off',
        'aria-label': '영어 표현 답안 입력'
      });

      var form = el('form', {
        className: 'form-stack',
        novalidate: 'true',
        on: {
          submit: function (e) {
            e.preventDefault();
            var typed = ansInput.value.trim();
            q.userInput = typed;
            if (typed.length > 0) {
              var ok = engine.checkAnswer(typed, expr.en);
              q.autoCorrect = ok;
              if (recordQuizAnswer(expr, ok)) {
                q.phase = 'reveal-auto';
                render();
              }
            } else {
              q.phase = 'reveal-self';
              renderQuizStage();
            }
          }
        }
      }, [
        ansInput,
        el('div', { className: 'form-actions' }, [
          el('button', { type: 'submit', className: 'btn btn--primary', text: '정답 보기' })
        ])
      ]);

      stageChildren.push(form);
      slot.appendChild(el('div', { className: 'quiz-stage' }, stageChildren));
      if (uiState.tab === 'expressions') ansInput.focus();
      return;
    }

    if (q.phase === 'reveal-auto') {
      var isLast = q.index + 1 >= q.ids.length;
      stageChildren.push(
        el('span', {
          className: 'quiz-verdict ' + (q.autoCorrect ? 'quiz-verdict--ok' : 'quiz-verdict--no'),
          text: q.autoCorrect ? '자동 채점: 정답이에요!' : '자동 채점: 아쉽게 틀렸어요'
        })
      );
      stageChildren.push(
        el('div', { className: 'quiz-answer-box' }, [
          el('div', { className: 'muted-text', text: '내 답: ' + q.userInput }),
          el('div', { className: 'quiz-answer-box__en', text: '정답: ' + expr.en }),
          expr.note ? el('div', { className: 'muted-text', text: '메모: ' + expr.note }) : null
        ])
      );
      stageChildren.push(
        el('div', { className: 'form-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn btn--primary',
            text: isLast ? '결과 보기' : '다음 문제',
            on: { click: advanceQuiz }
          })
        ])
      );
      slot.appendChild(el('div', { className: 'quiz-stage' }, stageChildren));
      return;
    }

    if (q.phase === 'reveal-self') {
      stageChildren.push(
        el('div', { className: 'quiz-answer-box' }, [
          el('div', { className: 'quiz-answer-box__en', text: expr.en }),
          expr.note ? el('div', { className: 'muted-text', text: '메모: ' + expr.note }) : null
        ])
      );
      stageChildren.push(
        el('div', { className: 'form-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn btn--primary',
            text: '알았어요',
            on: {
              click: function () {
                if (recordQuizAnswer(expr, true)) advanceQuiz();
              }
            }
          }),
          el('button', {
            type: 'button',
            className: 'btn btn--danger-ghost',
            text: '몰랐어요',
            on: {
              click: function () {
                if (recordQuizAnswer(expr, false)) advanceQuiz();
              }
            }
          })
        ])
      );
      slot.appendChild(el('div', { className: 'quiz-stage' }, stageChildren));
    }
  }

  /* -------------------- 탭 4: 기록 -------------------- */
  function renderRecordsTab() {
    var st = uiState.state;
    var studied = engine.studiedDates(st);
    var studiedSet = new Set(studied);

    // 최근 5주 달력 (엔진 daysBetween + addDays만 사용)
    var todayDow = ((engine.daysBetween(REF_SUNDAY, today) % 7) + 7) % 7;
    var startDate = engine.addDays(today, -(todayDow + 28));

    $('records-calendar-range').textContent = startDate + ' ~ ' + today;

    var calSlot = $('records-calendar-slot');
    clearNode(calSlot);

    var headerRow = el('div', { className: 'calendar-weekdays' });
    WEEKDAY_LABELS.forEach(function (w) {
      headerRow.appendChild(el('span', { text: w }));
    });
    calSlot.appendChild(headerRow);

    var grid = el('div', { className: 'calendar-grid-5w', 'aria-label': '최근 5주 공부 달력' });
    for (var i = 0; i < 35; i += 1) {
      var d = engine.addDays(startDate, i);
      var isFuture = engine.daysBetween(today, d) > 0;
      var isStudied = !isFuture && studiedSet.has(d);
      var classes = ['cal-cell'];
      if (isStudied) classes.push('is-studied');
      if (d === today) classes.push('is-today');
      if (isFuture) classes.push('is-future');

      var label = d + (isStudied ? ' (공부함)' : '') + (d === today ? ' [오늘]' : '');
      grid.appendChild(
        el('div', { className: classes.join(' '), title: label, 'aria-label': label }, [
          el('span', { text: formatShortDate(d, i === 0) })
        ])
      );
    }
    calSlot.appendChild(grid);

    // 통계 6종
    var memorizedCount = st.expressions.filter(function (e) {
      return Boolean(e.memorizedOn);
    }).length;
    var totalShadowCount = st.expressions.reduce(function (acc, e) {
      return acc + e.shadow.length;
    }, 0);
    var achievedGoalCount = st.goals.filter(function (g) {
      var gs = engine.goalStatus(st, g.id, today);
      return gs && gs.status === 'achieved';
    }).length;

    var stats = [
      { label: '등록한 영상', value: st.videos.length + '개' },
      { label: '적은 표현', value: st.expressions.length + '개' },
      { label: '외운 표현', value: memorizedCount + '개' },
      { label: '따라 말하기 총 횟수', value: totalShadowCount + '회' },
      { label: '공부한 날', value: studied.length + '일' },
      { label: '달성한 목표', value: achievedGoalCount + '개' }
    ];

    var statsSlot = $('records-stats-slot');
    clearNode(statsSlot);
    stats.forEach(function (item) {
      statsSlot.appendChild(
        el('div', { className: 'stat-tile' }, [
          el('div', { className: 'stat-tile__label', text: item.label }),
          el('div', { className: 'stat-tile__value', text: item.value })
        ])
      );
    });
  }

  /* -------------------- 전체 렌더 -------------------- */
  function render() {
    if (!engine || !uiState.state) return;
    renderTodayTab();
    renderGoalsTab();
    renderExpressionsTab();
    renderRecordsTab();
  }

  /* -------------------- 이벤트 바인딩 -------------------- */
  function bindEvents() {
    // 탭 버튼
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.dataset.tab);
      });
    });

    // 이동 보조 버튼
    document.querySelectorAll('[data-goto-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.dataset.gotoTab);
      });
    });

    // 영상 링크 입력 힌트 (엔진 extractYoutubeId 사용)
    var urlInput = $('video-url-input');
    var urlHint = $('video-url-hint');
    urlInput.addEventListener('input', function () {
      var val = urlInput.value.trim();
      if (!val) {
        urlHint.textContent = '';
        return;
      }
      var ytId = engine.extractYoutubeId(val);
      urlHint.textContent = ytId ? '영상 ID 확인됨: ' + ytId : '유효한 유튜브 링크나 11자 ID를 입력해 주세요.';
    });

    // 영상 추가 폼
    $('video-add-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('video-add-error');
      errEl.textContent = '';
      var dateChanged = refreshToday(false);

      var res = engine.addVideo(
        uiState.state,
        { url: $('video-url-input').value, title: $('video-title-input').value },
        today
      );
      if (!res.ok) {
        if (dateChanged) render();
        errEl.textContent = res.error || '영상을 추가하지 못했습니다.';
        return;
      }

      $('video-url-input').value = '';
      $('video-title-input').value = '';
      urlHint.textContent = '';
      uiState.selectedVideoId = res.id;
      commitState(res.state, '영상을 추가했어요!');
    });

    // Claude 정리 불러오기 (.json)
    var noteImportInput = $('note-import-input');
    if (noteImportInput) {
      var noteImportSeq = 0;
      noteImportInput.addEventListener('change', function (e) {
        var input = e.target;
        var file = input.files && input.files[0];
        if (!file) return;

        noteImportSeq += 1;
        var reqId = noteImportSeq;
        var msgEl = $('note-import-message');
        msgEl.className = 'note-import-message';
        msgEl.textContent = '';

        var reader = new FileReader();
        reader.onload = function () {
          if (reqId !== noteImportSeq) return;
          var text = typeof reader.result === 'string' ? reader.result : '';
          input.value = '';
          var dateChanged = refreshToday(false);

          if (typeof engine.parseNote !== 'function' || typeof engine.importNote !== 'function') {
            if (dateChanged) render();
            msgEl.classList.add('is-error');
            msgEl.textContent = '엔진에서 정리 불러오기 기능을 지원하지 않습니다.';
            return;
          }

          var parsed = engine.parseNote(text);
          if (!parsed || !parsed.ok) {
            if (dateChanged) render();
            msgEl.classList.add('is-error');
            msgEl.textContent = (parsed && parsed.error) || '정리 파일을 읽지 못했습니다.';
            return;
          }

          var imported = engine.importNote(uiState.state, parsed.note, today);
          if (!imported || !imported.ok) {
            if (dateChanged) render();
            msgEl.classList.add('is-error');
            msgEl.textContent = (imported && imported.error) || '정리 파일을 불러오지 못했습니다.';
            return;
          }

          uiState.selectedVideoId = imported.id;
          uiState.scriptVideoId = null; // 새 영상/갱신 대본이 펼쳐진 상태로 열리도록 초기화
          var summary = '표현 ' + imported.added + '개 추가 (' + imported.skipped + '개는 이미 있음)';
          msgEl.classList.add('is-ok');
          msgEl.textContent = summary;
          commitState(imported.state, summary);
        };
        reader.onerror = function () {
          if (reqId !== noteImportSeq) return;
          msgEl.className = 'note-import-message is-error';
          msgEl.textContent = '파일을 읽지 못했습니다.';
          input.value = '';
        };
        reader.readAsText(file, 'utf-8');
      });
    }

    // 목표 기간 프리셋 버튼 & 직접 입력 동기화
    var presetBtns = document.querySelectorAll('[data-days-preset]');
    var daysInput = $('goal-days-input');

    function syncPresetHighlight() {
      var val = String(daysInput.value).trim();
      presetBtns.forEach(function (btn) {
        btn.classList.toggle('is-selected', btn.dataset.daysPreset === val);
      });
    }

    presetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        daysInput.value = btn.dataset.daysPreset;
        syncPresetHighlight();
      });
    });
    daysInput.addEventListener('input', syncPresetHighlight);

    // 새 목표 폼
    $('goal-add-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('goal-add-error');
      errEl.textContent = '';
      var dateChanged = refreshToday(false);

      var rawDays = $('goal-days-input').value.trim();
      var rawMem = $('goal-memorize-input').value.trim();
      var rawShadow = $('goal-shadow-input').value.trim();

      var payload = {
        title: $('goal-title-input').value,
        startDate: $('goal-start-input').value,
        days: rawDays === '' ? NaN : Number(rawDays),
        targets: {
          memorize: rawMem === '' ? 0 : Number(rawMem),
          streak: Boolean($('goal-streak-input').checked),
          shadow: rawShadow === '' ? 0 : Number(rawShadow)
        }
      };

      var res = engine.createGoal(uiState.state, payload, today);
      if (!res.ok) {
        if (dateChanged) render();
        errEl.textContent = res.error || '목표를 만들지 못했습니다.';
        return;
      }

      $('goal-title-input').value = '';
      $('goal-start-input').value = today;
      $('goal-days-input').value = '7';
      $('goal-memorize-input').value = '5';
      $('goal-shadow-input').value = '20';
      $('goal-streak-input').checked = true;
      syncPresetHighlight();

      commitState(res.state, '새 목표를 만들었어요!');
    });

    // 표현장 추가 폼
    $('expr-add-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('expr-add-error');
      errEl.textContent = '';
      var dateChanged = refreshToday(false);

      var videoVal = $('expr-video-select').value;
      var res = engine.addExpression(
        uiState.state,
        {
          en: $('expr-en-input').value,
          ko: $('expr-ko-input').value,
          note: $('expr-note-input').value,
          videoRef: videoVal ? videoVal : null
        },
        today
      );
      if (!res.ok) {
        if (dateChanged) render();
        errEl.textContent = res.error || '표현을 추가하지 못했습니다.';
        return;
      }

      $('expr-en-input').value = '';
      $('expr-ko-input').value = '';
      $('expr-note-input').value = '';
      commitState(res.state, '표현을 추가했어요!');
    });

    // 퀴즈 시작 버튼
    $('start-quiz-btn').addEventListener('click', startQuiz);

    // 백업 내려받기
    $('backup-export-btn').addEventListener('click', function () {
      refreshToday(true);
      var msgEl = $('backup-message');
      msgEl.className = 'backup-message';
      try {
        var json = JSON.stringify(uiState.state, null, 2);
        var blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = 'guiturami-study-' + today + '.json';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        msgEl.classList.add('is-ok');
        msgEl.textContent = '백업 파일을 내려받았어요.';
      } catch (_err) {
        msgEl.classList.add('is-error');
        msgEl.textContent = '파일을 내려받는 중 문제가 생겼어요.';
      }
    });

    // 백업 불러오기
    $('backup-import-input').addEventListener('change', function (e) {
      var input = e.target;
      var file = input.files && input.files[0];
      var msgEl = $('backup-message');
      msgEl.className = 'backup-message';
      if (!file) return;

      var reader = new FileReader();
      reader.onload = function () {
        var text = typeof reader.result === 'string' ? reader.result : '';
        refreshToday(false);

        var check = validateBackupData(text);
        if (!check.ok) {
          msgEl.classList.add('is-error');
          msgEl.textContent = check.error;
          input.value = '';
          return;
        }

        var ok = window.confirm('현재 기록을 모두 덮어쓰고 선택한 백업 파일로 불러올까요?');
        input.value = '';
        if (!ok) return;

        // 복원 시 축하 기록을 비우고, 이미 달성된 목표만 다시 본 것으로 저장
        uiState.celebratedIds = new Set();
        check.state.goals.forEach(function (g) {
          var gs = engine.goalStatus(check.state, g.id, today);
          if (gs && gs.status === 'achieved') {
            uiState.celebratedIds.add(gs.goalId);
          }
        });
        saveCelebratedIds();

        uiState.selectedVideoId = null;
        uiState.editingExprId = null;
        uiState.quiz = null;
        commitState(check.state, '백업을 불러왔어요!');
        msgEl.classList.add('is-ok');
        msgEl.textContent = '백업 파일을 성공적으로 불러왔어요.';
      };
      reader.onerror = function () {
        msgEl.classList.add('is-error');
        msgEl.textContent = '파일을 읽지 못했습니다.';
        input.value = '';
      };
      reader.readAsText(file, 'utf-8');
    });

    // 탭이 다시 보일 때 날짜 변경 확인
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        refreshToday(true);
      }
    });

    // 축하 모달 닫기
    $('celebration-close-btn').addEventListener('click', function () {
      $('celebration-modal').hidden = true;
    });
    $('celebration-modal').addEventListener('click', function (e) {
      if (e.target === $('celebration-modal')) {
        $('celebration-modal').hidden = true;
      }
    });
  }

  /* -------------------- 초기화 -------------------- */
  function init() {
    engine = window.StudyEngine;
    $('today-badge').textContent = today;
    $('goal-start-input').value = today;

    if (window.location.protocol === 'file:') {
      $('file-protocol-banner').hidden = false;
    }

    if (!engine) {
      $('engine-error-banner').hidden = false;
      return;
    }

    loadCelebratedIds();
    var saved = readStorage(STORAGE_KEY);
    if (saved !== null) {
      var loaded = engine.loadState(saved);
      if (isStateEmpty(loaded) && hasOriginalItems(saved)) {
        writeStorage(BROKEN_STORAGE_KEY, saved);
        var brokenBanner = $('broken-storage-banner');
        if (brokenBanner) brokenBanner.hidden = false;
      }
      uiState.state = loaded;
    } else {
      uiState.state = engine.emptyState();
    }

    bindEvents();
    checkGoalCelebrations();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
