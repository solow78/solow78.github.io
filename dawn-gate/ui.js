(function () {
  'use strict';

  var SAVE_KEY = 'dawn-gate-save-v1';

  var ENEMY_NAME_FALLBACK = {
    imp: '잡귀',
    runner: '달걀귀신',
    brute: '그슨대',
    crow: '까마귀 사자',
    splitter: '두억시니',
    armored: '갑주귀',
    healer: '무녀귀',
    clone: '여우 분신',
    boss_fox: '구미호',
    boss_reaper: '저승사자',
    boss_plague: '역병귀',
    boss_dokkaebi: '대도깨비'
  };

  var REASON_TEXT = {
    bounds: '판 밖에는 지을 수 없습니다.',
    occupied: '이미 점유된 칸입니다.',
    enemy: '적이 있는 칸에는 지을 수 없습니다.',
    blocked: '길을 막을 수 없습니다.',
    terrain: '물길에는 지을 수 없습니다.',
    gold: '냥이 부족합니다.',
    locked: '아직 해금되지 않은 탑입니다.',
    phase: '지금은 지을 수 없습니다.',
    max: '이미 최고 단계입니다.',
    unknown: '탑을 찾을 수 없습니다.'
  };

  // 2막 코어·저장 호환 어댑터 (codex/grok 동시 작업 중 미구현 함수 대체 한 곳에 모음)
  var FALLBACK_DIFFS = [
    { id: 'normal', name: '보통', rewardMul: 1 },
    { id: 'hard', name: '험한 밤', rewardMul: 1.5 },
    { id: 'nightmare', name: '백귀야행', rewardMul: 2 }
  ];

  var V2 = {
    getMaps: function () {
      var data = window.DG && window.DG.DATA;
      if (data && Array.isArray(data.maps) && data.maps.length > 0) return data.maps;
      var grid = (data && data.grid) || {};
      return [{
        id: 'gate',
        name: '정문 앞 마당',
        tier: '초급',
        description: '성문 앞 너른 마당. 돌담과 탑으로 길을 비틀어 막는다.',
        spawns: [grid.spawn || { c: 0, r: 6 }],
        goal: grid.goal || { c: 12, r: 6 },
        rocks: [],
        randomRocks: { min: grid.minRocks || 4, max: grid.maxRocks || 6 },
        water: [],
        high: [],
        hpMul: 1,
        board: 'board'
      }];
    },
    getMapById: function (mapId) {
      var list = V2.getMaps();
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === mapId) return list[i];
      }
      return list[0];
    },
    getDifficulties: function () {
      var meta = window.DG && window.DG.Meta;
      if (meta && Array.isArray(meta.DIFFICULTIES) && meta.DIFFICULTIES.length > 0) {
        return meta.DIFFICULTIES;
      }
      return FALLBACK_DIFFS;
    },
    getDiffById: function (diffId) {
      var list = V2.getDifficulties();
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === diffId) return list[i];
      }
      return list[0];
    },
    getCoreDiff: function (diffId) {
      var data = window.DG && window.DG.DATA;
      var diffs = data && data.difficulties;
      if (Array.isArray(diffs)) {
        for (var i = 0; i < diffs.length; i++) {
          if (diffs[i] && diffs[i].id === diffId) return diffs[i];
        }
      } else if (diffs && typeof diffs === 'object' && diffs[diffId]) {
        return diffs[diffId];
      }
      if (diffId === 'normal') {
        var econ = (data && data.economy) || {};
        return { gateHp: econ.gateHp || 20, hpMul: 1, speedMul: 1, goldMul: 1, baseRerolls: econ.rerolls != null ? econ.rerolls : 1 };
      }
      return null;
    },
    getTerrain: function () {
      var t = window.DG && window.DG.DATA && window.DG.DATA.terrain;
      return {
        waterSpeedMul: (t && typeof t.waterSpeedMul === 'number') ? t.waterSpeedMul : 0.85,
        highRange: (t && typeof t.highRange === 'number') ? t.highRange : 1,
        highDamageMul: (t && typeof t.highDamageMul === 'number') ? t.highDamageMul : 1.15
      };
    },
    isUnlocked: function (sv, mapId, diffId) {
      if (window.DG && DG.Meta && typeof DG.Meta.isUnlocked === 'function') {
        return !!DG.Meta.isUnlocked(sv, mapId, diffId);
      }
      return mapId === 'gate' && diffId === 'normal';
    },
    lockReason: function (sv, mapId, diffId) {
      if (window.DG && DG.Meta && typeof DG.Meta.lockReason === 'function') {
        return DG.Meta.lockReason(sv, mapId, diffId);
      }
      return V2.isUnlocked(sv, mapId, diffId) ? null : '이전 단계를 먼저 깨야 열립니다.';
    },
    stars: function (result) {
      if (window.DG && DG.Meta && typeof DG.Meta.stars === 'function') {
        return DG.Meta.stars(result);
      }
      return result && result.won ? 1 : 0;
    },
    runReward: function (result, sv) {
      var r = (typeof sv !== 'undefined')
        ? DG.Meta.runReward(result, sv)
        : DG.Meta.runReward(result);
      if (typeof r === 'number') return { coins: r, firstClear: false };
      return {
        coins: (r && typeof r.coins === 'number') ? r.coins : 0,
        firstClear: !!(r && r.firstClear)
      };
    },
    setLast: function (sv, mapId, diffId) {
      if (window.DG && DG.Meta && typeof DG.Meta.setLast === 'function') {
        return DG.Meta.setLast(sv, mapId, diffId);
      }
      return sv;
    },
    getLast: function (sv) {
      if (sv && sv.last && sv.last.map && sv.last.difficulty) {
        return { map: sv.last.map, difficulty: sv.last.difficulty };
      }
      return { map: 'gate', difficulty: 'normal' };
    },
    getPaths: function (st) {
      if (!st) return [];
      if (Array.isArray(st.paths) && st.paths.length > 0) return st.paths;
      return Array.isArray(st.path) ? [st.path] : [];
    },
    previewPaths: function (st, c, r) {
      if (window.DG && typeof DG.previewPaths === 'function') {
        return DG.previewPaths(st, c, r);
      }
      var p = DG.previewPath(st, c, r);
      return p ? [p] : null;
    },
    sumPathsLen: function (paths) {
      if (!Array.isArray(paths)) return 0;
      var total = 0;
      for (var i = 0; i < paths.length; i++) {
        if (Array.isArray(paths[i])) total += paths[i].length;
      }
      return total;
    },
    getMapStars: function (sv, mapId, diffId) {
      var rec = sv && sv.maps && sv.maps[mapId] && sv.maps[mapId][diffId];
      var s = rec && typeof rec.stars === 'number' ? Math.floor(rec.stars) : 0;
      return s < 0 ? 0 : (s > 3 ? 3 : s);
    },
    getTotalStars: function (sv) {
      var meta = window.DG && window.DG.Meta;
      var mapIds = (meta && Array.isArray(meta.MAP_IDS) && meta.MAP_IDS.length > 0)
        ? meta.MAP_IDS
        : V2.getMaps().map(function (m) { return m.id; });
      var diffs = V2.getDifficulties();
      var earned = 0;
      for (var i = 0; i < mapIds.length; i++) {
        for (var j = 0; j < diffs.length; j++) {
          earned += V2.getMapStars(sv, mapIds[i], diffs[j].id);
        }
      }
      var maxStars = Math.max(36, mapIds.length * diffs.length * 3);
      return { earned: earned, max: maxStars };
    }
  };

  function hasBatchim(str) {
    if (!str || typeof str !== 'string') return false;
    var code = str.charCodeAt(str.length - 1);
    if (code < 0xAC00 || code > 0xD7A3) return false;
    return ((code - 0xAC00) % 28) !== 0;
  }

  function formatStarsGlyph(count) {
    var n = Math.max(0, Math.min(3, count || 0));
    var out = '';
    for (var i = 0; i < 3; i++) out += i < n ? '★' : '☆';
    return out;
  }

  function formatMul(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '1';
    return String(Math.round(v * 100) / 100);
  }

  function createLockSvg() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.verticalAlign = '-2px';
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('d', 'M5 7V5a3 3 0 0 1 6 0v2h1a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h1zm2 0h2V5a1 1 0 0 0-2 0v2z');
    svg.appendChild(path);
    return svg;
  }

  var CARD_KIND_LABEL = {
    unlock: '해금',
    boost: '강화',
    relic: '유물',
    gold: '군량'
  };

  var SYNERGY_BANNER = {
    inferno: { tag: '시너지 · 화공', text: '불바다!' },
    snipe: { tag: '시너지 · 저격', text: '결계 저격!' },
    toll: { tag: '시너지 · 파마', text: '젖은 종소리!' }
  };

  var ELEMENT_LABEL = {
    none: '방벽',
    metal: '쇠',
    fire: '불',
    charm: '부적',
    water: '물'
  };

  // DOM 참조
  var dom = {};
  function bindDom() {
    var ids = [
      'app', 'game-canvas',
      'screen-missing', 'missing-message', 'missing-list',
      'screen-title', 'title-best', 'title-stars', 'title-coins', 'title-runs',
      'btn-start', 'btn-shop', 'btn-title-mute',
      'screen-stage', 'stage-total-stars', 'btn-stage-shop', 'btn-stage-back',
      'stage-map-grid', 'stage-selected-name', 'stage-selected-tier',
      'stage-diff-list', 'stage-diff-summary', 'stage-lock-note', 'stage-footer-hint',
      'btn-stage-deploy',
      'screen-shop', 'shop-coins', 'shop-grid', 'shop-feedback',
      'btn-shop-close', 'btn-shop-start',
      'hud-layer', 'hud-top', 'hud-clock', 'hud-wave', 'hud-stage-badge', 'hud-gold',
      'hud-gate-text', 'hud-gate-fill', 'btn-speed', 'btn-mute', 'btn-pause',
      'play-overlays', 'boss-bar', 'boss-name', 'boss-hp-text', 'boss-hp-fill',
      'banner-box', 'banner-tag', 'banner-text', 'toast-box',
      'control-dock', 'confirm-bar', 'confirm-title', 'confirm-detail',
      'btn-confirm-place', 'btn-confirm-cancel',
      'tower-inspector', 'insp-icon', 'insp-name', 'insp-level', 'insp-meta',
      'insp-high-bonus', 'insp-stats', 'insp-reason', 'btn-insp-close', 'btn-upgrade', 'btn-sell',
      'tower-bar-wrap', 'tower-bar', 'path-len-label', 'relic-strip',
      'wave-box', 'wave-preview', 'btn-next-wave', 'btn-next-wave-label',
      'screen-cards', 'cards-list', 'btn-reroll', 'reroll-count',
      'screen-pause', 'btn-resume', 'btn-pause-restart', 'btn-pause-title',
      'screen-result', 'result-seal', 'result-stage-info', 'result-title', 'result-stars', 'result-quote',
      'res-waves', 'res-kills', 'res-synergy', 'res-bosses',
      'res-reward', 'res-first-clear', 'res-total-coins', 'res-unlocks',
      'btn-retry', 'btn-result-stage', 'btn-result-shop', 'btn-result-title'
    ];
    for (var i = 0; i < ids.length; i++) {
      dom[ids[i]] = document.getElementById(ids[i]);
    }
  }

  // 상태
  var renderer = null;
  var audio = null;
  var save = null;
  var state = null;
  var currentBonuses = null;
  var cachedMods = null;
  var cachedDeckSig = '';

  var screen = 'title'; // 'title' | 'stage' | 'shop' | 'game'
  var shopReturnTo = 'title';
  var currentMapId = 'gate';
  var currentDiffId = 'normal';
  var stageSelectedMap = 'gate';
  var stageSelectedDiff = 'normal';
  var paused = false;
  var speed = 1;
  var lastBgmMode = 'normal';
  var runRecorded = false;
  var lastRunReward = 0;
  var lastRunFirstClear = false;
  var lastRunFirstBonus = 0;
  var lastRunStars = 0;
  var lastRunUnlocks = [];

  // 짓기·선택 UI 상태
  var selectedTowerId = null;     // 탑 막대에서 고른 탑 id
  var selectedTowerUid = null;    // 판 위에 이미 지은 탑 uid
  var hoverCell = null;           // PC 마우스 호버 칸 { c, r }
  var pendingCell = null;         // 모바일 첫 탭 확정 대기 칸 { c, r }
  var isDraggingPlace = false;
  var lastDraggedKey = '';

  // 미리보기 캐시 (가리킨 칸·지형·적 유효성 변경 시에만 previewPath 호출)
  var previewCache = null;
  var previewDirty = true;

  // 배너/토스트 타이머
  var bannerTimer = null;
  var toastTimer = null;
  var lastSynergyBannerAt = Object.create(null);
  var lastWaveBannerNum = -1;
  var lastWaveCanPlaceCheckMs = 0;

  // 정보 창 DOM 재생성 방지 캐시
  var inspectorBodySig = '';
  var inspectorDisabledCache = false;
  var inspectorReasonShown = false;

  // DOM 업데이트 최소화용 캐시
  var hudCache = {
    clock: '',
    wave: '',
    stageBadge: '',
    gold: -1,
    gateText: '',
    gatePct: -1,
    pathSig: '',
    phase: '',
    unlockedSig: '',
    relicsSig: '',
    bossSig: '',
    wavePreviewWave: -1,
    cardSig: '',
    rerolls: -1
  };

  function getMissingFiles() {
    var missing = [];
    var dg = window.DG;
    var hasData = !!(dg && dg.DATA && typeof dg.DATA === 'object');
    if (!hasData) {
      missing.push('game-data.js (DG.DATA)');
    }
    if (!dg || !dg.Cards || !Array.isArray(dg.Cards.TOWERS) || typeof dg.Cards.derive !== 'function') {
      missing.push('cards.js (DG.Cards)');
    }
    if (!dg || !dg.Meta || typeof dg.Meta.decode !== 'function' || typeof dg.Meta.bonuses !== 'function') {
      missing.push('meta.js (DG.Meta)');
    }
    // game-data.js가 정상 로드되었는데도 코어 함수가 없을 때만 game-core.js 누락으로 안내
    if (
      hasData &&
      (
        typeof dg.createGame !== 'function' ||
        typeof dg.step !== 'function' ||
        typeof dg.canPlace !== 'function' ||
        typeof dg.previewPath !== 'function' ||
        typeof dg.place !== 'function' ||
        typeof dg.upgrade !== 'function' ||
        typeof dg.sell !== 'function' ||
        typeof dg.startWave !== 'function' ||
        typeof dg.pickCard !== 'function' ||
        typeof dg.rerollCards !== 'function' ||
        typeof dg.wavePreview !== 'function'
      )
    ) {
      missing.push('game-core.js (DG 게임 코어 함수)');
    }
    return missing;
  }

  function setBackgroundInert(isInert) {
    var targets = [dom['hud-layer'], dom['game-canvas']];
    for (var i = 0; i < targets.length; i++) {
      var el = targets[i];
      if (!el) continue;
      el.inert = !!isInert;
      if (isInert) {
        el.setAttribute('inert', '');
        el.setAttribute('aria-hidden', 'true');
      } else {
        el.removeAttribute('inert');
        el.removeAttribute('aria-hidden');
      }
    }
    if (isInert && document.activeElement && dom['hud-layer'] && dom['hud-layer'].contains(document.activeElement)) {
      try { document.activeElement.blur(); } catch (e) {}
    }
  }

  function syncOverlayInert(focusTarget) {
    var overlays = [
      dom['screen-missing'],
      dom['screen-title'],
      dom['screen-stage'],
      dom['screen-shop'],
      dom['screen-cards'],
      dom['screen-pause'],
      dom['screen-result']
    ];
    var anyOpen = false;
    for (var i = 0; i < overlays.length; i++) {
      if (overlays[i] && !overlays[i].classList.contains('hidden')) {
        anyOpen = true;
        break;
      }
    }
    setBackgroundInert(anyOpen);
    if (focusTarget && typeof focusTarget.focus === 'function') {
      try {
        focusTarget.focus({ preventScroll: true });
      } catch (e) {
        try { focusTarget.focus(); } catch (e2) {}
      }
    }
  }

  function showMissingScreen(missing) {
    dom['screen-title'].classList.add('hidden');
    dom['hud-layer'].classList.add('hidden');
    dom['screen-missing'].classList.remove('hidden');
    dom['missing-message'].textContent =
      missing.map(function (m) { return m.split(' ')[0]; }).join(', ') + ' 파일을 찾을 수 없습니다.';
    dom['missing-list'].innerHTML = '';
    for (var i = 0; i < missing.length; i++) {
      var li = document.createElement('li');
      li.textContent = '• ' + missing[i];
      dom['missing-list'].appendChild(li);
    }
    syncOverlayInert(null);
  }

  // 저장 읽기/쓰기 (localStorage try/catch)
  function loadSave() {
    var raw = null;
    try {
      raw = localStorage.getItem(SAVE_KEY);
    } catch (e) {
      raw = null;
    }
    save = DG.Meta.decode(raw);
  }

  function persistSave() {
    try {
      localStorage.setItem(SAVE_KEY, DG.Meta.encode(save));
    } catch (e) {
      // 저장 불가 환경에서도 진행 유지
    }
  }

  function getTowerSpec(id) {
    var list = DG.Cards.TOWERS;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function getRelicSpec(id) {
    var list = DG.Cards.RELICS;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function getEnemyName(kind) {
    if (window.DG && DG.DATA) {
      if (DG.DATA.enemies && DG.DATA.enemies[kind] && DG.DATA.enemies[kind].name) {
        return DG.DATA.enemies[kind].name;
      }
      if (DG.DATA.bosses && DG.DATA.bosses[kind] && DG.DATA.bosses[kind].name) {
        return DG.DATA.bosses[kind].name;
      }
    }
    return ENEMY_NAME_FALLBACK[kind] || kind;
  }

  function getMods() {
    if (!state || !state.deck) return null;
    var sig = JSON.stringify(state.deck);
    if (sig !== cachedDeckSig || !cachedMods) {
      cachedMods = DG.Cards.derive(state.deck, currentBonuses);
      cachedDeckSig = sig;
    }
    return cachedMods;
  }

  function isCellHigh(st, c, r) {
    var high = st && st.grid && st.grid.high;
    if (!Array.isArray(high)) return false;
    for (var i = 0; i < high.length; i++) {
      if (high[i].c === c && high[i].r === r) return true;
    }
    return false;
  }

  function getTowerRange(kind, level, isHigh) {
    var base = 0;
    var mods = getMods();
    if (mods && mods.towers && mods.towers[kind]) {
      var lv = mods.towers[kind][(level || 1) - 1];
      if (lv && typeof lv.range === 'number') base = lv.range;
    } else {
      var spec = getTowerSpec(kind);
      if (spec && spec.levels && spec.levels[(level || 1) - 1]) {
        base = spec.levels[(level || 1) - 1].range || 0;
      }
    }
    if (base > 0 && isHigh && kind !== 'wall') {
      base += V2.getTerrain().highRange;
    }
    return base;
  }

  function findTowerByCell(c, r) {
    if (!state || !Array.isArray(state.towers)) return null;
    for (var i = 0; i < state.towers.length; i++) {
      if (state.towers[i].c === c && state.towers[i].r === r) return state.towers[i];
    }
    return null;
  }

  function findTowerByUid(uid) {
    if (!state || !Array.isArray(state.towers) || uid == null) return null;
    for (var i = 0; i < state.towers.length; i++) {
      if (state.towers[i].uid === uid) return state.towers[i];
    }
    return null;
  }

  function isInteractivePlay() {
    return (
      screen === 'game' &&
      !!state &&
      !paused &&
      (state.phase === 'build' || state.phase === 'wave')
    );
  }

  function formatClock(clock) {
    if (!clock) return '19:00';
    var hh = String(clock.hh != null ? clock.hh : 19);
    var mm = String(clock.mm != null ? clock.mm : 0);
    if (hh.length < 2) hh = '0' + hh;
    if (mm.length < 2) mm = '0' + mm;
    return hh + ':' + mm;
  }

  function showToast(msg) {
    if (!msg) return;
    dom['toast-box'].textContent = msg;
    dom['toast-box'].classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      dom['toast-box'].classList.add('hidden');
    }, 1800);
  }

  function showBanner(tag, text, isSynergy, durationMs) {
    dom['banner-tag'].textContent = tag || '';
    dom['banner-text'].textContent = text || '';
    dom['banner-box'].classList.toggle('synergy', !!isSynergy);
    dom['banner-box'].classList.remove('hidden');
    dom['banner-box'].style.animation = 'none';
    void dom['banner-box'].offsetWidth;
    dom['banner-box'].style.animation = '';
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () {
      dom['banner-box'].classList.add('hidden');
    }, durationMs || 1900);
  }

  // 레이아웃 측정 및 캔버스 리사이즈
  function syncLayout() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    var isPortrait = h > w;
    var isNarrowLandscape = !isPortrait && h <= 460;

    dom['app'].classList.toggle('layout-portrait', isPortrait);
    dom['app'].classList.toggle('layout-landscape', !isPortrait);

    var playRect = { x: 0, y: 0, w: w, h: h, narrowLandscape: isNarrowLandscape };
    if (screen === 'game' && !dom['hud-layer'].classList.contains('hidden')) {
      var hudRect = dom['hud-top'].getBoundingClientRect();
      var dockRect = dom['control-dock'].getBoundingClientRect();
      var topY = hudRect.height || 0;
      if (isPortrait) {
        var availH = Math.max(80, h - topY - (dockRect.height || 0));
        playRect = { x: 0, y: topY, w: w, h: availH, narrowLandscape: false };
        dom['play-overlays'].style.top = topY + 'px';
        dom['play-overlays'].style.right = '0px';
        dom['play-overlays'].style.bottom = (dockRect.height || 0) + 'px';
      } else {
        var availW = Math.max(80, w - (dockRect.width || 0));
        playRect = { x: 0, y: topY, w: availW, h: Math.max(80, h - topY), narrowLandscape: isNarrowLandscape };
        dom['play-overlays'].style.top = topY + 'px';
        dom['play-overlays'].style.right = (dockRect.width || 0) + 'px';
        dom['play-overlays'].style.bottom = '0px';
      }
    }

    if (renderer) renderer.resize(playRect);
  }

  function updateMuteButtons() {
    var m = audio ? audio.isMuted() : false;
    dom['btn-mute'].textContent = m ? '무음' : '음';
    dom['btn-mute'].classList.toggle('active', m);
    dom['btn-mute'].setAttribute('aria-pressed', m ? 'true' : 'false');

    dom['btn-title-mute'].textContent = m ? '소리 꺼짐' : '소리 켜짐';
    dom['btn-title-mute'].setAttribute('aria-pressed', m ? 'true' : 'false');
  }

  function hideBossBar() {
    hudCache.bossSig = '';
    dom['boss-bar'].classList.add('hidden');
    dom['boss-name'].textContent = '';
    dom['boss-name'].classList.remove('enraged');
    dom['boss-hp-text'].textContent = '';
    dom['boss-hp-fill'].style.width = '0%';
  }

  function syncBgmMode() {
    var want = (
      screen === 'game' &&
      state &&
      state.phase !== 'won' &&
      state.phase !== 'lost' &&
      !!state.boss
    ) ? 'boss' : 'normal';
    if (want !== lastBgmMode) {
      lastBgmMode = want;
      if (audio && typeof audio.setBgmMode === 'function') {
        audio.setBgmMode(want);
      }
    }
  }

  // 화면 전환
  function showTitleScreen() {
    screen = 'title';
    paused = false;
    state = null;
    selectedTowerId = null;
    selectedTowerUid = null;
    hoverCell = null;
    pendingCell = null;
    inspectorBodySig = '';
    syncBgmMode();
    if (audio) {
      audio.setPaused(false);
      audio.stopBgm();
    }
    if (renderer) renderer.resetEffects();

    dom['app'].setAttribute('data-screen', 'title');
    dom['screen-title'].classList.remove('hidden');
    dom['screen-stage'].classList.add('hidden');
    dom['screen-shop'].classList.add('hidden');
    dom['hud-layer'].classList.add('hidden');
    dom['screen-cards'].classList.add('hidden');
    dom['screen-pause'].classList.add('hidden');
    dom['screen-result'].classList.add('hidden');
    hideBossBar();

    renderTitleStats();
    syncOverlayInert(dom['btn-start']);
    syncLayout();
  }

  function renderTitleStats() {
    if (!save) return;
    var starInfo = V2.getTotalStars(save);
    dom['title-best'].textContent = (save.best ? save.best.waves : 0) + '웨이브';
    dom['title-stars'].textContent = '★ ' + starInfo.earned + '/' + starInfo.max;
    dom['title-coins'].textContent = String(save.coins || 0);
    dom['title-runs'].textContent = (save.runs || 0) + '회';
  }

  // 전장 고르기: 작은 판 미리보기(13x13) 그리기
  function drawStageMinimap(cv, mapDef) {
    var size = 130;
    var cell = 10;
    cv.width = size;
    cv.height = size;
    var mctx = cv.getContext('2d');

    mctx.fillStyle = '#161b26';
    mctx.fillRect(0, 0, size, size);

    // 옅은 격자
    mctx.strokeStyle = 'rgba(232, 224, 207, 0.08)';
    mctx.lineWidth = 1;
    mctx.beginPath();
    for (var i = 1; i < 13; i++) {
      var p = i * cell + 0.5;
      mctx.moveTo(p, 0);
      mctx.lineTo(p, size);
      mctx.moveTo(0, p);
      mctx.lineTo(size, p);
    }
    mctx.stroke();

    // 물길
    var water = Array.isArray(mapDef.water) ? mapDef.water : [];
    for (var wi = 0; wi < water.length; wi++) {
      var wx = water[wi].c * cell;
      var wy = water[wi].r * cell;
      mctx.fillStyle = '#25889e';
      mctx.fillRect(wx + 0.5, wy + 0.5, cell - 1, cell - 1);
      mctx.fillStyle = 'rgba(154, 232, 246, 0.5)';
      mctx.fillRect(wx + 2, wy + 4, cell - 4, 1.5);
    }

    // 고지대
    var high = Array.isArray(mapDef.high) ? mapDef.high : [];
    for (var hi = 0; hi < high.length; hi++) {
      var hx = high[hi].c * cell;
      var hy = high[hi].r * cell;
      mctx.fillStyle = '#4e4736';
      mctx.fillRect(hx + 1, hy + 1, cell - 2, cell - 2);
      mctx.strokeStyle = '#e2cb8c';
      mctx.lineWidth = 1.5;
      mctx.strokeRect(hx + 1.5, hy + 1.5, cell - 3, cell - 3);
    }

    // 고정 바위
    var rocks = Array.isArray(mapDef.rocks) ? mapDef.rocks : [];
    for (var ri = 0; ri < rocks.length; ri++) {
      var rx = rocks[ri].c * cell;
      var ry = rocks[ri].r * cell;
      mctx.fillStyle = '#5c6472';
      mctx.fillRect(rx + 1.5, ry + 1.5, cell - 3, cell - 3);
      mctx.strokeStyle = '#9aa3b2';
      mctx.lineWidth = 1;
      mctx.strokeRect(rx + 1.5, ry + 1.5, cell - 3, cell - 3);
    }

    // 임의 바위(gate 등 고정 바위 없이 randomRocks만 있을 때 힌트 표시)
    if (rocks.length === 0 && mapDef.randomRocks) {
      var hints = [{ c: 4, r: 4 }, { c: 5, r: 8 }, { c: 7, r: 5 }, { c: 8, r: 8 }];
      mctx.fillStyle = 'rgba(120, 128, 144, 0.42)';
      for (var rh = 0; rh < hints.length; rh++) {
        mctx.fillRect(hints[rh].c * cell + 2, hints[rh].r * cell + 2, cell - 4, cell - 4);
      }
    }

    // 귀문(들)
    var spawns = Array.isArray(mapDef.spawns) && mapDef.spawns.length > 0
      ? mapDef.spawns
      : [{ c: 0, r: 6 }];
    for (var si = 0; si < spawns.length; si++) {
      var sx = (spawns[si].c + 0.5) * cell;
      var sy = (spawns[si].r + 0.5) * cell;
      mctx.fillStyle = '#e04838';
      mctx.beginPath();
      mctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
      mctx.fill();
      mctx.fillStyle = '#ffd9d2';
      mctx.beginPath();
      mctx.arc(sx, sy, 1.6, 0, Math.PI * 2);
      mctx.fill();
    }

    // 성문
    if (mapDef.goal) {
      var gx = mapDef.goal.c * cell;
      var gy = mapDef.goal.r * cell;
      mctx.fillStyle = '#e4b854';
      mctx.fillRect(gx + 1, gy + 1, cell - 2, cell - 2);
      mctx.strokeStyle = '#fff3cf';
      mctx.lineWidth = 1.2;
      mctx.strokeRect(gx + 1.5, gy + 1.5, cell - 3, cell - 3);
    }
  }

  function tierClassName(tier) {
    if (tier === '고급') return 'tier-high';
    if (tier === '중급') return 'tier-mid';
    return 'tier-easy';
  }

  function ensureValidStageSelection() {
    var maps = V2.getMaps();
    var diffs = V2.getDifficulties();
    var mapValid = false;
    for (var i = 0; i < maps.length; i++) {
      if (maps[i].id === stageSelectedMap && V2.isUnlocked(save, maps[i].id, 'normal')) {
        mapValid = true;
        break;
      }
    }
    if (!mapValid) {
      stageSelectedMap = maps[0].id;
      for (var k = 0; k < maps.length; k++) {
        if (V2.isUnlocked(save, maps[k].id, 'normal')) {
          stageSelectedMap = maps[k].id;
          break;
        }
      }
    }
    if (!V2.isUnlocked(save, stageSelectedMap, stageSelectedDiff)) {
      stageSelectedDiff = diffs[0].id;
      for (var d = 0; d < diffs.length; d++) {
        if (V2.isUnlocked(save, stageSelectedMap, diffs[d].id)) {
          stageSelectedDiff = diffs[d].id;
          break;
        }
      }
    }
  }

  function showStageScreen(useLast) {
    screen = 'stage';
    syncBgmMode();
    if (useLast !== false) {
      var last = V2.getLast(save);
      stageSelectedMap = last.map;
      stageSelectedDiff = last.difficulty;
    }
    ensureValidStageSelection();

    dom['app'].setAttribute('data-screen', 'stage');
    dom['screen-title'].classList.add('hidden');
    dom['screen-shop'].classList.add('hidden');
    dom['screen-result'].classList.add('hidden');
    dom['screen-pause'].classList.add('hidden');
    dom['screen-cards'].classList.add('hidden');
    dom['hud-layer'].classList.add('hidden');
    dom['screen-stage'].classList.remove('hidden');

    renderStageScreen();
    syncOverlayInert(dom['btn-stage-deploy']);
    syncLayout();
  }

  function renderStageScreen(restoreFocus) {
    var starInfo = V2.getTotalStars(save);
    dom['stage-total-stars'].textContent = '★ ' + starInfo.earned + '/' + starInfo.max;

    var maps = V2.getMaps();
    var diffs = V2.getDifficulties();
    var grid = dom['stage-map-grid'];
    grid.innerHTML = '';

    for (var i = 0; i < maps.length; i++) {
      (function (m) {
        var unlocked = V2.isUnlocked(save, m.id, 'normal');
        var isSelected = unlocked && stageSelectedMap === m.id;

        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'stage-map-card' + (isSelected ? ' selected' : '') + (unlocked ? '' : ' is-locked');
        card.setAttribute('role', 'option');
        card.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        card.setAttribute('data-map-id', m.id);
        card.disabled = !unlocked;

        var miniWrap = document.createElement('div');
        miniWrap.className = 'stage-minimap-wrap';
        var cv = document.createElement('canvas');
        cv.className = 'stage-minimap';
        drawStageMinimap(cv, m);
        miniWrap.appendChild(cv);

        if (!unlocked) {
          var lockOv = document.createElement('div');
          lockOv.className = 'stage-lock-overlay';
          lockOv.appendChild(createLockSvg());
          miniWrap.appendChild(lockOv);
        }

        var info = document.createElement('div');
        info.className = 'stage-map-info';

        var top = document.createElement('div');
        top.className = 'stage-map-top';
        var nameEl = document.createElement('strong');
        nameEl.className = 'stage-map-name';
        nameEl.textContent = m.name;
        var tierEl = document.createElement('span');
        tierEl.className = 'stage-tier-badge ' + tierClassName(m.tier);
        tierEl.textContent = m.tier || '초급';
        top.appendChild(nameEl);
        top.appendChild(tierEl);

        var descEl = document.createElement('p');
        descEl.className = 'stage-map-desc';
        descEl.textContent = m.description || '';

        info.appendChild(top);
        info.appendChild(descEl);

        // 모든 맵 카드에 난이도별 별 줄 표시 (잠긴 맵은 흐리게 ☆☆☆ + 잠김 이유)
        var starsRow = document.createElement('div');
        starsRow.className = 'stage-map-stars';
        for (var d = 0; d < diffs.length; d++) {
          var df = diffs[d];
          var diffOpen = unlocked && V2.isUnlocked(save, m.id, df.id);
          var stCount = V2.getMapStars(save, m.id, df.id);
          var grp = document.createElement('span');
          grp.className = 'stage-star-group' + (diffOpen ? '' : ' is-locked-diff');
          var lbl = document.createElement('span');
          lbl.textContent = df.name;
          var gl = document.createElement('span');
          gl.className = 'stars-glyph';
          gl.textContent = formatStarsGlyph(stCount);
          grp.appendChild(lbl);
          grp.appendChild(gl);
          starsRow.appendChild(grp);
        }
        info.appendChild(starsRow);

        if (!unlocked) {
          var lockTxt = document.createElement('div');
          lockTxt.className = 'stage-map-lock-reason';
          lockTxt.appendChild(createLockSvg());
          lockTxt.appendChild(document.createTextNode(' ' + (V2.lockReason(save, m.id, 'normal') || '잠김')));
          info.appendChild(lockTxt);
        }

        card.appendChild(miniWrap);
        card.appendChild(info);

        if (unlocked) {
          card.addEventListener('click', function () {
            if (audio) audio.unlock();
            stageSelectedMap = m.id;
            ensureValidStageSelection();
            renderStageScreen({ type: 'map', id: m.id });
          });
        }

        grid.appendChild(card);
      })(maps[i]);
    }

    // 선택된 맵 헤더 & 난이도 3개
    var curMap = V2.getMapById(stageSelectedMap);
    dom['stage-selected-name'].textContent = curMap.name;
    dom['stage-selected-tier'].textContent = curMap.tier || '초급';
    dom['stage-selected-tier'].className = 'stage-tier-badge ' + tierClassName(curMap.tier);

    var diffList = dom['stage-diff-list'];
    diffList.innerHTML = '';
    var lockedNotes = [];

    for (var di = 0; di < diffs.length; di++) {
      (function (df) {
        var open = V2.isUnlocked(save, stageSelectedMap, df.id);
        var isSel = open && stageSelectedDiff === df.id;
        var stCount = V2.getMapStars(save, stageSelectedMap, df.id);
        var reason = open ? null : V2.lockReason(save, stageSelectedMap, df.id);
        if (!open && reason) {
          lockedNotes.push(df.name + ': ' + reason);
        }

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'stage-diff-btn' + (isSel ? ' selected' : '') + (open ? '' : ' is-locked');
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', isSel ? 'true' : 'false');
        btn.setAttribute('data-diff-id', df.id);
        btn.disabled = !open;
        if (reason) btn.title = reason;

        var nm = document.createElement('span');
        nm.className = 'stage-diff-name';
        if (!open) {
          nm.appendChild(createLockSvg());
          nm.appendChild(document.createTextNode(' '));
        }
        nm.appendChild(document.createTextNode(df.name));

        var sub = document.createElement('span');
        sub.className = 'stage-diff-sub';
        sub.textContent = open ? formatStarsGlyph(stCount) : '잠김';

        btn.appendChild(nm);
        btn.appendChild(sub);

        if (open) {
          btn.addEventListener('click', function () {
            if (audio) audio.unlock();
            stageSelectedDiff = df.id;
            renderStageScreen({ type: 'diff', id: df.id });
          });
        }

        diffList.appendChild(btn);
      })(diffs[di]);
    }

    // 고른 난이도 요약 한 줄 (DG.DATA.difficulties + DG.Meta.DIFFICULTIES에서 읽기)
    var metaDiff = V2.getDiffById(stageSelectedDiff);
    var coreDiff = V2.getCoreDiff(stageSelectedDiff);
    var summaryParts = [];
    if (coreDiff && typeof coreDiff.gateHp === 'number') {
      summaryParts.push('성문 ' + coreDiff.gateHp);
    }
    if (coreDiff && typeof coreDiff.hpMul === 'number') {
      summaryParts.push('적 체력 ×' + formatMul(coreDiff.hpMul));
    }
    var rewardMul = (metaDiff && typeof metaDiff.rewardMul === 'number') ? metaDiff.rewardMul : 1;
    summaryParts.push('엽전 ×' + formatMul(rewardMul));
    if (coreDiff && typeof coreDiff.baseRerolls === 'number' && coreDiff.baseRerolls === 0) {
      summaryParts.push('기본 다시 뽑기 0');
    }
    dom['stage-diff-summary'].textContent = summaryParts.join(' · ');

    var lockNoteEl = dom['stage-lock-note'];
    lockNoteEl.innerHTML = '';
    if (lockedNotes.length > 0) {
      for (var ln = 0; ln < lockedNotes.length; ln++) {
        var noteLine = document.createElement('div');
        noteLine.textContent = lockedNotes[ln];
        lockNoteEl.appendChild(noteLine);
      }
      lockNoteEl.classList.remove('hidden');
    } else {
      lockNoteEl.classList.add('hidden');
    }

    dom['btn-stage-deploy'].disabled = !V2.isUnlocked(save, stageSelectedMap, stageSelectedDiff);

    if (restoreFocus && restoreFocus.id) {
      var targetEl = restoreFocus.type === 'map'
        ? grid.querySelector('[data-map-id="' + restoreFocus.id + '"]')
        : diffList.querySelector('[data-diff-id="' + restoreFocus.id + '"]');
      if (targetEl && !targetEl.disabled && typeof targetEl.focus === 'function') {
        try {
          targetEl.focus({ preventScroll: true });
        } catch (e) {
          try { targetEl.focus(); } catch (e2) {}
        }
      }
    }
  }

  function showShopScreen(returnTo) {
    shopReturnTo = returnTo || 'title';
    screen = 'shop';
    dom['app'].setAttribute('data-screen', 'shop');
    dom['screen-title'].classList.add('hidden');
    dom['screen-stage'].classList.add('hidden');
    dom['screen-result'].classList.add('hidden');
    dom['hud-layer'].classList.add('hidden');
    dom['screen-shop'].classList.remove('hidden');
    dom['shop-feedback'].textContent = '강화는 즉시 저장되며 다음 출정부터 적용됩니다.';
    renderShop();
    syncOverlayInert(dom['btn-shop-close']);
    syncLayout();
  }

  function renderShop() {
    dom['shop-coins'].textContent = String(save.coins || 0);
    var grid = dom['shop-grid'];
    grid.innerHTML = '';

    var upgrades = DG.Meta.UPGRADES;
    for (var i = 0; i < upgrades.length; i++) {
      (function (u) {
        var curLv = (save.upgrades && save.upgrades[u.id]) || 0;
        var cost = DG.Meta.cost(save, u.id);
        var isMax = cost === null || curLv >= u.maxLevel;
        var canAfford = !isMax && save.coins >= cost;

        var card = document.createElement('div');
        card.className = 'shop-card' + (isMax ? ' is-max' : '');

        var top = document.createElement('div');
        top.className = 'shop-card-top';
        var nameEl = document.createElement('strong');
        nameEl.className = 'shop-name';
        nameEl.textContent = u.name;
        var lvEl = document.createElement('span');
        lvEl.className = 'shop-level';
        lvEl.textContent = curLv + ' / ' + u.maxLevel;
        top.appendChild(nameEl);
        top.appendChild(lvEl);

        var descEl = document.createElement('p');
        descEl.className = 'shop-desc';
        descEl.textContent = u.description;

        var pips = document.createElement('div');
        pips.className = 'shop-pips';
        for (var p = 0; p < u.maxLevel; p++) {
          var pip = document.createElement('span');
          pip.className = 'shop-pip' + (p < curLv ? ' filled' : '');
          pips.appendChild(pip);
        }

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn ' + (canAfford ? 'btn-primary' : 'btn-secondary') + ' shop-buy-btn';
        btn.disabled = !canAfford;

        var leftLbl = document.createElement('span');
        leftLbl.textContent = isMax ? '최고 단계' : '강화';
        var rightLbl = document.createElement('span');
        rightLbl.className = isMax ? '' : 'gold-text';
        rightLbl.textContent = isMax ? '완료' : (cost + ' 엽전');
        btn.appendChild(leftLbl);
        btn.appendChild(rightLbl);

        btn.addEventListener('click', function () {
          if (audio) audio.unlock();
          var res = DG.Meta.buy(save, u.id);
          if (res && res.ok) {
            save = res.save;
            persistSave();
            if (audio) audio.play('sell');
            dom['shop-feedback'].textContent = u.name + ' 강화 완료 (현재 ' + save.upgrades[u.id] + '/' + u.maxLevel + ')';
            renderShop();
            renderTitleStats();
          } else {
            dom['shop-feedback'].textContent = res && res.reason === 'coins' ? '엽전이 부족합니다.' : '강화할 수 없습니다.';
          }
        });

        card.appendChild(top);
        card.appendChild(descEl);
        card.appendChild(pips);
        card.appendChild(btn);
        grid.appendChild(card);
      })(upgrades[i]);
    }
  }

  function startNewGame(mapId, diffId) {
    if (audio) {
      audio.unlock();
      audio.setPaused(false);
      if (lastBgmMode !== 'normal') {
        lastBgmMode = 'normal';
        if (typeof audio.setBgmMode === 'function') audio.setBgmMode('normal');
      }
      audio.startBgm();
    }
    if (typeof mapId === 'string' && mapId) currentMapId = mapId;
    if (typeof diffId === 'string' && diffId) currentDiffId = diffId;

    currentBonuses = DG.Meta.bonuses(save);
    state = DG.createGame({ map: currentMapId, difficulty: currentDiffId, bonuses: currentBonuses });
    if (state && state.map) currentMapId = state.map;
    if (state && state.difficulty) currentDiffId = state.difficulty;

    cachedMods = null;
    cachedDeckSig = '';
    runRecorded = false;
    lastRunReward = 0;
    lastRunFirstClear = false;
    lastRunFirstBonus = 0;
    lastRunStars = 0;
    lastRunUnlocks = [];
    paused = false;
    speed = 1;
    // 새 판은 탑 미선택으로 시작해 더블클릭으로 원치 않는 짓기를 방지
    selectedTowerId = null;
    selectedTowerUid = null;
    hoverCell = null;
    pendingCell = null;
    isDraggingPlace = false;
    lastDraggedKey = '';
    previewCache = null;
    previewDirty = true;
    lastSynergyBannerAt = Object.create(null);
    lastWaveBannerNum = -1;
    lastWaveCanPlaceCheckMs = 0;
    inspectorBodySig = '';
    inspectorDisabledCache = false;
    inspectorReasonShown = false;

    // HUD 캐시 초기화
    hudCache.clock = '';
    hudCache.wave = '';
    hudCache.stageBadge = '';
    hudCache.gold = -1;
    hudCache.gateText = '';
    hudCache.gatePct = -1;
    hudCache.pathSig = '';
    hudCache.phase = '';
    hudCache.unlockedSig = '';
    hudCache.relicsSig = '';
    hudCache.bossSig = '';
    hudCache.wavePreviewWave = -1;
    hudCache.cardSig = '';
    hudCache.rerolls = -1;

    if (renderer) renderer.resetEffects();

    screen = 'game';
    dom['app'].setAttribute('data-screen', 'game');
    dom['screen-title'].classList.add('hidden');
    dom['screen-stage'].classList.add('hidden');
    dom['screen-shop'].classList.add('hidden');
    dom['screen-cards'].classList.add('hidden');
    dom['screen-pause'].classList.add('hidden');
    dom['screen-result'].classList.add('hidden');
    dom['hud-layer'].classList.remove('hidden');
    dom['banner-box'].classList.add('hidden');
    dom['toast-box'].classList.add('hidden');
    hideBossBar();

    updateSpeedButton();
    updateHud(true);
    updateInspector();
    updateConfirmBar();
    syncOverlayInert(null);
    syncLayout();
  }

  function setPaused(next) {
    if (screen !== 'game' || !state) return;
    if (state.phase === 'won' || state.phase === 'lost') return;
    paused = !!next;
    isDraggingPlace = false;
    dom['screen-pause'].classList.toggle('hidden', !paused);
    if (audio) audio.setPaused(paused);
    syncOverlayInert(paused ? dom['btn-resume'] : null);
  }

  function updateSpeedButton() {
    dom['btn-speed'].textContent = speed + '×';
    dom['btn-speed'].classList.toggle('active', speed === 2);
  }

  function toggleSpeed() {
    if (!isInteractivePlay()) return;
    speed = speed === 1 ? 2 : 1;
    updateSpeedButton();
  }

  // 미리보기 계산 (반드시 DG.canPlace / DG.previewPaths 사용, 냥 변화만으로 경로 재계산 금지)
  function getActivePreview(skipConfirmSync) {
    if (!state || !selectedTowerId) return null;
    if (state.phase !== 'build' && state.phase !== 'wave') return null;

    var cell = pendingCell || hoverCell;
    if (!cell) return null;

    if (!pendingCell && findTowerByCell(cell.c, cell.r)) return null;

    var towerCount = Array.isArray(state.towers) ? state.towers.length : 0;
    var pathLenSum = V2.sumPathsLen(V2.getPaths(state));
    var nowMs = performance.now ? performance.now() : Date.now();
    var sameTarget = !!(
      previewCache &&
      previewCache.c === cell.c &&
      previewCache.r === cell.r &&
      previewCache.towerId === selectedTowerId &&
      previewCache.towerCount === towerCount &&
      previewCache.pathLenSum === pathLenSum &&
      previewCache.phase === state.phase
    );

    if (!previewDirty && sameTarget) {
      var goldChanged = previewCache.gold !== state.gold;
      var waveDue = state.phase === 'wave' && (nowMs - lastWaveCanPlaceCheckMs >= 120);

      if (!goldChanged && !waveDue) {
        return previewCache;
      }

      var prevOk = !!(previewCache.canPlace && previewCache.canPlace.ok);
      var prevReason = previewCache.canPlace ? previewCache.canPlace.reason : null;
      var nextCheck = DG.canPlace(state, cell.c, cell.r, selectedTowerId);
      previewCache.canPlace = nextCheck;
      previewCache.gold = state.gold;
      if (waveDue) lastWaveCanPlaceCheckMs = nowMs;

      var nextOk = !!(nextCheck && nextCheck.ok);
      var nextReason = nextCheck ? nextCheck.reason : null;

      // 적 이동 등으로 경로 유효성이 달라졌을 때만 previewPaths 재계산 (냥 변화만으로는 재계산 안 함)
      var pathRelevantChange =
        (prevReason !== nextReason) &&
        !((prevReason === 'gold' && nextReason === null) || (prevReason === null && nextReason === 'gold'));
      if (pathRelevantChange || (nextOk && !previewCache.paths)) {
        if (nextReason !== 'occupied' && nextReason !== 'bounds' && nextReason !== 'terrain') {
          previewCache.paths = V2.previewPaths(state, cell.c, cell.r);
          previewCache.path = previewCache.paths ? previewCache.paths[0] : null;
        } else {
          previewCache.paths = null;
          previewCache.path = null;
        }
      }
      if (!skipConfirmSync && pendingCell && (prevOk !== nextOk || prevReason !== nextReason)) {
        updateConfirmBar();
      }
      return previewCache;
    }

    var check = DG.canPlace(state, cell.c, cell.r, selectedTowerId);
    var paths = null;
    if (check && check.reason !== 'occupied' && check.reason !== 'bounds' && check.reason !== 'terrain') {
      paths = V2.previewPaths(state, cell.c, cell.r);
    }
    var cellHigh = isCellHigh(state, cell.c, cell.r);

    lastWaveCanPlaceCheckMs = nowMs;
    previewCache = {
      c: cell.c,
      r: cell.r,
      towerId: selectedTowerId,
      canPlace: check,
      paths: paths,
      path: paths ? paths[0] : null,
      isHigh: cellHigh,
      range: getTowerRange(selectedTowerId, 1, cellHigh),
      gold: state.gold,
      phase: state.phase,
      towerCount: towerCount,
      pathLenSum: pathLenSum
    };
    previewDirty = false;
    return previewCache;
  }

  function invalidatePreview() {
    previewDirty = true;
  }

  // 탑 막대 생성/갱신 (해금된 탑만, DG.Cards.TOWERS에서 읽기)
  function rebuildTowerBar() {
    var bar = dom['tower-bar'];
    bar.innerHTML = '';
    if (!state || !state.deck || !Array.isArray(state.deck.unlocked)) return;

    var unlockedSet = Object.create(null);
    for (var i = 0; i < state.deck.unlocked.length; i++) {
      unlockedSet[state.deck.unlocked[i]] = true;
    }

    var idx = 0;
    for (var t = 0; t < DG.Cards.TOWERS.length; t++) {
      var spec = DG.Cards.TOWERS[t];
      if (!unlockedSet[spec.id]) continue;
      idx++;

      (function (tw, keyNum) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tower-btn';
        btn.setAttribute('data-tower-id', tw.id);
        btn.title = tw.name + ' (' + tw.cost + '냥) — ' + (tw.description || '');

        var keySpan = document.createElement('span');
        keySpan.className = 'tower-key';
        keySpan.textContent = String(keyNum);

        var glyph = document.createElement('span');
        glyph.className = 'tower-glyph';
        glyph.textContent = tw.icon;

        var meta = document.createElement('span');
        meta.className = 'tower-btn-meta';
        var nm = document.createElement('span');
        nm.className = 'tower-btn-name';
        nm.textContent = tw.name;
        var cs = document.createElement('span');
        cs.className = 'tower-btn-cost';
        cs.textContent = tw.cost + '냥';
        meta.appendChild(nm);
        meta.appendChild(cs);

        btn.appendChild(keySpan);
        btn.appendChild(glyph);
        btn.appendChild(meta);

        btn.addEventListener('click', function () {
          if (audio) audio.unlock();
          if (!isInteractivePlay()) return;
          selectBuildTower(tw.id);
        });

        bar.appendChild(btn);
      })(spec, idx);
    }

    refreshTowerBarStates();
  }

  function refreshTowerBarStates() {
    if (!state) return;
    var btns = dom['tower-bar'].querySelectorAll('.tower-btn');
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      var id = btn.getAttribute('data-tower-id');
      var spec = getTowerSpec(id);
      var unaffordable = spec ? state.gold < spec.cost : false;
      btn.classList.toggle('selected', selectedTowerId === id);
      btn.classList.toggle('unaffordable', unaffordable);
    }
  }

  function selectBuildTower(towerId) {
    if (selectedTowerId === towerId) {
      selectedTowerId = null;
    } else {
      selectedTowerId = towerId;
      selectedTowerUid = null;
      updateInspector();
    }
    pendingCell = null;
    invalidatePreview();
    refreshTowerBarStates();
    updateConfirmBar();
  }

  function selectPlacedTower(uid) {
    selectedTowerUid = uid;
    pendingCell = null;
    invalidatePreview();
    updateConfirmBar();
    updateInspector();
  }

  function closeInspector() {
    if (selectedTowerUid == null) return;
    selectedTowerUid = null;
    updateInspector();
  }

  // 모바일 확정 바 갱신 (표시 전환 시에만 syncLayout 호출)
  function updateConfirmBar() {
    var bar = dom['confirm-bar'];
    var wasVisible = !bar.classList.contains('hidden');
    var hasPending = !!(pendingCell && selectedTowerId && state && (state.phase === 'build' || state.phase === 'wave'));
    bar.classList.toggle('hidden', !hasPending);
    dom['control-dock'].classList.toggle('has-confirm', hasPending);

    if (!hasPending) {
      if (wasVisible) syncLayout();
      return;
    }

    var pv = getActivePreview(true);
    var spec = getTowerSpec(selectedTowerId);
    var ok = !!(pv && pv.canPlace && pv.canPlace.ok);
    dom['confirm-title'].textContent = (spec ? spec.name : selectedTowerId) + (spec ? ' · ' + spec.cost + '냥' : '');

    if (ok) {
      var curPaths = V2.getPaths(state);
      var diff = (pv.paths && curPaths.length > 0) ? (V2.sumPathsLen(pv.paths) - V2.sumPathsLen(curPaths)) : 0;
      var diffText = diff > 0 ? ('경로 +' + diff + '칸 연장') : '경로 변화 없음';
      dom['confirm-detail'].textContent = diffText + ' · 같은 칸 다시 탭 또는 짓기';
      dom['confirm-detail'].classList.remove('blocked');
    } else {
      var reason = pv && pv.canPlace ? pv.canPlace.reason : 'phase';
      dom['confirm-detail'].textContent = REASON_TEXT[reason] || '지을 수 없습니다.';
      dom['confirm-detail'].classList.add('blocked');
    }
    dom['btn-confirm-place'].disabled = !ok;

    if (!wasVisible) syncLayout();
  }

  // 선택된 탑 정보 창의 버튼·비용·불가 사유만 갱신 (innerHTML 재생성 없음)
  function updateInspectorButtons(tw) {
    if (!tw || !state) return;
    var spec = getTowerSpec(tw.kind);
    var mods = getMods();

    // 업그레이드 버튼 및 불가 사유
    var upBtn = dom['btn-upgrade'];
    var reasonEl = dom['insp-reason'];
    var upCosts = spec && Array.isArray(spec.upgradeCost) ? spec.upgradeCost : [];
    var upIdx = tw.level - 1;
    var hasNext = upIdx >= 0 && upIdx < upCosts.length;
    var reasonText = '';

    if (!hasNext) {
      upBtn.textContent = tw.kind === 'wall' ? '강화 없음' : '최고 단계';
      upBtn.disabled = true;
    } else {
      var upMul = mods && typeof mods.upgradeCostMul === 'number' ? mods.upgradeCostMul : 1;
      var cost = Math.round(upCosts[upIdx] * upMul);
      var canPhase = state.phase === 'build' || state.phase === 'wave';
      upBtn.textContent = '강화 ' + cost + '냥 (U)';
      if (!canPhase) {
        upBtn.disabled = true;
        reasonText = '지금은 강화할 수 없습니다.';
      } else if (state.gold < cost) {
        upBtn.disabled = true;
        reasonText = '냥이 부족합니다.';
      } else {
        upBtn.disabled = false;
      }
    }

    var showReason = reasonText.length > 0;
    reasonEl.textContent = reasonText;
    reasonEl.classList.toggle('hidden', !showReason);
    if (showReason !== inspectorReasonShown) {
      inspectorReasonShown = showReason;
      syncLayout();
    }

    // 판매 버튼 (정수 퍼센트 기준 내림으로 코어와 일치)
    var sellRate = mods && typeof mods.sellRate === 'number' ? mods.sellRate : 0.7;
    var sellPct = Math.round(sellRate * 100);
    var refund = Math.floor((tw.invested || 0) * sellPct / 100);
    var sellBtn = dom['btn-sell'];
    sellBtn.textContent = '판매 +' + refund + '냥 (S)';
    sellBtn.disabled = state.phase !== 'build' && state.phase !== 'wave';
  }

  // 선택된 탑 정보 창 갱신 (탑·레벨·효과가 바뀔 때만 본문 DOM 재구성)
  function updateInspector() {
    var panel = dom['tower-inspector'];
    var wasVisible = !panel.classList.contains('hidden');
    var tw = findTowerByUid(selectedTowerUid);

    if (!tw || !state) {
      selectedTowerUid = null;
      inspectorBodySig = '';
      inspectorDisabledCache = false;
      inspectorReasonShown = false;
      panel.classList.add('hidden');
      dom['insp-high-bonus'].classList.add('hidden');
      dom['insp-high-bonus'].textContent = '';
      dom['insp-reason'].classList.add('hidden');
      dom['insp-reason'].textContent = '';
      dom['control-dock'].classList.remove('has-inspector');
      if (wasVisible) syncLayout();
      return;
    }

    var spec = getTowerSpec(tw.kind);
    var mods = getMods();
    var isHigh = !!(tw.high && tw.kind !== 'wall');
    inspectorDisabledCache = tw.disabledMs > 0;
    var bodySig = tw.uid + '|' + tw.kind + '|' + tw.level + '|' + (inspectorDisabledCache ? 1 : 0) + '|' + (isHigh ? 1 : 0) + '|' + cachedDeckSig;

    panel.classList.remove('hidden');
    dom['control-dock'].classList.add('has-inspector');

    if (bodySig !== inspectorBodySig) {
      inspectorBodySig = bodySig;
      var lvData = (mods && mods.towers && mods.towers[tw.kind] && mods.towers[tw.kind][tw.level - 1])
        || (spec && spec.levels && spec.levels[tw.level - 1])
        || {};
      var tr = V2.getTerrain();

      dom['insp-icon'].textContent = spec ? spec.icon : '?';
      dom['insp-name'].textContent = spec ? spec.name : tw.kind;
      dom['insp-level'].textContent = tw.kind === 'wall' ? '방벽' : ('Lv.' + tw.level);

      var airText = spec ? (spec.hitsAir ? '대공 가능' : (tw.kind === 'wall' ? '경로 차단' : '지상 전용')) : '';
      var elemText = spec && ELEMENT_LABEL[spec.element] ? ELEMENT_LABEL[spec.element] : '';
      var statusText = inspectorDisabledCache ? ' · 저주(멈춤)' : '';
      dom['insp-meta'].textContent = (elemText ? elemText + ' · ' : '') + airText + statusText;

      if (isHigh) {
        var dmgPct = Math.round(((tr.highDamageMul || 1) - 1) * 100);
        dom['insp-high-bonus'].textContent = '고지대: 사거리 +' + tr.highRange + ' · 피해 +' + dmgPct + '%';
        dom['insp-high-bonus'].classList.remove('hidden');
      } else {
        dom['insp-high-bonus'].textContent = '';
        dom['insp-high-bonus'].classList.add('hidden');
      }

      var statsHtml = [];
      if (tw.kind === 'wall') {
        statsHtml.push('<div class="inspector-stat-item"><span>역할</span><strong>길 비틀기</strong></div>');
      } else {
        var effDmg = (lvData.damage || 0) * (isHigh ? tr.highDamageMul : 1);
        var effRange = (lvData.range || 0) + (isHigh && (lvData.range || 0) > 0 ? tr.highRange : 0);
        statsHtml.push('<div class="inspector-stat-item"><span>피해</span><strong>' + Math.round(effDmg * 10) / 10 + '</strong></div>');
        statsHtml.push('<div class="inspector-stat-item"><span>사거리</span><strong>' + effRange.toFixed(1) + '칸</strong></div>');
        if (lvData.cooldownMs > 0) {
          statsHtml.push('<div class="inspector-stat-item"><span>공격</span><strong>' + (lvData.cooldownMs / 1000).toFixed(2) + '초</strong></div>');
        }
        if (lvData.targets > 1) {
          statsHtml.push('<div class="inspector-stat-item"><span>표적</span><strong>' + lvData.targets + '명</strong></div>');
        }
        if (lvData.splash > 0) {
          statsHtml.push('<div class="inspector-stat-item"><span>범위</span><strong>' + lvData.splash.toFixed(1) + '칸</strong></div>');
        }
        if (lvData.slowPct > 0) {
          statsHtml.push('<div class="inspector-stat-item"><span>감속</span><strong>' + Math.round(lvData.slowPct * 100) + '%</strong></div>');
        }
        if (lvData.stunMs > 0) {
          statsHtml.push('<div class="inspector-stat-item"><span>기절</span><strong>' + (lvData.stunMs / 1000).toFixed(2) + '초</strong></div>');
        }
      }
      dom['insp-stats'].innerHTML = statsHtml.join('');
    }

    updateInspectorButtons(tw);
    if (!wasVisible) syncLayout();
  }

  function rebuildRelicStrip() {
    var strip = dom['relic-strip'];
    strip.innerHTML = '';
    if (!state || !state.deck || !Array.isArray(state.deck.relics) || state.deck.relics.length === 0) {
      strip.classList.add('hidden');
      return;
    }
    strip.classList.remove('hidden');
    for (var i = 0; i < state.deck.relics.length; i++) {
      var r = getRelicSpec(state.deck.relics[i]);
      if (!r) continue;
      var chip = document.createElement('span');
      chip.className = 'relic-chip';
      chip.title = r.name + ' — ' + r.description;
      chip.textContent = (r.icon ? r.icon + ' ' : '') + r.name;
      strip.appendChild(chip);
    }
  }

  function updateWavePreview() {
    var box = dom['wave-preview'];
    box.innerHTML = '';
    if (!state) return;

    var nextBtn = dom['btn-next-wave'];
    var lbl = dom['btn-next-wave-label'];
    var nextNum = Math.min(state.totalWaves || 20, (state.wave || 0) + 1);

    if (state.phase === 'build') {
      nextBtn.disabled = false;
      lbl.textContent = '제' + nextNum + '야경 시작';
    } else if (state.phase === 'wave') {
      nextBtn.disabled = true;
      lbl.textContent = '제' + state.wave + '야경 진행 중';
    } else {
      nextBtn.disabled = true;
      lbl.textContent = '대기 중';
    }

    var list = DG.wavePreview(state);
    if (!Array.isArray(list) || list.length === 0) {
      var empty = document.createElement('span');
      empty.className = 'wave-chip';
      empty.textContent = '마지막 야경';
      box.appendChild(empty);
      return;
    }

    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var chip = document.createElement('span');
      chip.className = 'wave-chip' + (item.boss ? ' is-boss' : (item.elite ? ' is-elite' : ''));
      var prefix = item.boss ? '[우두머리] ' : (item.elite ? '[정예] ' : '');
      chip.textContent = prefix + getEnemyName(item.kind) + ' ×' + item.count;
      box.appendChild(chip);
    }
  }

  // 카드 3장 화면 갱신
  function updateCardScreen() {
    if (!state || state.phase !== 'card') {
      var wasOpen = !dom['screen-cards'].classList.contains('hidden');
      dom['screen-cards'].classList.add('hidden');
      hudCache.cardSig = '';
      if (wasOpen) syncOverlayInert(null);
      return;
    }
    var justOpened = dom['screen-cards'].classList.contains('hidden');
    dom['screen-cards'].classList.remove('hidden');

    var cards = Array.isArray(state.cardOptions) ? state.cardOptions : [];
    var sig = cards.map(function (c) { return c.id; }).join('|') + '#' + state.rerolls;
    if (sig === hudCache.cardSig) {
      if (justOpened) syncOverlayInert(dom['cards-list'].querySelector('.card-choice'));
      return;
    }
    hudCache.cardSig = sig;

    var list = dom['cards-list'];
    list.innerHTML = '';

    for (var i = 0; i < cards.length; i++) {
      (function (card, idx) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'card-choice kind-' + (card.kind || 'gold');

        var hk = document.createElement('span');
        hk.className = 'card-hotkey';
        hk.textContent = String(idx + 1);

        var tag = document.createElement('span');
        tag.className = 'card-kind-tag';
        tag.textContent = CARD_KIND_LABEL[card.kind] || card.kind;

        var glyph = document.createElement('div');
        glyph.className = 'card-glyph';
        glyph.textContent = card.icon || '符';

        var name = document.createElement('div');
        name.className = 'card-name';
        name.textContent = card.name;

        var desc = document.createElement('p');
        desc.className = 'card-desc';
        desc.textContent = card.description || '';

        btn.appendChild(hk);
        btn.appendChild(tag);
        btn.appendChild(glyph);
        btn.appendChild(name);
        btn.appendChild(desc);

        btn.addEventListener('click', function () {
          chooseCard(card.id);
        });

        list.appendChild(btn);
      })(cards[i], i);
    }

    dom['reroll-count'].textContent = String(state.rerolls || 0);
    dom['btn-reroll'].disabled = !(state.rerolls > 0);
    syncOverlayInert(justOpened ? list.querySelector('.card-choice') : null);
  }

  function chooseCard(cardId) {
    if (screen !== 'game' || !state || paused || state.phase !== 'card') return;
    if (audio) audio.unlock();
    var ok = DG.pickCard(state, cardId);
    if (ok) {
      if (audio) audio.play('card');
      cachedDeckSig = '';
      invalidatePreview();
      updateHud(true);
      updateInspector();
      syncOverlayInert(null);
      syncLayout();
    }
  }

  function rerollCards() {
    if (screen !== 'game' || !state || paused || state.phase !== 'card') return;
    if (audio) audio.unlock();
    var ok = DG.rerollCards(state);
    if (ok) {
      if (audio) audio.play('card');
      hudCache.cardSig = '';
      updateCardScreen();
    }
  }

  function computeNewUnlocks(beforeSave, afterSave) {
    var maps = V2.getMaps();
    var diffs = V2.getDifficulties();
    var unlockedMsgs = [];
    for (var i = 0; i < maps.length; i++) {
      var m = maps[i];
      for (var j = 0; j < diffs.length; j++) {
        var d = diffs[j];
        if (!V2.isUnlocked(beforeSave, m.id, d.id) && V2.isUnlocked(afterSave, m.id, d.id)) {
          if (d.id === 'normal') {
            unlockedMsgs.push(m.name + (hasBatchim(m.name) ? '이' : '가') + ' 열렸다');
          } else {
            unlockedMsgs.push(m.name + ' · ' + d.name + (hasBatchim(d.name) ? '이' : '가') + ' 열렸다');
          }
        }
      }
    }
    return unlockedMsgs;
  }

  // 결과 화면 (판마다 한 번만 DG.Meta.recordRun 호출)
  function showResultScreen() {
    if (!state) return;
    syncBgmMode();
    var won = state.phase === 'won';
    var mapId = state.map || currentMapId || 'gate';
    var diffId = state.difficulty || currentDiffId || 'normal';

    if (!runRecorded) {
      var bossCount = (state.stats && Array.isArray(state.stats.bossesDefeated))
        ? state.stats.bossesDefeated.length
        : 0;
      var runResult = {
        map: mapId,
        difficulty: diffId,
        wavesCleared: state.stats ? state.stats.wavesCleared : 0,
        kills: state.stats ? state.stats.kills : 0,
        won: won,
        bossesDefeated: bossCount,
        gateHp: Math.max(0, state.gateHp || 0),
        gateHpMax: state.gateHpMax || 20
      };
      var beforeSave = save;
      var rewardInfo = V2.runReward(runResult, beforeSave);
      var baseRewardInfo = V2.runReward(runResult);
      lastRunReward = rewardInfo.coins;
      lastRunFirstClear = rewardInfo.firstClear;
      lastRunFirstBonus = Math.max(0, rewardInfo.coins - baseRewardInfo.coins);
      lastRunStars = V2.stars(runResult);
      save = DG.Meta.recordRun(beforeSave, runResult);
      lastRunUnlocks = computeNewUnlocks(beforeSave, save);
      persistSave();
      runRecorded = true;
    }

    dom['screen-cards'].classList.add('hidden');
    dom['screen-pause'].classList.add('hidden');
    dom['screen-result'].classList.remove('hidden');

    var mapObj = V2.getMapById(mapId);
    var diffObj = V2.getDiffById(diffId);
    dom['result-seal'].textContent = won ? '여명 · 승리' : '함락 · 패배';
    dom['result-stage-info'].textContent = mapObj.name + ' · ' + diffObj.name;
    dom['result-title'].textContent = won ? '새벽이 밝았다' : '성문이 무너졌다';
    dom['result-quote'].textContent = won
      ? '새벽이 왔다. 성문은 무사하다.'
      : '성문이 무너졌다. 다음 밤을 준비하라.';

    // 별 연출 (3칸, 획득한 별은 순차 등장)
    var starsWrap = dom['result-stars'];
    starsWrap.innerHTML = '';
    for (var sIdx = 0; sIdx < 3; sIdx++) {
      var sp = document.createElement('span');
      sp.className = 'result-star' + (sIdx < lastRunStars ? ' earned' : '');
      sp.textContent = sIdx < lastRunStars ? '★' : '☆';
      starsWrap.appendChild(sp);
    }

    var st = state.stats || {};
    var syn = st.synergies || {};
    var synTotal = 0;
    var synKeys = Object.keys(syn);
    for (var si = 0; si < synKeys.length; si++) {
      synTotal += Number(syn[synKeys[si]]) || 0;
    }
    var bossList = Array.isArray(st.bossesDefeated) ? st.bossesDefeated : [];

    dom['res-waves'].textContent = (st.wavesCleared || 0) + '/' + (state.totalWaves || 20);
    dom['res-kills'].textContent = String(st.kills || 0);
    dom['res-synergy'].textContent = synTotal + '회';
    dom['res-bosses'].textContent = bossList.length > 0
      ? bossList.map(getEnemyName).join(', ')
      : '없음';
    dom['res-reward'].textContent = '+' + lastRunReward + ' 엽전';

    var firstBadge = dom['res-first-clear'];
    if (lastRunFirstClear) {
      firstBadge.textContent = lastRunFirstBonus > 0 ? ('첫 승리 +' + lastRunFirstBonus) : '첫 승리';
      firstBadge.classList.remove('hidden');
    } else {
      firstBadge.textContent = '';
      firstBadge.classList.add('hidden');
    }

    dom['res-total-coins'].textContent = '(보유 ' + save.coins + ')';

    var unlockBox = dom['res-unlocks'];
    unlockBox.innerHTML = '';
    if (lastRunUnlocks.length > 0) {
      for (var ui = 0; ui < lastRunUnlocks.length; ui++) {
        var line = document.createElement('div');
        line.textContent = '★ ' + lastRunUnlocks[ui];
        unlockBox.appendChild(line);
      }
      unlockBox.classList.remove('hidden');
    } else {
      unlockBox.classList.add('hidden');
    }

    syncOverlayInert(dom['btn-retry']);
  }

  // HUD 업데이트 (변경된 항목만 DOM 반영)
  function updateHud(force) {
    if (!state) return;

    var clk = formatClock(state.clock);
    if (force || clk !== hudCache.clock) {
      dom['hud-clock'].textContent = clk;
      hudCache.clock = clk;
    }

    var wStr = (state.wave || 0) + '/' + (state.totalWaves || 20);
    if (force || wStr !== hudCache.wave) {
      dom['hud-wave'].textContent = wStr;
      hudCache.wave = wStr;
    }

    var stageBadge = V2.getMapById(state.map || currentMapId).name + ' · ' + V2.getDiffById(state.difficulty || currentDiffId).name;
    if (force || stageBadge !== hudCache.stageBadge) {
      dom['hud-stage-badge'].textContent = stageBadge;
      hudCache.stageBadge = stageBadge;
    }

    if (force || state.gold !== hudCache.gold) {
      dom['hud-gold'].textContent = String(state.gold);
      hudCache.gold = state.gold;
      refreshTowerBarStates();
      if (selectedTowerUid != null) {
        var curTw = findTowerByUid(selectedTowerUid);
        if (curTw) updateInspectorButtons(curTw);
      }
      if (pendingCell) updateConfirmBar();
    }

    var gMax = state.gateHpMax || 20;
    var gHp = Math.max(0, state.gateHp || 0);
    var gStr = gHp + '/' + gMax;
    var gPct = Math.round((gHp / gMax) * 100);
    if (force || gStr !== hudCache.gateText) {
      dom['hud-gate-text'].textContent = gStr;
      hudCache.gateText = gStr;
    }
    if (force || gPct !== hudCache.gatePct) {
      dom['hud-gate-fill'].style.width = gPct + '%';
      hudCache.gatePct = gPct;
    }

    var paths = V2.getPaths(state);
    var pLens = [];
    for (var pi = 0; pi < paths.length; pi++) {
      pLens.push(Array.isArray(paths[pi]) ? paths[pi].length : 0);
    }
    var pSig = pLens.join('+');
    if (force || pSig !== hudCache.pathSig) {
      dom['path-len-label'].textContent = '경로 ' + (pSig || '0') + '칸';
      hudCache.pathSig = pSig;
    }

    // 해금 목록 변경 시에만 탑 막대 재구성
    var uSig = (state.deck && Array.isArray(state.deck.unlocked)) ? state.deck.unlocked.join(',') : '';
    if (force || uSig !== hudCache.unlockedSig) {
      hudCache.unlockedSig = uSig;
      rebuildTowerBar();
    }

    // 유물 변경 시에만 재구성
    var rSig = (state.deck && Array.isArray(state.deck.relics)) ? state.deck.relics.join(',') : '';
    if (force || rSig !== hudCache.relicsSig) {
      hudCache.relicsSig = rSig;
      rebuildRelicStrip();
    }

    // 보스 바 (보스가 없으면 항상 숨김)
    if (state.boss) {
      var b = state.boss;
      var bSig = b.id + '|' + Math.ceil(b.hp) + '|' + b.maxHp + '|' + (b.enraged ? 1 : 0);
      if (force || bSig !== hudCache.bossSig) {
        hudCache.bossSig = bSig;
        dom['boss-bar'].classList.remove('hidden');
        dom['boss-name'].textContent = b.name + (b.enraged ? ' · 격노' : '');
        dom['boss-name'].classList.toggle('enraged', !!b.enraged);
        dom['boss-hp-text'].textContent = Math.max(0, Math.ceil(b.hp)) + ' / ' + Math.ceil(b.maxHp);
        dom['boss-hp-fill'].style.width = Math.max(0, Math.min(100, (b.hp / (b.maxHp || 1)) * 100)) + '%';
      }
    } else if (force || hudCache.bossSig !== '' || !dom['boss-bar'].classList.contains('hidden')) {
      hideBossBar();
    }

    // phase / 웨이브 변화
    if (force || state.phase !== hudCache.phase || state.wave !== hudCache.wavePreviewWave) {
      var prevPhase = hudCache.phase;
      hudCache.phase = state.phase;
      hudCache.wavePreviewWave = state.wave;
      updateWavePreview();
      if (selectedTowerUid != null) updateInspector();
      if (state.phase === 'card') {
        pendingCell = null;
        updateConfirmBar();
        updateCardScreen();
      } else {
        dom['screen-cards'].classList.add('hidden');
      }
      if ((state.phase === 'won' || state.phase === 'lost') && prevPhase !== state.phase) {
        pendingCell = null;
        updateConfirmBar();
        showResultScreen();
      } else if (state.phase === 'build' || state.phase === 'wave') {
        syncOverlayInert(null);
      }
    } else if (state.phase === 'card') {
      updateCardScreen();
    }

    // 선택된 탑이 파괴되었거나 저주 상태가 변했을 수 있음
    if (selectedTowerUid != null) {
      var selTw = findTowerByUid(selectedTowerUid);
      if (!selTw) {
        closeInspector();
      } else {
        var nowDis = selTw.disabledMs > 0;
        if (nowDis !== inspectorDisabledCache) {
          updateInspector();
        }
      }
    }
  }

  // 코어 이벤트 -> 소리·배너·렌더러 연출
  function handleEvents(events) {
    if (!Array.isArray(events) || events.length === 0) return;
    if (renderer) renderer.pushEvents(events);

    var nowMs = performance.now ? performance.now() : Date.now();
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev) continue;

      switch (ev.type) {
        case 'place':
          if (audio) audio.play('place');
          break;
        case 'upgrade':
          if (audio) audio.play('place');
          break;
        case 'sell':
          if (audio) audio.play('sell');
          break;
        case 'waveStart':
          if (ev.wave !== lastWaveBannerNum) {
            lastWaveBannerNum = ev.wave;
            if (audio) audio.play('wave');
            showBanner('귀문이 열린다', '제' + ev.wave + '야경', false, 1600);
          }
          break;
        case 'shot':
          if (audio) {
            if (ev.kind === 'archer') audio.play('arrow', 0.35);
            else if (ev.kind === 'cannon') audio.play('cannon', 0.55);
            else if (ev.kind === 'bell') audio.play('bell', 0.5);
            else if (ev.kind === 'well' || ev.kind === 'oil') audio.play('splash', 0.4);
          }
          break;
        case 'hit':
          if (audio && ev.crit) audio.play('hit', 0.38);
          break;
        case 'kill':
          if (audio) audio.play('kill', 0.38);
          break;
        case 'leak':
          if (audio) audio.play('leak', 0.65);
          showToast('성문이 ' + (ev.damage || 1) + ' 피해를 입었습니다.');
          break;
        case 'synergy':
          if (audio) audio.play('synergy', 0.7);
          if (!lastSynergyBannerAt[ev.id] || nowMs - lastSynergyBannerAt[ev.id] >= 1000) {
            lastSynergyBannerAt[ev.id] = nowMs;
            var sb = SYNERGY_BANNER[ev.id] || { tag: '시너지', text: ev.id + '!' };
            showBanner(sb.tag, sb.text, true, 1250);
          }
          break;
        case 'elite':
          if (audio) audio.play('boss', 0.55);
          showBanner('정예 출현', getEnemyName(ev.kind), false, 1800);
          break;
        case 'boss':
          if (audio) audio.play('boss', 0.8);
          showBanner('우두머리 강림', ev.name || getEnemyName(ev.kind), false, 2400);
          break;
        case 'bossDown':
          if (audio) audio.play('synergy', 0.75);
          showBanner('우두머리 격퇴', getEnemyName(ev.kind) + ' 소멸', true, 1800);
          break;
        case 'towerDisabled':
          showToast('역병귀의 저주로 탑이 잠시 멈췄습니다.');
          if (selectedTowerUid === ev.uid) updateInspector();
          break;
        case 'towerDestroyed':
          if (audio) audio.play('leak', 0.6);
          showToast('탑이 부서졌습니다 (+' + (ev.refund || 0) + '냥 환급)');
          if (selectedTowerUid === ev.uid) closeInspector();
          invalidatePreview();
          break;
        case 'waveClear':
          if (audio) audio.play('card', 0.5);
          if (ev.gold || ev.interest) {
            var extra = ev.interest > 0 ? (' + 이자 ' + ev.interest + '냥') : '';
            showToast('제' + ev.wave + '야경 방어 완료 (+' + (ev.gold || 0) + '냥' + extra + ')');
          }
          break;
        case 'won':
          if (audio) audio.play('won', 0.8);
          break;
        case 'lost':
          if (audio) audio.play('lost', 0.8);
          break;
        default:
          break;
      }
    }
  }

  // 짓기·강화·판매·웨이브 액션 (일시정지·비활성 화면 가드 포함)
  function tryPlaceAt(c, r, towerId, quietFail) {
    if (!isInteractivePlay() || !towerId) return false;
    var res = DG.place(state, c, r, towerId);
    if (res && res.ok) {
      handleEvents(res.events);
      pendingCell = null;
      invalidatePreview();
      updateHud(false);
      updateConfirmBar();
      return true;
    }
    if (!quietFail && res && res.reason) {
      showToast(REASON_TEXT[res.reason] || '지을 수 없습니다.');
    }
    invalidatePreview();
    return false;
  }

  function tryUpgradeSelected() {
    if (!isInteractivePlay() || selectedTowerUid == null) return;
    if (audio) audio.unlock();
    var res = DG.upgrade(state, selectedTowerUid);
    if (res && res.ok) {
      handleEvents(res.events);
      updateHud(false);
      updateInspector();
    } else if (res && res.reason) {
      showToast(REASON_TEXT[res.reason] || '강화할 수 없습니다.');
    }
  }

  function trySellSelected() {
    if (!isInteractivePlay() || selectedTowerUid == null) return;
    if (audio) audio.unlock();
    var res = DG.sell(state, selectedTowerUid);
    if (res && res.ok) {
      handleEvents(res.events);
      closeInspector();
      invalidatePreview();
      updateHud(false);
    }
  }

  function tryStartWave() {
    if (!isInteractivePlay() || state.phase !== 'build') return;
    if (audio) audio.unlock();
    var ok = DG.startWave(state);
    if (ok) {
      pendingCell = null;
      updateConfirmBar();
      handleEvents([{ type: 'waveStart', wave: state.wave }]);
      updateHud(true);
    }
  }

  // 포인터 입력 (마우스 PC + 터치 모바일)
  function onCanvasPointerDown(e) {
    if (audio) audio.unlock();
    if (!isInteractivePlay()) return;

    // 마우스 우클릭은 취소
    if (e.pointerType === 'mouse' && e.button === 2) {
      selectedTowerId = null;
      pendingCell = null;
      closeInspector();
      refreshTowerBarStates();
      updateConfirmBar();
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    var cell = renderer.screenToCell(e.clientX, e.clientY);
    if (!cell) {
      pendingCell = null;
      closeInspector();
      updateConfirmBar();
      return;
    }

    var existing = findTowerByCell(cell.c, cell.r);
    if (existing) {
      selectPlacedTower(existing.uid);
      return;
    }

    // 빈 칸 터치 vs 마우스 클릭
    if (e.pointerType === 'touch') {
      if (!selectedTowerId) {
        closeInspector();
        return;
      }
      if (pendingCell && pendingCell.c === cell.c && pendingCell.r === cell.r) {
        tryPlaceAt(cell.c, cell.r, selectedTowerId, false);
      } else {
        closeInspector();
        pendingCell = { c: cell.c, r: cell.r };
        invalidatePreview();
        updateConfirmBar();
      }
    } else {
      closeInspector();
      if (!selectedTowerId) return;
      hoverCell = cell;
      var placed = tryPlaceAt(cell.c, cell.r, selectedTowerId, false);
      if (placed) {
        isDraggingPlace = true;
        lastDraggedKey = cell.c + ',' + cell.r;
      }
    }
  }

  function onCanvasPointerMove(e) {
    if (!isInteractivePlay()) return;
    if (e.pointerType === 'touch') return;

    var cell = renderer.screenToCell(e.clientX, e.clientY);
    if (!cell) {
      hoverCell = null;
      return;
    }

    if (!hoverCell || hoverCell.c !== cell.c || hoverCell.r !== cell.r) {
      hoverCell = cell;
      invalidatePreview();
    }

    if (isDraggingPlace && selectedTowerId) {
      var key = cell.c + ',' + cell.r;
      if (key !== lastDraggedKey) {
        lastDraggedKey = key;
        if (!findTowerByCell(cell.c, cell.r)) {
          tryPlaceAt(cell.c, cell.r, selectedTowerId, true);
        }
      }
    }
  }

  function onCanvasPointerUp() {
    isDraggingPlace = false;
    lastDraggedKey = '';
  }

  function onCanvasPointerLeave() {
    isDraggingPlace = false;
    hoverCell = null;
  }

  // 키보드 단축키
  function onKeyDown(e) {
    if (audio) audio.unlock();
    if (screen === 'stage') {
      if (e.key === 'Escape') {
        e.preventDefault();
        showTitleScreen();
      }
      return;
    }
    if (screen !== 'game' || !state) return;

    var key = e.key;
    var lower = key.toLowerCase();

    if (key === 'Escape') {
      e.preventDefault();
      if (paused) {
        setPaused(false);
      } else if (selectedTowerUid != null) {
        // SPEC: 정보 창이 열려 있으면 Esc는 닫기 먼저
        closeInspector();
      } else if (state.phase === 'build' || state.phase === 'wave') {
        setPaused(true);
      }
      return;
    }

    if (lower === 'p') {
      if (state.phase === 'build' || state.phase === 'wave') {
        e.preventDefault();
        setPaused(!paused);
      }
      return;
    }

    if (paused) return;

    // 카드 화면 단축키 1~3, R
    if (state.phase === 'card') {
      if (key >= '1' && key <= '3') {
        var cIdx = parseInt(key, 10) - 1;
        if (state.cardOptions && state.cardOptions[cIdx]) {
          e.preventDefault();
          chooseCard(state.cardOptions[cIdx].id);
        }
      } else if (lower === 'r') {
        e.preventDefault();
        rerollCards();
      }
      return;
    }

    if (state.phase !== 'build' && state.phase !== 'wave') return;

    // 탑 선택 1~7 (해금된 탑 막대 순서)
    if (key >= '1' && key <= '7') {
      var btns = dom['tower-bar'].querySelectorAll('.tower-btn');
      var idx = parseInt(key, 10) - 1;
      if (btns[idx]) {
        e.preventDefault();
        var tid = btns[idx].getAttribute('data-tower-id');
        selectBuildTower(tid);
      }
      return;
    }

    if (key === ' ' || e.code === 'Space') {
      e.preventDefault();
      tryStartWave();
      return;
    }

    if (lower === 'u') {
      if (selectedTowerUid != null) {
        e.preventDefault();
        tryUpgradeSelected();
      }
      return;
    }

    if (lower === 's') {
      if (selectedTowerUid != null) {
        e.preventDefault();
        trySellSelected();
      }
      return;
    }
  }

  // 버튼 이벤트 바인딩
  function bindEvents() {
    dom['btn-start'].addEventListener('click', function () {
      if (audio) audio.unlock();
      showStageScreen(true);
    });
    dom['btn-shop'].addEventListener('click', function () {
      if (audio) audio.unlock();
      showShopScreen('title');
    });
    dom['btn-title-mute'].addEventListener('click', function () {
      if (audio) {
        audio.unlock();
        audio.toggleMute();
      }
      updateMuteButtons();
    });

    dom['btn-stage-back'].addEventListener('click', showTitleScreen);
    dom['btn-stage-shop'].addEventListener('click', function () {
      if (audio) audio.unlock();
      showShopScreen('stage');
    });
    dom['btn-stage-deploy'].addEventListener('click', function () {
      if (audio) audio.unlock();
      if (!V2.isUnlocked(save, stageSelectedMap, stageSelectedDiff)) return;
      save = V2.setLast(save, stageSelectedMap, stageSelectedDiff);
      persistSave();
      startNewGame(stageSelectedMap, stageSelectedDiff);
    });

    dom['btn-shop-close'].addEventListener('click', function () {
      if (shopReturnTo === 'result' && state) {
        dom['screen-shop'].classList.add('hidden');
        dom['hud-layer'].classList.remove('hidden');
        dom['screen-result'].classList.remove('hidden');
        screen = 'game';
        dom['res-total-coins'].textContent = '(보유 ' + save.coins + ')';
        syncOverlayInert(dom['btn-retry']);
        syncLayout();
      } else if (shopReturnTo === 'stage') {
        showStageScreen(false);
      } else {
        showTitleScreen();
      }
    });
    dom['btn-shop-start'].addEventListener('click', function () {
      if (audio) audio.unlock();
      showStageScreen(true);
    });

    dom['btn-speed'].addEventListener('click', function () {
      if (audio) audio.unlock();
      toggleSpeed();
    });
    dom['btn-mute'].addEventListener('click', function () {
      if (audio) {
        audio.unlock();
        audio.toggleMute();
      }
      updateMuteButtons();
    });
    dom['btn-pause'].addEventListener('click', function () {
      if (audio) audio.unlock();
      setPaused(!paused);
    });

    dom['btn-next-wave'].addEventListener('click', tryStartWave);
    dom['btn-confirm-place'].addEventListener('click', function () {
      if (!isInteractivePlay()) return;
      if (pendingCell && selectedTowerId) {
        tryPlaceAt(pendingCell.c, pendingCell.r, selectedTowerId, false);
      }
    });
    dom['btn-confirm-cancel'].addEventListener('click', function () {
      if (!isInteractivePlay()) return;
      pendingCell = null;
      updateConfirmBar();
    });

    dom['btn-insp-close'].addEventListener('click', function () {
      if (!isInteractivePlay()) return;
      closeInspector();
    });
    dom['btn-upgrade'].addEventListener('click', tryUpgradeSelected);
    dom['btn-sell'].addEventListener('click', trySellSelected);

    dom['btn-reroll'].addEventListener('click', rerollCards);

    dom['btn-resume'].addEventListener('click', function () { setPaused(false); });
    dom['btn-pause-restart'].addEventListener('click', function () {
      startNewGame(currentMapId, currentDiffId);
    });
    dom['btn-pause-title'].addEventListener('click', showTitleScreen);

    dom['btn-retry'].addEventListener('click', function () {
      startNewGame(currentMapId, currentDiffId);
    });
    dom['btn-result-stage'].addEventListener('click', function () {
      if (audio) audio.unlock();
      showStageScreen(true);
    });
    dom['btn-result-shop'].addEventListener('click', function () { showShopScreen('result'); });
    dom['btn-result-title'].addEventListener('click', showTitleScreen);

    // 캔버스 입력
    var cv = dom['game-canvas'];
    cv.addEventListener('pointerdown', onCanvasPointerDown);
    cv.addEventListener('pointermove', onCanvasPointerMove);
    window.addEventListener('pointerup', onCanvasPointerUp);
    cv.addEventListener('pointercancel', onCanvasPointerUp);
    cv.addEventListener('pointerleave', onCanvasPointerLeave);
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    // 모바일 핀치·더블탭 확대 방지
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', syncLayout);
    window.addEventListener('orientationchange', function () {
      setTimeout(syncLayout, 60);
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden && screen === 'game' && state && (state.phase === 'build' || state.phase === 'wave')) {
        setPaused(true);
      }
    });
  }

  // 메인 게임 루프 (requestAnimationFrame)
  var lastTs = 0;
  function frame(ts) {
    if (!lastTs) lastTs = ts;
    var rawDt = ts - lastTs;
    lastTs = ts;
    var dtMs = Math.max(0, Math.min(100, rawDt));

    if (screen === 'game' && state && !paused && state.phase === 'wave') {
      var steps = speed === 2 ? 2 : 1;
      for (var s = 0; s < steps; s++) {
        if (state.phase !== 'wave') break;
        var evs = DG.step(state, dtMs);
        handleEvents(evs);
      }
      updateHud(false);
    }

    syncBgmMode();

    if (renderer) {
      var showGrid = !!(
        screen === 'game' &&
        state &&
        (selectedTowerId || pendingCell) &&
        (state.phase === 'build' || state.phase === 'wave')
      );
      renderer.updateVisuals(dtMs / 1000, state, paused, showGrid);

      var overlay = null;
      if (screen === 'game' && state) {
        var selTw = findTowerByUid(selectedTowerUid);
        overlay = {
          preview: getActivePreview(),
          showGrid: showGrid,
          selectedTower: selTw,
          selectedRange: selTw ? getTowerRange(selTw.kind, selTw.level, !!selTw.high) : 0
        };
      }
      renderer.render(state, overlay);
    }

    requestAnimationFrame(frame);
  }

  function init() {
    bindDom();
    audio = window.DG_AUDIO || null;
    renderer = window.DG_RENDER ? window.DG_RENDER.create(dom['game-canvas']) : null;

    syncLayout();
    updateMuteButtons();

    var missing = getMissingFiles();
    if (missing.length > 0) {
      showMissingScreen(missing);
      if (renderer) {
        requestAnimationFrame(frame);
      }
      return;
    }

    loadSave();
    bindEvents();
    showTitleScreen();
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
