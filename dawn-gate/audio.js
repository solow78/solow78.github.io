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
  var assetPools = Object.create(null); // key -> { src, failed, instances: HTMLAudioElement[] }
  var bgmAudio = null;
  var bgmFailed = false;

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

  function updateBgmPlayback() {
    var shouldPlay = unlocked && !muted && !paused && bgmDesired;
    var url = getAssetSoundUrl('bgm');
    if (!url || bgmFailed) {
      if (bgmAudio) {
        try { bgmAudio.pause(); } catch (e) {}
      }
      return;
    }

    if (!bgmAudio || bgmAudio._dgSrc !== url) {
      try {
        bgmAudio = new Audio(url);
        bgmAudio._dgSrc = url;
        bgmAudio.loop = true;
        bgmAudio.volume = 0.28;
        bgmAudio.addEventListener('error', function () {
          bgmFailed = true;
        });
      } catch (e) {
        bgmFailed = true;
        return;
      }
    }

    if (shouldPlay) {
      if (bgmAudio.paused) {
        try {
          var p = bgmAudio.play();
          if (p && typeof p.catch === 'function') {
            p.catch(function () {
              // 자동재생 차단 또는 파일 누락
            });
          }
        } catch (e) {}
      }
    } else if (!bgmAudio.paused) {
      try { bgmAudio.pause(); } catch (e) {}
    }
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
