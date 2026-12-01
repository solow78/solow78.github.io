(function () {
  'use strict';

  window.MN = window.MN || {};

  const MUTE_KEY = 'monster-nest-mute-v1';
  const BASE_BGM_VOL = 0.4;
  const BASE_SFX_VOL = 0.85;
  const MAX_CONCURRENT_PER_KEY = 4;

  const MIN_INTERVAL_MS = {
    hit: 125,
    crit: 150,
    kill: 120,
    summon: 45,
    egg_crack: 45,
    danger: 1500
  };

  let unlocked = false;
  let muted = false;
  let audioCtx = null;

  // SFX 풀 & 레이트 리밋
  const sfxPools = Object.create(null);     // key -> [{ el, busy, broken }]
  const sfxFailed = Object.create(null);    // key -> boolean
  const lastPlayedAt = Object.create(null); // key -> timestamp(ms)
  const synthActiveCount = Object.create(null);

  // BGM 2트랙 관리 (bgm / bgm_boss)
  const bgmTracks = {
    bgm: { el: null, src: null, failed: false, weight: 0 },
    bgm_boss: { el: null, src: null, failed: false, weight: 0 }
  };

  let desiredTrack = null;     // 'bgm' | 'bgm_boss' | null
  let activeTrack = null;      // 현재 주 트랙
  let bgmContext = 'stopped';  // 'title' | 'shop' | 'play' | 'paused' | 'stopped'
  let fadeState = null;        // { from, to, startMs, durationMs }
  let fadeRafId = 0;
  let transitionSeq = 0;

  function loadMutePref() {
    try {
      const val = window.localStorage.getItem(MUTE_KEY);
      if (val === '1' || val === 'true') return true;
    } catch (_) {
      // localStorage 불가 환경 무시
    }
    return false;
  }

  function saveMutePref(val) {
    try {
      window.localStorage.setItem(MUTE_KEY, val ? '1' : '0');
    } catch (_) {
      // localStorage 불가 환경 무시
    }
  }

  function getSoundSrc(key) {
    const assets = window.MN_ASSETS;
    if (!assets || !assets.sounds) return null;
    const src = assets.sounds[key];
    return typeof src === 'string' && src.length > 0 ? src : null;
  }

  function contextScale(ctxName) {
    if (ctxName === 'play') return 1.0;
    if (ctxName === 'title' || ctxName === 'shop') return 0.5;
    if (ctxName === 'paused') return 0.3;
    return 0;
  }

  function ensureBgmTrack(name) {
    const slot = bgmTracks[name];
    if (!slot) return null;
    const src = getSoundSrc(name);
    if (!src) {
      slot.failed = true;
      return null;
    }
    if (slot.el && slot.src === src) {
      return slot.failed ? null : slot;
    }
    slot.src = src;
    slot.failed = false;
    try {
      const el = new Audio();
      el.loop = true;
      el.preload = 'auto';
      el.volume = 0;
      el.addEventListener('error', function () {
        slot.failed = true;
        handleBgmError(name);
      });
      el.src = src;
      slot.el = el;
      return slot;
    } catch (_) {
      slot.failed = true;
      return null;
    }
  }

  function handleBgmError(name) {
    const slot = bgmTracks[name];
    if (slot && slot.el) {
      pauseAndReset(name);
    }
    // bgm_boss 로드 실패 시 bgm 유지
    if (name === 'bgm_boss') {
      if (fadeState && fadeState.to === 'bgm_boss') {
        cancelFade();
        if (bgmTracks.bgm.el && !bgmTracks.bgm.failed && bgmContext !== 'stopped') {
          activeTrack = 'bgm';
          desiredTrack = 'bgm';
          bgmTracks.bgm.weight = 1;
          tryPlayEl(bgmTracks.bgm.el, function () {}, function () { pauseAndReset('bgm'); });
          applyBgmVolumes();
        }
      } else if (activeTrack === 'bgm_boss') {
        activeTrack = null;
        if (bgmTracks.bgm.el && !bgmTracks.bgm.failed && bgmContext !== 'stopped') {
          activeTrack = 'bgm';
          desiredTrack = 'bgm';
          bgmTracks.bgm.weight = 1;
          tryPlayEl(bgmTracks.bgm.el, function () {}, function () { pauseAndReset('bgm'); });
          applyBgmVolumes();
        }
      }
    } else if (name === 'bgm') {
      if (fadeState && fadeState.to === 'bgm') {
        cancelFade();
        pauseAndReset('bgm_boss');
        activeTrack = null;
      } else if (activeTrack === 'bgm') {
        activeTrack = null;
      }
    }
  }

  function isTrackUsable(name) {
    const slot = ensureBgmTrack(name);
    return Boolean(slot && slot.el && !slot.failed);
  }

  function tryPlayEl(el, onSuccess, onFail) {
    if (!el || !unlocked) {
      if (onFail) onFail();
      return;
    }
    try {
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(
          function () { if (onSuccess) onSuccess(); },
          function () { if (onFail) onFail(); }
        );
      } else {
        if (onSuccess) onSuccess();
      }
    } catch (_) {
      if (onFail) onFail();
    }
  }

  function pauseAndReset(name) {
    const slot = bgmTracks[name];
    if (!slot || !slot.el) return;
    slot.weight = 0;
    try {
      slot.el.volume = 0;
      slot.el.pause();
      slot.el.currentTime = 0;
    } catch (_) {}
  }

  function applyBgmVolumes() {
    const scale = muted ? 0 : BASE_BGM_VOL * contextScale(bgmContext);
    const names = ['bgm', 'bgm_boss'];
    for (let i = 0; i < names.length; i++) {
      const slot = bgmTracks[names[i]];
      if (!slot.el || slot.failed) continue;
      const targetVol = Math.max(0, Math.min(1, slot.weight * scale));
      try {
        slot.el.muted = muted;
        slot.el.volume = targetVol;
      } catch (_) {}
    }
  }

  function cancelFade() {
    if (fadeRafId) {
      cancelAnimationFrame(fadeRafId);
      fadeRafId = 0;
    }
    fadeState = null;
  }

  function stepFade(now) {
    fadeRafId = 0;
    if (!fadeState) return;
    const elapsed = Math.max(0, now - fadeState.startMs);
    const t = fadeState.durationMs > 0 ? Math.min(1, elapsed / fadeState.durationMs) : 1;

    const fromSlot = fadeState.from ? bgmTracks[fadeState.from] : null;
    const toSlot = fadeState.to ? bgmTracks[fadeState.to] : null;

    if (fromSlot) fromSlot.weight = 1 - t;
    if (toSlot) toSlot.weight = t;
    applyBgmVolumes();

    if (t >= 1) {
      const finishedFrom = fadeState.from;
      const finishedTo = fadeState.to;
      fadeState = null;
      if (finishedFrom && finishedFrom !== finishedTo) {
        pauseAndReset(finishedFrom);
      }
      if (toSlot) toSlot.weight = 1;
      activeTrack = finishedTo;
      applyBgmVolumes();
    } else {
      fadeRafId = requestAnimationFrame(stepFade);
    }
  }

  function startBgmTrack(trackName, crossfadeMs) {
    let target = trackName === 'bgm_boss' ? 'bgm_boss' : 'bgm';
    if (target === 'bgm_boss' && !isTrackUsable('bgm_boss')) {
      target = 'bgm';
    }
    desiredTrack = target;

    if (bgmContext === 'stopped') {
      return;
    }

    if (!isTrackUsable(target)) {
      transitionSeq++;
      cancelFade();
      // 평소 곡으로 돌아가려는데 평소 곡이 없으면 보스 곡도 정지
      if (target === 'bgm') {
        pauseAndReset('bgm_boss');
        activeTrack = null;
      }
      applyBgmVolumes();
      return;
    }

    if (!unlocked) {
      // 첫 입력 후 unlock()에서 desiredTrack으로 자동 시작
      return;
    }

    const other = target === 'bgm' ? 'bgm_boss' : 'bgm';

    // 이미 같은 트랙이 온전히 재생 중이면 유지
    if (activeTrack === target && !fadeState) {
      transitionSeq++;
      const curSlot = bgmTracks[target];
      curSlot.weight = 1;
      pauseAndReset(other);
      applyBgmVolumes();
      if (curSlot.el.paused) {
        tryPlayEl(curSlot.el, function () {}, function () {
          curSlot.failed = true;
          pauseAndReset(target);
          activeTrack = null;
        });
      }
      return;
    }

    const seq = ++transitionSeq;
    const prevActive = activeTrack;
    const canCrossfade = crossfadeMs > 0 && prevActive && prevActive !== target &&
      bgmTracks[prevActive].el && !bgmTracks[prevActive].failed && !bgmTracks[prevActive].el.paused;

    cancelFade();

    const nextSlot = bgmTracks[target];
    try {
      nextSlot.el.currentTime = 0;
      nextSlot.el.volume = 0;
      nextSlot.el.muted = muted;
    } catch (_) {}
    nextSlot.weight = 0;

    if (canCrossfade) {
      bgmTracks[prevActive].weight = Math.max(0.01, bgmTracks[prevActive].weight || 1);
      applyBgmVolumes();
    }

    // 새 곡 재생이 성공한 뒤에만 크로스페이드/전환을 확정
    tryPlayEl(
      nextSlot.el,
      function () {
        if (seq !== transitionSeq || bgmContext === 'stopped') {
          if (activeTrack !== target) {
            pauseAndReset(target);
          }
          return;
        }
        if (canCrossfade) {
          nextSlot.weight = 0;
          activeTrack = target;
          applyBgmVolumes();
          fadeState = {
            from: prevActive,
            to: target,
            startMs: performance.now(),
            durationMs: crossfadeMs
          };
          fadeRafId = requestAnimationFrame(stepFade);
        } else {
          pauseAndReset(other);
          nextSlot.weight = 1;
          activeTrack = target;
          applyBgmVolumes();
        }
      },
      function () {
        nextSlot.failed = true;
        pauseAndReset(target);
        if (seq !== transitionSeq || bgmContext === 'stopped') return;

        if (target === 'bgm_boss' && prevActive === 'bgm' && bgmTracks.bgm.el && !bgmTracks.bgm.failed) {
          // 보스 곡 재생 실패 시 기존 평소 곡 유지
          activeTrack = 'bgm';
          desiredTrack = 'bgm';
          bgmTracks.bgm.weight = 1;
          applyBgmVolumes();
        } else if (target === 'bgm') {
          // 보스 퇴장/타이틀 복귀 시 평소 곡 재생 실패하면 보스 곡도 정지
          pauseAndReset('bgm_boss');
          activeTrack = null;
        }
      }
    );
  }

  function stopBgm() {
    transitionSeq++;
    bgmContext = 'stopped';
    desiredTrack = null;
    activeTrack = null;
    cancelFade();
    pauseAndReset('bgm');
    pauseAndReset('bgm_boss');
  }

  function setBgmContext(ctxName, trackName, crossfadeMs) {
    if (ctxName === 'result' || ctxName === 'stopped') {
      stopBgm();
      return;
    }
    const prevContext = bgmContext;
    bgmContext = ctxName;

    if (trackName) {
      startBgmTrack(trackName, typeof crossfadeMs === 'number' ? crossfadeMs : 0);
    } else if (prevContext === 'stopped' && desiredTrack) {
      startBgmTrack(desiredTrack, 0);
    } else if (activeTrack && unlocked) {
      const slot = bgmTracks[activeTrack];
      if (slot && slot.el && !slot.failed && slot.el.paused) {
        tryPlayEl(slot.el, function () {}, function () {
          slot.failed = true;
          pauseAndReset(activeTrack);
          activeTrack = null;
        });
      }
      applyBgmVolumes();
    } else {
      applyBgmVolumes();
    }
  }

  // ===================== SFX (파일 풀 + Web Audio 대체음) =====================
  function ensureAudioCtx() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(function () {});
      }
      return audioCtx;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function playSynthFallback(key) {
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    const active = synthActiveCount[key] || 0;
    if (active >= MAX_CONCURRENT_PER_KEY) return;
    synthActiveCount[key] = active + 1;

    const now = ctx.currentTime;
    const presets = {
      summon:      { type: 'triangle', f1: 220, f2: 330, dur: 0.14, gain: 0.14 },
      egg_crack:   { type: 'sawtooth', f1: 520, f2: 180, dur: 0.12, gain: 0.12 },
      merge:       { type: 'triangle', f1: 330, f2: 660, dur: 0.24, gain: 0.18 },
      mythic:      { type: 'sawtooth', f1: 220, f2: 880, dur: 0.45, gain: 0.20 },
      gamble_win:  { type: 'triangle', f1: 440, f2: 740, dur: 0.28, gain: 0.17 },
      gamble_lose: { type: 'sine',     f1: 240, f2: 120, dur: 0.24, gain: 0.15 },
      upgrade:     { type: 'triangle', f1: 360, f2: 540, dur: 0.16, gain: 0.14 },
      sell:        { type: 'sine',     f1: 600, f2: 420, dur: 0.12, gain: 0.12 },
      hit:         { type: 'triangle', f1: 190, f2: 95,  dur: 0.06, gain: 0.08 },
      crit:        { type: 'sawtooth', f1: 420, f2: 210, dur: 0.11, gain: 0.13 },
      kill:        { type: 'sine',     f1: 280, f2: 140, dur: 0.09, gain: 0.09 },
      wave:        { type: 'triangle', f1: 180, f2: 270, dur: 0.28, gain: 0.14 },
      boss:        { type: 'sawtooth', f1: 110, f2: 75,  dur: 0.55, gain: 0.20 },
      danger:      { type: 'square',   f1: 260, f2: 190, dur: 0.25, gain: 0.11 },
      won:         { type: 'triangle', f1: 330, f2: 660, dur: 0.65, gain: 0.18 },
      lost:        { type: 'sawtooth', f1: 180, f2: 82,  dur: 0.65, gain: 0.18 }
    };
    const p = presets[key] || { type: 'sine', f1: 300, f2: 200, dur: 0.1, gain: 0.1 };

    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(p.f1, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, p.f2), now + p.dur);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(p.gain * BASE_SFX_VOL, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = function () {
        synthActiveCount[key] = Math.max(0, (synthActiveCount[key] || 1) - 1);
        try { osc.disconnect(); gain.disconnect(); } catch (_) {}
      };
      osc.start(now);
      osc.stop(now + p.dur + 0.02);
    } catch (_) {
      synthActiveCount[key] = Math.max(0, (synthActiveCount[key] || 1) - 1);
    }
  }

  function getSfxPool(key, src) {
    if (sfxPools[key]) return sfxPools[key];
    const pool = [];
    for (let i = 0; i < MAX_CONCURRENT_PER_KEY; i++) {
      const el = new Audio();
      el.preload = 'auto';
      const entry = { el: el, busy: false };
      el.addEventListener('ended', function () {
        entry.busy = false;
      });
      el.addEventListener('error', function () {
        entry.busy = false;
        sfxFailed[key] = true;
      });
      el.src = src;
      pool.push(entry);
    }
    sfxPools[key] = pool;
    return pool;
  }

  function playSfx(key) {
    if (!unlocked || muted) return;

    const now = performance.now();
    const minGap = MIN_INTERVAL_MS[key] || 35;
    if (lastPlayedAt[key] && now - lastPlayedAt[key] < minGap) {
      return;
    }
    lastPlayedAt[key] = now;

    const src = getSoundSrc(key);
    if (!src || sfxFailed[key]) {
      playSynthFallback(key);
      return;
    }

    const pool = getSfxPool(key, src);
    let chosen = null;
    for (let i = 0; i < pool.length; i++) {
      const item = pool[i];
      if (!item.busy || item.el.ended || item.el.paused) {
        chosen = item;
        break;
      }
    }
    // 동시 최대 4개 초과 시 무시
    if (!chosen) return;

    chosen.busy = true;
    try {
      chosen.el.currentTime = 0;
      chosen.el.volume = BASE_SFX_VOL;
      chosen.el.muted = muted;
      const p = chosen.el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () {
          chosen.busy = false;
          sfxFailed[key] = true;
          playSynthFallback(key);
        });
      }
    } catch (_) {
      chosen.busy = false;
      sfxFailed[key] = true;
      playSynthFallback(key);
    }
  }

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    ensureAudioCtx();
    // 대기 중인 BGM이 있으면 바로 시작
    if (bgmContext !== 'stopped' && desiredTrack) {
      startBgmTrack(desiredTrack, 0);
    }
  }

  function setMuted(val) {
    muted = Boolean(val);
    saveMutePref(muted);
    applyBgmVolumes();
    return muted;
  }

  function toggleMute() {
    return setMuted(!muted);
  }

  function isMuted() {
    return muted;
  }

  function init() {
    muted = loadMutePref();
    ensureBgmTrack('bgm');
    ensureBgmTrack('bgm_boss');
  }

  window.MN.Audio = {
    init: init,
    unlock: unlock,
    playSfx: playSfx,
    setBgmContext: setBgmContext,
    crossfadeToBoss: function () {
      if (bgmContext === 'stopped') return;
      startBgmTrack('bgm_boss', 1000);
    },
    crossfadeToNormal: function () {
      if (bgmContext === 'stopped') return;
      startBgmTrack('bgm', 1000);
    },
    stopBgm: stopBgm,
    setMuted: setMuted,
    toggleMute: toggleMute,
    isMuted: isMuted
  };
})();
