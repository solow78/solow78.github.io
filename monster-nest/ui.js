(function () {
  'use strict';

  window.MN = window.MN || {};

  const SAVE_KEY = 'monster-nest-save-v1';

  const REASON_TEXT = {
    gold: '골드 부족',
    full: '칸이 가득 참',
    stones: '행운석 부족',
    missing: '재료 부족',
    mythic: '신화는 팔 수 없음',
    count: '같은 몬스터 3마리 필요',
    max: '최고 단계입니다',
    empty: '빈 칸입니다',
    phase: '진행 중이 아닙니다',
    unknown: '알 수 없는 대상',
    bounds: '범위를 벗어났습니다',
    same: '같은 칸입니다'
  };

  const ENEMY_NAMES = {
    hound: '안개 들개',
    bat: '동굴 박쥐',
    beetle: '갑각 딱정벌레',
    troll: '이끼 트롤',
    boss_ogre: '오우거 족장',
    boss_scorpion: '전갈 여왕',
    boss_basilisk: '늪 바실리스크',
    boss_drake: '타락한 고룡'
  };

  // DOM 참조
  const dom = {};

  // 앱 상태 (코어 state는 절대 직접 수정하지 않음)
  let save = null;
  let bonuses = null;
  let state = null;
  let currentScreen = 'title'; // 'error' | 'title' | 'shop' | 'play' | 'result'
  let activeModal = null;      // null | 'gamble' | 'upgrade' | 'mythic' | 'pause'
  let paused = false;
  let speedMul = 1;            // 1 | 2
  let runRecorded = false;
  let lastReward = 0;

  // 선택 & 드래그 & 캐시
  let selectedSlot = null;
  let mergeableSlots = new Array(20).fill(false);
  let cachedMythicStatus = [];
  let derivedMap = null;
  let emptySlotCount = 20;
  let lastFocusedBeforeModal = null;
  let gambleRows = null;
  let upgradeRows = null;
  let mythicRows = null;

  const dragState = {
    active: false,
    dragging: false,
    pointerId: null,
    pointerType: 'mouse',
    fromSlot: null,
    hoverSlot: null,
    startClientX: 0,
    startClientY: 0,
    worldX: 0,
    worldY: 0
  };

  // 타이머 / 루프 / HUD Diff 캐시
  let rafId = 0;
  let lastFrameNow = 0;
  let toastTimer = 0;
  let bannerTimer = 0;
  let hudCache = Object.create(null);

  // ===================== 저장 (localStorage) =====================
  function loadSave() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(SAVE_KEY);
    } catch (_) {
      raw = null;
    }
    save = MN.Meta.decode(raw);
    bonuses = MN.Meta.bonuses(save);
  }

  function persistSave() {
    if (!save) return;
    try {
      window.localStorage.setItem(SAVE_KEY, MN.Meta.encode(save));
    } catch (_) {
      // 시크릿 모드·권한 제한 환경에서는 메모리로 계속 동작
    }
  }

  // ===================== 누락 모듈 검사 =====================
  function checkRequiredModules() {
    const missing = [];
    const hasData = Boolean(window.MN && MN.DATA);
    const hasUnits = Boolean(window.MN && MN.Units);
    if (!hasData) missing.push('game-data.js');
    if (!hasUnits) missing.push('units.js');
    if (!window.MN || !MN.Meta) missing.push('meta.js');
    if (hasData && hasUnits && (!window.MN || typeof MN.createGame !== 'function' || typeof MN.step !== 'function')) {
      missing.push('game-core.js');
    }
    if (!window.MN || !MN.Audio || typeof MN.Audio.init !== 'function') missing.push('audio.js');
    if (!window.MN || !MN.Render || typeof MN.Render.init !== 'function') missing.push('render.js');
    return missing;
  }

  function showErrorScreen(missingFiles) {
    currentScreen = 'error';
    dom.app.dataset.screen = 'error';
    dom.screenTitle.classList.add('hidden');
    dom.screenShop.classList.add('hidden');
    dom.screenPlay.classList.add('hidden');
    dom.screenResult.classList.add('hidden');
    dom.screenError.classList.remove('hidden');
    dom.errorMessage.textContent = missingFiles.join(', ') + '를 찾을 수 없습니다.';
  }

  // ===================== 헬퍼 =====================
  function getTierInfo(tierId) {
    const tiers = MN.Units.TIERS || [];
    for (let i = 0; i < tiers.length; i++) {
      if (tiers[i].id === tierId) return tiers[i];
    }
    return { id: tierId, name: tierId, color: '#d9d4c7', sell: 0 };
  }

  function getEnemyDisplayName(kind) {
    if (window.MN && MN.DATA) {
      if (MN.DATA.enemies && MN.DATA.enemies[kind] && MN.DATA.enemies[kind].name) {
        return MN.DATA.enemies[kind].name;
      }
      if (MN.DATA.bosses && MN.DATA.bosses[kind] && MN.DATA.bosses[kind].name) {
        return MN.DATA.bosses[kind].name;
      }
    }
    return ENEMY_NAMES[kind] || kind;
  }

  function formatPct(num) {
    const val = Math.round(num * 1000) / 10;
    return (Number.isInteger(val) ? String(val) : val.toFixed(1)) + '%';
  }

  function showToast(msg) {
    if (!msg) return;
    dom.toast.textContent = msg;
    dom.toast.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      dom.toast.classList.add('hidden');
    }, 1700);
  }

  function showReason(reason) {
    if (!reason) return;
    showToast(REASON_TEXT[reason] || String(reason));
  }

  function showBanner(sub, title, isDanger) {
    dom.bannerSub.textContent = sub || '';
    dom.bannerTitle.textContent = title || '';
    dom.eventBanner.classList.toggle('danger', Boolean(isDanger));
    dom.eventBanner.classList.remove('hidden');
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () {
      dom.eventBanner.classList.add('hidden');
    }, 2400);
  }

  function updateMuteButtons() {
    const muted = MN.Audio.isMuted();
    dom.btnTitleMute.textContent = muted ? '소리 꺼짐' : '소리 켜짐';
    dom.btnPauseMute.textContent = muted ? '소리 꺼짐' : '소리 켜짐';
    dom.btnMute.textContent = muted ? '무음' : '음';
    dom.btnMute.classList.toggle('active', muted);
  }

  // ===================== 화면 전환 =====================
  function switchScreen(next) {
    currentScreen = next;
    dom.app.dataset.screen = next;
    dom.screenError.classList.add('hidden');
    dom.screenTitle.classList.toggle('hidden', next !== 'title');
    dom.screenShop.classList.toggle('hidden', next !== 'shop');
    dom.screenPlay.classList.toggle('hidden', next !== 'play');
    dom.screenResult.classList.toggle('hidden', next !== 'result');

    if (next === 'title') {
      stopLoop();
      closeModal();
      paused = false;
      renderTitleView();
      MN.Audio.setBgmContext('title', 'bgm', 0);
    } else if (next === 'shop') {
      stopLoop();
      closeModal();
      paused = false;
      renderShopView();
      MN.Audio.setBgmContext('shop', 'bgm', 0);
    } else if (next === 'play') {
      MN.Render.resize();
      MN.Audio.setBgmContext('play', 'bgm', 0);
      startLoop();
    } else if (next === 'result') {
      stopLoop();
      closeModal();
      paused = false;
      MN.Audio.stopBgm();
    }
  }

  // ===================== 타이틀 & 상점 =====================
  function renderTitleView() {
    dom.titleBestWaves.textContent = save.best.waves + '웨이브';
    dom.titleDust.textContent = String(save.dust);
    updateMuteButtons();
  }

  function renderShopView() {
    dom.shopDust.textContent = String(save.dust);
    const list = MN.Meta.UPGRADES || [];
    dom.shopList.innerHTML = '';

    for (let i = 0; i < list.length; i++) {
      const up = list[i];
      const level = (save.upgrades && save.upgrades[up.id]) || 0;
      const cost = MN.Meta.cost(save, up.id);
      const isMax = cost === null;
      const canBuy = !isMax && save.dust >= cost;

      const card = document.createElement('div');
      card.className = 'shop-item';

      const top = document.createElement('div');
      top.className = 'shop-item-top';

      const nameEl = document.createElement('span');
      nameEl.className = 'shop-item-name';
      nameEl.textContent = up.name;

      const lvlEl = document.createElement('span');
      lvlEl.className = 'shop-item-lvl num';
      lvlEl.textContent = 'Lv.' + level + ' / ' + up.maxLevel;

      top.appendChild(nameEl);
      top.appendChild(lvlEl);

      const descEl = document.createElement('p');
      descEl.className = 'shop-item-desc';
      descEl.textContent = up.description;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn shop-item-btn ' + (canBuy ? 'btn-primary' : 'btn-secondary');
      btn.disabled = !canBuy;

      const leftSpan = document.createElement('span');
      leftSpan.textContent = isMax ? '최고 강화' : (canBuy ? '강화하기' : '별가루 부족');
      const rightSpan = document.createElement('span');
      rightSpan.className = 'num';
      rightSpan.textContent = isMax ? 'MAX' : ('별가루 ' + cost);
      btn.appendChild(leftSpan);
      btn.appendChild(rightSpan);

      btn.addEventListener('click', (function (upgradeId) {
        return function () {
          MN.Audio.unlock();
          const res = MN.Meta.buy(save, upgradeId);
          if (res && res.ok) {
            save = res.save;
            bonuses = MN.Meta.bonuses(save);
            persistSave();
            MN.Audio.playSfx('upgrade');
            renderShopView();
          }
        };
      })(up.id));

      card.appendChild(top);
      card.appendChild(descEl);
      card.appendChild(btn);
      dom.shopList.appendChild(card);
    }
  }

  // ===================== 게임 시작 & 캐시 갱신 =====================
  function startNewGame() {
    MN.Audio.unlock();
    bonuses = MN.Meta.bonuses(save);
    state = MN.createGame({ bonuses: bonuses });
    runRecorded = false;
    lastReward = 0;
    paused = false;
    speedMul = 1;
    selectedSlot = null;
    activeModal = null;
    hudCache = Object.create(null);
    dragState.active = false;
    dragState.dragging = false;
    dragState.fromSlot = null;
    dragState.hoverSlot = null;

    dom.btnSpeed.textContent = '1×';
    dom.btnSpeed.classList.remove('active');
    dom.eventBanner.classList.add('hidden');
    dom.toast.classList.add('hidden');
    dom.gambleFeedback.classList.add('hidden');

    MN.Render.resetEffects();
    recomputeDerived();
    recomputeBoardMeta();
    updateHud(true);
    updateNextWaveInfo();
    updateInspector();
    switchScreen('play');
  }

  // 강화 변경 시에만 derive 재계산
  function recomputeDerived() {
    if (!state) return;
    derivedMap = MN.Units.derive(state.upgrades, bonuses);
  }

  // 몬스터 구성이 바뀐 이벤트 직후에만 canMerge(20칸) & mythicStatus 재계산
  function recomputeBoardMeta() {
    if (!state) return;
    let empty = 0;
    for (let i = 0; i < 20; i++) {
      if (!state.slots[i]) {
        empty++;
        mergeableSlots[i] = false;
      } else {
        const res = MN.canMerge(state, i);
        mergeableSlots[i] = Boolean(res && res.ok);
      }
    }
    emptySlotCount = empty;

    cachedMythicStatus = MN.mythicStatus(state) || [];
    let readyCount = 0;
    for (let i = 0; i < cachedMythicStatus.length; i++) {
      if (cachedMythicStatus[i].ready) readyCount++;
    }
    if (readyCount > 0) {
      dom.mythicReadyBadge.textContent = String(readyCount);
      dom.mythicReadyBadge.classList.remove('hidden');
    } else {
      dom.mythicReadyBadge.classList.add('hidden');
    }

    if (selectedSlot !== null && !state.slots[selectedSlot]) {
      selectedSlot = null;
    }
    updateInspector();
    updateSummonButton(true);
    if (activeModal === 'mythic') renderMythicModal();
    if (activeModal === 'gamble') renderGambleModal();
  }

  // ===================== HUD & 정보 창 갱신 (Diff 기반) =====================
  function updateHud(force) {
    if (!state) return;

    const waveStr = state.wave + '/' + state.totalWaves;
    if (force || hudCache.wave !== waveStr) {
      hudCache.wave = waveStr;
      dom.hudWave.textContent = waveStr;
      updateNextWaveInfo();
    }

    const isBossAlive = Boolean(state.boss);
    const timerLabel = isBossAlive ? '제한' : '다음';
    if (force || hudCache.timerLabel !== timerLabel) {
      hudCache.timerLabel = timerLabel;
      dom.hudTimerLabel.textContent = timerLabel;
    }

    let timerSecStr = '-';
    if (isBossAlive) {
      timerSecStr = Math.max(0, Math.ceil(state.boss.timerMs / 1000)) + 's';
    } else if (state.nextWaveMs !== null && state.nextWaveMs !== undefined) {
      timerSecStr = Math.max(0, Math.ceil(state.nextWaveMs / 1000)) + 's';
    }
    if (force || hudCache.timerSec !== timerSecStr) {
      hudCache.timerSec = timerSecStr;
      dom.hudTimer.textContent = timerSecStr;
    }

    const enemyCount = state.enemies.length;
    const limit = state.enemyLimit || 100;
    const enemyStr = enemyCount + '/' + limit;
    if (force || hudCache.enemyStr !== enemyStr) {
      hudCache.enemyStr = enemyStr;
      dom.hudEnemies.textContent = enemyStr;
      const pct = Math.min(100, (enemyCount / limit) * 100);
      dom.hudEnemyFill.style.width = pct.toFixed(1) + '%';
      const isDanger = enemyCount > limit * 0.8;
      if (force || hudCache.enemyDanger !== isDanger) {
        hudCache.enemyDanger = isDanger;
        dom.hudEnemyWrap.classList.toggle('danger', isDanger);
      }
    }

    let goldChanged = false;
    let stonesChanged = false;
    let costChanged = false;
    if (force || hudCache.gold !== state.gold) {
      hudCache.gold = state.gold;
      dom.hudGold.textContent = String(state.gold);
      goldChanged = true;
    }
    if (force || hudCache.stones !== state.stones) {
      hudCache.stones = state.stones;
      dom.hudStones.textContent = String(state.stones);
      stonesChanged = true;
    }
    if (force || hudCache.summonCost !== state.summonCost) {
      hudCache.summonCost = state.summonCost;
      costChanged = true;
    }

    if (goldChanged || costChanged) {
      updateSummonButton(false);
    }
    if ((goldChanged || stonesChanged) && activeModal === 'upgrade') {
      renderUpgradeModal();
    }
    if (stonesChanged && activeModal === 'gamble') {
      renderGambleModal();
    }

    // 보스 바 갱신 (캔버스 밖 독립 행이므로 가시성 변경 시 판 재계산)
    if (state.boss) {
      const b = state.boss;
      if (force || !hudCache.bossVisible) {
        const wasVisible = Boolean(hudCache.bossVisible);
        hudCache.bossVisible = true;
        dom.bossBar.classList.remove('hidden');
        if (!wasVisible) MN.Render.resize();
      }
      if (force || hudCache.bossName !== b.name) {
        hudCache.bossName = b.name;
        dom.bossName.textContent = b.name || getEnemyDisplayName(b.kind);
      }
      const hpCur = Math.max(0, Math.ceil(b.hp));
      const hpMax = Math.max(1, Math.ceil(b.maxHp));
      const hpKey = hpCur + '/' + hpMax;
      if (force || hudCache.bossHpKey !== hpKey) {
        hudCache.bossHpKey = hpKey;
        dom.bossHpText.textContent = hpKey;
        dom.bossHpFill.style.width = ((hpCur / hpMax) * 100).toFixed(1) + '%';
      }
      const timeSec = Math.max(0, Math.ceil(b.timerMs / 1000)) + 's';
      const timePct = Math.max(0, Math.min(100, (b.timerMs / Math.max(1, b.timerTotalMs)) * 100));
      const timePctKey = timePct.toFixed(1);
      if (force || hudCache.bossTimeSec !== timeSec) {
        hudCache.bossTimeSec = timeSec;
        dom.bossTimerText.textContent = timeSec;
      }
      if (force || hudCache.bossTimePct !== timePctKey) {
        hudCache.bossTimePct = timePctKey;
        dom.bossTimeFill.style.width = timePctKey + '%';
      }
      const badgeKey = b.shieldMs > 0 ? 'shield' : (b.enraged ? 'enraged' : '');
      if (force || hudCache.bossBadge !== badgeKey) {
        hudCache.bossBadge = badgeKey;
        if (badgeKey === 'shield') {
          dom.bossStateBadge.textContent = '보호막';
          dom.bossStateBadge.classList.remove('hidden', 'enraged');
        } else if (badgeKey === 'enraged') {
          dom.bossStateBadge.textContent = '광폭화';
          dom.bossStateBadge.classList.remove('hidden');
          dom.bossStateBadge.classList.add('enraged');
        } else {
          dom.bossStateBadge.classList.add('hidden');
        }
      }
    } else if (force || hudCache.bossVisible) {
      const wasVisible = Boolean(hudCache.bossVisible);
      hudCache.bossVisible = false;
      dom.bossBar.classList.add('hidden');
      if (wasVisible) MN.Render.resize();
    }
  }

  function updateSummonButton(force) {
    if (!state) return;
    const cost = state.summonCost;
    const noSlot = emptySlotCount <= 0;
    const noGold = state.gold < cost;
    const disabled = noSlot || noGold || state.phase !== 'play';
    const subText = noSlot
      ? '칸이 가득 참'
      : (noGold ? '골드 부족' : 'Space · 빈 칸에 무작위 몬스터');

    const key = cost + '|' + disabled + '|' + subText;
    if (!force && hudCache.summonBtnKey === key) return;
    hudCache.summonBtnKey = key;

    dom.summonCost.textContent = cost + 'G';
    dom.summonSub.textContent = subText;
    dom.btnSummon.disabled = disabled;
  }

  function updateNextWaveInfo() {
    if (!state || typeof MN.wavePreview !== 'function') return;
    const next = MN.wavePreview(state);
    if (!next) {
      dom.nextWaveInfo.textContent = '마지막 웨이브 진행 중';
      return;
    }
    if (next.boss) {
      dom.nextWaveInfo.textContent = '다음 ' + next.wave + 'W: 보스 · ' + getEnemyDisplayName(next.boss);
    } else {
      const eliteTag = next.elite ? ' (엘리트 포함)' : '';
      dom.nextWaveInfo.textContent = '다음 ' + next.wave + 'W: ' + getEnemyDisplayName(next.kind) + ' ×' + next.count + eliteTag;
    }
  }

  function updateInspector() {
    if (!state || selectedSlot === null || !state.slots[selectedSlot]) {
      dom.inspectorEmpty.classList.remove('hidden');
      dom.inspectorUnit.classList.add('hidden');
      return;
    }

    const slotObj = state.slots[selectedSlot];
    const base = MN.Units.get(slotObj.id);
    if (!base) return;
    const cur = (derivedMap && derivedMap[slotObj.id]) || base;
    const tierInfo = getTierInfo(slotObj.tier);
    const mergeCheck = MN.canMerge(state, selectedSlot);

    dom.inspectorEmpty.classList.add('hidden');
    dom.inspectorUnit.classList.remove('hidden');

    dom.unitBadge.textContent = tierInfo.name;
    dom.unitBadge.style.color = tierInfo.color;
    dom.unitName.textContent = base.name;
    dom.unitName.style.color = tierInfo.color;
    dom.unitRole.textContent = base.role || '';
    dom.unitDesc.textContent = base.description || '';

    // 주요 수치 그리드
    const rows = [
      ['공격력', Math.round(cur.damage) + (base.dmgType === 'magic' ? ' (마법)' : ' (물리)')],
      ['공격주기', (base.cooldownMs / 1000).toFixed(2) + '초'],
      ['사거리', base.range + '칸']
    ];
    if (base.targets > 1) rows.push(['동시표적', base.targets + '마리']);
    if (base.splash > 0) rows.push(['범위', base.splash + '칸']);
    if (base.critChance > 0) rows.push(['치명타', Math.round(base.critChance * 100) + '% (×' + base.critMul + ')']);
    if (base.slowPct > 0) rows.push(['감속', Math.round(base.slowPct * 100) + '%']);
    if (base.stunMs > 0) rows.push(['기절', (base.stunMs / 1000).toFixed(1) + '초']);
    if (cur.poisonDps > 0) rows.push(['독 피해', Math.round(cur.poisonDps) + '/초']);
    if (base.armorShred > 0) rows.push(['방어깎기', '-' + base.armorShred]);
    if (base.bossMul > 1) rows.push(['보스배수', '×' + base.bossMul]);
    if (base.buffAtkSpd > 0) {
      rows.push(['공속버프', '+' + Math.round(base.buffAtkSpd * 100) + '% (' + (base.buffScope === 'all' ? '전체' : '인접') + ')']);
    }

    dom.unitStats.innerHTML = '';
    for (let i = 0; i < rows.length; i++) {
      const item = document.createElement('div');
      item.className = 'unit-stat-row';
      const k = document.createElement('span');
      k.className = 'unit-stat-k';
      k.textContent = rows[i][0];
      const v = document.createElement('span');
      v.className = 'unit-stat-v num';
      v.textContent = rows[i][1];
      item.appendChild(k);
      item.appendChild(v);
      dom.unitStats.appendChild(item);
    }

    // 합성 버튼 ("합성 (n/3)")
    if (mergeCheck.reason === 'max') {
      dom.btnMerge.textContent = '합성 불가';
      dom.btnMerge.disabled = true;
      dom.btnMerge.classList.remove('ready');
    } else {
      dom.btnMerge.textContent = '합성 (' + mergeCheck.count + '/3)';
      dom.btnMerge.disabled = !mergeCheck.ok;
      dom.btnMerge.classList.toggle('ready', Boolean(mergeCheck.ok));
    }

    // 판매 버튼 (MN.Units.TIERS에서 읽음)
    if (slotObj.tier === 'mythic' || tierInfo.sell <= 0) {
      dom.btnSell.textContent = '판매 불가';
      dom.btnSell.disabled = true;
    } else {
      dom.btnSell.textContent = '판매 +' + tierInfo.sell + 'G';
      dom.btnSell.disabled = false;
    }
  }

  // ===================== 드래그 취소 & 모달 (도박 / 강화 / 조합표 / 일시정지) =====================
  function cancelDrag() {
    if (dragState.active && dragState.pointerId !== null) {
      try {
        dom.canvas.releasePointerCapture(dragState.pointerId);
      } catch (_) {}
    }
    dragState.active = false;
    dragState.dragging = false;
    dragState.pointerId = null;
    dragState.fromSlot = null;
    dragState.hoverSlot = null;
  }

  function getActiveModalElement() {
    if (activeModal === 'gamble') return dom.modalGamble;
    if (activeModal === 'upgrade') return dom.modalUpgrade;
    if (activeModal === 'mythic') return dom.modalMythic;
    if (activeModal === 'pause') return dom.modalPause;
    return null;
  }

  function setPlayBackgroundInert(isInert) {
    if (dom.hud) dom.hud.inert = isInert;
    if (dom.bossBar) dom.bossBar.inert = isInert;
    if (dom.playMain) dom.playMain.inert = isInert;
  }

  function openModal(name) {
    if (currentScreen !== 'play') return;
    if (name !== 'pause' && paused) return;

    cancelDrag();

    if (!activeModal && document.activeElement && !dom.modalBackdrop.contains(document.activeElement)) {
      lastFocusedBeforeModal = document.activeElement;
      if (typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
    }

    activeModal = name;
    setPlayBackgroundInert(true);
    dom.modalBackdrop.classList.remove('hidden');
    dom.modalGamble.classList.toggle('hidden', name !== 'gamble');
    dom.modalUpgrade.classList.toggle('hidden', name !== 'upgrade');
    dom.modalMythic.classList.toggle('hidden', name !== 'mythic');
    dom.modalPause.classList.toggle('hidden', name !== 'pause');

    if (name === 'gamble') {
      dom.gambleFeedback.classList.add('hidden');
      renderGambleModal();
    }
    if (name === 'upgrade') renderUpgradeModal();
    if (name === 'mythic') renderMythicModal();
    if (name === 'pause') updateMuteButtons();

    const modalEl = getActiveModalElement();
    if (modalEl && typeof modalEl.focus === 'function') {
      modalEl.focus();
    }
  }

  function closeModal() {
    const hadModal = activeModal !== null;
    activeModal = null;
    setPlayBackgroundInert(false);
    dom.modalBackdrop.classList.add('hidden');
    dom.modalGamble.classList.add('hidden');
    dom.modalUpgrade.classList.add('hidden');
    dom.modalMythic.classList.add('hidden');
    dom.modalPause.classList.add('hidden');

    if (hadModal && lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
      if (!document.contains || document.contains(lastFocusedBeforeModal)) {
        lastFocusedBeforeModal.focus();
      }
    }
    lastFocusedBeforeModal = null;
  }

  function ensureGambleDom() {
    if (gambleRows) return;
    const options = MN.Units.GAMBLE || [];
    dom.gambleOptions.innerHTML = '';
    gambleRows = [];

    for (let i = 0; i < options.length; i++) {
      const opt = options[i];
      const tierInfo = getTierInfo(opt.tier);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn gamble-btn';

      const left = document.createElement('div');
      left.className = 'gamble-btn-left';

      const titleRow = document.createElement('div');
      titleRow.className = 'gamble-title-row';

      const nameEl = document.createElement('span');
      nameEl.className = 'gamble-tier-name';
      nameEl.style.color = tierInfo.color;
      nameEl.textContent = tierInfo.name + ' 등급 도박';
      titleRow.appendChild(nameEl);

      let pityEl = null;
      if (Number(opt.pity) > 0) {
        pityEl = document.createElement('span');
        pityEl.className = 'gamble-pity-tag num';
        titleRow.appendChild(pityEl);
      }

      const chEl = document.createElement('span');
      chEl.className = 'gamble-chance num';

      left.appendChild(titleRow);
      left.appendChild(chEl);

      const costEl = document.createElement('span');
      costEl.className = 'gamble-cost-tag num';
      costEl.textContent = '행운석 ' + opt.stones;

      btn.appendChild(left);
      btn.appendChild(costEl);

      btn.addEventListener('click', (function (tierId) {
        return function () {
          doGamble(tierId);
        };
      })(opt.tier));

      dom.gambleOptions.appendChild(btn);
      gambleRows.push({ opt: opt, tierInfo: tierInfo, btn: btn, pityEl: pityEl, chEl: chEl });
    }
  }

  function renderGambleModal() {
    if (!state) return;
    ensureGambleDom();

    const pityObj = state.gamblePity && typeof state.gamblePity === 'object' ? state.gamblePity : null;

    for (let i = 0; i < gambleRows.length; i++) {
      const row = gambleRows[i];
      const opt = row.opt;
      const pityMax = Number(opt.pity) || 0;
      const pityCur = pityObj ? (Number(pityObj[opt.tier]) || 0) : 0;
      const guaranteed = pityMax > 0 && pityCur >= pityMax;

      const chance = MN.Units.gambleChance(opt.tier, bonuses);
      const displayChance = guaranteed ? 1 : (chance != null ? chance : opt.chance);
      const canTry = !paused && state.phase === 'play' && state.stones >= opt.stones && emptySlotCount > 0;

      const borderColor = guaranteed ? '#ebb856' : (canTry ? row.tierInfo.color : '');
      if (row.btn.style.borderColor !== borderColor) row.btn.style.borderColor = borderColor;
      if (row.btn.disabled !== !canTry) row.btn.disabled = !canTry;
      row.btn.classList.toggle('guaranteed', guaranteed);

      if (row.pityEl) {
        const pityText = guaranteed
          ? ('다음 확정 · ' + pityCur + '/' + pityMax)
          : ('보정 ' + pityCur + '/' + pityMax);
        if (row.pityEl.textContent !== pityText) row.pityEl.textContent = pityText;
        row.pityEl.classList.toggle('guaranteed', guaranteed);
      }

      let chText;
      if (emptySlotCount <= 0) {
        chText = '칸이 가득 참';
      } else if (state.stones < opt.stones) {
        chText = '행운석 부족 · 성공률 ' + formatPct(displayChance);
      } else {
        chText = '성공 확률 ' + formatPct(displayChance);
      }
      if (row.chEl.textContent !== chText) row.chEl.textContent = chText;
    }
  }

  function ensureUpgradeDom() {
    if (upgradeRows) return;
    const tracks = MN.Units.UPGRADES || [];
    dom.upgradeList.innerHTML = '';
    upgradeRows = [];

    for (let i = 0; i < tracks.length; i++) {
      const tr = tracks[i];

      const row = document.createElement('div');
      row.className = 'upgrade-row';

      const info = document.createElement('div');
      info.className = 'upgrade-info';

      const titleLine = document.createElement('div');
      titleLine.className = 'upgrade-title-line';

      const nameEl = document.createElement('span');
      nameEl.className = 'upgrade-name';
      nameEl.textContent = tr.name;

      const lvlEl = document.createElement('span');
      lvlEl.className = 'upgrade-lvl num';

      titleLine.appendChild(nameEl);
      titleLine.appendChild(lvlEl);

      const descEl = document.createElement('p');
      descEl.className = 'upgrade-desc';
      descEl.textContent = tr.description;

      info.appendChild(titleLine);
      info.appendChild(descEl);

      let oddsChips = null;
      if (tr.id === 'luck') {
        const oddsWrap = document.createElement('div');
        oddsWrap.className = 'upgrade-odds num';
        const order = ['common', 'rare', 'epic', 'legend'];
        oddsChips = [];
        for (let k = 0; k < order.length; k++) {
          const tid = order[k];
          const tInfo = getTierInfo(tid);
          const chip = document.createElement('span');
          chip.className = 'odds-chip';
          chip.style.color = tInfo.color;
          oddsWrap.appendChild(chip);
          oddsChips.push({ tid: tid, name: tInfo.name, el: chip });
        }
        info.appendChild(oddsWrap);
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn upgrade-buy-btn num btn-secondary';
      btn.addEventListener('click', (function (trackId) {
        return function () {
          doUpgrade(trackId);
        };
      })(tr.id));

      row.appendChild(info);
      row.appendChild(btn);
      dom.upgradeList.appendChild(row);
      upgradeRows.push({ tr: tr, lvlEl: lvlEl, oddsChips: oddsChips, btn: btn });
    }
  }

  function renderUpgradeModal() {
    if (!state) return;
    ensureUpgradeDom();

    for (let i = 0; i < upgradeRows.length; i++) {
      const item = upgradeRows[i];
      const tr = item.tr;
      const level = (state.upgrades && state.upgrades[tr.id]) || 0;
      const costObj = MN.upgradeCost(state, tr.id);
      const isMax = costObj === null;
      const canAfford = !isMax && (
        costObj.currency === 'stones' ? state.stones >= costObj.cost : state.gold >= costObj.cost
      );

      const lvlText = 'Lv.' + level + '/' + tr.maxLevel;
      if (item.lvlEl.textContent !== lvlText) item.lvlEl.textContent = lvlText;

      if (item.oddsChips) {
        const odds = MN.Units.summonOdds(level, bonuses);
        for (let k = 0; k < item.oddsChips.length; k++) {
          const c = item.oddsChips[k];
          const txt = c.name + ' ' + formatPct(odds[c.tid] || 0);
          if (c.el.textContent !== txt) c.el.textContent = txt;
        }
      }

      const disabled = paused || state.phase !== 'play' || !canAfford;
      if (item.btn.disabled !== disabled) item.btn.disabled = disabled;
      item.btn.classList.toggle('btn-primary', canAfford);
      item.btn.classList.toggle('btn-secondary', !canAfford);

      const costText = isMax
        ? 'MAX'
        : (costObj.currency === 'stones' ? ('행운석 ' + costObj.cost) : (costObj.cost + 'G'));
      if (item.btn.textContent !== costText) item.btn.textContent = costText;
    }
  }

  function ensureMythicDom() {
    if (mythicRows) return;
    dom.mythicList.innerHTML = '';
    mythicRows = [];

    for (let i = 0; i < cachedMythicStatus.length; i++) {
      const st = cachedMythicStatus[i];
      const resUnit = MN.Units.get(st.result);

      const row = document.createElement('div');
      row.className = 'mythic-row';

      const top = document.createElement('div');
      top.className = 'mythic-top';

      const info = document.createElement('div');
      info.className = 'mythic-result-info';

      const nameEl = document.createElement('span');
      nameEl.className = 'mythic-name';
      nameEl.textContent = resUnit ? resUnit.name : st.result;

      const descEl = document.createElement('span');
      descEl.className = 'mythic-desc';
      descEl.textContent = resUnit ? ((resUnit.role ? '[' + resUnit.role + '] ' : '') + resUnit.description) : '';

      info.appendChild(nameEl);
      info.appendChild(descEl);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary';
      btn.addEventListener('click', (function (recipeId) {
        return function () {
          doCraftMythic(recipeId);
        };
      })(st.recipeId));

      top.appendChild(info);
      top.appendChild(btn);

      const ingWrap = document.createElement('div');
      ingWrap.className = 'mythic-ingredients';

      const ingRefs = [];
      for (let k = 0; k < st.ingredients.length; k++) {
        const ing = st.ingredients[k];
        const u = MN.Units.get(ing.id);
        const tInfo = u ? getTierInfo(u.tier) : { color: '#d9d4c7' };

        const pill = document.createElement('div');
        pill.className = 'ing-pill';

        const nm = document.createElement('span');
        nm.style.color = tInfo.color;
        nm.textContent = u ? u.name : ing.id;

        const mk = document.createElement('span');
        mk.className = 'ing-mark';

        pill.appendChild(nm);
        pill.appendChild(mk);
        ingWrap.appendChild(pill);
        ingRefs.push({ pill: pill, mk: mk, color: tInfo.color });
      }

      row.appendChild(top);
      row.appendChild(ingWrap);
      dom.mythicList.appendChild(row);
      mythicRows.push({ row: row, btn: btn, ingRefs: ingRefs });
    }
  }

  function renderMythicModal() {
    if (!state) return;
    ensureMythicDom();

    for (let i = 0; i < cachedMythicStatus.length && i < mythicRows.length; i++) {
      const st = cachedMythicStatus[i];
      const ref = mythicRows[i];

      ref.row.classList.toggle('ready', Boolean(st.ready));
      ref.btn.classList.toggle('btn-primary', Boolean(st.ready));
      ref.btn.classList.toggle('btn-secondary', !st.ready);
      const btnText = st.ready ? '조합' : '재료 부족';
      if (ref.btn.textContent !== btnText) ref.btn.textContent = btnText;
      const disabled = paused || state.phase !== 'play' || !st.ready;
      if (ref.btn.disabled !== disabled) ref.btn.disabled = disabled;

      for (let k = 0; k < st.ingredients.length && k < ref.ingRefs.length; k++) {
        const ing = st.ingredients[k];
        const ir = ref.ingRefs[k];
        ir.pill.classList.toggle('have', Boolean(ing.have));
        const bCol = ing.have ? ir.color : '';
        if (ir.pill.style.borderColor !== bCol) ir.pill.style.borderColor = bCol;
        const mCol = ing.have ? '#82d67e' : '#7c7568';
        if (ir.mk.style.color !== mCol) ir.mk.style.color = mCol;
        const mTxt = ing.have ? '보유' : '없음';
        if (ir.mk.textContent !== mTxt) ir.mk.textContent = mTxt;
      }
    }
  }

  // ===================== 코어 행동 호출 래퍼 (일시정지·창 열림 시 차단) =====================
  function canAct() {
    return currentScreen === 'play' && !paused && state && state.phase === 'play';
  }

  function doSummon() {
    MN.Audio.unlock();
    if (!canAct() || activeModal) return;
    const res = MN.summon(state);
    if (!res.ok) {
      showReason(res.reason);
      return;
    }
    handleEvents(res.events);
    updateHud(false);
  }

  function doMerge(slot) {
    MN.Audio.unlock();
    if (!canAct() || activeModal || slot === null) return;
    const res = MN.merge(state, slot);
    if (!res.ok) {
      showReason(res.reason);
      return;
    }
    handleEvents(res.events);
    updateHud(false);
  }

  function doSell(slot) {
    MN.Audio.unlock();
    if (!canAct() || activeModal || slot === null) return;
    const res = MN.sell(state, slot);
    if (!res.ok) {
      showReason(res.reason);
      return;
    }
    if (selectedSlot === slot) selectedSlot = null;
    handleEvents(res.events);
    updateHud(false);
  }

  function doSwap(a, b) {
    MN.Audio.unlock();
    if (!canAct() || activeModal) return;
    const res = MN.swap(state, a, b);
    if (!res.ok) {
      if (res.reason !== 'same' && res.reason !== 'empty') {
        showReason(res.reason);
      }
      return;
    }
    selectedSlot = null;
    handleEvents(res.events);
    updateHud(false);
  }

  function doGamble(tier) {
    MN.Audio.unlock();
    if (!canAct() || activeModal !== 'gamble') return;
    const res = MN.gamble(state, tier);
    if (!res.ok) {
      showReason(res.reason);
      return;
    }
    handleEvents(res.events);
    updateHud(false);
    if (activeModal === 'gamble') renderGambleModal();
  }

  function doUpgrade(trackId) {
    MN.Audio.unlock();
    if (!canAct() || activeModal !== 'upgrade') return;
    const res = MN.upgrade(state, trackId);
    if (!res.ok) {
      showReason(res.reason);
      return;
    }
    handleEvents(res.events);
    updateHud(false);
    if (activeModal === 'upgrade') renderUpgradeModal();
    updateInspector();
  }

  function doCraftMythic(recipeId) {
    MN.Audio.unlock();
    if (!canAct() || activeModal !== 'mythic') return;
    const res = MN.craftMythic(state, recipeId);
    if (!res.ok) {
      showReason(res.reason);
      return;
    }
    handleEvents(res.events);
    updateHud(false);
    closeModal();
  }

  // ===================== 이벤트 처리 =====================
  function handleEvents(events) {
    if (!events || events.length === 0) return;
    let boardChanged = false;
    let derivedChanged = false;
    let endPhase = null;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ev || !ev.type) continue;

      switch (ev.type) {
        case 'summon': {
          const summonedUnit = state && state.slots ? state.slots[ev.slot] : null;
          MN.Audio.playSfx('summon');
          setTimeout(function () {
            if (currentScreen === 'play') MN.Audio.playSfx('egg_crack');
          }, 190);
          MN.Render.triggerEggHatch(ev.slot, ev.tier, summonedUnit ? summonedUnit.uid : null);
          boardChanged = true;
          break;
        }

        case 'merge':
          MN.Audio.playSfx('merge');
          MN.Render.triggerBurstAtSlot(ev.slot, ev.tier, ev.tier === 'epic' || ev.tier === 'legend');
          boardChanged = true;
          break;

        case 'mythic': {
          const mu = MN.Units.get(ev.id);
          MN.Audio.playSfx('mythic');
          MN.Render.triggerBurstAtSlot(ev.slot, 'mythic', true);
          showBanner('신화 강림', mu ? mu.name : ev.id, false);
          boardChanged = true;
          break;
        }

        case 'gamble':
          if (ev.success) {
            const gu = MN.Units.get(ev.id);
            const tInfo = getTierInfo(ev.tier);
            MN.Audio.playSfx('gamble_win');
            MN.Render.triggerBurstAtSlot(ev.slot, ev.tier, true);
            dom.gambleFeedback.textContent = '성공! ' + tInfo.name + ' [' + (gu ? gu.name : ev.id) + '] 소환';
            dom.gambleFeedback.className = 'gamble-feedback win';
            boardChanged = true;
          } else {
            MN.Audio.playSfx('gamble_lose');
            MN.Render.triggerGambleSmoke();
            dom.gambleFeedback.textContent = '운이 없었다. 행운석만 사라졌다.';
            dom.gambleFeedback.className = 'gamble-feedback lose';
          }
          break;

        case 'upgrade':
          MN.Audio.playSfx('upgrade');
          derivedChanged = true;
          break;

        case 'sell':
          MN.Audio.playSfx('sell');
          boardChanged = true;
          break;

        case 'swap':
          boardChanged = true;
          break;

        case 'waveStart':
          MN.Audio.playSfx('wave');
          updateNextWaveInfo();
          break;

        case 'shot':
          MN.Render.triggerShotRecoil(ev.slot);
          break;

        case 'hit':
          MN.Render.onHit(ev.x, ev.y, ev.damage, Boolean(ev.crit));
          MN.Audio.playSfx(ev.crit ? 'crit' : 'hit');
          break;

        case 'kill': {
          const isBossKill = Boolean((MN.DATA && MN.DATA.bosses && MN.DATA.bosses[ev.kind]) ||
            (ev.kind && ev.kind.indexOf('boss_') === 0));
          MN.Render.onKill(ev.x, ev.y, ev.gold || 0, ev.stones || 0, isBossKill);
          MN.Audio.playSfx('kill');
          break;
        }

        case 'elite':
          MN.Audio.playSfx('wave');
          showBanner('엘리트 출현', getEnemyDisplayName(ev.kind), false);
          break;

        case 'boss':
          MN.Audio.playSfx('boss');
          MN.Audio.crossfadeToBoss();
          showBanner('보스 등장', ev.name || getEnemyDisplayName(ev.kind), true);
          break;

        case 'bossDown':
          MN.Audio.crossfadeToNormal();
          showBanner('보스 격퇴', (ev.stones ? '행운석 +' + ev.stones : '둥지가 버텨냈다'), false);
          break;

        case 'bossEscape':
          MN.Audio.playSfx('danger');
          MN.Audio.crossfadeToNormal();
          showBanner('보스 달아남', '무리가 몰려온다 (+' + (ev.added || 15) + ')', true);
          break;

        case 'petrify':
          showToast('몬스터가 석화됐다!');
          break;

        case 'danger':
          MN.Audio.playSfx('danger');
          break;

        case 'won':
          endPhase = 'won';
          break;

        case 'lost':
          endPhase = 'lost';
          break;
      }
    }

    if (derivedChanged) recomputeDerived();
    if (boardChanged) recomputeBoardMeta();

    if (endPhase) {
      enterResultScreen(endPhase === 'won');
    }
  }

  // ===================== 결과 화면 (판마다 한 번만 recordRun) =====================
  function enterResultScreen(won) {
    if (!state) return;

    if (!runRecorded) {
      runRecorded = true;
      const resultObj = {
        wavesCleared: state.stats.wavesCleared,
        kills: state.stats.kills,
        won: Boolean(won),
        bossesDefeated: Array.isArray(state.stats.bossesDefeated) ? state.stats.bossesDefeated.length : 0
      };
      lastReward = MN.Meta.runReward(resultObj);
      save = MN.Meta.recordRun(save, resultObj);
      bonuses = MN.Meta.bonuses(save);
      persistSave();
    }

    switchScreen('result');
    MN.Audio.playSfx(won ? 'won' : 'lost');

    dom.resultEyebrow.textContent = won ? '40웨이브 수비 완료' : '수비 실패';
    dom.resultTitle.textContent = won ? '둥지를 지켜냈다' : '둥지가 무너졌다';
    dom.resultFlavor.textContent = won
      ? '새벽 안개가 걷혔다. 둥지는 무사하다.'
      : '무리가 둥지를 덮쳤다.';
    dom.resultReward.textContent = '+' + lastReward;

    dom.resWaves.textContent = state.stats.wavesCleared + ' / ' + state.totalWaves;
    dom.resKills.textContent = String(state.stats.kills);
    dom.resBosses.textContent = String(state.stats.bossesDefeated.length);
    dom.resGamble.textContent = state.stats.gambles.wins + '/' + state.stats.gambles.tries;

    // 만든 신화 목록
    dom.resMythics.innerHTML = '';
    if (state.stats.mythics && state.stats.mythics.length > 0) {
      for (let i = 0; i < state.stats.mythics.length; i++) {
        const uid = state.stats.mythics[i];
        const u = MN.Units.get(uid);
        const tag = document.createElement('span');
        tag.className = 'result-tag';
        tag.style.color = '#ff9c95';
        tag.style.borderColor = '#e5483f';
        tag.textContent = u ? u.name : uid;
        dom.resMythics.appendChild(tag);
      }
    } else {
      dom.resMythics.textContent = '없음';
    }

    // 쓰러뜨린 보스 목록
    dom.resBossNames.innerHTML = '';
    if (state.stats.bossesDefeated && state.stats.bossesDefeated.length > 0) {
      for (let i = 0; i < state.stats.bossesDefeated.length; i++) {
        const bk = state.stats.bossesDefeated[i];
        const tag = document.createElement('span');
        tag.className = 'result-tag';
        tag.textContent = getEnemyDisplayName(bk);
        dom.resBossNames.appendChild(tag);
      }
    } else {
      dom.resBossNames.textContent = '없음';
    }
  }

  // ===================== 일시정지 =====================
  function setPaused(nextPaused) {
    if (currentScreen !== 'play' || !state || state.phase !== 'play') return;
    paused = Boolean(nextPaused);
    if (paused) {
      dragState.active = false;
      dragState.dragging = false;
      dragState.fromSlot = null;
      MN.Audio.setBgmContext('paused');
      openModal('pause');
    } else {
      if (activeModal === 'pause') closeModal();
      lastFrameNow = performance.now();
      MN.Audio.setBgmContext('play');
    }
  }

  function toggleSpeed() {
    MN.Audio.unlock();
    if (currentScreen !== 'play') return;
    speedMul = speedMul === 1 ? 2 : 1;
    dom.btnSpeed.textContent = speedMul + '×';
    dom.btnSpeed.classList.toggle('active', speedMul === 2);
  }

  // ===================== 게임 루프 =====================
  function startLoop() {
    stopLoop();
    lastFrameNow = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function loop(now) {
    rafId = 0;
    if (currentScreen !== 'play' || !state) return;

    const dtMs = Math.min(100, Math.max(0, now - lastFrameNow));
    lastFrameNow = now;

    if (!paused && state.phase === 'play') {
      const steps = speedMul === 2 ? 2 : 1;
      for (let s = 0; s < steps; s++) {
        if (state.phase !== 'play') break;
        const events = MN.step(state, dtMs);
        handleEvents(events);
      }
      if (currentScreen !== 'play') return;
      updateHud(false);
    }

    MN.Render.render(state, {
      selectedSlot: selectedSlot,
      mergeableSlots: mergeableSlots,
      derivedMap: derivedMap,
      dragging: dragState.dragging,
      dragFromSlot: dragState.fromSlot,
      hoverSlot: dragState.hoverSlot,
      dragX: dragState.worldX,
      dragY: dragState.worldY
    });

    rafId = requestAnimationFrame(loop);
  }

  // ===================== 캔버스 포인터 조작 (탭 선택/스왑 + PC 드래그) =====================
  function handleCanvasPointerDown(e) {
    MN.Audio.unlock();
    if (!canAct()) return;
    if (activeModal) return;

    const pt = MN.Render.clientToWorld(e.clientX, e.clientY);
    const slot = MN.Render.worldToSlot(pt.x, pt.y);

    dragState.active = true;
    dragState.dragging = false;
    dragState.pointerId = e.pointerId;
    dragState.pointerType = e.pointerType || 'mouse';
    dragState.fromSlot = (slot >= 0 && state.slots[slot]) ? slot : null;
    dragState.hoverSlot = slot >= 0 ? slot : null;
    dragState.startClientX = e.clientX;
    dragState.startClientY = e.clientY;
    dragState.worldX = pt.x;
    dragState.worldY = pt.y;

    try {
      dom.canvas.setPointerCapture(e.pointerId);
    } catch (_) {}
  }

  function handleCanvasPointerMove(e) {
    if (!dragState.active || e.pointerId !== dragState.pointerId) return;
    const pt = MN.Render.clientToWorld(e.clientX, e.clientY);
    dragState.worldX = pt.x;
    dragState.worldY = pt.y;
    const slot = MN.Render.worldToSlot(pt.x, pt.y);
    dragState.hoverSlot = slot >= 0 ? slot : null;

    if (!dragState.dragging && dragState.fromSlot !== null) {
      const dx = e.clientX - dragState.startClientX;
      const dy = e.clientY - dragState.startClientY;
      // PC 마우스는 10px, 터치는 실수 방지를 위해 20px 이상 끌었을 때 드래그 시작
      const threshold = dragState.pointerType === 'mouse' ? 10 : 20;
      if (dx * dx + dy * dy >= threshold * threshold) {
        dragState.dragging = true;
      }
    }
  }

  function handleCanvasPointerUp(e) {
    if (!dragState.active || e.pointerId !== dragState.pointerId) return;
    const wasDragging = dragState.dragging;
    const fromSlot = dragState.fromSlot;
    cancelDrag();

    if (!canAct() || activeModal) return;

    const pt = MN.Render.clientToWorld(e.clientX, e.clientY);
    const targetSlot = MN.Render.worldToSlot(pt.x, pt.y);

    if (wasDragging) {
      if (fromSlot !== null && targetSlot >= 0 && targetSlot !== fromSlot) {
        doSwap(fromSlot, targetSlot);
      }
      return;
    }

    // 탭 / 클릭 처리
    if (targetSlot < 0) {
      // 칸 밖 클릭 → 선택 해제
      if (selectedSlot !== null) {
        selectedSlot = null;
        updateInspector();
      }
      return;
    }

    if (selectedSlot === null) {
      // 몬스터가 있는 칸이면 선택
      if (state.slots[targetSlot]) {
        selectedSlot = targetSlot;
        updateInspector();
      }
      return;
    }

    if (selectedSlot === targetSlot) {
      // 같은 칸 다시 누름 → 선택 해제
      selectedSlot = null;
      updateInspector();
      return;
    }

    // 선택된 상태에서 다른 칸 누름 → 자리 바꾸기(빈 칸이면 옮기기)
    doSwap(selectedSlot, targetSlot);
  }

  function handleCanvasPointerCancel() {
    dragState.active = false;
    dragState.dragging = false;
    dragState.fromSlot = null;
    dragState.hoverSlot = null;
  }

  // ===================== 키보드 조작 =====================
  function handleKeyDown(e) {
    MN.Audio.unlock();
    if (currentScreen !== 'play') return;

    const key = e.key;
    const lower = key.toLowerCase();

    if (key === 'Escape') {
      e.preventDefault();
      if (activeModal && activeModal !== 'pause') {
        closeModal();
      } else {
        setPaused(!paused);
      }
      return;
    }

    if (lower === 'p') {
      e.preventDefault();
      if (activeModal && activeModal !== 'pause') closeModal();
      setPaused(!paused);
      return;
    }

    if (paused) return;

    if (key === ' ' || e.code === 'Space') {
      if (activeModal) {
        const modalEl = getActiveModalElement();
        if (!modalEl || !modalEl.contains(document.activeElement) || document.activeElement === modalEl) {
          e.preventDefault();
        }
        return;
      }
      e.preventDefault();
      doSummon();
    } else if (lower === 'm') {
      if (activeModal) return;
      if (selectedSlot !== null) doMerge(selectedSlot);
    } else if (lower === 'x') {
      if (activeModal) return;
      if (selectedSlot !== null) doSell(selectedSlot);
    } else if (lower === 'g') {
      if (activeModal === 'gamble') closeModal();
      else openModal('gamble');
    } else if (lower === 'u') {
      if (activeModal === 'upgrade') closeModal();
      else openModal('upgrade');
    } else if (lower === 'r') {
      if (activeModal === 'mythic') closeModal();
      else openModal('mythic');
    } else if (lower === 'f') {
      toggleSpeed();
    }
  }

  // ===================== DOM 바인딩 & 부트스트랩 =====================
  function cacheDom() {
    dom.app = document.getElementById('app');
    dom.screenError = document.getElementById('screen-error');
    dom.errorMessage = document.getElementById('error-message');
    dom.btnErrorReload = document.getElementById('btn-error-reload');

    dom.screenTitle = document.getElementById('screen-title');
    dom.titleBestWaves = document.getElementById('title-best-waves');
    dom.titleDust = document.getElementById('title-dust');
    dom.btnStartGame = document.getElementById('btn-start-game');
    dom.btnOpenShop = document.getElementById('btn-open-shop');
    dom.btnTitleMute = document.getElementById('btn-title-mute');

    dom.screenShop = document.getElementById('screen-shop');
    dom.shopDust = document.getElementById('shop-dust');
    dom.shopList = document.getElementById('shop-list');
    dom.btnShopBack = document.getElementById('btn-shop-back');
    dom.btnShopStart = document.getElementById('btn-shop-start');

    dom.screenPlay = document.getElementById('screen-play');
    dom.hud = document.getElementById('hud');
    dom.playMain = document.getElementById('play-main');
    dom.canvas = document.getElementById('game-canvas');
    dom.hudWave = document.getElementById('hud-wave');
    dom.hudTimerLabel = document.getElementById('hud-timer-label');
    dom.hudTimer = document.getElementById('hud-timer');
    dom.hudEnemyWrap = document.getElementById('hud-enemy-wrap');
    dom.hudEnemies = document.getElementById('hud-enemies');
    dom.hudEnemyFill = document.getElementById('hud-enemy-fill');
    dom.hudGold = document.getElementById('hud-gold');
    dom.hudStones = document.getElementById('hud-stones');
    dom.btnSpeed = document.getElementById('btn-speed');
    dom.btnMute = document.getElementById('btn-mute');
    dom.btnPause = document.getElementById('btn-pause');

    dom.bossBar = document.getElementById('boss-bar');
    dom.bossName = document.getElementById('boss-name');
    dom.bossStateBadge = document.getElementById('boss-state-badge');
    dom.bossTimerText = document.getElementById('boss-timer-text');
    dom.bossHpFill = document.getElementById('boss-hp-fill');
    dom.bossHpText = document.getElementById('boss-hp-text');
    dom.bossTimeFill = document.getElementById('boss-time-fill');

    dom.eventBanner = document.getElementById('event-banner');
    dom.bannerSub = document.getElementById('banner-sub');
    dom.bannerTitle = document.getElementById('banner-title');
    dom.toast = document.getElementById('toast');

    dom.inspectorEmpty = document.getElementById('inspector-empty');
    dom.nextWaveInfo = document.getElementById('next-wave-info');
    dom.inspectorUnit = document.getElementById('inspector-unit');
    dom.unitBadge = document.getElementById('unit-badge');
    dom.unitName = document.getElementById('unit-name');
    dom.unitRole = document.getElementById('unit-role');
    dom.unitDesc = document.getElementById('unit-desc');
    dom.unitStats = document.getElementById('unit-stats');
    dom.btnDeselect = document.getElementById('btn-deselect');
    dom.btnMerge = document.getElementById('btn-merge');
    dom.btnSell = document.getElementById('btn-sell');

    dom.btnOpenGamble = document.getElementById('btn-open-gamble');
    dom.btnOpenUpgrade = document.getElementById('btn-open-upgrade');
    dom.btnOpenMythic = document.getElementById('btn-open-mythic');
    dom.mythicReadyBadge = document.getElementById('mythic-ready-badge');
    dom.btnSummon = document.getElementById('btn-summon');
    dom.summonCost = document.getElementById('summon-cost');
    dom.summonSub = document.getElementById('summon-sub');

    dom.modalBackdrop = document.getElementById('modal-backdrop');
    dom.modalGamble = document.getElementById('modal-gamble');
    dom.gambleOptions = document.getElementById('gamble-options');
    dom.gambleFeedback = document.getElementById('gamble-feedback');

    dom.modalUpgrade = document.getElementById('modal-upgrade');
    dom.upgradeList = document.getElementById('upgrade-list');

    dom.modalMythic = document.getElementById('modal-mythic');
    dom.mythicList = document.getElementById('mythic-list');

    dom.modalPause = document.getElementById('modal-pause');
    dom.btnResume = document.getElementById('btn-resume');
    dom.btnPauseMute = document.getElementById('btn-pause-mute');
    dom.btnPauseTitle = document.getElementById('btn-pause-title');

    dom.screenResult = document.getElementById('screen-result');
    dom.resultEyebrow = document.getElementById('result-eyebrow');
    dom.resultTitle = document.getElementById('result-title');
    dom.resultFlavor = document.getElementById('result-flavor');
    dom.resultReward = document.getElementById('result-reward');
    dom.resWaves = document.getElementById('res-waves');
    dom.resKills = document.getElementById('res-kills');
    dom.resBosses = document.getElementById('res-bosses');
    dom.resGamble = document.getElementById('res-gamble');
    dom.resMythics = document.getElementById('res-mythics');
    dom.resBossNames = document.getElementById('res-boss-names');
    dom.btnResultTitle = document.getElementById('btn-result-title');
    dom.btnResultRetry = document.getElementById('btn-result-retry');
  }

  function bindEvents() {
    // 첫 사용자 입력 시 오디오 잠금 해제
    const unlockOnce = function () {
      MN.Audio.unlock();
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });

    // 모바일 길게 누르기 컨텍스트 메뉴 방지
    dom.app.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });

    dom.btnErrorReload.addEventListener('click', function () {
      window.location.reload();
    });

    // 타이틀
    dom.btnStartGame.addEventListener('click', startNewGame);
    dom.btnOpenShop.addEventListener('click', function () {
      MN.Audio.unlock();
      switchScreen('shop');
    });
    dom.btnTitleMute.addEventListener('click', function () {
      MN.Audio.unlock();
      MN.Audio.toggleMute();
      updateMuteButtons();
    });

    // 상점
    dom.btnShopBack.addEventListener('click', function () {
      MN.Audio.unlock();
      switchScreen('title');
    });
    dom.btnShopStart.addEventListener('click', startNewGame);

    // 플레이 HUD
    dom.btnSpeed.addEventListener('click', toggleSpeed);
    dom.btnMute.addEventListener('click', function () {
      MN.Audio.unlock();
      MN.Audio.toggleMute();
      updateMuteButtons();
    });
    dom.btnPause.addEventListener('click', function () {
      MN.Audio.unlock();
      setPaused(!paused);
    });

    // 조작 패널
    dom.btnSummon.addEventListener('click', doSummon);
    dom.btnDeselect.addEventListener('click', function () {
      selectedSlot = null;
      updateInspector();
    });
    dom.btnMerge.addEventListener('click', function () {
      if (selectedSlot !== null) doMerge(selectedSlot);
    });
    dom.btnSell.addEventListener('click', function () {
      if (selectedSlot !== null) doSell(selectedSlot);
    });
    dom.btnOpenGamble.addEventListener('click', function () {
      MN.Audio.unlock();
      if (activeModal === 'gamble') closeModal();
      else openModal('gamble');
    });
    dom.btnOpenUpgrade.addEventListener('click', function () {
      MN.Audio.unlock();
      if (activeModal === 'upgrade') closeModal();
      else openModal('upgrade');
    });
    dom.btnOpenMythic.addEventListener('click', function () {
      MN.Audio.unlock();
      if (activeModal === 'mythic') closeModal();
      else openModal('mythic');
    });

    // 모달 닫기
    const closeBtns = dom.modalBackdrop.querySelectorAll('.modal-close');
    for (let i = 0; i < closeBtns.length; i++) {
      closeBtns[i].addEventListener('click', closeModal);
    }
    dom.modalBackdrop.addEventListener('click', function (e) {
      if (e.target === dom.modalBackdrop && activeModal !== 'pause') {
        closeModal();
      }
    });

    // 일시정지 모달
    dom.btnResume.addEventListener('click', function () {
      MN.Audio.unlock();
      setPaused(false);
    });
    dom.btnPauseMute.addEventListener('click', function () {
      MN.Audio.unlock();
      MN.Audio.toggleMute();
      updateMuteButtons();
    });
    dom.btnPauseTitle.addEventListener('click', function () {
      MN.Audio.unlock();
      switchScreen('title');
    });

    // 결과 화면
    dom.btnResultTitle.addEventListener('click', function () {
      MN.Audio.unlock();
      switchScreen('title');
    });
    dom.btnResultRetry.addEventListener('click', startNewGame);

    // 캔버스 포인터
    dom.canvas.addEventListener('pointerdown', handleCanvasPointerDown);
    dom.canvas.addEventListener('pointermove', handleCanvasPointerMove);
    dom.canvas.addEventListener('pointerup', handleCanvasPointerUp);
    dom.canvas.addEventListener('pointercancel', handleCanvasPointerCancel);

    // 키보드
    window.addEventListener('keydown', handleKeyDown);

    // 탭 숨김 시 자동 일시정지
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && currentScreen === 'play' && !paused && state && state.phase === 'play') {
        setPaused(true);
      }
    });

    // 창 크기 / 회전 즉시 대응
    const handleResize = function () {
      MN.Render.resize();
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', function () {
      setTimeout(handleResize, 60);
    });
    if (typeof ResizeObserver === 'function' && dom.canvas.parentElement) {
      const ro = new ResizeObserver(handleResize);
      ro.observe(dom.canvas.parentElement);
    }
  }

  function bootstrap() {
    cacheDom();

    const missing = checkRequiredModules();
    if (missing.length > 0) {
      dom.btnErrorReload.addEventListener('click', function () {
        window.location.reload();
      });
      showErrorScreen(missing);
      return;
    }

    MN.Audio.init();
    MN.Render.init(dom.canvas);
    loadSave();
    bindEvents();
    switchScreen('title');
  }

  window.MN.UI = {
    bootstrap: bootstrap
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
