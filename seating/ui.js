(function () {
  'use strict';

  const STORAGE_KEY = 'seating-helper-state-v1';

  const LIMITS = {
    groupCount: { min: 1, max: 100, fallback: 4 },
    tableCapacity: { min: 1, max: 50, fallback: 6 },
    meetingCapacity: { min: 1, max: 60, fallback: 8 },
    maxContainers: 100
  };

  const MODE_META = {
    groups: {
      label: '소모임 조 편성',
      desc: '인원을 지정한 개수의 조로 고르게 나누고, 리더 배치·태그 균등·분리 조건을 반영합니다.',
      containerTitle: '조 설정',
      defaultLayout: 'none'
    },
    tables: {
      label: '행사 테이블 배치',
      desc: '정원이 서로 다른 여러 테이블에 일행 묶기, 귀빈 고정, 떨어뜨리기 조건을 적용합니다.',
      containerTitle: '테이블 목록',
      defaultLayout: 'round'
    },
    meeting: {
      label: '회의 자리',
      desc: '원형 또는 사각 회의 테이블에서 상석(0번 자리) 고정과 옆자리 희망·금지 조건을 반영합니다.',
      containerTitle: '회의 테이블 설정',
      defaultLayout: 'rect'
    }
  };

  const CONSTRAINT_LABELS = {
    apart: '떨어뜨리기',
    together: '같은 칸',
    nextTo: '옆자리 희망',
    pin: '고정',
    atLeastOne: '최소 1명',
    balance: '균등 배분'
  };

  const EXAMPLES = {
    groups: {
      peopleText: [
        '김도윤, 남 리더',
        '이서연, 여 리더',
        '박지훈, 남 리더',
        '최하은, 여 리더',
        '정민재, 남 신규',
        '강수빈, 여 신규',
        '조현우, 남',
        '윤채원, 여',
        '임태양, 남 신규',
        '한유진, 여',
        '서준호, 남',
        '신다은, 여 신규',
        '권오성, 남',
        '황지아, 여',
        '송재현, 남',
        '오예린, 여'
      ].join('\n'),
      groupCount: 4,
      constraints: [
        { type: 'atLeastOne', tag: '리더' },
        { type: 'balance', tag: '여' },
        { type: 'apart', aName: '김도윤', bName: '이서연' },
        { type: 'together', names: ['정민재', '강수빈'] }
      ]
    },
    tables: {
      peopleText: [
        '윤성호, 귀빈',
        '한지민, 귀빈',
        '김민재, 가족A',
        '송유진, 가족A',
        '김서준, 가족A',
        '정우성, 가족B',
        '오수빈, 가족B',
        '정하율, 가족B',
        '강태오, 동문',
        '임채원, 동문',
        '박서현, 동문',
        '최동현, 동문',
        '이준영, 스태프',
        '장하늘, 스태프',
        '백승우, 스태프',
        '문지혜, 지인',
        '남기훈, 지인',
        '배소연, 지인'
      ].join('\n'),
      tables: [
        { id: 'c1', name: 'VIP 테이블', capacity: 6, layout: 'round' },
        { id: 'c2', name: '2번 테이블', capacity: 6, layout: 'round' },
        { id: 'c3', name: '3번 테이블', capacity: 6, layout: 'round' }
      ],
      constraints: [
        { type: 'pin', personName: '윤성호', container: 'c1', seat: 0 },
        { type: 'pin', personName: '한지민', container: 'c1' },
        { type: 'together', names: ['김민재', '송유진', '김서준'] },
        { type: 'together', names: ['정우성', '오수빈', '정하율'] },
        { type: 'apart', aName: '강태오', bName: '임채원' },
        { type: 'atLeastOne', tag: '스태프' }
      ]
    },
    meeting: {
      peopleText: [
        '김정훈, 의장',
        '이수진, 기획',
        '박현우, 개발',
        '최다은, 디자인',
        '정민석, 개발',
        '강유라, 기획',
        '조성민, 운영',
        '윤아름, 디자인',
        '한도현, 개발',
        '서지훈, 운영'
      ].join('\n'),
      meetings: [
        { id: 'c1', name: '대회의실 테이블', capacity: 10, layout: 'rect' }
      ],
      constraints: [
        { type: 'pin', personName: '김정훈', container: 'c1', seat: 0 },
        { type: 'nextTo', aName: '김정훈', bName: '이수진' },
        { type: 'nextTo', aName: '박현우', bName: '최다은' },
        { type: 'apart', aName: '정민석', bName: '강유라' }
      ]
    }
  };

  function createDefaultState() {
    return {
      activeMode: 'groups',
      modes: {
        groups: {
          peopleText: '',
          groupCount: 4,
          constraints: []
        },
        tables: {
          peopleText: '',
          tables: [
            { id: 'c1', name: '1번 테이블', capacity: 6, layout: 'round' },
            { id: 'c2', name: '2번 테이블', capacity: 6, layout: 'round' },
            { id: 'c3', name: '3번 테이블', capacity: 6, layout: 'round' }
          ],
          constraints: []
        },
        meeting: {
          peopleText: '',
          meetings: [
            { id: 'c1', name: '회의 테이블', capacity: 8, layout: 'rect' }
          ],
          constraints: []
        }
      }
    };
  }

  function sanitizeStoredInt(value, rule) {
    const num = Number(value);
    if (!Number.isSafeInteger(num)) return rule.fallback;
    if (num < rule.min || num > rule.max) {
      return Math.min(rule.max, Math.max(rule.min, num));
    }
    return num;
  }

  function validateNumericInputEl(inputEl, rule, label) {
    const raw = (inputEl.value || '').trim();
    const num = inputEl.valueAsNumber;
    if (!raw || !Number.isFinite(num) || !Number.isSafeInteger(num) || num < rule.min || num > rule.max) {
      return {
        ok: false,
        error: label + '은(는) ' + rule.min + '~' + rule.max + ' 사이의 정수여야 합니다.'
      };
    }
    return { ok: true, value: num };
  }

  let state = loadState();
  let nextConstraintUid = 1;
  let togetherDraftRefs = []; // [{ name, baseName, tagsKey, hadDupBase, sameSigCount }]
  let invalidFields = new Map(); // fieldKey -> error message
  let lastRunByMode = { groups: null, tables: null, meeting: null };
  let selectedSeats = {}; // { [containerId]: seatIndex }
  let toastTimer = null;

  const dom = {
    tabs: Array.from(document.querySelectorAll('.mode-tab')),
    modeDesc: document.getElementById('modeDesc'),
    peopleInput: document.getElementById('peopleInput'),
    peopleSummary: document.getElementById('peopleSummary'),
    tagSummary: document.getElementById('tagSummary'),
    loadExampleBtn: document.getElementById('loadExampleBtn'),
    clearPeopleBtn: document.getElementById('clearPeopleBtn'),
    containerPanelTitle: document.getElementById('containerPanelTitle'),
    capacitySummary: document.getElementById('capacitySummary'),
    containerSettings: document.getElementById('containerSettings'),
    constraintCount: document.getElementById('constraintCount'),
    constraintType: document.getElementById('constraintType'),
    constraintFields: document.getElementById('constraintFields'),
    builderError: document.getElementById('builderError'),
    addConstraintBtn: document.getElementById('addConstraintBtn'),
    constraintNotice: document.getElementById('constraintNotice'),
    constraintList: document.getElementById('constraintList'),
    arrangeBtn: document.getElementById('arrangeBtn'),
    reshuffleBtn: document.getElementById('reshuffleBtn'),
    copyResultBtn: document.getElementById('copyResultBtn'),
    printResultBtn: document.getElementById('printResultBtn'),
    resultStatusBadge: document.getElementById('resultStatusBadge'),
    errorBox: document.getElementById('errorBox'),
    errorList: document.getElementById('errorList'),
    warningBox: document.getElementById('warningBox'),
    warningList: document.getElementById('warningList'),
    resultView: document.getElementById('resultView'),
    printTitle: document.getElementById('printTitle'),
    printMeta: document.getElementById('printMeta'),
    toast: document.getElementById('toast')
  };

  function getEngine() {
    return window.SeatEngine || null;
  }

  function loadState() {
    const fallback = createDefaultState();
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return fallback;
      const merged = createDefaultState();
      if (parsed.activeMode && MODE_META[parsed.activeMode]) {
        merged.activeMode = parsed.activeMode;
      }
      if (parsed.modes && typeof parsed.modes === 'object') {
        ['groups', 'tables', 'meeting'].forEach(function (mode) {
          const saved = parsed.modes[mode];
          if (!saved || typeof saved !== 'object') return;
          if (typeof saved.peopleText === 'string') {
            merged.modes[mode].peopleText = saved.peopleText;
          }
          if (mode === 'groups') {
            merged.modes.groups.groupCount = sanitizeStoredInt(saved.groupCount, LIMITS.groupCount);
          }
          if (mode === 'tables' && Array.isArray(saved.tables) && saved.tables.length > 0) {
            merged.modes.tables.tables = saved.tables
              .slice(0, LIMITS.maxContainers)
              .map(function (t, idx) {
                return {
                  id: typeof t.id === 'string' && t.id ? t.id : 'c' + (idx + 1),
                  name: typeof t.name === 'string' ? t.name : (idx + 1) + '번 테이블',
                  capacity: sanitizeStoredInt(t.capacity, LIMITS.tableCapacity),
                  layout: t.layout === 'rect' ? 'rect' : 'round'
                };
              });
          }
          if (mode === 'meeting' && Array.isArray(saved.meetings) && saved.meetings.length > 0) {
            merged.modes.meeting.meetings = saved.meetings
              .slice(0, LIMITS.maxContainers)
              .map(function (m, idx) {
                return {
                  id: typeof m.id === 'string' && m.id ? m.id : 'c' + (idx + 1),
                  name: typeof m.name === 'string' ? m.name : '회의 테이블 ' + (idx + 1),
                  capacity: sanitizeStoredInt(m.capacity, LIMITS.meetingCapacity),
                  layout: m.layout === 'round' ? 'round' : 'rect'
                };
              });
          }
          if (Array.isArray(saved.constraints)) {
            merged.modes[mode].constraints = saved.constraints.slice(0, 500);
          }
        });
      }
      return merged;
    } catch (_) {
      return fallback;
    }
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // localStorage 사용 불가 환경(프라이빗 모드 등)에서도 정상 동작
    }
  }

  function getActiveModeState() {
    return state.modes[state.activeMode];
  }

  function parsePeople(text) {
    const engine = getEngine();
    if (!engine || typeof engine.parsePeopleText !== 'function') {
      return [];
    }
    try {
      const list = engine.parsePeopleText(text || '');
      return Array.isArray(list) ? list : [];
    } catch (_) {
      return [];
    }
  }

  function getAllTags(people) {
    const counts = new Map();
    people.forEach(function (p) {
      if (!Array.isArray(p.tags)) return;
      const seen = new Set();
      p.tags.forEach(function (t) {
        if (!t || seen.has(t)) return;
        seen.add(t);
        counts.set(t, (counts.get(t) || 0) + 1);
      });
    });
    return Array.from(counts.entries()).map(function (entry) {
      return { tag: entry[0], count: entry[1] };
    });
  }

  // ===== 참가자 식별 정보(이름·태그·동명이인 여부) 분석 및 안전한 매칭 =====
  function buildTagsKey(tags) {
    if (!Array.isArray(tags) || tags.length === 0) return '';
    return Array.from(new Set(tags.filter(Boolean))).sort().join('\u0000');
  }

  function analyzePeople(people) {
    const nameSet = new Set();
    people.forEach(function (p) { nameSet.add(p.name); });

    const infoById = new Map();
    const baseCounts = new Map();
    const sigCounts = new Map();

    people.forEach(function (p) {
      let baseName = p.name;
      const m = /^(.*)\((\d+)\)$/.exec(p.name);
      if (m && m[1] && nameSet.has(m[1])) {
        baseName = m[1];
      }
      const tagsKey = buildTagsKey(p.tags);
      const sigKey = baseName + '\u0001' + tagsKey;
      baseCounts.set(baseName, (baseCounts.get(baseName) || 0) + 1);
      sigCounts.set(sigKey, (sigCounts.get(sigKey) || 0) + 1);
      infoById.set(p.id, {
        person: p,
        baseName: baseName,
        tagsKey: tagsKey,
        sigKey: sigKey
      });
    });

    infoById.forEach(function (info) {
      info.sameBaseCount = baseCounts.get(info.baseName) || 1;
      info.sameSigCount = sigCounts.get(info.sigKey) || 1;
    });

    return { infoById: infoById, baseCounts: baseCounts, sigCounts: sigCounts };
  }

  function createPersonRef(person, meta) {
    const info = meta.infoById.get(person.id);
    return {
      name: person.name,
      baseName: info ? info.baseName : person.name,
      tagsKey: info ? info.tagsKey : buildTagsKey(person.tags),
      hadDupBase: info ? info.sameBaseCount > 1 : false,
      sameSigCount: info ? info.sameSigCount : 1
    };
  }

  function normalizeRef(ref, fallbackName) {
    if (ref && typeof ref === 'object' && typeof ref.name === 'string') {
      return ref;
    }
    const name = typeof fallbackName === 'string' ? fallbackName : '';
    return {
      name: name,
      baseName: name,
      tagsKey: null,
      hadDupBase: false,
      sameSigCount: 1
    };
  }

  function resolvePersonRef(rawRef, fallbackName, people, meta) {
    const ref = normalizeRef(rawRef, fallbackName);
    if (!ref.name) {
      return { status: 'missing', person: null, ref: ref, reason: '대상이 비어 있습니다' };
    }

    if (ref.tagsKey !== null) {
      const sigMatches = [];
      meta.infoById.forEach(function (info) {
        if (info.baseName === ref.baseName && info.tagsKey === ref.tagsKey) {
          sigMatches.push(info);
        }
      });

      if (sigMatches.length === 1) {
        if (ref.sameSigCount > 1) {
          return {
            status: 'ambiguous',
            person: null,
            ref: ref,
            reason: '"' + ref.name + '" 동명이인 변동으로 대상을 확정할 수 없습니다'
          };
        }
        return { status: 'ok', person: sigMatches[0].person, ref: ref };
      }

      if (sigMatches.length > 1) {
        if (sigMatches.length === ref.sameSigCount) {
          const exact = sigMatches.find(function (info) { return info.person.name === ref.name; });
          if (exact) {
            return { status: 'ok', person: exact.person, ref: ref };
          }
        }
        return {
          status: 'ambiguous',
          person: null,
          ref: ref,
          reason: '"' + ref.name + '" 동명이인 변동으로 대상을 확정할 수 없습니다'
        };
      }

      // 같은 (baseName, tagsKey) 없음: 원래 동명이인이 아니었던 단일 이름의 태그 편집은 허용
      if (!ref.hadDupBase) {
        const exactNameMatches = [];
        meta.infoById.forEach(function (info) {
          if (info.person.name === ref.name && info.sameBaseCount === 1) {
            exactNameMatches.push(info);
          }
        });
        if (exactNameMatches.length === 1) {
          return { status: 'ok', person: exactNameMatches[0].person, ref: ref };
        }
      }

      return {
        status: 'missing',
        person: null,
        ref: ref,
        reason: '"' + ref.name + '"을(를) 명단에서 찾을 수 없습니다'
      };
    }

    // 구버전 저장 데이터(이름만 저장된 경우) 호환
    const exactList = people.filter(function (p) { return p.name === ref.name; });
    if (exactList.length === 1) {
      const info = meta.infoById.get(exactList[0].id);
      if (info && info.sameBaseCount === 1) {
        return { status: 'ok', person: exactList[0], ref: ref };
      }
      return {
        status: 'ambiguous',
        person: null,
        ref: ref,
        reason: '"' + ref.name + '" 동명이인이 있어 다시 선택해 주세요'
      };
    }
    return {
      status: 'missing',
      person: null,
      ref: ref,
      reason: '"' + ref.name + '"을(를) 명단에서 찾을 수 없습니다'
    };
  }

  function buildContainers(mode, modeState, peopleCount) {
    if (mode === 'groups') {
      const n = sanitizeStoredInt(modeState.groupCount, LIMITS.groupCount);
      const containers = [];
      const base = Math.floor(peopleCount / n);
      const rem = peopleCount % n;
      for (let i = 0; i < n; i++) {
        const cap = peopleCount >= n ? base + (i < rem ? 1 : 0) : 1;
        containers.push({
          id: 'c' + (i + 1),
          name: (i + 1) + '조',
          capacity: cap,
          layout: 'none'
        });
      }
      return containers;
    }

    if (mode === 'tables') {
      return modeState.tables.slice(0, LIMITS.maxContainers).map(function (t, idx) {
        return {
          id: t.id,
          name: (t.name || '').trim() || (idx + 1) + '번 테이블',
          capacity: sanitizeStoredInt(t.capacity, LIMITS.tableCapacity),
          layout: t.layout === 'rect' ? 'rect' : 'round'
        };
      });
    }

    return modeState.meetings.slice(0, LIMITS.maxContainers).map(function (m, idx) {
      return {
        id: m.id,
        name: (m.name || '').trim() || (modeState.meetings.length === 1 ? '회의 테이블' : '회의 테이블 ' + (idx + 1)),
        capacity: sanitizeStoredInt(m.capacity, LIMITS.meetingCapacity),
        layout: m.layout === 'round' ? 'round' : 'rect'
      };
    });
  }

  function makeNextContainerId(list) {
    let maxNum = 0;
    list.forEach(function (item) {
      const m = /^c(\d+)$/.exec(item.id || '');
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    });
    return 'c' + (maxNum + 1);
  }

  // 비파괴 조건 평가: 편집 중 조건을 자동 삭제하지 않고 상태만 계산
  function evaluateConstraint(c, people, meta, containers, tagSet) {
    const containerMap = new Map();
    containers.forEach(function (ct) { containerMap.set(ct.id, ct); });
    const issues = [];

    if (c.type === 'apart' || c.type === 'nextTo') {
      const ra = resolvePersonRef(c.aRef, c.aName, people, meta);
      const rb = resolvePersonRef(c.bRef, c.bName, people, meta);
      if (ra.status !== 'ok') issues.push(ra.reason);
      if (rb.status !== 'ok') issues.push(rb.reason);
      if (ra.status === 'ok' && rb.status === 'ok' && ra.person.id === rb.person.id) {
        issues.push('같은 사람이 두 번 지정되었습니다');
      }
      return {
        valid: issues.length === 0,
        issues: issues,
        ra: ra,
        rb: rb,
        engineConstraint: issues.length === 0
          ? { type: c.type, a: ra.person.id, b: rb.person.id }
          : null
      };
    }

    if (c.type === 'together') {
      const refs = Array.isArray(c.memberRefs) && c.memberRefs.length > 0
        ? c.memberRefs
        : (Array.isArray(c.names) ? c.names.map(function (n) { return normalizeRef(null, n); }) : []);
      const results = refs.map(function (r) {
        return resolvePersonRef(r, r && r.name, people, meta);
      });
      const resolvedIds = [];
      const seen = new Set();
      results.forEach(function (res) {
        if (res.status !== 'ok') {
          issues.push(res.reason);
        } else if (!seen.has(res.person.id)) {
          seen.add(res.person.id);
          resolvedIds.push(res.person.id);
        }
      });
      if (issues.length === 0 && resolvedIds.length < 2) {
        issues.push('같은 칸에 묶을 서로 다른 사람이 2명 이상 필요합니다');
      }
      return {
        valid: issues.length === 0,
        issues: issues,
        memberResults: results,
        engineConstraint: issues.length === 0
          ? { type: 'together', ids: resolvedIds }
          : null
      };
    }

    if (c.type === 'pin') {
      const rp = resolvePersonRef(c.personRef, c.personName, people, meta);
      if (rp.status !== 'ok') issues.push(rp.reason);

      const targetContainer = containerMap.get(c.container);
      let containerOk = true;
      let seatOk = true;
      if (!targetContainer) {
        containerOk = false;
        issues.push('지정한 칸을 찾을 수 없습니다');
      } else if (typeof c.seat === 'number' && Number.isInteger(c.seat) && c.seat >= 0) {
        if (targetContainer.layout === 'none') {
          seatOk = false;
          issues.push('현재 칸에는 좌석 번호가 없습니다 (' + c.seat + '번 자리)');
        } else if (c.seat >= targetContainer.capacity) {
          seatOk = false;
          issues.push(c.seat + '번 자리가 현재 정원(' + targetContainer.capacity + '석) 범위를 벗어났습니다');
        }
      }

      let engineConstraint = null;
      if (issues.length === 0) {
        engineConstraint = {
          type: 'pin',
          person: rp.person.id,
          container: targetContainer.id
        };
        if (typeof c.seat === 'number' && Number.isInteger(c.seat) && c.seat >= 0) {
          engineConstraint.seat = c.seat;
        }
      }
      return {
        valid: issues.length === 0,
        issues: issues,
        rp: rp,
        containerOk: containerOk,
        seatOk: seatOk,
        targetContainer: targetContainer || null,
        engineConstraint: engineConstraint
      };
    }

    if (c.type === 'atLeastOne' || c.type === 'balance') {
      if (!c.tag || !tagSet.has(c.tag)) {
        issues.push('명단에서 태그 "' + (c.tag || '') + '"을(를) 찾을 수 없습니다');
      }
      return {
        valid: issues.length === 0,
        issues: issues,
        engineConstraint: issues.length === 0
          ? { type: c.type, tag: c.tag }
          : null
      };
    }

    return { valid: false, issues: ['알 수 없는 조건 유형입니다'], engineConstraint: null };
  }

  function evaluateAllConstraints(modeState, people, containers) {
    const meta = analyzePeople(people);
    const tagSet = new Set();
    people.forEach(function (p) {
      if (Array.isArray(p.tags)) {
        p.tags.forEach(function (t) { tagSet.add(t); });
      }
    });
    const list = modeState.constraints.map(function (c) {
      return {
        constraint: c,
        eval: evaluateConstraint(c, people, meta, containers, tagSet)
      };
    });
    return { meta: meta, tagSet: tagSet, list: list };
  }

  // 입력/설정/조건 변경 또는 검증 실패 시 이전 배치 결과 무효화
  function invalidateModeResult(mode) {
    if (lastRunByMode[mode]) {
      lastRunByMode[mode] = null;
      selectedSeats = {};
      if (mode === state.activeMode) {
        renderCurrentResult();
      }
    } else if (mode === state.activeMode) {
      dom.reshuffleBtn.disabled = true;
      dom.copyResultBtn.disabled = true;
      dom.printResultBtn.disabled = true;
      dom.resultStatusBadge.hidden = true;
      renderWarningBox([]);
    }
  }

  function showToast(message) {
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      dom.toast.hidden = true;
    }, 2200);
  }

  function renderErrorBox(errors) {
    if (!errors || errors.length === 0) {
      dom.errorBox.hidden = true;
      dom.errorList.innerHTML = '';
      return;
    }
    dom.errorList.innerHTML = '';
    errors.forEach(function (msg) {
      const li = document.createElement('li');
      li.textContent = msg;
      dom.errorList.appendChild(li);
    });
    dom.errorBox.hidden = false;
  }

  function renderWarningBox(violations) {
    if (!violations || violations.length === 0) {
      dom.warningBox.hidden = true;
      dom.warningList.innerHTML = '';
      return;
    }
    dom.warningList.innerHTML = '';
    violations.forEach(function (v) {
      const li = document.createElement('li');
      li.textContent = v && v.message ? v.message : String(v);
      dom.warningList.appendChild(li);
    });
    dom.warningBox.hidden = false;
  }

  function renderNoticeBox(evalList) {
    if (!getEngine()) {
      dom.constraintNotice.hidden = true;
      dom.constraintNotice.innerHTML = '';
      return;
    }

    const broken = evalList.filter(function (entry) { return !entry.eval.valid; });
    if (broken.length === 0) {
      dom.constraintNotice.hidden = true;
      dom.constraintNotice.innerHTML = '';
      return;
    }

    dom.constraintNotice.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'notice-box-head';

    const title = document.createElement('span');
    title.textContent = '확인이 필요한 조건이 ' + broken.length + '개 있습니다';

    const cleanBtn = document.createElement('button');
    cleanBtn.type = 'button';
    cleanBtn.className = 'notice-dismiss';
    cleanBtn.textContent = '문제 조건 모두 삭제';
    cleanBtn.addEventListener('click', function () {
      const modeState = getActiveModeState();
      const brokenSet = new Set(broken.map(function (b) { return b.constraint; }));
      modeState.constraints = modeState.constraints.filter(function (c) {
        return !brokenSet.has(c);
      });
      saveState();
      invalidateModeResult(state.activeMode);
      refreshWorkbench();
      showToast('확인이 필요한 조건 ' + broken.length + '개를 삭제했습니다');
    });

    head.appendChild(title);
    head.appendChild(cleanBtn);

    const desc = document.createElement('p');
    desc.className = 'notice-desc';
    desc.textContent = '편집 중에는 기존 조건이 삭제되지 않습니다. 명단 편집을 마치거나 아래에서 대상을 다시 선택·삭제하세요.';

    dom.constraintNotice.appendChild(head);
    dom.constraintNotice.appendChild(desc);
    dom.constraintNotice.hidden = false;
  }

  function renderPeopleSummary(people) {
    const countEl = dom.peopleSummary.querySelector('.summary-count');
    countEl.textContent = '총 ' + people.length + '명';

    const tags = getAllTags(people);
    if (tags.length === 0) {
      dom.tagSummary.textContent = '태그 없음';
    } else {
      dom.tagSummary.textContent = '태그: ' + tags.map(function (t) {
        return t.tag + '(' + t.count + ')';
      }).join(', ');
    }
  }

  function updateContainerFieldHint(hintEl, errorMsg) {
    if (!hintEl) return;
    if (errorMsg) {
      hintEl.textContent = errorMsg;
      hintEl.hidden = false;
    } else {
      hintEl.textContent = '';
      hintEl.hidden = true;
    }
  }

  function renderContainerSettings(people, containers) {
    const mode = state.activeMode;
    const modeState = getActiveModeState();
    dom.containerPanelTitle.textContent = MODE_META[mode].containerTitle;
    dom.containerSettings.innerHTML = '';

    const totalCapacity = containers.reduce(function (sum, c) {
      return sum + (Number.isFinite(c.capacity) && c.capacity > 0 ? c.capacity : 0);
    }, 0);

    if (mode === 'groups') {
      dom.capacitySummary.textContent = containers.length + '개 조';
      dom.capacitySummary.classList.remove('is-short');

      const row = document.createElement('div');
      row.className = 'inline-setting';

      const label = document.createElement('label');
      label.htmlFor = 'groupCountInput';
      label.textContent = '조 개수 (1~' + LIMITS.groupCount.max + ')';

      const stepper = document.createElement('div');
      stepper.className = 'stepper';

      const fieldErr = document.createElement('p');
      fieldErr.className = 'field-error-msg';
      fieldErr.id = 'groupCountError';
      updateContainerFieldHint(fieldErr, invalidFields.get('groupCount'));

      const minusBtn = document.createElement('button');
      minusBtn.type = 'button';
      minusBtn.className = 'stepper-btn';
      minusBtn.textContent = '−';
      minusBtn.setAttribute('aria-label', '조 개수 줄이기');
      minusBtn.addEventListener('click', function () {
        modeState.groupCount = Math.max(LIMITS.groupCount.min, sanitizeStoredInt(modeState.groupCount, LIMITS.groupCount) - 1);
        invalidFields.delete('groupCount');
        saveState();
        invalidateModeResult('groups');
        refreshWorkbench();
      });

      const input = document.createElement('input');
      input.id = 'groupCountInput';
      input.type = 'number';
      input.min = String(LIMITS.groupCount.min);
      input.max = String(LIMITS.groupCount.max);
      input.step = '1';
      input.className = 'number-input' + (invalidFields.has('groupCount') ? ' is-invalid' : '');
      input.value = String(modeState.groupCount);
      input.addEventListener('input', function () {
        const res = validateNumericInputEl(input, LIMITS.groupCount, '조 개수');
        invalidateModeResult('groups');
        if (!res.ok) {
          invalidFields.set('groupCount', res.error);
          input.classList.add('is-invalid');
          updateContainerFieldHint(fieldErr, res.error);
          return;
        }
        invalidFields.delete('groupCount');
        input.classList.remove('is-invalid');
        updateContainerFieldHint(fieldErr, '');
        modeState.groupCount = res.value;
        saveState();
        refreshWorkbench({ keepContainerFocus: true });
      });

      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.className = 'stepper-btn';
      plusBtn.textContent = '+';
      plusBtn.setAttribute('aria-label', '조 개수 늘리기');
      plusBtn.addEventListener('click', function () {
        modeState.groupCount = Math.min(LIMITS.groupCount.max, sanitizeStoredInt(modeState.groupCount, LIMITS.groupCount) + 1);
        invalidFields.delete('groupCount');
        saveState();
        invalidateModeResult('groups');
        refreshWorkbench();
      });

      stepper.appendChild(minusBtn);
      stepper.appendChild(input);
      stepper.appendChild(plusBtn);
      row.appendChild(label);
      row.appendChild(stepper);
      dom.containerSettings.appendChild(row);
      dom.containerSettings.appendChild(fieldErr);

      const preview = document.createElement('p');
      preview.className = 'group-preview';
      updateGroupPreviewEl(preview, people.length, containers);
      dom.containerSettings.appendChild(preview);
      return;
    }

    updateCapacitySummary(people.length, totalCapacity);

    if (mode === 'tables') {
      modeState.tables.forEach(function (t, idx) {
        const fieldKey = 'table-cap-' + t.id;
        const wrap = document.createElement('div');
        wrap.className = 'table-row-wrap';

        const row = document.createElement('div');
        row.className = 'table-row';

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'text-input';
        nameInput.value = t.name;
        nameInput.placeholder = (idx + 1) + '번 테이블';
        nameInput.setAttribute('aria-label', '테이블 이름');
        nameInput.addEventListener('input', function () {
          t.name = nameInput.value;
          saveState();
          invalidateModeResult('tables');
          refreshDependentUI();
        });

        const rowErr = document.createElement('p');
        rowErr.className = 'field-error-msg';
        updateContainerFieldHint(rowErr, invalidFields.get(fieldKey));

        const capInput = document.createElement('input');
        capInput.type = 'number';
        capInput.min = String(LIMITS.tableCapacity.min);
        capInput.max = String(LIMITS.tableCapacity.max);
        capInput.step = '1';
        capInput.className = 'number-input' + (invalidFields.has(fieldKey) ? ' is-invalid' : '');
        capInput.value = String(t.capacity);
        capInput.setAttribute('aria-label', '테이블 정원');
        capInput.addEventListener('input', function () {
          const label = ((t.name || '').trim() || (idx + 1) + '번 테이블') + ' 정원';
          const res = validateNumericInputEl(capInput, LIMITS.tableCapacity, label);
          invalidateModeResult('tables');
          if (!res.ok) {
            invalidFields.set(fieldKey, res.error);
            capInput.classList.add('is-invalid');
            updateContainerFieldHint(rowErr, res.error);
            return;
          }
          invalidFields.delete(fieldKey);
          capInput.classList.remove('is-invalid');
          updateContainerFieldHint(rowErr, '');
          t.capacity = res.value;
          saveState();
          refreshDependentUI();
        });

        const layoutSelect = document.createElement('select');
        layoutSelect.className = 'select-input';
        layoutSelect.setAttribute('aria-label', '테이블 모양');
        [
          { value: 'round', label: '원형' },
          { value: 'rect', label: '사각' }
        ].forEach(function (opt) {
          const o = document.createElement('option');
          o.value = opt.value;
          o.textContent = opt.label;
          if (t.layout === opt.value) o.selected = true;
          layoutSelect.appendChild(o);
        });
        layoutSelect.addEventListener('change', function () {
          t.layout = layoutSelect.value === 'rect' ? 'rect' : 'round';
          saveState();
          invalidateModeResult('tables');
          refreshDependentUI();
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-danger-icon';
        delBtn.textContent = '삭제';
        delBtn.disabled = modeState.tables.length <= 1;
        delBtn.addEventListener('click', function () {
          if (modeState.tables.length <= 1) return;
          invalidFields.delete(fieldKey);
          modeState.tables.splice(idx, 1);
          saveState();
          invalidateModeResult('tables');
          refreshWorkbench();
        });

        row.appendChild(nameInput);
        row.appendChild(capInput);
        row.appendChild(layoutSelect);
        row.appendChild(delBtn);
        wrap.appendChild(row);
        wrap.appendChild(rowErr);
        dom.containerSettings.appendChild(wrap);
      });

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn btn-secondary btn-full';
      addBtn.textContent = '+ 테이블 추가';
      addBtn.disabled = modeState.tables.length >= LIMITS.maxContainers;
      addBtn.addEventListener('click', function () {
        if (modeState.tables.length >= LIMITS.maxContainers) return;
        const nextId = makeNextContainerId(modeState.tables);
        modeState.tables.push({
          id: nextId,
          name: (modeState.tables.length + 1) + '번 테이블',
          capacity: 6,
          layout: 'round'
        });
        saveState();
        invalidateModeResult('tables');
        refreshWorkbench();
      });
      dom.containerSettings.appendChild(addBtn);
      return;
    }

    // meeting mode
    modeState.meetings.forEach(function (m, idx) {
      const fieldKey = 'meeting-cap-' + m.id;
      const card = document.createElement('div');
      card.className = 'meeting-card';

      const top = document.createElement('div');
      top.className = 'meeting-card-top';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'text-input';
      nameInput.value = m.name;
      nameInput.placeholder = '회의 테이블';
      nameInput.setAttribute('aria-label', '회의 테이블 이름');
      nameInput.addEventListener('input', function () {
        m.name = nameInput.value;
        saveState();
        invalidateModeResult('meeting');
        refreshDependentUI();
      });
      top.appendChild(nameInput);

      if (modeState.meetings.length > 1) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-danger-icon';
        delBtn.textContent = '삭제';
        delBtn.addEventListener('click', function () {
          invalidFields.delete(fieldKey);
          modeState.meetings.splice(idx, 1);
          saveState();
          invalidateModeResult('meeting');
          refreshWorkbench();
        });
        top.appendChild(delBtn);
      }

      const controls = document.createElement('div');
      controls.className = 'meeting-card-controls';

      const shapeGroup = document.createElement('div');
      shapeGroup.className = 'field-group';
      const shapeLabel = document.createElement('span');
      shapeLabel.className = 'field-label';
      shapeLabel.textContent = '테이블 모양';

      const toggle = document.createElement('div');
      toggle.className = 'shape-toggle';
      [
        { value: 'rect', label: '사각 테이블' },
        { value: 'round', label: '원형 테이블' }
      ].forEach(function (opt) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'shape-btn' + (m.layout === opt.value ? ' is-active' : '');
        btn.textContent = opt.label;
        btn.addEventListener('click', function () {
          m.layout = opt.value;
          saveState();
          invalidateModeResult('meeting');
          refreshWorkbench();
        });
        toggle.appendChild(btn);
      });
      shapeGroup.appendChild(shapeLabel);
      shapeGroup.appendChild(toggle);

      const capGroup = document.createElement('div');
      capGroup.className = 'field-group';
      const capLabel = document.createElement('label');
      capLabel.className = 'field-label';
      capLabel.htmlFor = 'meeting-cap-' + m.id;
      capLabel.textContent = '좌석 수 (1~' + LIMITS.meetingCapacity.max + ')';

      const cardErr = document.createElement('p');
      cardErr.className = 'field-error-msg';
      updateContainerFieldHint(cardErr, invalidFields.get(fieldKey));

      const capInput = document.createElement('input');
      capInput.id = 'meeting-cap-' + m.id;
      capInput.type = 'number';
      capInput.min = String(LIMITS.meetingCapacity.min);
      capInput.max = String(LIMITS.meetingCapacity.max);
      capInput.step = '1';
      capInput.className = 'number-input' + (invalidFields.has(fieldKey) ? ' is-invalid' : '');
      capInput.value = String(m.capacity);
      capInput.addEventListener('input', function () {
        const label = ((m.name || '').trim() || '회의 테이블') + ' 좌석 수';
        const res = validateNumericInputEl(capInput, LIMITS.meetingCapacity, label);
        invalidateModeResult('meeting');
        if (!res.ok) {
          invalidFields.set(fieldKey, res.error);
          capInput.classList.add('is-invalid');
          updateContainerFieldHint(cardErr, res.error);
          return;
        }
        invalidFields.delete(fieldKey);
        capInput.classList.remove('is-invalid');
        updateContainerFieldHint(cardErr, '');
        m.capacity = res.value;
        saveState();
        refreshDependentUI();
      });

      capGroup.appendChild(capLabel);
      capGroup.appendChild(capInput);

      controls.appendChild(shapeGroup);
      controls.appendChild(capGroup);

      card.appendChild(top);
      card.appendChild(controls);
      card.appendChild(cardErr);
      dom.containerSettings.appendChild(card);
    });

    const addMeetingBtn = document.createElement('button');
    addMeetingBtn.type = 'button';
    addMeetingBtn.className = 'btn btn-secondary btn-full';
    addMeetingBtn.textContent = '+ 회의 테이블 추가';
    addMeetingBtn.disabled = modeState.meetings.length >= LIMITS.maxContainers;
    addMeetingBtn.addEventListener('click', function () {
      if (modeState.meetings.length >= LIMITS.maxContainers) return;
      const nextId = makeNextContainerId(modeState.meetings);
      modeState.meetings.push({
        id: nextId,
        name: '회의 테이블 ' + (modeState.meetings.length + 1),
        capacity: 8,
        layout: 'rect'
      });
      saveState();
      invalidateModeResult('meeting');
      refreshWorkbench();
    });
    dom.containerSettings.appendChild(addMeetingBtn);
  }

  function updateGroupPreviewEl(preview, peopleCount, containers) {
    if (peopleCount === 0) {
      preview.textContent = '명단을 입력하면 조별 인원이 자동으로 균등 계산됩니다.';
    } else if (containers.length === 0) {
      preview.textContent = '조 개수를 1~' + LIMITS.groupCount.max + ' 사이의 정수로 입력하세요.';
    } else {
      const freq = new Map();
      containers.forEach(function (c) {
        freq.set(c.capacity, (freq.get(c.capacity) || 0) + 1);
      });
      const dist = Array.from(freq.entries()).map(function (e) {
        return e[0] + '명 × ' + e[1] + '개 조';
      }).join(' / ');
      preview.textContent = peopleCount + '명 배분 예정: ' + dist;
    }
  }

  function updateCapacitySummary(peopleCount, totalCapacity) {
    const diff = totalCapacity - peopleCount;
    if (peopleCount > totalCapacity) {
      dom.capacitySummary.textContent = '총 ' + totalCapacity + '석 (인원보다 ' + Math.abs(diff) + '석 부족)';
      dom.capacitySummary.classList.add('is-short');
    } else {
      dom.capacitySummary.textContent = '총 ' + totalCapacity + '석' + (peopleCount > 0 ? ' · 여유 ' + diff + '석' : '');
      dom.capacitySummary.classList.remove('is-short');
    }
  }

  function createPersonSelect(id, people, placeholderText, selectedId) {
    const select = document.createElement('select');
    if (id) select.id = id;
    select.className = 'select-input';

    if (people.length === 0) {
      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = '먼저 명단을 입력하세요';
      select.appendChild(emptyOpt);
      select.disabled = true;
      return select;
    }

    const first = document.createElement('option');
    first.value = '';
    first.textContent = placeholderText || '사람 선택';
    select.appendChild(first);

    people.forEach(function (p) {
      const opt = document.createElement('option');
      opt.value = p.id;
      const tagText = p.tags && p.tags.length > 0 ? ' (' + p.tags.join(', ') + ')' : '';
      opt.textContent = p.name + tagText;
      if (selectedId && p.id === selectedId) opt.selected = true;
      select.appendChild(opt);
    });
    return select;
  }

  function renderConstraintFields(people, containers, meta) {
    const type = dom.constraintType.value;
    dom.constraintFields.innerHTML = '';
    dom.builderError.hidden = true;
    dom.builderError.textContent = '';

    if (type === 'apart' || type === 'nextTo') {
      const wrap = document.createElement('div');
      wrap.className = 'two-col-fields';

      const gA = document.createElement('div');
      gA.className = 'field-group';
      const lA = document.createElement('label');
      lA.className = 'field-label';
      lA.htmlFor = 'cPersonA';
      lA.textContent = '첫 번째 사람';
      gA.appendChild(lA);
      gA.appendChild(createPersonSelect('cPersonA', people, '사람 A 선택'));

      const gB = document.createElement('div');
      gB.className = 'field-group';
      const lB = document.createElement('label');
      lB.className = 'field-label';
      lB.htmlFor = 'cPersonB';
      lB.textContent = '두 번째 사람';
      gB.appendChild(lB);
      gB.appendChild(createPersonSelect('cPersonB', people, '사람 B 선택'));

      wrap.appendChild(gA);
      wrap.appendChild(gB);
      dom.constraintFields.appendChild(wrap);

      if (type === 'nextTo' && state.activeMode === 'groups') {
        const hint = document.createElement('p');
        hint.className = 'field-hint';
        hint.textContent = '조 편성 모드에서는 자리 순서가 없어 같은 조에 배정되면 충족됩니다.';
        dom.constraintFields.appendChild(hint);
      }
      return;
    }

    if (type === 'together') {
      const pickerWrap = document.createElement('div');
      pickerWrap.className = 'field-group';
      const label = document.createElement('label');
      label.className = 'field-label';
      label.htmlFor = 'cTogetherSelect';
      label.textContent = '같은 칸에 묶을 사람 (2명 이상 선택)';

      const picker = document.createElement('div');
      picker.className = 'together-picker';
      const select = createPersonSelect('cTogetherSelect', people, '사람 선택 후 추가');

      function addDraftById(personId) {
        if (!personId) return;
        const p = people.find(function (x) { return x.id === personId; });
        if (!p) return;
        const already = togetherDraftRefs.some(function (ref) {
          const r = resolvePersonRef(ref, ref.name, people, meta);
          return r.status === 'ok' && r.person.id === p.id;
        });
        if (!already) {
          togetherDraftRefs.push(createPersonRef(p, meta));
          renderTogetherDraft(people, meta);
        }
      }

      const pickBtn = document.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = 'btn btn-soft btn-sm';
      pickBtn.textContent = '담기';
      pickBtn.disabled = people.length === 0;
      pickBtn.addEventListener('click', function () {
        addDraftById(select.value);
        select.value = '';
      });

      select.addEventListener('change', function () {
        if (select.value) {
          addDraftById(select.value);
          select.value = '';
        }
      });

      picker.appendChild(select);
      picker.appendChild(pickBtn);
      pickerWrap.appendChild(label);
      pickerWrap.appendChild(picker);
      dom.constraintFields.appendChild(pickerWrap);

      const pool = document.createElement('div');
      pool.id = 'togetherDraftPool';
      pool.className = 'chip-pool';
      dom.constraintFields.appendChild(pool);
      renderTogetherDraft(people, meta);
      return;
    }

    if (type === 'pin') {
      const pGroup = document.createElement('div');
      pGroup.className = 'field-group';
      const pLabel = document.createElement('label');
      pLabel.className = 'field-label';
      pLabel.htmlFor = 'cPinPerson';
      pLabel.textContent = '고정할 사람';
      pGroup.appendChild(pLabel);
      pGroup.appendChild(createPersonSelect('cPinPerson', people, '사람 선택'));

      const row = document.createElement('div');
      row.className = 'two-col-fields';

      const cGroup = document.createElement('div');
      cGroup.className = 'field-group';
      const cLabel = document.createElement('label');
      cLabel.className = 'field-label';
      cLabel.htmlFor = 'cPinContainer';
      cLabel.textContent = '고정할 칸';

      const cSelect = document.createElement('select');
      cSelect.id = 'cPinContainer';
      cSelect.className = 'select-input';
      if (containers.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = '칸 없음';
        cSelect.appendChild(opt);
        cSelect.disabled = true;
      } else {
        containers.forEach(function (c) {
          const opt = document.createElement('option');
          opt.value = c.id;
          opt.textContent = c.name + ' (' + c.capacity + '석)';
          cSelect.appendChild(opt);
        });
      }
      cGroup.appendChild(cLabel);
      cGroup.appendChild(cSelect);

      const sGroup = document.createElement('div');
      sGroup.className = 'field-group';
      const sLabel = document.createElement('label');
      sLabel.className = 'field-label';
      sLabel.htmlFor = 'cPinSeat';
      sLabel.textContent = '자리 번호 (선택)';

      const sSelect = document.createElement('select');
      sSelect.id = 'cPinSeat';
      sSelect.className = 'select-input';

      function updateSeatOptions() {
        sSelect.innerHTML = '';
        const selectedContainer = containers.find(function (c) { return c.id === cSelect.value; });
        if (!selectedContainer || selectedContainer.layout === 'none') {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = '자리 구분 없음';
          sSelect.appendChild(opt);
          sSelect.disabled = true;
          return;
        }
        sSelect.disabled = false;
        const anyOpt = document.createElement('option');
        anyOpt.value = '';
        anyOpt.textContent = '자리 무관 (칸만 고정)';
        sSelect.appendChild(anyOpt);
        const maxSeats = Math.min(LIMITS.meetingCapacity.max, Math.max(0, Math.floor(Number(selectedContainer.capacity) || 0)));
        for (let i = 0; i < maxSeats; i++) {
          const opt = document.createElement('option');
          opt.value = String(i);
          opt.textContent = i === 0 ? '0번 자리 (상석)' : i + '번 자리';
          sSelect.appendChild(opt);
        }
      }

      cSelect.addEventListener('change', updateSeatOptions);
      updateSeatOptions();

      sGroup.appendChild(sLabel);
      sGroup.appendChild(sSelect);

      row.appendChild(cGroup);
      row.appendChild(sGroup);

      dom.constraintFields.appendChild(pGroup);
      dom.constraintFields.appendChild(row);
      return;
    }

    // atLeastOne | balance
    const tags = getAllTags(people);
    const tGroup = document.createElement('div');
    tGroup.className = 'field-group';
    const tLabel = document.createElement('label');
    tLabel.className = 'field-label';
    tLabel.htmlFor = 'cTagSelect';
    tLabel.textContent = '대상 태그';

    const tSelect = document.createElement('select');
    tSelect.id = 'cTagSelect';
    tSelect.className = 'select-input';

    if (tags.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '명단에 입력된 태그가 없습니다 (예: 김철수, 리더)';
      tSelect.appendChild(opt);
      tSelect.disabled = true;
    } else {
      tags.forEach(function (t) {
        const opt = document.createElement('option');
        opt.value = t.tag;
        opt.textContent = t.tag + ' (' + t.count + '명)';
        tSelect.appendChild(opt);
      });
    }

    tGroup.appendChild(tLabel);
    tGroup.appendChild(tSelect);
    dom.constraintFields.appendChild(tGroup);
  }

  function renderTogetherDraft(people, meta) {
    const pool = document.getElementById('togetherDraftPool');
    if (!pool) return;
    pool.innerHTML = '';

    if (togetherDraftRefs.length === 0) {
      const hint = document.createElement('p');
      hint.className = 'field-hint';
      hint.textContent = '선택한 사람이 여기에 표시됩니다.';
      pool.appendChild(hint);
      return;
    }

    togetherDraftRefs.forEach(function (ref, idx) {
      const res = resolvePersonRef(ref, ref.name, people, meta);
      const chip = document.createElement('span');
      chip.className = 'draft-chip' + (res.status === 'ok' ? '' : ' is-invalid');
      chip.textContent = res.status === 'ok'
        ? res.person.name
        : ref.name + ' (확인 필요)';

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.setAttribute('aria-label', ref.name + ' 제외');
      rm.textContent = '×';
      rm.addEventListener('click', function () {
        togetherDraftRefs.splice(idx, 1);
        renderTogetherDraft(people, meta);
      });
      chip.appendChild(rm);
      pool.appendChild(chip);
    });
  }

  function formatEvaluatedConstraint(c, ev, containerMap) {
    if (c.type === 'apart') {
      const aLabel = ev.ra.status === 'ok' ? ev.ra.person.name : ev.ra.ref.name;
      const bLabel = ev.rb.status === 'ok' ? ev.rb.person.name : ev.rb.ref.name;
      return aLabel + ' · ' + bLabel;
    }
    if (c.type === 'nextTo') {
      const aLabel = ev.ra.status === 'ok' ? ev.ra.person.name : ev.ra.ref.name;
      const bLabel = ev.rb.status === 'ok' ? ev.rb.person.name : ev.rb.ref.name;
      return aLabel + ' ↔ ' + bLabel;
    }
    if (c.type === 'together') {
      return ev.memberResults.map(function (r) {
        return r.status === 'ok' ? r.person.name : r.ref.name;
      }).join(', ');
    }
    if (c.type === 'pin') {
      const pLabel = ev.rp.status === 'ok' ? ev.rp.person.name : ev.rp.ref.name;
      const container = containerMap.get(c.container);
      const cName = container ? container.name : c.container;
      const seatLabel = typeof c.seat === 'number'
        ? (c.seat === 0 ? ' · 0번(상석)' : ' · ' + c.seat + '번 자리')
        : '';
      return pLabel + ' → ' + cName + seatLabel;
    }
    if (c.type === 'atLeastOne') {
      return '모든 칸에 "' + c.tag + '" 1명 이상';
    }
    if (c.type === 'balance') {
      return '"' + c.tag + '" 인원 균등 배분';
    }
    return '';
  }

  function buildConstraintFixBar(c, ev, people, meta, containers, tags, onFixed) {
    const bar = document.createElement('div');
    bar.className = 'constraint-fix-bar';

    const reason = document.createElement('p');
    reason.className = 'constraint-issue-msg';
    reason.textContent = ev.issues.join(' · ');
    bar.appendChild(reason);

    const controls = document.createElement('div');
    controls.className = 'constraint-fix-controls';

    if (c.type === 'apart' || c.type === 'nextTo') {
      const selA = createPersonSelect('', people, '사람 A 다시 선택', ev.ra.status === 'ok' ? ev.ra.person.id : '');
      const selB = createPersonSelect('', people, '사람 B 다시 선택', ev.rb.status === 'ok' ? ev.rb.person.id : '');
      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'btn btn-soft btn-sm';
      applyBtn.textContent = '적용';
      applyBtn.disabled = people.length < 2;
      applyBtn.addEventListener('click', function () {
        if (!selA.value || !selB.value || selA.value === selB.value) {
          showToast('서로 다른 두 사람을 선택하세요');
          return;
        }
        const pa = people.find(function (p) { return p.id === selA.value; });
        const pb = people.find(function (p) { return p.id === selB.value; });
        if (!pa || !pb) return;
        c.aRef = createPersonRef(pa, meta);
        c.bRef = createPersonRef(pb, meta);
        c.aName = pa.name;
        c.bName = pb.name;
        onFixed();
      });
      controls.appendChild(selA);
      controls.appendChild(selB);
      controls.appendChild(applyBtn);
      bar.appendChild(controls);
      return bar;
    }

    if (c.type === 'together') {
      const selects = [];
      ev.memberResults.forEach(function (res, mIdx) {
        if (res.status === 'ok') return;
        const sel = createPersonSelect('', people, res.ref.name + ' 대신 선택');
        selects.push({ idx: mIdx, select: sel });
        controls.appendChild(sel);
      });
      if (selects.length > 0 && people.length > 0) {
        const applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = 'btn btn-soft btn-sm';
        applyBtn.textContent = '적용';
        applyBtn.addEventListener('click', function () {
          const nextRefs = ev.memberResults.map(function (r) { return r.ref; });
          for (let i = 0; i < selects.length; i++) {
            const val = selects[i].select.value;
            if (!val) {
              showToast('바꿀 사람을 모두 선택하거나 조건을 삭제하세요');
              return;
            }
            const person = people.find(function (p) { return p.id === val; });
            if (!person) return;
            nextRefs[selects[i].idx] = createPersonRef(person, meta);
          }
          c.memberRefs = nextRefs;
          c.names = nextRefs.map(function (r) { return r.name; });
          onFixed();
        });
        controls.appendChild(applyBtn);
        bar.appendChild(controls);
      }
      return bar;
    }

    if (c.type === 'pin') {
      const selP = createPersonSelect('', people, '사람 다시 선택', ev.rp.status === 'ok' ? ev.rp.person.id : '');
      const selC = document.createElement('select');
      selC.className = 'select-input';
      containers.forEach(function (ct) {
        const o = document.createElement('option');
        o.value = ct.id;
        o.textContent = ct.name + ' (' + ct.capacity + '석)';
        if (ct.id === c.container) o.selected = true;
        selC.appendChild(o);
      });

      const selS = document.createElement('select');
      selS.className = 'select-input';
      function fillSeats() {
        selS.innerHTML = '';
        const ct = containers.find(function (x) { return x.id === selC.value; });
        if (!ct || ct.layout === 'none') {
          const o = document.createElement('option');
          o.value = '';
          o.textContent = '자리 구분 없음';
          selS.appendChild(o);
          selS.disabled = true;
          return;
        }
        selS.disabled = false;
        const any = document.createElement('option');
        any.value = '';
        any.textContent = '자리 무관';
        selS.appendChild(any);
        const cap = Math.min(LIMITS.meetingCapacity.max, Math.max(0, ct.capacity));
        for (let i = 0; i < cap; i++) {
          const o = document.createElement('option');
          o.value = String(i);
          o.textContent = i === 0 ? '0번(상석)' : i + '번 자리';
          if (typeof c.seat === 'number' && c.seat === i) o.selected = true;
          selS.appendChild(o);
        }
      }
      selC.addEventListener('change', fillSeats);
      fillSeats();

      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'btn btn-soft btn-sm';
      applyBtn.textContent = '적용';
      applyBtn.disabled = people.length === 0 || containers.length === 0;
      applyBtn.addEventListener('click', function () {
        if (!selP.value || !selC.value) {
          showToast('사람과 칸을 선택하세요');
          return;
        }
        const person = people.find(function (p) { return p.id === selP.value; });
        if (!person) return;
        c.personRef = createPersonRef(person, meta);
        c.personName = person.name;
        c.container = selC.value;
        if (!selS.disabled && selS.value !== '') {
          c.seat = parseInt(selS.value, 10);
        } else {
          delete c.seat;
        }
        onFixed();
      });

      controls.appendChild(selP);
      controls.appendChild(selC);
      controls.appendChild(selS);
      controls.appendChild(applyBtn);
      bar.appendChild(controls);
      return bar;
    }

    if (c.type === 'atLeastOne' || c.type === 'balance') {
      if (tags.length > 0) {
        const selT = document.createElement('select');
        selT.className = 'select-input';
        tags.forEach(function (t) {
          const o = document.createElement('option');
          o.value = t.tag;
          o.textContent = t.tag + ' (' + t.count + '명)';
          selT.appendChild(o);
        });
        const applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = 'btn btn-soft btn-sm';
        applyBtn.textContent = '적용';
        applyBtn.addEventListener('click', function () {
          if (!selT.value) return;
          c.tag = selT.value;
          onFixed();
        });
        controls.appendChild(selT);
        controls.appendChild(applyBtn);
        bar.appendChild(controls);
      }
      return bar;
    }

    return bar;
  }

  function renderConstraintList(people, containers, evalBundle) {
    const modeState = getActiveModeState();
    dom.constraintCount.textContent = modeState.constraints.length + '개';
    dom.constraintList.innerHTML = '';

    if (modeState.constraints.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'constraint-empty';
      empty.textContent = '등록된 조건이 없습니다. 조건 없이도 무작위 배치가 가능합니다.';
      dom.constraintList.appendChild(empty);
      return;
    }

    const containerMap = new Map();
    containers.forEach(function (c) { containerMap.set(c.id, c); });
    const tags = getAllTags(people);
    const hasEngine = Boolean(getEngine());

    evalBundle.list.forEach(function (entry, idx) {
      const c = entry.constraint;
      const ev = entry.eval;
      const isBroken = hasEngine && !ev.valid;

      const li = document.createElement('li');
      li.className = 'constraint-item' + (isBroken ? ' is-invalid' : '');

      const topRow = document.createElement('div');
      topRow.className = 'constraint-item-top';

      const body = document.createElement('div');
      body.className = 'constraint-item-body';

      const badge = document.createElement('span');
      badge.className = 'constraint-badge type-' + c.type;
      badge.textContent = CONSTRAINT_LABELS[c.type] || c.type;

      const text = document.createElement('span');
      text.className = 'constraint-text';
      text.textContent = formatEvaluatedConstraint(c, ev, containerMap);

      body.appendChild(badge);
      if (isBroken) {
        const warnPill = document.createElement('span');
        warnPill.className = 'constraint-badge is-broken-pill';
        warnPill.textContent = '확인 필요';
        body.appendChild(warnPill);
      }
      body.appendChild(text);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-danger-icon';
      delBtn.textContent = '삭제';
      delBtn.setAttribute('aria-label', '조건 삭제');
      delBtn.addEventListener('click', function () {
        modeState.constraints.splice(idx, 1);
        saveState();
        invalidateModeResult(state.activeMode);
        refreshWorkbench();
      });

      topRow.appendChild(body);
      topRow.appendChild(delBtn);
      li.appendChild(topRow);

      if (isBroken) {
        const fixBar = buildConstraintFixBar(c, ev, people, evalBundle.meta, containers, tags, function () {
          saveState();
          invalidateModeResult(state.activeMode);
          refreshWorkbench();
          showToast('조건을 수정했습니다');
        });
        li.appendChild(fixBar);
      }

      dom.constraintList.appendChild(li);
    });
  }

  function handleAddConstraint() {
    const modeState = getActiveModeState();
    const people = parsePeople(modeState.peopleText);
    const meta = analyzePeople(people);
    const peopleMap = new Map();
    people.forEach(function (p) { peopleMap.set(p.id, p); });

    const type = dom.constraintType.value;
    dom.builderError.hidden = true;

    function fail(msg) {
      dom.builderError.textContent = msg;
      dom.builderError.hidden = false;
    }

    if (type === 'apart' || type === 'nextTo') {
      const aEl = document.getElementById('cPersonA');
      const bEl = document.getElementById('cPersonB');
      const a = aEl ? aEl.value : '';
      const b = bEl ? bEl.value : '';
      if (!a || !b) return fail('두 사람을 모두 선택하세요.');
      if (a === b) return fail('서로 다른 두 사람을 선택하세요.');
      const pa = peopleMap.get(a);
      const pb = peopleMap.get(b);
      modeState.constraints.push({
        uid: 'k' + (nextConstraintUid++),
        type: type,
        aRef: createPersonRef(pa, meta),
        bRef: createPersonRef(pb, meta),
        aName: pa.name,
        bName: pb.name
      });
    } else if (type === 'together') {
      if (togetherDraftRefs.length < 2) {
        return fail('같은 칸에 묶을 사람을 2명 이상 담아주세요.');
      }
      const resolvedPeople = [];
      const seen = new Set();
      for (let i = 0; i < togetherDraftRefs.length; i++) {
        const r = resolvePersonRef(togetherDraftRefs[i], togetherDraftRefs[i].name, people, meta);
        if (r.status !== 'ok') {
          return fail('확인 필요한 대상(' + togetherDraftRefs[i].name + ')을 초안에서 제외한 뒤 다시 선택하세요.');
        }
        if (!seen.has(r.person.id)) {
          seen.add(r.person.id);
          resolvedPeople.push(r.person);
        }
      }
      if (resolvedPeople.length < 2) {
        return fail('서로 다른 2명 이상을 선택하세요.');
      }
      modeState.constraints.push({
        uid: 'k' + (nextConstraintUid++),
        type: 'together',
        memberRefs: resolvedPeople.map(function (p) { return createPersonRef(p, meta); }),
        names: resolvedPeople.map(function (p) { return p.name; })
      });
      togetherDraftRefs = [];
      renderTogetherDraft(people, meta);
    } else if (type === 'pin') {
      const pEl = document.getElementById('cPinPerson');
      const cEl = document.getElementById('cPinContainer');
      const sEl = document.getElementById('cPinSeat');
      const pid = pEl ? pEl.value : '';
      const cid = cEl ? cEl.value : '';
      const seatRaw = sEl && !sEl.disabled ? sEl.value : '';
      if (!pid) return fail('고정할 사람을 선택하세요.');
      if (!cid) return fail('고정할 칸을 선택하세요.');
      const person = peopleMap.get(pid);
      const item = {
        uid: 'k' + (nextConstraintUid++),
        type: 'pin',
        personRef: createPersonRef(person, meta),
        personName: person.name,
        container: cid
      };
      if (seatRaw !== '') {
        item.seat = parseInt(seatRaw, 10);
      }
      modeState.constraints.push(item);
    } else if (type === 'atLeastOne' || type === 'balance') {
      const tEl = document.getElementById('cTagSelect');
      const tag = tEl ? tEl.value : '';
      if (!tag) return fail('명단에 태그를 입력한 뒤 태그를 선택하세요.');
      const exists = modeState.constraints.some(function (c) {
        return c.type === type && c.tag === tag;
      });
      if (exists) return fail('같은 태그 조건이 이미 등록되어 있습니다.');
      modeState.constraints.push({
        uid: 'k' + (nextConstraintUid++),
        type: type,
        tag: tag
      });
    }

    saveState();
    invalidateModeResult(state.activeMode);
    refreshWorkbench();
    showToast('조건을 추가했습니다');
  }

  function handleLoadExample() {
    const mode = state.activeMode;
    const modeState = getActiveModeState();
    const ex = EXAMPLES[mode];

    modeState.peopleText = ex.peopleText;
    if (mode === 'groups') {
      modeState.groupCount = ex.groupCount;
    } else if (mode === 'tables') {
      modeState.tables = ex.tables.map(function (t) { return Object.assign({}, t); });
    } else if (mode === 'meeting') {
      modeState.meetings = ex.meetings.map(function (m) { return Object.assign({}, m); });
    }

    const people = parsePeople(modeState.peopleText);
    const meta = analyzePeople(people);
    const nameToPerson = new Map();
    people.forEach(function (p) { nameToPerson.set(p.name, p); });

    function refFromName(name) {
      const p = nameToPerson.get(name);
      return p ? createPersonRef(p, meta) : normalizeRef(null, name);
    }

    modeState.constraints = ex.constraints.map(function (item) {
      const uid = 'k' + (nextConstraintUid++);
      if (item.type === 'apart' || item.type === 'nextTo') {
        return {
          uid: uid,
          type: item.type,
          aRef: refFromName(item.aName),
          bRef: refFromName(item.bName),
          aName: item.aName,
          bName: item.bName
        };
      }
      if (item.type === 'together') {
        return {
          uid: uid,
          type: 'together',
          memberRefs: item.names.map(refFromName),
          names: item.names.slice()
        };
      }
      if (item.type === 'pin') {
        const out = {
          uid: uid,
          type: 'pin',
          personRef: refFromName(item.personName),
          personName: item.personName,
          container: item.container
        };
        if (typeof item.seat === 'number') out.seat = item.seat;
        return out;
      }
      return Object.assign({ uid: uid }, item);
    });

    invalidFields.clear();
    togetherDraftRefs = [];
    dom.peopleInput.value = modeState.peopleText;
    saveState();
    invalidateModeResult(mode);
    renderErrorBox([]);
    refreshWorkbench();
    showToast(MODE_META[mode].label + ' 예시를 불러왔습니다');
  }

  function runArrangement() {
    const mode = state.activeMode;
    const engine = getEngine();
    if (!engine) {
      invalidateModeResult(mode);
      renderErrorBox(['배치 엔진(engine.js)을 불러오지 못했습니다. 같은 폴더에 engine.js가 있는지 확인하세요.']);
      return;
    }

    if (invalidFields.size > 0) {
      invalidateModeResult(mode);
      renderErrorBox(Array.from(invalidFields.values()));
      return;
    }

    const modeState = getActiveModeState();
    const people = parsePeople(modeState.peopleText);
    const containers = buildContainers(mode, modeState, people.length);
    const evalBundle = evaluateAllConstraints(modeState, people, containers);
    renderNoticeBox(evalBundle.list);
    renderConstraintList(people, containers, evalBundle);

    if (people.length === 0) {
      invalidateModeResult(mode);
      renderErrorBox(['참가자 명단을 1명 이상 입력해주세요.']);
      return;
    }

    const brokenMessages = [];
    evalBundle.list.forEach(function (entry, idx) {
      if (!entry.eval.valid) {
        brokenMessages.push((idx + 1) + '번 조건 확인 필요: ' + entry.eval.issues.join(', '));
      }
    });
    if (brokenMessages.length > 0) {
      invalidateModeResult(mode);
      renderErrorBox(brokenMessages);
      return;
    }

    const input = {
      mode: mode,
      people: people,
      containers: containers,
      constraints: evalBundle.list.map(function (entry) {
        return entry.eval.engineConstraint;
      })
    };

    const errors = engine.validateInput(input);
    if (Array.isArray(errors) && errors.length > 0) {
      invalidateModeResult(mode);
      renderErrorBox(errors);
      return;
    }

    renderErrorBox([]);
    const result = engine.arrange(input);

    if (result && (!result.assignment || result.assignment.length === 0) && result.violations && result.violations.length > 0) {
      invalidateModeResult(mode);
      renderErrorBox(result.violations.map(function (v) { return v.message; }));
      return;
    }

    selectedSeats = {};
    lastRunByMode[mode] = {
      mode: mode,
      input: input,
      result: result,
      timestamp: new Date()
    };

    renderCurrentResult();
  }

  function renderCurrentResult() {
    const run = lastRunByMode[state.activeMode];
    if (!run) {
      dom.reshuffleBtn.disabled = true;
      dom.copyResultBtn.disabled = true;
      dom.printResultBtn.disabled = true;
      dom.resultStatusBadge.hidden = true;
      renderWarningBox([]);
      dom.resultView.innerHTML =
        '<div class="empty-stage">' +
          '<div class="empty-mark" aria-hidden="true">' +
            '<svg viewBox="0 0 64 64" width="48" height="48" fill="none">' +
              '<circle cx="32" cy="32" r="14" stroke="currentColor" stroke-width="2"/>' +
              '<circle cx="32" cy="10" r="4" fill="currentColor"/>' +
              '<circle cx="54" cy="32" r="4" stroke="currentColor" stroke-width="2"/>' +
              '<circle cx="32" cy="54" r="4" stroke="currentColor" stroke-width="2"/>' +
              '<circle cx="10" cy="32" r="4" stroke="currentColor" stroke-width="2"/>' +
            '</svg>' +
          '</div>' +
          '<p class="empty-title">아직 배치된 결과가 없습니다</p>' +
          '<p class="empty-desc">왼쪽에 명단을 입력하거나 <strong>예시 불러오기</strong>를 누른 뒤 <strong>배치하기</strong>를 실행하세요.</p>' +
        '</div>';
      return;
    }

    dom.reshuffleBtn.disabled = false;
    dom.copyResultBtn.disabled = false;
    dom.printResultBtn.disabled = false;

    const result = run.result;
    const violations = Array.isArray(result.violations) ? result.violations : [];
    renderWarningBox(violations);

    dom.resultStatusBadge.hidden = false;
    if (result.ok && violations.length === 0) {
      dom.resultStatusBadge.className = 'status-badge is-ok';
      dom.resultStatusBadge.textContent = run.input.constraints.length > 0 ? '모든 조건 충족' : '배치 완료';
    } else {
      dom.resultStatusBadge.className = 'status-badge is-warn';
      dom.resultStatusBadge.textContent = '미충족 조건 ' + violations.length + '건';
    }

    // 인쇄용 헤더 갱신
    dom.printTitle.textContent = MODE_META[run.mode].label + ' 결과';
    dom.printMeta.textContent =
      '총 ' + run.input.people.length + '명 · ' +
      run.input.containers.length + '개 칸 · ' +
      run.timestamp.toLocaleString('ko-KR');

    const peopleMap = new Map();
    run.input.people.forEach(function (p) { peopleMap.set(p.id, p); });
    const containerMap = new Map();
    run.input.containers.forEach(function (c) { containerMap.set(c.id, c); });

    dom.resultView.innerHTML = '';

    const allNone = run.input.containers.every(function (c) { return c.layout === 'none'; });
    if (allNone) {
      const grid = document.createElement('div');
      grid.className = 'group-grid';
      run.result.assignment.forEach(function (slot) {
        const container = containerMap.get(slot.containerId);
        if (!container) return;
        grid.appendChild(renderGroupCard(container, slot.seats, peopleMap));
      });
      dom.resultView.appendChild(grid);
      return;
    }

    const diagramGrid = document.createElement('div');
    diagramGrid.className = 'diagram-grid' + (run.result.assignment.length === 1 ? ' is-single' : '');
    run.result.assignment.forEach(function (slot) {
      const container = containerMap.get(slot.containerId);
      if (!container) return;
      if (container.layout === 'none') {
        diagramGrid.appendChild(renderGroupCard(container, slot.seats, peopleMap));
      } else {
        diagramGrid.appendChild(renderTableDiagramCard(container, slot.seats, peopleMap));
      }
    });
    dom.resultView.appendChild(diagramGrid);
  }

  function renderGroupCard(container, seats, peopleMap) {
    const card = document.createElement('article');
    card.className = 'group-card';

    const assignedCount = seats.filter(Boolean).length;
    const head = document.createElement('div');
    head.className = 'group-card-head';

    const title = document.createElement('h3');
    title.className = 'group-card-name';
    title.textContent = container.name;

    const count = document.createElement('span');
    count.className = 'group-card-count';
    count.textContent = assignedCount + ' / ' + container.capacity + '명';

    head.appendChild(title);
    head.appendChild(count);

    const list = document.createElement('ul');
    list.className = 'member-list';

    seats.forEach(function (pid) {
      const li = document.createElement('li');
      if (!pid || !peopleMap.has(pid)) {
        li.className = 'member-row is-empty';
        li.textContent = '빈 자리';
        list.appendChild(li);
        return;
      }
      const p = peopleMap.get(pid);
      li.className = 'member-row';

      const name = document.createElement('span');
      name.className = 'member-name';
      name.textContent = p.name;
      li.appendChild(name);

      if (p.tags && p.tags.length > 0) {
        const tagWrap = document.createElement('div');
        tagWrap.className = 'tag-list';
        p.tags.forEach(function (tag) {
          const chip = document.createElement('span');
          chip.className = 'tag-chip';
          chip.textContent = tag;
          tagWrap.appendChild(chip);
        });
        li.appendChild(tagWrap);
      }

      list.appendChild(li);
    });

    card.appendChild(head);
    card.appendChild(list);
    return card;
  }

  function getAdjacentIndices(container, seatIndex) {
    const engine = getEngine();
    if (!engine || typeof engine.adjacentSeats !== 'function') return [];
    const list = engine.adjacentSeats(container, seatIndex);
    return Array.isArray(list) ? list : [];
  }

  function renderSeatDirectory(seats, peopleMap, selectedIdx, adjacentSet, onSelectSeat, alwaysVisible) {
    const dir = document.createElement('div');
    dir.className = 'seat-directory' + (alwaysVisible ? ' is-always-visible' : ' is-mobile-visible');

    const listHead = document.createElement('div');
    listHead.className = 'seat-directory-head';
    listHead.textContent = '좌석별 전체 명단 (클릭하면 도식과 함께 이웃 자리가 표시됩니다)';
    dir.appendChild(listHead);

    const grid = document.createElement('div');
    grid.className = 'seat-directory-grid';

    seats.forEach(function (pid, i) {
      const person = pid ? peopleMap.get(pid) : null;
      const btn = document.createElement('button');
      btn.type = 'button';
      const classes = ['seat-dir-item'];
      if (!person) classes.push('is-empty');
      if (i === 0) classes.push('is-head');
      if (selectedIdx === i) classes.push('is-selected');
      else if (adjacentSet.has(i)) classes.push('is-adjacent');
      btn.className = classes.join(' ');

      const num = document.createElement('span');
      num.className = 'seat-dir-num';
      num.textContent = i === 0 ? '★0' : String(i);

      const nameWrap = document.createElement('span');
      nameWrap.className = 'seat-dir-name';
      nameWrap.textContent = person ? person.name : '빈 자리';

      btn.appendChild(num);
      btn.appendChild(nameWrap);

      btn.addEventListener('click', function () {
        onSelectSeat(i);
      });
      grid.appendChild(btn);
    });

    dir.appendChild(grid);
    return dir;
  }

  function renderTableDiagramCard(container, seats, peopleMap) {
    const card = document.createElement('article');
    card.className = 'table-card' + (seats.length >= 20 ? ' is-large-table' : '');

    const assignedCount = seats.filter(Boolean).length;
    const selectedIdx = typeof selectedSeats[container.id] === 'number'
      ? selectedSeats[container.id]
      : null;
    const adjacentSet = new Set(
      selectedIdx !== null ? getAdjacentIndices(container, selectedIdx) : []
    );

    const head = document.createElement('div');
    head.className = 'table-card-head';

    const title = document.createElement('h3');
    title.className = 'table-card-title';
    title.textContent = container.name;

    const meta = document.createElement('div');
    meta.className = 'table-card-meta';

    const headBadge = document.createElement('span');
    headBadge.className = 'head-legend';
    headBadge.textContent = '★ 0번 = 상석';

    const countSpan = document.createElement('span');
    countSpan.textContent =
      (container.layout === 'round' ? '원형' : '사각') + ' · ' +
      assignedCount + '/' + container.capacity + '명';

    meta.appendChild(headBadge);
    meta.appendChild(countSpan);
    head.appendChild(title);
    head.appendChild(meta);
    card.appendChild(head);

    function onSelectSeat(seatIdx) {
      if (selectedSeats[container.id] === seatIdx) {
        delete selectedSeats[container.id];
      } else {
        selectedSeats[container.id] = seatIdx;
      }
      renderCurrentResult();
    }

    if (container.layout === 'round') {
      const roundOut = renderRoundTableSvg(container, seats, peopleMap, selectedIdx, adjacentSet, onSelectSeat);
      card.appendChild(roundOut.wrap);
      // 좌석이 많거나(13석 이상) 이름이 축약된 경우 항상 전체 명단 표시, 그 외에는 작은 화면(<=560px)에서 표시
      const showDirectoryAlways = seats.length > 12 || roundOut.hasTruncated;
      card.appendChild(renderSeatDirectory(seats, peopleMap, selectedIdx, adjacentSet, onSelectSeat, showDirectoryAlways));
    } else {
      card.appendChild(renderRectTable(container, seats, peopleMap, selectedIdx, adjacentSet, onSelectSeat));
    }

    // 이웃 자리 안내 바 (SeatEngine.adjacentSeats 기반)
    const strip = document.createElement('div');
    strip.className = 'neighbor-strip';
    if (selectedIdx === null) {
      strip.textContent = '자리를 클릭하면 옆자리(이웃 좌석)가 강조 표시됩니다.';
    } else {
      const pid = seats[selectedIdx];
      const person = pid ? peopleMap.get(pid) : null;
      const seatTitle = selectedIdx === 0 ? '0번(상석)' : selectedIdx + '번 자리';
      const who = person ? person.name : '빈 자리';
      const neighbors = getAdjacentIndices(container, selectedIdx);

      const leftText = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = seatTitle + ' ' + who;
      leftText.appendChild(strong);

      const neighborDesc = neighbors.length === 0
        ? ' · 이웃 자리 없음'
        : ' · 이웃 자리: ' + neighbors.map(function (ni) {
            const np = seats[ni] ? peopleMap.get(seats[ni]) : null;
            const nLabel = ni === 0 ? '0번(상석)' : ni + '번';
            return nLabel + ' ' + (np ? np.name : '빈 자리');
          }).join(', ');
      leftText.appendChild(document.createTextNode(neighborDesc));

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'btn btn-ghost btn-sm';
      clearBtn.textContent = '선택 해제';
      clearBtn.addEventListener('click', function () {
        delete selectedSeats[container.id];
        renderCurrentResult();
      });

      strip.appendChild(leftText);
      strip.appendChild(clearBtn);
    }
    card.appendChild(strip);

    return card;
  }

  function truncateName(name, maxLen) {
    if (!name) return '';
    return name.length > maxLen ? name.slice(0, maxLen - 1) + '…' : name;
  }

  function computeNonOverlapOrbit(cap, boxW, boxH, gap) {
    if (cap <= 1) return 138;
    let r = 138;
    const step = (2 * Math.PI) / cap;
    for (let i = 0; i < cap; i++) {
      const a1 = -Math.PI / 2 + step * i;
      const a2 = -Math.PI / 2 + step * ((i + 1) % cap);
      const dx = Math.abs(Math.cos(a1) - Math.cos(a2));
      const dy = Math.abs(Math.sin(a1) - Math.sin(a2));
      const needX = dx > 1e-6 ? (boxW + gap) / dx : Infinity;
      const needY = dy > 1e-6 ? (boxH + gap) / dy : Infinity;
      const need = Math.min(needX, needY);
      if (Number.isFinite(need) && need > r) r = need;
    }
    return Math.ceil(r);
  }

  function renderRoundTableSvg(container, seats, peopleMap, selectedIdx, adjacentSet, onSelectSeat) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const cap = Math.max(1, seats.length);
    const compactRing = cap > 14;
    let hasTruncated = compactRing;

    let orbitR;
    let tableR;
    let pad;
    const pillW = cap > 10 ? 78 : 86;
    const pillH = 40;
    const nodeR = 16;

    if (compactRing) {
      const minChord = nodeR * 2 + 6;
      orbitR = Math.max(148, Math.ceil(minChord / (2 * Math.sin(Math.PI / cap))));
      tableR = Math.max(84, orbitR - nodeR - 14);
      pad = nodeR + 14;
    } else {
      orbitR = computeNonOverlapOrbit(cap, pillW, pillH, 8);
      tableR = Math.max(66, orbitR - Math.ceil(Math.max(pillW, pillH) / 2) - 16);
      pad = Math.ceil(pillW / 2) + 18;
    }

    const size = (orbitR + pad) * 2;
    const cx = size / 2;
    const cy = size / 2;

    const wrap = document.createElement('div');
    wrap.className = 'round-svg-wrap';

    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + size + ' ' + size);
    svg.setAttribute('class', 'round-svg' + (compactRing ? ' is-compact-ring' : ''));
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', container.name + ' 원형 테이블 좌석도');

    // 테이블 본체
    const outerCircle = document.createElementNS(svgNS, 'circle');
    outerCircle.setAttribute('cx', cx);
    outerCircle.setAttribute('cy', cy);
    outerCircle.setAttribute('r', tableR);
    outerCircle.setAttribute('class', 'svg-table-outer');
    svg.appendChild(outerCircle);

    const innerCircle = document.createElementNS(svgNS, 'circle');
    innerCircle.setAttribute('cx', cx);
    innerCircle.setAttribute('cy', cy);
    innerCircle.setAttribute('r', Math.max(24, tableR - 12));
    innerCircle.setAttribute('class', 'svg-table-inner');
    svg.appendChild(innerCircle);

    const labelFontSize = compactRing ? Math.max(16, Math.round(size * 0.03)) : 15;
    const subFontSize = compactRing ? Math.max(13, Math.round(size * 0.022)) : 12;

    const tName = document.createElementNS(svgNS, 'text');
    tName.setAttribute('x', cx);
    tName.setAttribute('y', cy - Math.round(subFontSize * 0.4));
    tName.setAttribute('class', 'svg-table-label');
    tName.style.fontSize = labelFontSize + 'px';
    tName.textContent = truncateName(container.name, 12);
    svg.appendChild(tName);

    const tSub = document.createElementNS(svgNS, 'text');
    tSub.setAttribute('x', cx);
    tSub.setAttribute('y', cy + Math.round(labelFontSize * 1.1));
    tSub.setAttribute('class', 'svg-table-sub');
    tSub.style.fontSize = subFontSize + 'px';
    tSub.textContent = seats.filter(Boolean).length + ' / ' + cap + '석';
    svg.appendChild(tSub);

    // 좌석 노드 (0번 = 12시 방향 상석)
    seats.forEach(function (pid, i) {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / cap;
      const sx = cx + orbitR * Math.cos(angle);
      const sy = cy + orbitR * Math.sin(angle);
      const person = pid ? peopleMap.get(pid) : null;

      const g = document.createElementNS(svgNS, 'g');
      const classes = ['svg-seat'];
      if (!person) classes.push('is-empty');
      if (i === 0) classes.push('is-head');
      if (selectedIdx === i) classes.push('is-selected');
      else if (adjacentSet.has(i)) classes.push('is-adjacent');

      g.setAttribute('class', classes.join(' '));
      g.setAttribute('role', 'button');
      g.setAttribute('tabindex', '0');
      g.setAttribute(
        'aria-label',
        (i === 0 ? '0번 상석 ' : i + '번 자리 ') + (person ? person.name : '빈 자리')
      );

      const titleEl = document.createElementNS(svgNS, 'title');
      const tagStr = person && person.tags && person.tags.length > 0 ? ' (' + person.tags.join(', ') + ')' : '';
      titleEl.textContent = (i === 0 ? '0번(상석) ' : i + '번 자리 ') + (person ? person.name + tagStr : '빈 자리');
      g.appendChild(titleEl);

      if (compactRing) {
        const circle = document.createElementNS(svgNS, 'circle');
        circle.setAttribute('cx', sx.toFixed(1));
        circle.setAttribute('cy', sy.toFixed(1));
        circle.setAttribute('r', String(nodeR));
        circle.setAttribute('class', 'svg-seat-box');
        g.appendChild(circle);

        const numText = document.createElementNS(svgNS, 'text');
        numText.setAttribute('x', sx.toFixed(1));
        numText.setAttribute('y', (sy + 4).toFixed(1));
        numText.setAttribute('class', 'svg-seat-compact-num');
        numText.textContent = i === 0 ? '★0' : String(i);
        g.appendChild(numText);
      } else {
        const rect = document.createElementNS(svgNS, 'rect');
        rect.setAttribute('x', (sx - pillW / 2).toFixed(1));
        rect.setAttribute('y', (sy - pillH / 2).toFixed(1));
        rect.setAttribute('width', pillW);
        rect.setAttribute('height', pillH);
        rect.setAttribute('rx', '9');
        rect.setAttribute('class', 'svg-seat-box');
        g.appendChild(rect);

        const numText = document.createElementNS(svgNS, 'text');
        numText.setAttribute('x', sx.toFixed(1));
        numText.setAttribute('y', (sy - 5).toFixed(1));
        numText.setAttribute('class', 'svg-seat-num');
        numText.textContent = i === 0 ? '★ 0번 상석' : i + '번';
        g.appendChild(numText);

        const maxChars = 6;
        if (person && person.name.length > maxChars) {
          hasTruncated = true;
        }
        const nameText = document.createElementNS(svgNS, 'text');
        nameText.setAttribute('x', sx.toFixed(1));
        nameText.setAttribute('y', (sy + 12).toFixed(1));
        nameText.setAttribute('class', 'svg-seat-name');
        nameText.textContent = person ? truncateName(person.name, maxChars) : '빈 자리';
        g.appendChild(nameText);
      }

      g.addEventListener('click', function () {
        onSelectSeat(i);
      });
      g.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          onSelectSeat(i);
        }
      });

      svg.appendChild(g);
    });

    wrap.appendChild(svg);
    return { wrap: wrap, hasTruncated: hasTruncated };
  }

  function renderRectTable(container, seats, peopleMap, selectedIdx, adjacentSet, onSelectSeat) {
    const cap = seats.length;
    const topCount = Math.ceil(cap / 2);
    const bottomCount = cap - topCount;

    const diagram = document.createElement('div');
    const classes = ['rect-diagram'];
    if (topCount > 7) {
      classes.push('is-vertical');
    } else if (topCount > 3) {
      classes.push('is-mobile-vertical');
    }
    if (cap >= 24) {
      classes.push('is-dense-print');
    }
    diagram.className = classes.join(' ');

    function createSeatButton(seatIndex) {
      const pid = seats[seatIndex];
      const person = pid ? peopleMap.get(pid) : null;

      const btn = document.createElement('button');
      btn.type = 'button';
      const btnClasses = ['rect-seat'];
      if (!person) btnClasses.push('is-empty');
      if (seatIndex === 0) btnClasses.push('is-head');
      if (selectedIdx === seatIndex) btnClasses.push('is-selected');
      else if (adjacentSet.has(seatIndex)) btnClasses.push('is-adjacent');
      btn.className = btnClasses.join(' ');

      const tagStr = person && person.tags && person.tags.length > 0 ? person.tags.join(', ') : '';
      btn.title = (seatIndex === 0 ? '0번(상석) ' : seatIndex + '번 자리 ') +
        (person ? person.name + (tagStr ? ' (' + tagStr + ')' : '') : '빈 자리');

      const num = document.createElement('span');
      num.className = 'rect-seat-num';
      num.textContent = seatIndex === 0 ? '★ 0번 상석' : seatIndex + '번';

      const name = document.createElement('span');
      name.className = 'rect-seat-name';
      name.textContent = person ? person.name : '빈 자리';

      btn.appendChild(num);
      btn.appendChild(name);

      if (tagStr) {
        const tagsEl = document.createElement('span');
        tagsEl.className = 'rect-seat-tags';
        tagsEl.textContent = tagStr;
        btn.appendChild(tagsEl);
      }

      btn.addEventListener('click', function () {
        onSelectSeat(seatIndex);
      });
      return btn;
    }

    const topRow = document.createElement('div');
    topRow.className = 'rect-row';
    topRow.style.setProperty('--cols', String(Math.max(1, topCount)));
    for (let i = 0; i < topCount; i++) {
      topRow.appendChild(createSeatButton(i));
    }

    const surface = document.createElement('div');
    surface.className = 'rect-surface';
    const sName = document.createElement('div');
    sName.className = 'rect-surface-name';
    sName.textContent = container.name;
    const sSub = document.createElement('div');
    sSub.className = 'rect-surface-sub';
    sSub.textContent = '앞줄 0~' + (topCount - 1) + '번' +
      (bottomCount > 0 ? ' · 맞은편 ' + topCount + '~' + (cap - 1) + '번' : '');
    surface.appendChild(sName);
    surface.appendChild(sSub);

    const bottomRow = document.createElement('div');
    bottomRow.className = 'rect-row';
    bottomRow.style.setProperty('--cols', String(Math.max(1, topCount)));
    for (let j = topCount; j < cap; j++) {
      bottomRow.appendChild(createSeatButton(j));
    }

    diagram.appendChild(topRow);
    diagram.appendChild(surface);
    if (bottomCount > 0) {
      diagram.appendChild(bottomRow);
    }

    return diagram;
  }

  function buildCopyText(run) {
    const peopleMap = new Map();
    run.input.people.forEach(function (p) { peopleMap.set(p.id, p); });
    const containerMap = new Map();
    run.input.containers.forEach(function (c) { containerMap.set(c.id, c); });

    const lines = [];
    lines.push('[' + MODE_META[run.mode].label + ' 결과] (총 ' + run.input.people.length + '명)');
    lines.push('');

    run.result.assignment.forEach(function (slot) {
      const container = containerMap.get(slot.containerId);
      if (!container) return;
      const filled = slot.seats.filter(Boolean).length;
      lines.push('■ ' + container.name + ' (' + filled + '/' + container.capacity + '명)');
      slot.seats.forEach(function (pid, idx) {
        const person = pid ? peopleMap.get(pid) : null;
        const prefix = container.layout === 'none'
          ? '- '
          : (idx === 0 ? '- [0번·상석] ' : '- [' + idx + '번] ');
        if (!person) {
          lines.push(prefix + '빈 자리');
        } else {
          const tags = person.tags && person.tags.length > 0 ? ' (' + person.tags.join(', ') + ')' : '';
          lines.push(prefix + person.name + tags);
        }
      });
      lines.push('');
    });

    if (run.result.violations && run.result.violations.length > 0) {
      lines.push('[미충족 조건]');
      run.result.violations.forEach(function (v) {
        lines.push('- ' + v.message);
      });
    }

    return lines.join('\n').trim();
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).catch(function () {
        return fallbackCopy(text);
      });
    }
    return fallbackCopy(text);
  }

  function fallbackCopy(text) {
    return new Promise(function (resolve, reject) {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        const ok = document.execCommand('copy');
        document.body.removeChild(area);
        if (ok) resolve();
        else reject(new Error('copy failed'));
      } catch (err) {
        document.body.removeChild(area);
        reject(err);
      }
    });
  }

  function refreshDependentUI() {
    const modeState = getActiveModeState();
    const people = parsePeople(modeState.peopleText);
    const containers = buildContainers(state.activeMode, modeState, people.length);
    const evalBundle = evaluateAllConstraints(modeState, people, containers);

    if (state.activeMode !== 'groups') {
      const totalCapacity = containers.reduce(function (sum, c) {
        return sum + (Number.isFinite(c.capacity) && c.capacity > 0 ? c.capacity : 0);
      }, 0);
      updateCapacitySummary(people.length, totalCapacity);
    }

    renderConstraintFields(people, containers, evalBundle.meta);
    renderNoticeBox(evalBundle.list);
    renderConstraintList(people, containers, evalBundle);
  }

  function refreshWorkbench(options) {
    const opts = options || {};
    const mode = state.activeMode;
    const modeState = getActiveModeState();
    const people = parsePeople(modeState.peopleText);
    const containers = buildContainers(mode, modeState, people.length);
    const evalBundle = evaluateAllConstraints(modeState, people, containers);

    renderPeopleSummary(people);
    if (!opts.keepContainerFocus) {
      renderContainerSettings(people, containers);
    } else if (mode === 'groups') {
      const preview = dom.containerSettings.querySelector('.group-preview');
      if (preview) {
        updateGroupPreviewEl(preview, people.length, containers);
      }
      dom.capacitySummary.textContent = containers.length + '개 조';
    }

    renderConstraintFields(people, containers, evalBundle.meta);
    renderNoticeBox(evalBundle.list);
    renderConstraintList(people, containers, evalBundle);
  }

  function switchMode(mode) {
    if (!MODE_META[mode]) return;
    state.activeMode = mode;
    togetherDraftRefs = [];
    invalidFields.clear();
    saveState();

    dom.tabs.forEach(function (tab) {
      const active = tab.dataset.mode === mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    dom.modeDesc.textContent = MODE_META[mode].desc;
    dom.peopleInput.value = getActiveModeState().peopleText;

    renderErrorBox(
      getEngine()
        ? []
        : ['배치 엔진(engine.js)이 아직 로드되지 않았습니다. engine.js 파일이 준비되면 바로 배치할 수 있습니다.']
    );

    refreshWorkbench();
    renderCurrentResult();
  }

  function bindEvents() {
    dom.tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        switchMode(tab.dataset.mode);
      });
    });

    dom.peopleInput.addEventListener('input', function () {
      getActiveModeState().peopleText = dom.peopleInput.value;
      saveState();
      invalidateModeResult(state.activeMode);
      refreshWorkbench();
    });

    dom.loadExampleBtn.addEventListener('click', handleLoadExample);

    dom.clearPeopleBtn.addEventListener('click', function () {
      const modeState = getActiveModeState();
      modeState.peopleText = '';
      dom.peopleInput.value = '';
      saveState();
      invalidateModeResult(state.activeMode);
      renderErrorBox([]);
      refreshWorkbench();
      showToast('명단을 비웠습니다');
    });

    dom.constraintType.addEventListener('change', function () {
      togetherDraftRefs = [];
      const modeState = getActiveModeState();
      const people = parsePeople(modeState.peopleText);
      const containers = buildContainers(state.activeMode, modeState, people.length);
      const meta = analyzePeople(people);
      renderConstraintFields(people, containers, meta);
    });

    dom.addConstraintBtn.addEventListener('click', handleAddConstraint);
    dom.arrangeBtn.addEventListener('click', runArrangement);
    dom.reshuffleBtn.addEventListener('click', runArrangement);

    dom.copyResultBtn.addEventListener('click', function () {
      const run = lastRunByMode[state.activeMode];
      if (!run) return;
      const text = buildCopyText(run);
      copyTextToClipboard(text).then(function () {
        showToast('배치 결과를 클립보드에 복사했습니다');
      }).catch(function () {
        showToast('복사에 실패했습니다. 브라우저 권한을 확인하세요.');
      });
    });

    dom.printResultBtn.addEventListener('click', function () {
      if (!lastRunByMode[state.activeMode]) return;
      window.print();
    });
  }

  function init() {
    bindEvents();
    switchMode(state.activeMode);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
