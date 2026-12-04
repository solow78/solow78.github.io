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
    gold: '냥이 부족합니다.',
    locked: '아직 해금되지 않은 탑입니다.',
    phase: '지금은 지을 수 없습니다.',
    max: '이미 최고 단계입니다.',
    unknown: '탑을 찾을 수 없습니다.'
  };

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
      'screen-title', 'title-best', 'title-coins', 'title-runs',
      'btn-start', 'btn-shop', 'btn-title-mute',
      'screen-shop', 'shop-coins', 'shop-grid', 'shop-feedback',
      'btn-shop-close', 'btn-shop-start',
      'hud-layer', 'hud-top', 'hud-clock', 'hud-wave', 'hud-gold',
      'hud-gate-text', 'hud-gate-fill', 'btn-speed', 'btn-mute', 'btn-pause',
      'play-overlays', 'boss-bar', 'boss-name', 'boss-hp-text', 'boss-hp-fill',
      'banner-box', 'banner-tag', 'banner-text', 'toast-box',
      'control-dock', 'confirm-bar', 'confirm-title', 'confirm-detail',
      'btn-confirm-place', 'btn-confirm-cancel',
      'tower-inspector', 'insp-icon', 'insp-name', 'insp-level', 'insp-meta',
      'insp-stats', 'insp-reason', 'btn-insp-close', 'btn-upgrade', 'btn-sell',
      'tower-bar-wrap', 'tower-bar', 'path-len-label', 'relic-strip',
      'wave-box', 'wave-preview', 'btn-next-wave', 'btn-next-wave-label',
      'screen-cards', 'cards-list', 'btn-reroll', 'reroll-count',
      'screen-pause', 'btn-resume', 'btn-pause-restart', 'btn-pause-title',
      'screen-result', 'result-seal', 'result-title', 'result-quote',
      'res-waves', 'res-kills', 'res-synergy', 'res-bosses',
      'res-reward', 'res-total-coins',
      'btn-retry', 'btn-result-shop', 'btn-result-title'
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

  var screen = 'title'; // 'title' | 'shop' | 'game'
  var shopReturnTo = 'title';
  var paused = false;
  var speed = 1;
  var runRecorded = false;
  var lastRunReward = 0;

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
    gold: -1,
    gateText: '',
    gatePct: -1,
    pathLen: -1,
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

  function getTowerRange(kind, level) {
    var mods = getMods();
    if (mods && mods.towers && mods.towers[kind]) {
      var lv = mods.towers[kind][(level || 1) - 1];
      if (lv && typeof lv.range === 'number') return lv.range;
    }
    var spec = getTowerSpec(kind);
    if (spec && spec.levels && spec.levels[(level || 1) - 1]) {
      return spec.levels[(level || 1) - 1].range || 0;
    }
    return 0;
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

    dom['app'].classList.toggle('layout-portrait', isPortrait);
    dom['app'].classList.toggle('layout-landscape', !isPortrait);

    var playRect = { x: 0, y: 0, w: w, h: h };
    if (screen === 'game' && !dom['hud-layer'].classList.contains('hidden')) {
      var hudRect = dom['hud-top'].getBoundingClientRect();
      var dockRect = dom['control-dock'].getBoundingClientRect();
      var topY = hudRect.height || 0;
      if (isPortrait) {
        var availH = Math.max(80, h - topY - (dockRect.height || 0));
        playRect = { x: 0, y: topY, w: w, h: availH };
        dom['play-overlays'].style.top = topY + 'px';
        dom['play-overlays'].style.right = '0px';
        dom['play-overlays'].style.bottom = (dockRect.height || 0) + 'px';
      } else {
        var availW = Math.max(80, w - (dockRect.width || 0));
        playRect = { x: 0, y: topY, w: availW, h: Math.max(80, h - topY) };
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
    if (audio) {
      audio.setPaused(false);
      audio.stopBgm();
    }
    if (renderer) renderer.resetEffects();

    dom['app'].setAttribute('data-screen', 'title');
    dom['screen-title'].classList.remove('hidden');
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
    dom['title-best'].textContent = (save.best ? save.best.waves : 0) + '웨이브';
    dom['title-coins'].textContent = String(save.coins || 0);
    dom['title-runs'].textContent = (save.runs || 0) + '회';
  }

  function showShopScreen(returnTo) {
    shopReturnTo = returnTo || 'title';
    screen = 'shop';
    dom['app'].setAttribute('data-screen', 'shop');
    dom['screen-title'].classList.add('hidden');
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

  function startNewGame() {
    if (audio) {
      audio.unlock();
      audio.setPaused(false);
      audio.startBgm();
    }
    currentBonuses = DG.Meta.bonuses(save);
    state = DG.createGame({ bonuses: currentBonuses });
    cachedMods = null;
    cachedDeckSig = '';
    runRecorded = false;
    lastRunReward = 0;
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
    hudCache.gold = -1;
    hudCache.gateText = '';
    hudCache.gatePct = -1;
    hudCache.pathLen = -1;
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

  // 미리보기 계산 (반드시 DG.canPlace / DG.previewPath 사용, 냥 변화만으로 previewPath 재계산 금지)
  function getActivePreview(skipConfirmSync) {
    if (!state || !selectedTowerId) return null;
    if (state.phase !== 'build' && state.phase !== 'wave') return null;

    var cell = pendingCell || hoverCell;
    if (!cell) return null;

    if (!pendingCell && findTowerByCell(cell.c, cell.r)) return null;

    var towerCount = Array.isArray(state.towers) ? state.towers.length : 0;
    var pathLen = Array.isArray(state.path) ? state.path.length : 0;
    var nowMs = performance.now ? performance.now() : Date.now();
    var sameTarget = !!(
      previewCache &&
      previewCache.c === cell.c &&
      previewCache.r === cell.r &&
      previewCache.towerId === selectedTowerId &&
      previewCache.towerCount === towerCount &&
      previewCache.pathLen === pathLen &&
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

      // 적 이동 등으로 경로 유효성이 달라졌을 때만 previewPath 재계산 (냥 변화만으로는 재계산 안 함)
      var pathRelevantChange =
        (prevReason !== nextReason) &&
        !((prevReason === 'gold' && nextReason === null) || (prevReason === null && nextReason === 'gold'));
      if (pathRelevantChange || (nextOk && !previewCache.path)) {
        if (nextReason !== 'occupied' && nextReason !== 'bounds') {
          previewCache.path = DG.previewPath(state, cell.c, cell.r);
        } else {
          previewCache.path = null;
        }
      }
      if (!skipConfirmSync && pendingCell && (prevOk !== nextOk || prevReason !== nextReason)) {
        updateConfirmBar();
      }
      return previewCache;
    }

    var check = DG.canPlace(state, cell.c, cell.r, selectedTowerId);
    var path = null;
    if (check && check.reason !== 'occupied' && check.reason !== 'bounds') {
      path = DG.previewPath(state, cell.c, cell.r);
    }

    lastWaveCanPlaceCheckMs = nowMs;
    previewCache = {
      c: cell.c,
      r: cell.r,
      towerId: selectedTowerId,
      canPlace: check,
      path: path,
      range: getTowerRange(selectedTowerId, 1),
      gold: state.gold,
      phase: state.phase,
      towerCount: towerCount,
      pathLen: pathLen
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
      var diff = (pv.path && state.path) ? (pv.path.length - state.path.length) : 0;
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
      dom['insp-reason'].classList.add('hidden');
      dom['insp-reason'].textContent = '';
      dom['control-dock'].classList.remove('has-inspector');
      if (wasVisible) syncLayout();
      return;
    }

    var spec = getTowerSpec(tw.kind);
    var mods = getMods();
    inspectorDisabledCache = tw.disabledMs > 0;
    var bodySig = tw.uid + '|' + tw.kind + '|' + tw.level + '|' + (inspectorDisabledCache ? 1 : 0) + '|' + cachedDeckSig;

    panel.classList.remove('hidden');
    dom['control-dock'].classList.add('has-inspector');

    if (bodySig !== inspectorBodySig) {
      inspectorBodySig = bodySig;
      var lvData = (mods && mods.towers && mods.towers[tw.kind] && mods.towers[tw.kind][tw.level - 1])
        || (spec && spec.levels && spec.levels[tw.level - 1])
        || {};

      dom['insp-icon'].textContent = spec ? spec.icon : '?';
      dom['insp-name'].textContent = spec ? spec.name : tw.kind;
      dom['insp-level'].textContent = tw.kind === 'wall' ? '방벽' : ('Lv.' + tw.level);

      var airText = spec ? (spec.hitsAir ? '대공 가능' : (tw.kind === 'wall' ? '경로 차단' : '지상 전용')) : '';
      var elemText = spec && ELEMENT_LABEL[spec.element] ? ELEMENT_LABEL[spec.element] : '';
      var statusText = inspectorDisabledCache ? ' · 저주(멈춤)' : '';
      dom['insp-meta'].textContent = (elemText ? elemText + ' · ' : '') + airText + statusText;

      var statsHtml = [];
      if (tw.kind === 'wall') {
        statsHtml.push('<div class="inspector-stat-item"><span>역할</span><strong>길 비틀기</strong></div>');
      } else {
        statsHtml.push('<div class="inspector-stat-item"><span>피해</span><strong>' + Math.round((lvData.damage || 0) * 10) / 10 + '</strong></div>');
        statsHtml.push('<div class="inspector-stat-item"><span>사거리</span><strong>' + (lvData.range || 0).toFixed(1) + '칸</strong></div>');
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

  // 결과 화면 (판마다 한 번만 DG.Meta.recordRun 호출)
  function showResultScreen() {
    if (!state) return;
    var won = state.phase === 'won';

    if (!runRecorded) {
      var bossCount = (state.stats && Array.isArray(state.stats.bossesDefeated))
        ? state.stats.bossesDefeated.length
        : 0;
      var runResult = {
        wavesCleared: state.stats ? state.stats.wavesCleared : 0,
        kills: state.stats ? state.stats.kills : 0,
        won: won,
        bossesDefeated: bossCount
      };
      lastRunReward = DG.Meta.runReward(runResult);
      save = DG.Meta.recordRun(save, runResult);
      persistSave();
      runRecorded = true;
    }

    dom['screen-cards'].classList.add('hidden');
    dom['screen-pause'].classList.add('hidden');
    dom['screen-result'].classList.remove('hidden');

    dom['result-seal'].textContent = won ? '여명 · 승리' : '함락 · 패배';
    dom['result-title'].textContent = won ? '새벽이 밝았다' : '성문이 무너졌다';
    dom['result-quote'].textContent = won
      ? '새벽이 왔다. 성문은 무사하다.'
      : '성문이 무너졌다. 다음 밤을 준비하라.';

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
    dom['res-total-coins'].textContent = '(보유 ' + save.coins + ')';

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

    var pLen = Array.isArray(state.path) ? state.path.length : 0;
    if (force || pLen !== hudCache.pathLen) {
      dom['path-len-label'].textContent = '경로 ' + pLen + '칸';
      hudCache.pathLen = pLen;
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
    dom['btn-start'].addEventListener('click', startNewGame);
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

    dom['btn-shop-close'].addEventListener('click', function () {
      if (shopReturnTo === 'result' && state) {
        dom['screen-shop'].classList.add('hidden');
        dom['hud-layer'].classList.remove('hidden');
        dom['screen-result'].classList.remove('hidden');
        screen = 'game';
        dom['res-total-coins'].textContent = '(보유 ' + save.coins + ')';
        syncOverlayInert(dom['btn-retry']);
        syncLayout();
      } else {
        showTitleScreen();
      }
    });
    dom['btn-shop-start'].addEventListener('click', startNewGame);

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
    dom['btn-pause-restart'].addEventListener('click', startNewGame);
    dom['btn-pause-title'].addEventListener('click', showTitleScreen);

    dom['btn-retry'].addEventListener('click', startNewGame);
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

    if (renderer) {
      renderer.updateVisuals(dtMs / 1000, state);

      var overlay = null;
      if (screen === 'game' && state) {
        var selTw = findTowerByUid(selectedTowerUid);
        overlay = {
          preview: getActivePreview(),
          showGrid: !!(selectedTowerId || pendingCell) && (state.phase === 'build' || state.phase === 'wave'),
          selectedTower: selTw,
          selectedRange: selTw ? getTowerRange(selTw.kind, selTw.level) : 0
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
