(function (global) {
  'use strict';

  var SAVE_STORAGE_KEY = 'dochi-forest-save-v1';

  function formatClock(minutes) {
    var m = Math.max(0, Math.floor(Number(minutes) || 0));
    var total = (20 * 60 + m) % (24 * 60);
    var hh = Math.floor(total / 60);
    var mm = total % 60;
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }

  function detectMissingFiles() {
    var DF = global.DF;
    var missing = [];
    if (!DF || !DF.DATA || typeof DF.DATA !== 'object') {
      missing.push('game-data.js');
    }
    if (
      !DF ||
      typeof DF.createGame !== 'function' ||
      typeof DF.step !== 'function' ||
      typeof DF.chooseUpgrade !== 'function'
    ) {
      missing.push('game-core.js');
    }
    if (
      !DF ||
      !DF.Skills ||
      !Array.isArray(DF.Skills.LIST) ||
      !Array.isArray(DF.Skills.EVOLUTIONS)
    ) {
      missing.push('skills.js');
    }
    if (
      !DF ||
      !DF.Meta ||
      typeof DF.Meta.decode !== 'function' ||
      typeof DF.Meta.encode !== 'function' ||
      typeof DF.Meta.bonuses !== 'function' ||
      typeof DF.Meta.buy !== 'function' ||
      typeof DF.Meta.cost !== 'function' ||
      typeof DF.Meta.runReward !== 'function' ||
      typeof DF.Meta.recordRun !== 'function' ||
      !Array.isArray(DF.Meta.UPGRADES)
    ) {
      missing.push('meta.js');
    }
    if (!DF || typeof DF.createRenderer !== 'function') {
      missing.push('render.js');
    }
    return missing;
  }

  function init() {
    var canvas = document.getElementById('game-canvas');
    var hudEl = document.getElementById('hud');
    var screenTitle = document.getElementById('screen-title');
    var screenShop = document.getElementById('screen-shop');
    var screenError = document.getElementById('screen-error');
    var modalLevelup = document.getElementById('modal-levelup');
    var modalPause = document.getElementById('modal-pause');
    var modalResult = document.getElementById('modal-result');

    var errorMessageEl = document.getElementById('error-message');
    var btnErrorReload = document.getElementById('btn-error-reload');
    btnErrorReload.addEventListener('click', function () {
      global.location.reload();
    });

    // 1. 필수 파일 누락 확인 (조용히 멈추지 않고 화면에 표시)
    var missing = detectMissingFiles();
    if (missing.length > 0) {
      errorMessageEl.textContent = missing.join(', ') + '를 찾을 수 없습니다.';
      screenError.classList.remove('hidden');
      if (global.DF && typeof global.DF.createRenderer === 'function') {
        var errRenderer = global.DF.createRenderer(canvas);
        errRenderer.renderTitleBackdrop(16);
      }
      return;
    }

    var DF = global.DF;
    var audio = typeof DF.createAudio === 'function'
      ? DF.createAudio()
      : {
          unlock: function () {},
          play: function () {},
          startBgm: function () {},
          stopBgm: function () {},
          toggleMute: function () { return false; },
          isMuted: function () { return false; },
          handleEvents: function () {}
        };
    var renderer = DF.createRenderer(canvas);

    // ==================== DOM 참조 캐시 ====================
    var hudXpFill = document.getElementById('hud-xp-fill');
    var hudLevel = document.getElementById('hud-level');
    var hudHpFill = document.getElementById('hud-hp-fill');
    var hudHpText = document.getElementById('hud-hp-text');
    var hudRevive = document.getElementById('hud-revive');
    var hudSkills = document.getElementById('hud-skills');
    var hudClock = document.getElementById('hud-clock');
    var hudKills = document.getElementById('hud-kills');
    var hudAcorns = document.getElementById('hud-acorns');
    var hudBoss = document.getElementById('hud-boss');
    var hudBossName = document.getElementById('hud-boss-name');
    var hudBossHpText = document.getElementById('hud-boss-hp-text');
    var hudBossFill = document.getElementById('hud-boss-fill');
    var hudBanner = document.getElementById('hud-banner');

    var titleAcorns = document.getElementById('title-acorns');
    var titleBest = document.getElementById('title-best');
    var shopAcorns = document.getElementById('shop-acorns');
    var shopGrid = document.getElementById('shop-grid');
    var shopMessage = document.getElementById('shop-message');

    var levelupTitle = document.getElementById('levelup-title');
    var levelupOptionsEl = document.getElementById('levelup-options');
    var pauseSummary = document.getElementById('pause-summary');

    var resultCard = document.getElementById('result-card');
    var resultIcon = document.getElementById('result-icon');
    var resultTitle = document.getElementById('result-title');
    var resultSubtitle = document.getElementById('result-subtitle');
    var resultTime = document.getElementById('result-time');
    var resultKills = document.getElementById('result-kills');
    var resultReward = document.getElementById('result-reward');
    var resultTotalAcorns = document.getElementById('result-total-acorns');
    var resultEvolutions = document.getElementById('result-evolutions');

    var btnStart = document.getElementById('btn-start');
    var btnShop = document.getElementById('btn-shop');
    var btnTitleMute = document.getElementById('btn-title-mute');
    var btnShopBack = document.getElementById('btn-shop-back');
    var btnShopStart = document.getElementById('btn-shop-start');
    var btnHudMute = document.getElementById('btn-hud-mute');
    var btnHudPause = document.getElementById('btn-hud-pause');
    var btnResume = document.getElementById('btn-resume');
    var btnPauseMute = document.getElementById('btn-pause-mute');
    var btnPauseTitle = document.getElementById('btn-pause-title');
    var btnRetry = document.getElementById('btn-retry');
    var btnResultShop = document.getElementById('btn-result-shop');
    var btnResultTitle = document.getElementById('btn-result-title');

    // ==================== 스킬 메타 조회 (DF.Skills에서만 읽기) ====================
    var skillById = Object.create(null);
    var evoByTo = Object.create(null);

    function indexSkills() {
      var list = DF.Skills.LIST || [];
      for (var i = 0; i < list.length; i++) {
        skillById[list[i].id] = list[i];
      }
      var evos = DF.Skills.EVOLUTIONS || [];
      for (var j = 0; j < evos.length; j++) {
        evoByTo[evos[j].to] = evos[j];
      }
    }

    indexSkills();

    function getSkillInfo(id) {
      if (skillById[id]) {
        return {
          name: skillById[id].name,
          icon: skillById[id].icon || '✨',
          evolved: false
        };
      }
      if (evoByTo[id]) {
        return {
          name: evoByTo[id].name,
          icon: evoByTo[id].icon || '🌟',
          evolved: true
        };
      }
      if (DF.Skills.HEAL && id === DF.Skills.HEAL.id) {
        return {
          name: DF.Skills.HEAL.name || '산딸기',
          icon: DF.Skills.HEAL.icon || '🍓',
          evolved: false
        };
      }
      return { name: String(id), icon: '✨', evolved: false };
    }

    // ==================== 저장 로드/저장 ====================
    var save = null;

    function loadSave() {
      var raw = null;
      try {
        raw = global.localStorage.getItem(SAVE_STORAGE_KEY);
      } catch (e) {
        raw = null;
      }
      save = DF.Meta.decode(raw);
    }

    function persistSave(nextSave) {
      save = nextSave;
      try {
        global.localStorage.setItem(SAVE_STORAGE_KEY, DF.Meta.encode(save));
      } catch (e) {
        // localStorage 차단 환경에서도 메모리 상으로 계속 동작
      }
    }

    loadSave();

    // ==================== 앱 상태 ====================
    var screen = 'title'; // 'title' | 'shop' | 'game'
    var state = null;
    var paused = false;
    var runRecorded = false;
    var levelUpShown = false;
    var resultShown = false;
    var bannerTimer = null;

    // HUD 캐시 (매 프레임 DOM 변경 최소화)
    var hudCache = {
      clock: '',
      level: -1,
      xpPct: -1,
      hpText: '',
      hpPct: -1,
      revives: -1,
      kills: -1,
      acorns: -1,
      skillsSig: '',
      bossVisible: false,
      bossName: '',
      bossHpText: '',
      bossPct: -1,
      bossEnraged: false
    };

    // ==================== 음소거 버튼 동기화 ====================
    function syncMuteButtons() {
      var muted = audio.isMuted();
      var icon = muted ? '🔇' : '🔊';
      btnTitleMute.textContent = icon;
      btnHudMute.textContent = icon;
      btnPauseMute.textContent = muted ? '🔇 소리 꺼짐' : '🔊 소리 켜짐';
    }

    syncMuteButtons();

    function onMuteClick() {
      audio.unlock();
      audio.toggleMute();
      syncMuteButtons();
    }

    btnTitleMute.addEventListener('click', onMuteClick);
    btnHudMute.addEventListener('click', onMuteClick);
    btnPauseMute.addEventListener('click', onMuteClick);

    // ==================== 배너 ====================
    function showBanner(text, variant, durationMs) {
      if (bannerTimer !== null) {
        global.clearTimeout(bannerTimer);
        bannerTimer = null;
      }
      hudBanner.textContent = text;
      hudBanner.className = 'hud-banner';
      if (variant === 'boss') hudBanner.classList.add('banner-boss');
      else if (variant === 'evolve') hudBanner.classList.add('banner-evolve');

      bannerTimer = global.setTimeout(function () {
        hudBanner.classList.add('hidden');
        bannerTimer = null;
      }, durationMs || 1800);
    }

    function clearBanner() {
      if (bannerTimer !== null) {
        global.clearTimeout(bannerTimer);
        bannerTimer = null;
      }
      hudBanner.classList.add('hidden');
    }

    // ==================== 화면 전환 ====================
    function hideAllOverlays() {
      screenTitle.classList.add('hidden');
      screenShop.classList.add('hidden');
      modalLevelup.classList.add('hidden');
      modalPause.classList.add('hidden');
      modalResult.classList.add('hidden');
    }

    function renderTitle() {
      titleAcorns.textContent = '🌰 ' + save.acorns;
      if (save.runs > 0 || (save.best && (save.best.minutes > 0 || save.best.kills > 0))) {
        var bestTime = formatClock(save.best ? save.best.minutes : 0);
        var bestKills = save.best ? save.best.kills : 0;
        titleBest.textContent = bestTime + ' · 🌱 ' + bestKills;
      } else {
        titleBest.textContent = '첫 밤에 도전해요!';
      }
    }

    function showTitle() {
      screen = 'title';
      state = null;
      paused = false;
      levelUpShown = false;
      resultShown = false;
      releaseJoystick();
      clearPressedKeys();
      clearBanner();
      audio.stopBgm();

      hudEl.classList.add('hidden');
      hideAllOverlays();
      renderTitle();
      screenTitle.classList.remove('hidden');
    }

    function renderShop() {
      shopAcorns.textContent = String(save.acorns);
      shopGrid.innerHTML = '';

      var upgrades = DF.Meta.UPGRADES;
      for (var i = 0; i < upgrades.length; i++) {
        (function (u) {
          var currentLv = (save.upgrades && save.upgrades[u.id]) || 0;
          var nextCost = DF.Meta.cost(save, u.id);
          var isMax = nextCost === null;
          var canAfford = !isMax && save.acorns >= nextCost;

          var card = document.createElement('div');
          card.className = 'shop-item';
          card.setAttribute('role', 'listitem');
          if (isMax) card.classList.add('is-max');
          else if (!canAfford) card.classList.add('is-unaffordable');

          var top = document.createElement('div');
          top.className = 'shop-item-top';

          var nameEl = document.createElement('h3');
          nameEl.className = 'shop-item-name';
          nameEl.textContent = u.name;

          var lvEl = document.createElement('span');
          lvEl.className = 'shop-item-level';
          lvEl.textContent = 'Lv.' + currentLv + ' / ' + u.maxLevel;

          top.appendChild(nameEl);
          top.appendChild(lvEl);

          var descEl = document.createElement('p');
          descEl.className = 'shop-item-desc';
          descEl.textContent = u.description;

          var pips = document.createElement('div');
          pips.className = 'shop-pips';
          for (var lv = 0; lv < u.maxLevel; lv++) {
            var pip = document.createElement('span');
            pip.className = lv < currentLv ? 'shop-pip is-filled' : 'shop-pip';
            pips.appendChild(pip);
          }

          var buyBtn = document.createElement('button');
          buyBtn.type = 'button';
          buyBtn.className = isMax ? 'btn btn-ghost shop-buy-btn' : 'btn btn-secondary shop-buy-btn';
          buyBtn.disabled = !canAfford;
          buyBtn.textContent = isMax ? '최고 레벨' : '🌰 ' + nextCost + ' 강화';

          buyBtn.addEventListener('click', function () {
            audio.unlock();
            var res = DF.Meta.buy(save, u.id);
            if (res && res.ok) {
              persistSave(res.save);
              audio.play('chest');
              shopMessage.textContent = u.name + ' 강화 완료! (Lv.' + res.save.upgrades[u.id] + ')';
              renderShop();
            } else if (res && res.reason === 'acorns') {
              shopMessage.textContent = '도토리가 조금 부족해요.';
            }
          });

          card.appendChild(top);
          card.appendChild(descEl);
          card.appendChild(pips);
          card.appendChild(buyBtn);
          shopGrid.appendChild(card);
        })(upgrades[i]);
      }
    }

    function showShop() {
      screen = 'shop';
      state = null;
      paused = false;
      levelUpShown = false;
      resultShown = false;
      releaseJoystick();
      clearPressedKeys();
      clearBanner();
      audio.stopBgm();

      hudEl.classList.add('hidden');
      hideAllOverlays();
      shopMessage.textContent = '도토리로 도치를 튼튼하게 키워 보세요.';
      renderShop();
      screenShop.classList.remove('hidden');
    }

    function resetHudCache() {
      hudCache.clock = '';
      hudCache.level = -1;
      hudCache.xpPct = -1;
      hudCache.hpText = '';
      hudCache.hpPct = -1;
      hudCache.revives = -1;
      hudCache.kills = -1;
      hudCache.acorns = -1;
      hudCache.skillsSig = '';
      hudCache.bossVisible = false;
      hudCache.bossName = '';
      hudCache.bossHpText = '';
      hudCache.bossPct = -1;
      hudCache.bossEnraged = false;
      hudBoss.classList.add('hidden');
      hudBoss.classList.remove('is-enraged');
    }

    function startGame() {
      audio.unlock();
      var bonuses = DF.Meta.bonuses(save);
      state = DF.createGame({ bonuses: bonuses });

      screen = 'game';
      paused = false;
      runRecorded = false;
      levelUpShown = false;
      resultShown = false;
      releaseJoystick();
      clearBanner();
      renderer.resetEffects();
      resetHudCache();

      hideAllOverlays();
      hudEl.classList.remove('hidden');
      updateHud(state);
      audio.startBgm();
    }

    // ==================== 일시정지 ====================
    function openPause() {
      if (screen !== 'game' || !state || state.phase !== 'playing' || paused) {
        return;
      }
      paused = true;
      releaseJoystick();
      clearPressedKeys();
      pauseSummary.textContent =
        formatClock(state.clock.minutes) +
        ' · Lv.' + state.player.level +
        ' · 🌱 ' + state.stats.kills;
      syncMuteButtons();
      modalPause.classList.remove('hidden');
    }

    function closePause() {
      if (!paused) return;
      paused = false;
      modalPause.classList.add('hidden');
    }

    function togglePause() {
      if (screen !== 'game' || !state || state.phase !== 'playing') return;
      if (paused) closePause();
      else openPause();
    }

    // ==================== 레벨업 카드 ====================
    function showLevelUp() {
      if (!state || !Array.isArray(state.levelUpOptions)) return;
      levelUpShown = true;
      releaseJoystick();
      clearPressedKeys();

      levelupTitle.textContent = '레벨 업! Lv.' + state.player.level;
      levelupOptionsEl.innerHTML = '';

      var opts = state.levelUpOptions;
      for (var i = 0; i < opts.length; i++) {
        (function (opt, idx) {
          var info = getSkillInfo(opt.id);
          var evolveInfo = opt.evolvesInto ? getSkillInfo(opt.evolvesInto) : null;
          var isHeal = DF.Skills.HEAL && opt.id === DF.Skills.HEAL.id;

          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'upgrade-card';
          if (opt.evolvesInto) {
            btn.classList.add('is-evolve-ready');
          }

          var keyBadge = document.createElement('span');
          keyBadge.className = 'upgrade-key';
          keyBadge.textContent = String(idx + 1);

          var iconEl = document.createElement('div');
          iconEl.className = 'upgrade-icon';
          iconEl.textContent = info.icon;

          var body = document.createElement('div');
          body.className = 'upgrade-card-body';

          var head = document.createElement('div');
          head.className = 'upgrade-card-head';

          var nameEl = document.createElement('span');
          nameEl.className = 'upgrade-name';
          nameEl.textContent = opt.name || info.name;

          var lvEl = document.createElement('span');
          lvEl.className = 'upgrade-level';
          lvEl.textContent = isHeal ? '회복' : 'Lv.' + opt.level;

          head.appendChild(nameEl);
          head.appendChild(lvEl);
          body.appendChild(head);

          if (opt.evolvesInto) {
            var evoBadge = document.createElement('span');
            evoBadge.className = 'upgrade-evolve-badge';
            evoBadge.textContent = evolveInfo
              ? '✨ 진화 가능! → ' + evolveInfo.name
              : '✨ 진화 가능!';
            body.appendChild(evoBadge);
          }

          var descEl = document.createElement('div');
          descEl.className = 'upgrade-desc';
          descEl.textContent = opt.description || '';
          body.appendChild(descEl);

          btn.appendChild(keyBadge);
          btn.appendChild(iconEl);
          btn.appendChild(body);

          btn.addEventListener('click', function () {
            chooseUpgradeOption(opt.id);
          });

          levelupOptionsEl.appendChild(btn);
        })(opts[i], i);
      }

      modalLevelup.classList.remove('hidden');
    }

    function chooseUpgradeOption(optionId) {
      if (!state || state.phase !== 'levelup') return;
      audio.unlock();
      var ok = DF.chooseUpgrade(state, optionId);
      if (!ok) return;

      audio.play('pickup');
      updateHud(state);

      if (state.phase === 'levelup') {
        // 연속 레벨업이면 새 선택지 표시
        showLevelUp();
      } else {
        levelUpShown = false;
        modalLevelup.classList.add('hidden');
        if (state.phase === 'won' || state.phase === 'lost') {
          showResult();
        }
      }
    }

    // ==================== 결과 화면 (판마다 recordRun 1회만) ====================
    function showResult() {
      if (!state || resultShown) return;
      resultShown = true;
      levelUpShown = false;
      paused = false;
      releaseJoystick();
      clearPressedKeys();
      renderer.resetEffects();
      audio.stopBgm();

      var won = state.phase === 'won';
      var runData = {
        acorns: state.stats.acorns,
        minutes: Math.floor(state.clock.minutes),
        kills: state.stats.kills,
        won: won
      };
      var reward = DF.Meta.runReward(runData);

      // 판마다 정확히 한 번만 저장에 반영
      if (!runRecorded) {
        runRecorded = true;
        persistSave(DF.Meta.recordRun(save, runData));
      }

      resultCard.classList.toggle('is-won', won);
      resultIcon.textContent = won ? '☀️' : '🌙';
      resultTitle.textContent = won
        ? '해가 떴다! 숲을 지켰어요'
        : '도치가 지쳤어요… 내일 밤 다시!';
      resultSubtitle.textContent = won
        ? '밤새 숲을 지켜낸 보너스 도토리도 챙겼어요!'
        : '모은 도토리로 상점에서 더 튼튼해질 수 있어요.';

      resultTime.textContent = formatClock(state.clock.minutes);
      resultKills.textContent = state.stats.kills + '마리';
      resultReward.textContent = '+' + reward + ' 🌰';
      resultTotalAcorns.textContent = save.acorns + ' 🌰';

      // 진화한 무기 표시 (DF.Skills.EVOLUTIONS에서 이름·아이콘 조회)
      resultEvolutions.innerHTML = '';
      var evos = (state.stats && Array.isArray(state.stats.evolutions)) ? state.stats.evolutions : [];
      if (evos.length === 0) {
        var empty = document.createElement('span');
        empty.className = 'evo-empty';
        empty.textContent = '이번 밤에는 진화한 무기가 없어요';
        resultEvolutions.appendChild(empty);
      } else {
        for (var i = 0; i < evos.length; i++) {
          var info = getSkillInfo(evos[i]);
          var chip = document.createElement('span');
          chip.className = 'evo-chip';
          chip.textContent = info.icon + ' ' + info.name;
          resultEvolutions.appendChild(chip);
        }
      }

      modalLevelup.classList.add('hidden');
      modalPause.classList.add('hidden');
      modalResult.classList.remove('hidden');
    }

    // ==================== HUD 갱신 (변경된 항목만 업데이트) ====================
    function updateHud(st) {
      if (!st) return;

      var clockStr = formatClock(st.clock.minutes);
      if (clockStr !== hudCache.clock) {
        hudCache.clock = clockStr;
        hudClock.textContent = clockStr;
      }

      var p = st.player;
      if (p.level !== hudCache.level) {
        hudCache.level = p.level;
        hudLevel.textContent = 'Lv.' + p.level;
      }

      var xpPct = p.xpNext > 0 ? Math.min(100, Math.round((p.xp / p.xpNext) * 1000) / 10) : 0;
      if (xpPct !== hudCache.xpPct) {
        hudCache.xpPct = xpPct;
        hudXpFill.style.width = xpPct + '%';
      }

      var hpCur = Math.max(0, Math.ceil(p.hp));
      var hpMax = Math.max(1, Math.ceil(p.maxHp));
      var hpPct = Math.min(100, Math.round((hpCur / hpMax) * 1000) / 10);
      var hpText = hpCur + ' / ' + hpMax;
      if (hpText !== hudCache.hpText) {
        hudCache.hpText = hpText;
        hudHpText.textContent = hpText;
      }
      if (hpPct !== hudCache.hpPct) {
        hudCache.hpPct = hpPct;
        hudHpFill.style.width = hpPct + '%';
      }

      var rev = p.revives || 0;
      if (rev !== hudCache.revives) {
        hudCache.revives = rev;
        if (rev > 0) {
          hudRevive.textContent = '🌿×' + rev;
          hudRevive.classList.remove('hidden');
        } else {
          hudRevive.classList.add('hidden');
        }
      }

      if (st.stats.kills !== hudCache.kills) {
        hudCache.kills = st.stats.kills;
        hudKills.textContent = String(st.stats.kills);
      }

      if (st.stats.acorns !== hudCache.acorns) {
        hudCache.acorns = st.stats.acorns;
        hudAcorns.textContent = String(st.stats.acorns);
      }

      // 보유 스킬 아이콘 줄 (변경 시에만 DOM 갱신)
      var skillIds = Object.keys(p.skills || {});
      var sigParts = [];
      for (var i = 0; i < skillIds.length; i++) {
        sigParts.push(skillIds[i] + ':' + p.skills[skillIds[i]]);
      }
      var sig = sigParts.join('|');
      if (sig !== hudCache.skillsSig) {
        hudCache.skillsSig = sig;
        hudSkills.innerHTML = '';
        for (var s = 0; s < skillIds.length; s++) {
          var sid = skillIds[s];
          var slv = p.skills[sid];
          var info = getSkillInfo(sid);
          var chip = document.createElement('div');
          chip.className = info.evolved ? 'hud-skill-chip is-evolved' : 'hud-skill-chip';
          chip.title = info.name + (info.evolved ? ' (진화)' : ' Lv.' + slv);
          chip.textContent = info.icon;

          var badge = document.createElement('span');
          badge.className = 'hud-skill-lv';
          badge.textContent = info.evolved ? '★' : String(slv);
          chip.appendChild(badge);
          hudSkills.appendChild(chip);
        }
      }

      // 보스 바
      var boss = st.boss;
      if (boss) {
        if (!hudCache.bossVisible) {
          hudCache.bossVisible = true;
          hudBoss.classList.remove('hidden');
        }
        var bName = boss.name || boss.kind;
        if (bName !== hudCache.bossName) {
          hudCache.bossName = bName;
          hudBossName.textContent = '👑 ' + bName;
        }
        var bHp = Math.max(0, Math.ceil(boss.hp));
        var bMax = Math.max(1, Math.ceil(boss.maxHp));
        var bText = bHp + ' / ' + bMax;
        if (bText !== hudCache.bossHpText) {
          hudCache.bossHpText = bText;
          hudBossHpText.textContent = bText;
        }
        var bPct = Math.min(100, Math.round((bHp / bMax) * 1000) / 10);
        if (bPct !== hudCache.bossPct) {
          hudCache.bossPct = bPct;
          hudBossFill.style.width = bPct + '%';
        }
        var enraged = !!boss.enraged;
        if (enraged !== hudCache.bossEnraged) {
          hudCache.bossEnraged = enraged;
          hudBoss.classList.toggle('is-enraged', enraged);
        }
      } else if (hudCache.bossVisible) {
        hudCache.bossVisible = false;
        hudCache.bossEnraged = false;
        hudBoss.classList.add('hidden');
        hudBoss.classList.remove('is-enraged');
      }
    }

    // ==================== 코어 이벤트 배너 처리 ====================
    function handleUiEvents(events) {
      if (!Array.isArray(events)) return;
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        if (!ev || !ev.type) continue;
        if (ev.type === 'boss') {
          showBanner('⚠️ 보스 출현! ' + (ev.name || ev.kind), 'boss', 2600);
        } else if (ev.type === 'evolve') {
          var evoInfo = getSkillInfo(ev.to);
          showBanner('✨ 진화! ' + evoInfo.name, 'evolve', 1500);
        } else if (ev.type === 'elite') {
          showBanner('👑 엘리트 괴물이 나타났어요!', 'boss', 2000);
        } else if (ev.type === 'revive') {
          showBanner('🌿 두 번째 기회! 도치가 다시 일어났어요!', 'evolve', 2000);
        } else if (ev.type === 'chest' && ev.result === 'reward') {
          showBanner('🎁 보물상자! 도토리 +10 · 체력 +30', 'evolve', 1800);
        }
      }
    }

    // ==================== 입력: 키보드 ====================
    var keysDown = Object.create(null);

    function clearPressedKeys() {
      var ks = Object.keys(keysDown);
      for (var i = 0; i < ks.length; i++) {
        keysDown[ks[i]] = false;
      }
    }

    global.addEventListener('keydown', function (e) {
      audio.unlock();
      var code = e.code || '';
      var key = e.key || '';

      if (
        code === 'ArrowUp' || code === 'ArrowDown' ||
        code === 'ArrowLeft' || code === 'ArrowRight' ||
        code === 'Space'
      ) {
        if (screen === 'game') {
          e.preventDefault();
        }
      }

      // 일시정지 토글 (Esc / P)
      if (code === 'Escape' || code === 'KeyP' || key === 'p' || key === 'P') {
        if (screen === 'game' && state && state.phase === 'playing') {
          e.preventDefault();
          if (!e.repeat) {
            togglePause();
          }
        }
        return;
      }

      // 레벨업 카드 단축키 1~3
      if (screen === 'game' && state && state.phase === 'levelup') {
        var idx = -1;
        if (key === '1' || code === 'Digit1' || code === 'Numpad1') idx = 0;
        else if (key === '2' || code === 'Digit2' || code === 'Numpad2') idx = 1;
        else if (key === '3' || code === 'Digit3' || code === 'Numpad3') idx = 2;

        if (idx >= 0 && state.levelUpOptions && state.levelUpOptions[idx]) {
          e.preventDefault();
          if (!e.repeat) {
            chooseUpgradeOption(state.levelUpOptions[idx].id);
          }
        }
        return;
      }

      keysDown[code] = true;
      keysDown[key.toLowerCase()] = true;
    });

    global.addEventListener('keyup', function (e) {
      var code = e.code || '';
      var key = (e.key || '').toLowerCase();
      keysDown[code] = false;
      keysDown[key] = false;
    });

    // ==================== 입력: 터치 가상 조이스틱 ====================
    var joystick = {
      active: false,
      pointerId: null,
      originX: 0,
      originY: 0,
      knobX: 0,
      knobY: 0,
      maxRadius: 54,
      moveX: 0,
      moveY: 0
    };

    function releaseJoystick() {
      if (joystick.pointerId !== null && typeof canvas.releasePointerCapture === 'function') {
        try {
          canvas.releasePointerCapture(joystick.pointerId);
        } catch (err) {
          // ignore
        }
      }
      joystick.active = false;
      joystick.pointerId = null;
      joystick.moveX = 0;
      joystick.moveY = 0;
    }

    canvas.addEventListener('pointerdown', function (e) {
      audio.unlock();
      if (screen !== 'game' || paused || !state || state.phase !== 'playing') {
        return;
      }
      if (joystick.active) return;

      joystick.active = true;
      joystick.pointerId = e.pointerId;
      joystick.originX = e.clientX;
      joystick.originY = e.clientY;
      joystick.knobX = e.clientX;
      joystick.knobY = e.clientY;
      joystick.moveX = 0;
      joystick.moveY = 0;

      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (err) {
        // ignore
      }
    });

    function onPointerMove(e) {
      if (!joystick.active || e.pointerId !== joystick.pointerId) return;
      var dx = e.clientX - joystick.originX;
      var dy = e.clientY - joystick.originY;
      var dist = Math.hypot(dx, dy);
      var maxR = joystick.maxRadius;

      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
        dist = maxR;
      }
      joystick.knobX = joystick.originX + dx;
      joystick.knobY = joystick.originY + dy;

      if (dist < 6) {
        joystick.moveX = 0;
        joystick.moveY = 0;
      } else {
        joystick.moveX = dx / maxR;
        joystick.moveY = dy / maxR;
      }
    }

    function onPointerEnd(e) {
      if (!joystick.active || e.pointerId !== joystick.pointerId) return;
      releaseJoystick();
    }

    global.addEventListener('pointermove', onPointerMove, { passive: true });
    global.addEventListener('pointerup', onPointerEnd);
    global.addEventListener('pointercancel', onPointerEnd);
    canvas.addEventListener('lostpointercapture', onPointerEnd);

    // 제스처 확대/우클릭 방지 (게임 캔버스 위)
    canvas.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });

    function readMoveInput() {
      var mx = 0;
      var my = 0;
      if (keysDown.ArrowLeft || keysDown.KeyA || keysDown.a) mx -= 1;
      if (keysDown.ArrowRight || keysDown.KeyD || keysDown.d) mx += 1;
      if (keysDown.ArrowUp || keysDown.KeyW || keysDown.w) my -= 1;
      if (keysDown.ArrowDown || keysDown.KeyS || keysDown.s) my += 1;

      if (joystick.active) {
        mx += joystick.moveX;
        my += joystick.moveY;
      }

      if (mx < -1) mx = -1;
      else if (mx > 1) mx = 1;
      if (my < -1) my = -1;
      else if (my > 1) my = 1;

      return { moveX: mx, moveY: my };
    }

    // ==================== 버튼 연결 ====================
    btnStart.addEventListener('click', startGame);
    btnShop.addEventListener('click', function () {
      audio.unlock();
      showShop();
    });
    btnShopBack.addEventListener('click', function () {
      audio.unlock();
      showTitle();
    });
    btnShopStart.addEventListener('click', startGame);
    btnHudPause.addEventListener('click', function () {
      audio.unlock();
      togglePause();
    });
    btnResume.addEventListener('click', function () {
      audio.unlock();
      closePause();
    });
    btnPauseTitle.addEventListener('click', function () {
      audio.unlock();
      showTitle();
    });
    btnRetry.addEventListener('click', startGame);
    btnResultShop.addEventListener('click', function () {
      audio.unlock();
      showShop();
    });
    btnResultTitle.addEventListener('click', function () {
      audio.unlock();
      showTitle();
    });

    // ==================== 화면 크기·회전·탭 숨김 대응 ====================
    global.addEventListener('resize', function () {
      releaseJoystick();
      renderer.resize();
    });
    global.addEventListener('orientationchange', function () {
      releaseJoystick();
      renderer.resize();
      global.setTimeout(function () {
        releaseJoystick();
        renderer.resize();
      }, 120);
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        clearPressedKeys();
        releaseJoystick();
        if (screen === 'game' && state && state.phase === 'playing' && !paused) {
          openPause();
        }
      }
    });

    global.addEventListener('blur', function () {
      clearPressedKeys();
      releaseJoystick();
      if (screen === 'game' && state && state.phase === 'playing' && !paused) {
        openPause();
      }
    });

    // ==================== 메인 루프 ====================
    var lastTs = 0;

    function frame(ts) {
      if (!lastTs) lastTs = ts;
      var rawDt = ts - lastTs;
      lastTs = ts;
      var dtMs = rawDt > 0 ? Math.min(100, rawDt) : 0;

      if (screen === 'game' && state) {
        if (!paused && state.phase === 'playing') {
          var input = readMoveInput();
          var events = DF.step(state, input, dtMs);
          if (events && events.length > 0) {
            audio.handleEvents(events);
            renderer.handleEvents(events, state);
            handleUiEvents(events);
          }
          updateHud(state);

          if (state.phase === 'levelup' && !levelUpShown) {
            showLevelUp();
          } else if ((state.phase === 'won' || state.phase === 'lost') && !resultShown) {
            showResult();
          }
        }
        renderer.render(state, paused ? 0 : dtMs, joystick);
      } else {
        renderer.renderTitleBackdrop(dtMs);
      }

      global.requestAnimationFrame(frame);
    }

    showTitle();
    global.requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
