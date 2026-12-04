(function () {
  'use strict';

  var MUTE_STORAGE_KEY = 'dawn-gate-mute-v1';
  var MAX_CONCURRENT = 4;
  var MIN_RETRIGGER_MS = 28;

  var AudioCtx = window.AudioContext || window.webkitAudioContext || null;

  var ctx = null;
  var masterGain = null;
  var noiseBuffer = null;
  var unlocked = false;
  var muted = false;
  var paused = false;
  var bgmDesired = false;

  // 에셋 오디오 상태
  var BGM_VOLUME = 0.28;
  var BGM_FADE_MS = 1000;
  var assetPools = Object.create(null); // key -> { src, failed, instances: HTMLAudioElement[] }
  var bgmTracks = {
    normal: { key: 'bgm', audio: null, src: null, failed: false },
    boss:   { key: 'bgmBoss', audio: null, src: null, failed: false }
  };
  var bgmMode = 'normal';       // 요청된 모드 ('normal' | 'boss')
  var activeBgmTrack = 'normal'; // 현재 실제 재생 중인 트랙 ('normal' | 'boss')
  var bossNeedsReset = false;
  var bgmReqId = 0;
  var pendingBgmTarget = null;
  var bgmFadeTimer = null;
  var bgmFadeState = null;

  // 동시 재생 카운터 및 마지막 재생 시각
  var activeCounts = Object.create(null);
  var lastPlayMs = Object.create(null);

  function loadMutePref() {
    try {
      var v = localStorage.getItem(MUTE_STORAGE_KEY);
      if (v === '1' || v === 'true') muted = true;
    } catch (e) {
      // localStorage 사용 불가 시 무시
    }
  }

  function saveMutePref() {
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    } catch (e) {
      // 저장 실패 시 무시
    }
  }

  function getAssetSoundUrl(key) {
    if (!window.DG_ASSETS || !window.DG_ASSETS.sounds) return null;
    var url = window.DG_ASSETS.sounds[key];
    return typeof url === 'string' && url.length > 0 ? url : null;
  }

  function ensureContext() {
    if (!AudioCtx) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtx();
        masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(muted ? 0 : 1, ctx.currentTime);
        masterGain.connect(ctx.destination);
      } catch (e) {
        ctx = null;
        masterGain = null;
        return null;
      }
    }
    if (ctx && ctx.state === 'suspended') {
      try {
        ctx.resume();
      } catch (e) {
        // 무시
      }
    }
    return ctx;
  }

  function syncMasterGain() {
    if (!ctx || !masterGain) return;
    try {
      masterGain.gain.setValueAtTime(muted ? 0 : 1, ctx.currentTime);
    } catch (e) {
      // 무시
    }
  }

  function stopAllActiveAssetSfx() {
    var keys = Object.keys(assetPools);
    for (var i = 0; i < keys.length; i++) {
      var pool = assetPools[keys[i]];
      if (!pool || !Array.isArray(pool.instances)) continue;
      for (var j = 0; j < pool.instances.length; j++) {
        var inst = pool.instances[j];
        try {
          if (!inst.paused) {
            inst.pause();
            inst.currentTime = 0;
          }
        } catch (e) {
          // 무시
        }
      }
    }
  }

  function getNoiseBuffer(ac) {
    if (noiseBuffer && noiseBuffer.sampleRate === ac.sampleRate) return noiseBuffer;
    var len = Math.floor(ac.sampleRate * 0.8);
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buf;
    return buf;
  }

  function incActive(key, durationMs) {
    activeCounts[key] = (activeCounts[key] || 0) + 1;
    setTimeout(function () {
      activeCounts[key] = Math.max(0, (activeCounts[key] || 1) - 1);
    }, Math.max(40, durationMs));
  }

  function tryPlayAssetSfx(key, volume) {
    var url = getAssetSoundUrl(key);
    if (!url) return false;

    var pool = assetPools[key];
    if (!pool || pool.src !== url) {
      pool = { src: url, failed: false, instances: [] };
      assetPools[key] = pool;
    }
    if (pool.failed) return false;

    var chosen = null;
    var playingCount = 0;
    for (var i = 0; i < pool.instances.length; i++) {
      var inst = pool.instances[i];
      if (!inst.paused && !inst.ended) {
        playingCount++;
      } else if (!chosen) {
        chosen = inst;
      }
    }
    if (playingCount >= MAX_CONCURRENT) return true; // 동시 4개 제한 도달

    if (!chosen && pool.instances.length < MAX_CONCURRENT) {
      try {
        chosen = new Audio(url);
        chosen.preload = 'auto';
        pool.instances.push(chosen);
      } catch (e) {
        pool.failed = true;
        return false;
      }
    }
    if (!chosen) return true;

    // 첫 로드 실패 시 동일 요청을 무음 처리하지 않고 1회만 즉시 대체 합성음 재생
    var fallbackHandled = false;
    function fallbackOnce() {
      if (fallbackHandled) return;
      fallbackHandled = true;
      pool.failed = true;
      chosen.removeEventListener('error', onErr);
      if (!unlocked || muted) return;
      if ((activeCounts[key] || 0) >= MAX_CONCURRENT) return;
      playSynth(key);
    }

    function onErr() {
      fallbackOnce();
    }

    chosen.addEventListener('error', onErr, { once: true });

    try {
      chosen.volume = Math.max(0, Math.min(1, volume != null ? volume : 0.6));
      chosen.currentTime = 0;
      var p = chosen.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () {
          fallbackOnce();
        });
      }
      return true;
    } catch (e) {
      fallbackOnce();
      return true;
    }
  }

  // 수묵·조선 분위기의 절제된 Web Audio 합성음 (에셋 누락/실패 폴백)
  function playSynth(key) {
    if (muted) return;
    var ac = ensureContext();
    if (!ac || !masterGain) return;
    var now = ac.currentTime;
    var maxEndSec = 0.08;

    function tone(freq, endFreq, dur, type, gainVal, delay) {
      var d = delay || 0;
      var t0 = now + d;
      var endAt = d + dur + 0.02;
      if (endAt > maxEndSec) maxEndSec = endAt;
      var osc = ac.createOscillator();
      var g = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
      }
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gainVal, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }

    function noise(dur, filterType, freq, endFreq, gainVal, delay) {
      var d = delay || 0;
      var t0 = now + d;
      var endAt = d + dur + 0.02;
      if (endAt > maxEndSec) maxEndSec = endAt;
      var src = ac.createBufferSource();
      src.buffer = getNoiseBuffer(ac);
      var filt = ac.createBiquadFilter();
      filt.type = filterType || 'bandpass';
      filt.frequency.setValueAtTime(freq, t0);
      if (endFreq && endFreq !== freq) {
        filt.frequency.exponentialRampToValueAtTime(Math.max(60, endFreq), t0 + dur);
      }
      var g = ac.createGain();
      g.gain.setValueAtTime(gainVal, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filt);
      filt.connect(g);
      g.connect(masterGain);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    }

    switch (key) {
      case 'place':
        tone(175, 92, 0.11, 'triangle', 0.18, 0);
        noise(0.06, 'lowpass', 700, 260, 0.11, 0);
        break;
      case 'sell':
        tone(740, 740, 0.12, 'sine', 0.11, 0);
        tone(1110, 1080, 0.16, 'sine', 0.09, 0.06);
        break;
      case 'arrow':
        noise(0.08, 'highpass', 2400, 1100, 0.08, 0);
        tone(520, 260, 0.06, 'triangle', 0.06, 0);
        break;
      case 'cannon':
        tone(125, 34, 0.28, 'sine', 0.26, 0);
        noise(0.26, 'lowpass', 620, 120, 0.22, 0);
        break;
      case 'bell':
        tone(220, 218, 0.65, 'sine', 0.16, 0);
        tone(448, 444, 0.5, 'sine', 0.08, 0);
        tone(616, 610, 0.35, 'triangle', 0.05, 0);
        break;
      case 'splash':
        noise(0.18, 'bandpass', 1200, 420, 0.13, 0);
        tone(290, 150, 0.12, 'sine', 0.07, 0);
        break;
      case 'hit':
        tone(240, 110, 0.06, 'triangle', 0.09, 0);
        break;
      case 'kill':
        noise(0.14, 'bandpass', 900, 260, 0.1, 0);
        tone(310, 140, 0.13, 'sine', 0.08, 0);
        break;
      case 'leak':
        tone(110, 52, 0.32, 'sawtooth', 0.16, 0);
        tone(82, 46, 0.36, 'triangle', 0.18, 0.04);
        break;
      case 'wave':
        tone(110, 68, 0.26, 'sine', 0.22, 0);
        tone(146, 82, 0.32, 'triangle', 0.2, 0.15);
        noise(0.16, 'lowpass', 320, 120, 0.12, 0.15);
        break;
      case 'boss':
        tone(98, 65, 0.55, 'sawtooth', 0.14, 0);
        tone(147, 98, 0.6, 'triangle', 0.16, 0.12);
        tone(73, 55, 0.7, 'sine', 0.22, 0.22);
        break;
      case 'synergy':
        tone(330, 330, 0.36, 'triangle', 0.16, 0);
        tone(495, 495, 0.38, 'sine', 0.14, 0.04);
        tone(660, 655, 0.44, 'sine', 0.12, 0.08);
        noise(0.18, 'bandpass', 1600, 700, 0.09, 0);
        break;
      case 'card':
        noise(0.08, 'highpass', 1800, 2800, 0.07, 0);
        tone(392, 392, 0.16, 'sine', 0.11, 0.02);
        tone(523, 523, 0.22, 'sine', 0.1, 0.09);
        break;
      case 'won':
        tone(293.7, 293.7, 0.45, 'sine', 0.14, 0);
        tone(392.0, 392.0, 0.45, 'sine', 0.14, 0.16);
        tone(440.0, 440.0, 0.55, 'sine', 0.15, 0.32);
        tone(587.3, 587.3, 0.85, 'triangle', 0.16, 0.48);
        break;
      case 'lost':
        tone(220, 196, 0.5, 'triangle', 0.15, 0);
        tone(174.6, 146.8, 0.65, 'sine', 0.16, 0.24);
        tone(110, 82, 0.85, 'sine', 0.18, 0.52);
        break;
      default:
        tone(320, 240, 0.08, 'sine', 0.08, 0);
        break;
    }

    // 마지막 예약 노드가 끝난 뒤에만 동시 재생 슬롯 반환
    incActive(key, Math.ceil(maxEndSec * 1000) + 10);
  }

  function shouldPlayBgm() {
    return unlocked && !muted && !paused && bgmDesired;
  }

  function stopBgmFade() {
    if (bgmFadeTimer !== null) {
      clearInterval(bgmFadeTimer);
      bgmFadeTimer = null;
    }
    bgmFadeState = null;
  }

  function pauseTrack(mode) {
    var tr = bgmTracks[mode];
    if (!tr || !tr.audio) return;
    try {
      if (!tr.audio.paused) tr.audio.pause();
    } catch (e) {}
  }

  function setTrackVolume(audioEl, vol) {
    if (!audioEl) return;
    var v = vol < 0 ? 0 : (vol > 1 ? 1 : vol);
    try {
      audioEl.volume = v;
    } catch (e) {}
  }

  function isTrackPlaying(mode) {
    var tr = bgmTracks[mode];
    return !!(tr && tr.audio && !tr.failed && !tr.audio.paused);
  }

  function ensureBgmTrack(mode) {
    var tr = bgmTracks[mode];
    if (!tr) return null;
    var url = getAssetSoundUrl(tr.key);
    if (!url || tr.failed) return null;

    if (tr.audio) {
      return tr.audio;
    }

    try {
      var a = new Audio(url);
      a.loop = true;
      a.preload = 'auto';
      a.volume = 0;
      a.addEventListener('error', function () {
        tr.failed = true;
        try { a.pause(); } catch (e) {}
        if (mode === 'boss') {
          handleBossTrackFailed();
        }
      });
      tr.audio = a;
      tr.src = url;
      return a;
    } catch (e) {
      tr.failed = true;
      return null;
    }
  }

  function getEffectiveBgmMode() {
    if (bgmMode === 'boss') {
      var bossUrl = getAssetSoundUrl('bgmBoss');
      if (bossUrl && !bgmTracks.boss.failed) {
        return 'boss';
      }
    }
    return 'normal';
  }

  function restoreNormalAfterBossFailure() {
    stopBgmFade();
    pendingBgmTarget = null;
    pauseTrack('boss');
    if (bgmTracks.boss.audio) setTrackVolume(bgmTracks.boss.audio, 0);
    activeBgmTrack = 'normal';
    if (!shouldPlayBgm()) return;

    var normalAudio = ensureBgmTrack('normal');
    if (!normalAudio) return;
    setTrackVolume(normalAudio, BGM_VOLUME);
    if (normalAudio.paused) {
      var myReq = ++bgmReqId;
      playTrackChecked(normalAudio, bgmTracks.normal, 'normal', myReq, null, null);
    }
  }

  function handleBossTrackFailed() {
    bgmReqId++;
    restoreNormalAfterBossFailure();
  }

  function playTrackChecked(audioEl, track, mode, reqId, onConfirmed, onRejected) {
    if (!audioEl) {
      if (onRejected) onRejected(null);
      return;
    }
    function handleConfirm() {
      if (reqId !== bgmReqId || !shouldPlayBgm()) {
        // 오래된 요청이 뒤늦게 완료된 경우, 현재 활성/목표 트랙이 아니면 즉시 정지
        var keep = shouldPlayBgm() && (
          activeBgmTrack === mode ||
          pendingBgmTarget === mode ||
          (bgmFadeState && (bgmFadeState.to === mode || bgmFadeState.from === mode))
        );
        if (!keep) {
          pauseTrack(mode);
          setTrackVolume(audioEl, 0);
        }
        return;
      }
      if (onConfirmed) onConfirmed();
    }
    function handleReject(err) {
      if (err && err.name === 'NotSupportedError') {
        track.failed = true;
      }
      if (reqId !== bgmReqId) return;
      pauseTrack(mode);
      setTrackVolume(audioEl, 0);
      if (onRejected) onRejected(err);
    }
    try {
      var p = audioEl.play();
      if (p && typeof p.then === 'function') {
        p.then(handleConfirm, handleReject);
      } else {
        handleConfirm();
      }
    } catch (e) {
      handleReject(e);
    }
  }

  function stepBgmFade() {
    if (!bgmFadeState || bgmFadeState.reqId !== bgmReqId) {
      stopBgmFade();
      return;
    }
    if (!shouldPlayBgm()) {
      stopBgmFade();
      pauseTrack('normal');
      pauseTrack('boss');
      return;
    }

    var nowMs = performance.now ? performance.now() : Date.now();
    var t = Math.min(1, Math.max(0, (nowMs - bgmFadeState.startMs) / bgmFadeState.durationMs));
    var fromTr = bgmTracks[bgmFadeState.from];
    var toTr = bgmTracks[bgmFadeState.to];

    if (fromTr && fromTr.audio) {
      setTrackVolume(fromTr.audio, bgmFadeState.fromStartVol * (1 - t));
    }
    if (toTr && toTr.audio) {
      setTrackVolume(toTr.audio, bgmFadeState.toStartVol + (BGM_VOLUME - bgmFadeState.toStartVol) * t);
    }

    if (t >= 1) {
      if (fromTr && fromTr.audio) {
        setTrackVolume(fromTr.audio, 0);
        pauseTrack(bgmFadeState.from);
      }
      if (toTr && toTr.audio) {
        setTrackVolume(toTr.audio, BGM_VOLUME);
      }
      stopBgmFade();
    }
  }

  function startBgmCrossfade(fromMode, toMode) {
    var toAudio = ensureBgmTrack(toMode);
    if (!toAudio) {
      if (toMode === 'boss') {
        restoreNormalAfterBossFailure();
      }
      return;
    }

    var fromTr = bgmTracks[fromMode];
    var fromAudio = (fromTr && fromTr.audio && !fromTr.failed) ? fromTr.audio : null;

    var myReq = ++bgmReqId;
    stopBgmFade();
    pendingBgmTarget = toMode;

    // 진행 중이던 이전 교차가 멈췄다면 fromAudio는 새 곡 재생 확인 전까지 기존 음량 유지
    if (fromAudio && !fromAudio.paused) {
      var curFromVol = typeof fromAudio.volume === 'number' ? fromAudio.volume : BGM_VOLUME;
      if (curFromVol <= 0.001) setTrackVolume(fromAudio, BGM_VOLUME);
    }

    if (toMode === 'boss') {
      try { toAudio.currentTime = 0; } catch (e) {}
      bossNeedsReset = false;
    }

    function beginConfirmedFade() {
      if (myReq !== bgmReqId || !shouldPlayBgm()) return;
      pendingBgmTarget = null;
      activeBgmTrack = toMode;

      // 이전 곡이 실제로 재생 중이 아니면 즉시 목표 곡을 정상 음량으로 재생
      if (!fromAudio || fromAudio.paused) {
        if (fromAudio) setTrackVolume(fromAudio, 0);
        setTrackVolume(toAudio, BGM_VOLUME);
        return;
      }

      var fromStartVol = typeof fromAudio.volume === 'number' ? fromAudio.volume : BGM_VOLUME;
      var toStartVol = typeof toAudio.volume === 'number' ? toAudio.volume : 0;

      bgmFadeState = {
        from: fromMode,
        to: toMode,
        startMs: performance.now ? performance.now() : Date.now(),
        durationMs: BGM_FADE_MS,
        fromStartVol: fromStartVol,
        toStartVol: toStartVol,
        reqId: myReq
      };
      bgmFadeTimer = setInterval(stepBgmFade, 30);
    }

    function handleCrossfadeReject() {
      if (myReq !== bgmReqId) return;
      pendingBgmTarget = null;
      if (toMode === 'boss') {
        restoreNormalAfterBossFailure();
      } else if (fromAudio && !fromAudio.paused) {
        activeBgmTrack = fromMode;
        setTrackVolume(fromAudio, BGM_VOLUME);
      }
    }

    if (!toAudio.paused) {
      beginConfirmedFade();
      return;
    }

    // 새 곡의 재생이 확인된 시점부터 교차 페이드 시작 (그동안 이전 곡 재생·음량 유지)
    setTrackVolume(toAudio, 0);
    playTrackChecked(toAudio, bgmTracks[toMode], toMode, myReq, beginConfirmedFade, handleCrossfadeReject);
  }

  function updateBgmPlayback() {
    var shouldPlay = shouldPlayBgm();
    var target = getEffectiveBgmMode();
    var other = target === 'boss' ? 'normal' : 'boss';

    if (!shouldPlay) {
      bgmReqId++;
      pendingBgmTarget = null;
      stopBgmFade();
      pauseTrack('normal');
      pauseTrack('boss');
      return;
    }

    // 진행 중인 교차 페이드 또는 대기 중인 재생이 현재 목표와 같으면 방해하지 않음 (클릭 unlock 등)
    if ((bgmFadeState && bgmFadeState.to === target) || pendingBgmTarget === target) {
      return;
    }

    // 현재 목표 곡이 이미 정상 음량으로 재생 중이고 반대 곡도 멈춰 있으면 그대로 유지
    if (activeBgmTrack === target && isTrackPlaying(target) && !isTrackPlaying(other)) {
      setTrackVolume(bgmTracks[target].audio, BGM_VOLUME);
      return;
    }

    // 반대 곡이 현재 재생 중이면(예: NotAllowedError 이후 unlock 재시도) 끊지 않고 교차 페이드
    if (isTrackPlaying(other)) {
      startBgmCrossfade(other, target);
      return;
    }

    var myReq = ++bgmReqId;
    pendingBgmTarget = null;
    stopBgmFade();
    pauseTrack(other);
    if (bgmTracks[other] && bgmTracks[other].audio) {
      setTrackVolume(bgmTracks[other].audio, 0);
    }

    var audioEl = ensureBgmTrack(target);
    if (!audioEl) {
      if (target === 'boss') {
        restoreNormalAfterBossFailure();
      }
      return;
    }

    if (target === 'boss' && bossNeedsReset) {
      try { audioEl.currentTime = 0; } catch (e) {}
      bossNeedsReset = false;
    }

    pendingBgmTarget = target;
    setTrackVolume(audioEl, BGM_VOLUME);
    if (!audioEl.paused) {
      pendingBgmTarget = null;
      activeBgmTrack = target;
      return;
    }

    playTrackChecked(
      audioEl,
      bgmTracks[target],
      target,
      myReq,
      function () {
        if (myReq !== bgmReqId || !shouldPlayBgm()) return;
        pendingBgmTarget = null;
        activeBgmTrack = target;
        setTrackVolume(audioEl, BGM_VOLUME);
      },
      function () {
        if (myReq !== bgmReqId) return;
        pendingBgmTarget = null;
        if (target === 'boss') {
          restoreNormalAfterBossFailure();
        }
      }
    );
  }

  var api = {
    unlock: function () {
      if (!unlocked) {
        unlocked = true;
        ensureContext();
      } else if (ctx && ctx.state === 'suspended') {
        try { ctx.resume(); } catch (e) {}
      }
      syncMasterGain();
      updateBgmPlayback();
    },

    isMuted: function () {
      return muted;
    },

    setMuted: function (nextMuted) {
      muted = !!nextMuted;
      saveMutePref();
      syncMasterGain();
      if (muted) {
        stopAllActiveAssetSfx();
      }
      updateBgmPlayback();
      return muted;
    },

    toggleMute: function () {
      return api.setMuted(!muted);
    },

    setPaused: function (isPaused) {
      paused = !!isPaused;
      updateBgmPlayback();
    },

    startBgm: function () {
      bgmDesired = true;
      updateBgmPlayback();
    },

    stopBgm: function () {
      bgmDesired = false;
      updateBgmPlayback();
    },

    setBgmMode: function (mode) {
      var nextMode = mode === 'boss' ? 'boss' : 'normal';
      if (nextMode === bgmMode) return;
      bgmMode = nextMode;
      if (nextMode === 'boss') {
        bossNeedsReset = true;
      }

      var nextEffective = getEffectiveBgmMode();
      var prevEffective = activeBgmTrack;

      if (!shouldPlayBgm()) {
        bgmReqId++;
        pendingBgmTarget = null;
        stopBgmFade();
        pauseTrack('normal');
        pauseTrack('boss');
        return;
      }

      // 이전 교차 페이드가 진행 중이거나 대기 중이던 상태에서 되돌아오는 경우도 현재 재생 중인 곡 기준으로 처리
      if (prevEffective !== nextEffective) {
        startBgmCrossfade(prevEffective, nextEffective);
      } else {
        // 예: 보스 곡이 거절·대기 중이었고 activeBgmTrack이 'normal'인데 'normal'로 복귀한 경우
        bgmReqId++;
        pendingBgmTarget = null;
        stopBgmFade();
        var other = nextEffective === 'boss' ? 'normal' : 'boss';
        pauseTrack(other);
        if (bgmTracks[other] && bgmTracks[other].audio) {
          setTrackVolume(bgmTracks[other].audio, 0);
        }
        updateBgmPlayback();
      }
    },

    play: function (key, volume) {
      if (!unlocked || muted) return;
      var nowMs = performance.now ? performance.now() : Date.now();
      if (lastPlayMs[key] && nowMs - lastPlayMs[key] < MIN_RETRIGGER_MS) return;
      if ((activeCounts[key] || 0) >= MAX_CONCURRENT) return;
      lastPlayMs[key] = nowMs;

      if (tryPlayAssetSfx(key, volume)) return;
      playSynth(key);
    }
  };

  loadMutePref();
  window.DG_AUDIO = api;
  if (window.DG && typeof window.DG === 'object') {
    window.DG.Audio = api;
  }
})();
