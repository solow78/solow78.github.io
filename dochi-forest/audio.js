(function (global) {
  'use strict';

  var DF = (global.DF = global.DF || {});
  var MUTE_STORAGE_KEY = 'dochi-forest-muted-v1';
  var MAX_CONCURRENT_PER_SFX = 4;
  var MIN_TRIGGER_GAP_MS = 28;

  var SFX_KEYS = [
    'hit', 'kill', 'pickup', 'levelup', 'boss',
    'hurt', 'evolve', 'chest', 'won', 'lost'
  ];

  var SFX_VOLUMES = {
    hit: 0.24,
    kill: 0.30,
    pickup: 0.26,
    levelup: 0.55,
    boss: 0.62,
    hurt: 0.50,
    evolve: 0.62,
    chest: 0.52,
    won: 0.65,
    lost: 0.55
  };

  function readMuted() {
    try {
      return global.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function writeMuted(muted) {
    try {
      global.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    } catch (e) {
      // localStorage 사용 불가 환경에서도 정상 동작
    }
  }

  function createAudio() {
    var muted = readMuted();
    var unlocked = false;
    var bgmWanted = false;

    var ctx = null;
    var masterGain = null;
    var assetPaths = {};
    var failedKeys = Object.create(null);
    var sfxPools = Object.create(null);
    var activeCount = Object.create(null);
    var lastPlayedAt = Object.create(null);

    var bgmElement = null;
    var bgmElementFailed = false;
    var fallbackBgmTimer = null;
    var fallbackBgmStep = 0;

    function initAssetMap() {
      var assets = global.DF_ASSETS;
      if (!assets || !assets.sounds || typeof assets.sounds !== 'object') {
        return;
      }
      var keys = Object.keys(assets.sounds);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var path = assets.sounds[key];
        if (typeof path === 'string' && path.trim().length > 0) {
          assetPaths[key] = path;
        }
      }
    }

    initAssetMap();

    function syncMasterGain() {
      if (!ctx || !masterGain) return;
      try {
        masterGain.gain.setValueAtTime(muted ? 0 : 1, ctx.currentTime);
      } catch (e) {
        masterGain.gain.value = muted ? 0 : 1;
      }
    }

    function ensureAudioContext() {
      if (ctx) {
        if (ctx.state === 'suspended') {
          try {
            ctx.resume();
          } catch (e) {
            // ignore
          }
        }
        syncMasterGain();
        return ctx;
      }
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) {
        return null;
      }
      try {
        ctx = new AudioCtx();
        masterGain = ctx.createGain();
        masterGain.gain.value = muted ? 0 : 1;
        masterGain.connect(ctx.destination);
      } catch (e) {
        ctx = null;
        masterGain = null;
      }
      return ctx;
    }

    function createSfxElement(key, src) {
      try {
        var el = new Audio(src);
        el.preload = 'auto';
        el.volume = SFX_VOLUMES[key] !== undefined ? SFX_VOLUMES[key] : 0.45;
        el.muted = muted;
        el.addEventListener('error', function () {
          failedKeys[key] = true;
        });
        return el;
      } catch (e) {
        failedKeys[key] = true;
        return null;
      }
    }

    function stopAllSfx() {
      var keys = Object.keys(sfxPools);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var pool = sfxPools[key];
        for (var j = 0; j < pool.length; j++) {
          var el = pool[j];
          try {
            el.muted = muted;
            if (!el.paused) {
              el.pause();
            }
            el.currentTime = 0;
          } catch (e) {
            // ignore
          }
        }
        activeCount[key] = 0;
      }
    }

    function getPool(key) {
      if (!sfxPools[key]) {
        sfxPools[key] = [];
      }
      return sfxPools[key];
    }

    function countActive(key) {
      return activeCount[key] || 0;
    }

    function bumpActive(key, delta) {
      var next = (activeCount[key] || 0) + delta;
      activeCount[key] = next > 0 ? next : 0;
    }

    // ==================== Web Audio 대체 효과음 ====================
    function playSynthTone(audioCtx, opts) {
      var now = audioCtx.currentTime + (opts.delay || 0);
      var dur = opts.duration || 0.12;
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = opts.type || 'triangle';
      osc.frequency.setValueAtTime(opts.freq, now);
      if (opts.freqEnd && opts.freqEnd !== opts.freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), now + dur);
      }

      var vol = opts.volume || 0.12;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(gain);
      gain.connect(masterGain || audioCtx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    function playSynth(key) {
      var audioCtx = ensureAudioContext();
      if (!audioCtx || audioCtx.state === 'suspended') {
        return;
      }
      bumpActive(key, 1);
      var releaseMs = 180;

      try {
        switch (key) {
          case 'hit':
            playSynthTone(audioCtx, { type: 'triangle', freq: 340, freqEnd: 170, duration: 0.07, volume: 0.09 });
            releaseMs = 90;
            break;
          case 'kill':
            playSynthTone(audioCtx, { type: 'sine', freq: 520, freqEnd: 880, duration: 0.11, volume: 0.10 });
            playSynthTone(audioCtx, { type: 'triangle', freq: 780, freqEnd: 1120, duration: 0.09, delay: 0.04, volume: 0.07 });
            releaseMs = 150;
            break;
          case 'pickup':
            playSynthTone(audioCtx, { type: 'sine', freq: 660, freqEnd: 990, duration: 0.09, volume: 0.08 });
            releaseMs = 110;
            break;
          case 'levelup':
            playSynthTone(audioCtx, { type: 'triangle', freq: 523.25, duration: 0.14, delay: 0.00, volume: 0.14 });
            playSynthTone(audioCtx, { type: 'triangle', freq: 659.25, duration: 0.14, delay: 0.09, volume: 0.14 });
            playSynthTone(audioCtx, { type: 'triangle', freq: 783.99, duration: 0.18, delay: 0.18, volume: 0.15 });
            playSynthTone(audioCtx, { type: 'sine', freq: 1046.5, duration: 0.28, delay: 0.27, volume: 0.16 });
            releaseMs = 560;
            break;
          case 'boss':
            playSynthTone(audioCtx, { type: 'sawtooth', freq: 150, freqEnd: 110, duration: 0.28, delay: 0.00, volume: 0.11 });
            playSynthTone(audioCtx, { type: 'sawtooth', freq: 130, freqEnd: 92, duration: 0.36, delay: 0.22, volume: 0.12 });
            releaseMs = 600;
            break;
          case 'hurt':
            playSynthTone(audioCtx, { type: 'square', freq: 220, freqEnd: 95, duration: 0.16, volume: 0.10 });
            releaseMs = 180;
            break;
          case 'evolve':
            playSynthTone(audioCtx, { type: 'triangle', freq: 587.33, duration: 0.12, delay: 0.00, volume: 0.13 });
            playSynthTone(audioCtx, { type: 'triangle', freq: 739.99, duration: 0.12, delay: 0.08, volume: 0.13 });
            playSynthTone(audioCtx, { type: 'triangle', freq: 880.0, duration: 0.15, delay: 0.16, volume: 0.14 });
            playSynthTone(audioCtx, { type: 'sine', freq: 1174.66, duration: 0.34, delay: 0.24, volume: 0.16 });
            releaseMs = 600;
            break;
          case 'chest':
            playSynthTone(audioCtx, { type: 'triangle', freq: 523.25, duration: 0.11, delay: 0.00, volume: 0.12 });
            playSynthTone(audioCtx, { type: 'triangle', freq: 659.25, duration: 0.11, delay: 0.08, volume: 0.12 });
            playSynthTone(audioCtx, { type: 'sine', freq: 987.77, duration: 0.24, delay: 0.16, volume: 0.14 });
            releaseMs = 420;
            break;
          case 'won':
            playSynthTone(audioCtx, { type: 'triangle', freq: 523.25, duration: 0.16, delay: 0.00, volume: 0.14 });
            playSynthTone(audioCtx, { type: 'triangle', freq: 659.25, duration: 0.16, delay: 0.12, volume: 0.14 });
            playSynthTone(audioCtx, { type: 'triangle', freq: 783.99, duration: 0.16, delay: 0.24, volume: 0.15 });
            playSynthTone(audioCtx, { type: 'sine', freq: 1046.5, duration: 0.45, delay: 0.36, volume: 0.16 });
            releaseMs = 820;
            break;
          case 'lost':
            playSynthTone(audioCtx, { type: 'triangle', freq: 392.0, duration: 0.22, delay: 0.00, volume: 0.12 });
            playSynthTone(audioCtx, { type: 'triangle', freq: 349.23, duration: 0.22, delay: 0.20, volume: 0.11 });
            playSynthTone(audioCtx, { type: 'sine', freq: 293.66, duration: 0.38, delay: 0.40, volume: 0.11 });
            releaseMs = 800;
            break;
          default:
            playSynthTone(audioCtx, { type: 'sine', freq: 440, duration: 0.08, volume: 0.08 });
            releaseMs = 100;
            break;
        }
      } catch (e) {
        // ignore synth errors
      }

      global.setTimeout(function () {
        bumpActive(key, -1);
      }, releaseMs);
    }

    function playAssetSfx(key) {
      var src = assetPaths[key];
      if (!src || failedKeys[key]) {
        return false;
      }

      var pool = getPool(key);
      var chosen = null;
      for (var i = 0; i < pool.length; i++) {
        if (pool[i].paused || pool[i].ended) {
          chosen = pool[i];
          break;
        }
      }
      if (!chosen) {
        if (pool.length >= MAX_CONCURRENT_PER_SFX) {
          return true; // 이미 최대 4개 재생 중
        }
        chosen = createSfxElement(key, src);
        if (!chosen) {
          return false;
        }
        pool.push(chosen);
      }

      bumpActive(key, 1);
      var released = false;
      function release() {
        if (released) return;
        released = true;
        bumpActive(key, -1);
      }

      chosen.onended = release;
      chosen.onerror = function () {
        failedKeys[key] = true;
        release();
      };

      try {
        chosen.muted = muted;
        chosen.currentTime = 0;
        var p = chosen.play();
        if (p && typeof p.catch === 'function') {
          p.catch(function () {
            failedKeys[key] = true;
            release();
            if (!muted && unlocked) {
              playSynth(key);
            }
          });
        }
      } catch (e) {
        failedKeys[key] = true;
        release();
        return false;
      }

      // 혹시 ended가 안 오는 브라우저를 대비한 안전 해제
      global.setTimeout(release, 2500);
      return true;
    }

    function play(key) {
      if (!unlocked || muted) {
        return;
      }
      if (countActive(key) >= MAX_CONCURRENT_PER_SFX) {
        return;
      }
      var now = performance.now ? performance.now() : Date.now();
      if (lastPlayedAt[key] && now - lastPlayedAt[key] < MIN_TRIGGER_GAP_MS) {
        return;
      }
      lastPlayedAt[key] = now;

      if (!playAssetSfx(key)) {
        playSynth(key);
      }
    }

    // ==================== BGM 관리 ====================
    var FALLBACK_NOTES = [261.63, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 329.63];

    function stopFallbackBgm() {
      if (fallbackBgmTimer !== null) {
        global.clearInterval(fallbackBgmTimer);
        fallbackBgmTimer = null;
      }
    }

    function startFallbackBgm() {
      if (fallbackBgmTimer !== null || !unlocked || muted || !bgmWanted) {
        return;
      }
      var audioCtx = ensureAudioContext();
      if (!audioCtx) {
        return;
      }
      fallbackBgmTimer = global.setInterval(function () {
        if (!unlocked || muted || !bgmWanted || !ctx || ctx.state !== 'running') {
          return;
        }
        var note = FALLBACK_NOTES[fallbackBgmStep % FALLBACK_NOTES.length];
        fallbackBgmStep += 1;
        try {
          playSynthTone(ctx, {
            type: 'sine',
            freq: note,
            duration: 0.65,
            volume: 0.028
          });
        } catch (e) {
          // ignore
        }
      }, 900);
    }

    function syncBgm() {
      if (!unlocked || muted || !bgmWanted) {
        if (bgmElement && !bgmElement.paused) {
          try {
            bgmElement.pause();
          } catch (e) {
            // ignore
          }
        }
        stopFallbackBgm();
        return;
      }

      if (assetPaths.bgm && !bgmElementFailed) {
        if (!bgmElement) {
          try {
            bgmElement = new Audio(assetPaths.bgm);
            bgmElement.loop = true;
            bgmElement.volume = 0.30;
            bgmElement.addEventListener('error', function () {
              bgmElementFailed = true;
              bgmElement = null;
              startFallbackBgm();
            });
          } catch (e) {
            bgmElementFailed = true;
          }
        }
        if (bgmElement && !bgmElementFailed) {
          try {
            var p = bgmElement.play();
            if (p && typeof p.catch === 'function') {
              p.catch(function () {
                bgmElementFailed = true;
                startFallbackBgm();
              });
            }
            return;
          } catch (e) {
            bgmElementFailed = true;
          }
        }
      }

      startFallbackBgm();
    }

    function unlock() {
      if (!unlocked) {
        unlocked = true;
      }
      ensureAudioContext();
      syncBgm();
    }

    function startBgm() {
      bgmWanted = true;
      syncBgm();
    }

    function stopBgm() {
      bgmWanted = false;
      syncBgm();
    }

    function setMuted(nextMuted) {
      muted = !!nextMuted;
      writeMuted(muted);
      syncMasterGain();
      if (muted) {
        stopAllSfx();
      } else {
        var keys = Object.keys(sfxPools);
        for (var i = 0; i < keys.length; i++) {
          var pool = sfxPools[keys[i]];
          for (var j = 0; j < pool.length; j++) {
            try {
              pool[j].muted = false;
            } catch (e) {
              // ignore
            }
          }
        }
      }
      syncBgm();
      return muted;
    }

    function toggleMute() {
      return setMuted(!muted);
    }

    function isMuted() {
      return muted;
    }

    function handleEvents(events) {
      if (!Array.isArray(events) || events.length === 0) {
        return;
      }
      // 같은 프레임에 동일 종류 이벤트가 몰려도 중복 과다 호출 방지
      var seenThisBatch = Object.create(null);
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        if (!ev || !ev.type) continue;
        var soundKey = null;
        switch (ev.type) {
          case 'hit': soundKey = 'hit'; break;
          case 'kill': soundKey = 'kill'; break;
          case 'pickup': soundKey = 'pickup'; break;
          case 'levelup': soundKey = 'levelup'; break;
          case 'boss': soundKey = 'boss'; break;
          case 'playerHurt': soundKey = 'hurt'; break;
          case 'evolve': soundKey = 'evolve'; break;
          case 'revive': soundKey = 'evolve'; break;
          case 'chest': soundKey = 'chest'; break;
          case 'won': soundKey = 'won'; break;
          case 'lost': soundKey = 'lost'; break;
          default: break;
        }
        if (soundKey && !seenThisBatch[soundKey]) {
          seenThisBatch[soundKey] = true;
          play(soundKey);
        }
      }
    }

    // 미리 알려진 키 목록 등록 (진단용)
    for (var k = 0; k < SFX_KEYS.length; k++) {
      activeCount[SFX_KEYS[k]] = 0;
    }

    return {
      unlock: unlock,
      play: play,
      startBgm: startBgm,
      stopBgm: stopBgm,
      setMuted: setMuted,
      toggleMute: toggleMute,
      isMuted: isMuted,
      handleEvents: handleEvents
    };
  }

  DF.createAudio = createAudio;
})(window);
