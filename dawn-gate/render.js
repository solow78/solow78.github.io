(function () {
  'use strict';

  var WORLD_SIZE = 624;
  var CELL_SIZE = 48;
  var GRID_COLS = 13;
  var GRID_ROWS = 13;
  var GRID_TOTAL = GRID_COLS * GRID_ROWS;
  var MAX_PARTICLES = 300;
  var FRAME_PARTICLE_BUDGET = 72;
  var FRAME_FLOATER_BUDGET = 24;
  var MAX_FLOATERS = 80;
  var MAX_RINGS = 24;
  var MAX_SLASHES = 8;
  var TOWER_MAX_WIDTH = CELL_SIZE * 1.15;

  var BRUSH_FONT = "'GowunBatangLocal', \"Batang\", \"Malgun Gothic\", serif";
  var UI_FONT = "\"Malgun Gothic\", \"Apple SD Gothic Neo\", sans-serif";

  // 유령류 (둥실 부유 + 잔상 2개)
  var GHOST_KINDS = {
    runner: true,
    healer: true,
    clone: true,
    boss_fox: true,
    boss_reaper: true
  };

  // 먹색/어두운 적 (발밑 접지 그림자 + 옅은 달빛 테두리로 밤 바닥에서 띄움)
  var DARK_ENEMY_KINDS = {
    imp: true,
    brute: true,
    crow: true,
    boss_reaper: true,
    armored: true,
    splitter: true,
    boss_plague: true
  };

  // 적 kind별 대체 도형 스타일 (에셋 누락/실패 시 한눈에 구분)
  var ENEMY_FALLBACK = {
    imp:           { glyph: '잡', fill: '#222630', stroke: '#9aa4b6', shape: 'imp' },
    runner:        { glyph: '달', fill: '#ddd7c8', stroke: '#7b7870', shape: 'egg' },
    brute:         { glyph: '그', fill: '#191b22', stroke: '#8c837c', shape: 'brute' },
    crow:          { glyph: '까', fill: '#151820', stroke: '#8b96ad', shape: 'crow' },
    splitter:      { glyph: '두', fill: '#484d57', stroke: '#b2aba0', shape: 'horn' },
    armored:       { glyph: '갑', fill: '#3f4752', stroke: '#aeb7c4', shape: 'shield' },
    healer:        { glyph: '무', fill: '#466166', stroke: '#9fd0d4', shape: 'diamond' },
    clone:         { glyph: '분', fill: 'rgba(230,224,212,0.58)', stroke: '#e8c4b4', shape: 'fox' },
    boss_fox:      { glyph: '狐', fill: '#e6dfd1', stroke: '#d64733', shape: 'boss_fox' },
    boss_reaper:   { glyph: '死', fill: '#141720', stroke: '#cfd6e2', shape: 'boss_reaper' },
    boss_plague:   { glyph: '疫', fill: '#2a382e', stroke: '#8ab87e', shape: 'boss_plague' },
    boss_dokkaebi: { glyph: '鬼', fill: '#6b221b', stroke: '#e06244', shape: 'boss_dokkaebi' }
  };

  var REASON_TEXT = {
    bounds: '판 밖입니다',
    occupied: '이미 점유된 칸',
    enemy: '적이 있는 칸',
    blocked: '길을 막을 수 없습니다',
    gold: '냥 부족',
    locked: '해금 안 됨',
    phase: '지금은 불가'
  };

  var SYNERGY_LABEL = {
    inferno: '불바다!',
    snipe: '결계 저격!',
    toll: '젖은 종소리!'
  };

  var SYNERGY_COLOR = {
    inferno: { main: '#e64d32', core: '#ffd4a3' },
    snipe:   { main: '#4ea8ea', core: '#d9f1ff' },
    toll:    { main: '#3fd0bc', core: '#d4fff8' }
  };

  var PERF_ENABLED = false;
  try {
    PERF_ENABLED = /[?&]perf=1(?:&|$)/.test(window.location.search || '');
  } catch (e) {
    PERF_ENABLED = false;
  }

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpColor(c1, c2, t) {
    var r = Math.round(lerp(c1[0], c2[0], t));
    var g = Math.round(lerp(c1[1], c2[1], t));
    var b = Math.round(lerp(c1[2], c2[2], t));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function getTowerSpec(kind) {
    if (!window.DG || !window.DG.Cards || !Array.isArray(window.DG.Cards.TOWERS)) return null;
    var list = window.DG.Cards.TOWERS;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === kind) return list[i];
    }
    return null;
  }

  function getTowerGlyph(kind) {
    var spec = getTowerSpec(kind);
    return spec && spec.icon ? spec.icon : '?';
  }

  // 오프스크린 방사형 불빛 스프라이트 생성 (초기 1회 캐시)
  function makeGlowSprite(r, g, b, innerAlpha) {
    var sz = 96;
    var c = document.createElement('canvas');
    c.width = sz;
    c.height = sz;
    var gctx = c.getContext('2d');
    var half = sz * 0.5;
    var grad = gctx.createRadialGradient(half, half, 1, half, half, half);
    grad.addColorStop(0, 'rgba(' + r + ',' + g + ',' + b + ',' + (innerAlpha || 0.72) + ')');
    grad.addColorStop(0.42, 'rgba(' + r + ',' + g + ',' + b + ',' + ((innerAlpha || 0.72) * 0.34) + ')');
    grad.addColorStop(1, 'rgba(' + r + ',' + g + ',' + b + ',0)');
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, sz, sz);
    return c;
  }

  function createRenderer(canvas) {
    var ctx = canvas.getContext('2d');
    var width = 1;
    var height = 1;
    var dpr = 1;

    // 보드 배치 계산 결과 (CSS px 기준)
    var playRect = { x: 0, y: 0, w: 1, h: 1 };
    var boardLayout = { offsetX: 0, offsetY: 0, scale: 1, boardPx: 1, cellPx: 1 };
    // 월드 기준 가시 영역 (화면 밖 컬링용)
    var visMinX = 0;
    var visMinY = 0;
    var visMaxX = WORLD_SIZE;
    var visMaxY = WORLD_SIZE;

    // 이미지 에셋 캐시 & 가공 스프라이트 캐시 (매 프레임 생성 금지)
    var images = Object.create(null);         // key -> { img, loaded, failed }
    var flashCache = Object.create(null);     // key -> 피격 합성 캔버스
    var rimCache = Object.create(null);       // key -> 먹색 적 옅은 달빛 테두리 합성 캔버스
    var outlineCache = Object.create(null);   // key -> 탑 뒤 가려진 적 전용 달빛 윤곽선 캔버스
    var disabledCache = Object.create(null);  // key -> 저주(잿빛) 탑 캐시
    var visRatioCache = Object.create(null);  // key -> { wRatio, hRatio } (스프라이트 알파 외곽 치수 1회 캐시)
    var groundCache = null;
    var groundCacheDirty = true;
    var gridOverlayCache = null;

    // 불빛 스프라이트 캐시 (lighter 합성용)
    var glowSprites = {
      warm:    makeGlowSprite(246, 146, 74, 0.58),  // 궁수·성문 초롱
      ember:   makeGlowSprite(242, 92, 48, 0.65),   // 화포 심지
      charm:   makeGlowSprite(96, 178, 242, 0.55),  // 결계 부적탑 푸른 빛
      water:   makeGlowSprite(92, 214, 224, 0.52),  // 우물 신당 물빛
      crimson: makeGlowSprite(226, 56, 42, 0.68)    // 귀문 붉은 소용돌이
    };

    // 그리기용 움직임 상태 (코어 state는 수정하지 않고 렌더러 내부 Map으로만 관리)
    var enemyAnim = new Map(); // id -> { x, y, facingLeft, walkPhase, moving, trail, trailTimer, gen }
    var towerAnim = new Map(); // uid -> { dropT, recoilT, recoilAngle, shakeT, gen }
    var animGen = 0;
    var seenEffects = new Set(); // 코어 effects에서 1회성 입자 스폰 추적

    // Y-sort 및 가림 판정용 재사용 풀/격자 (매 프레임 객체 생성 및 전체 탑 순회 방지)
    var renderQueue = [];
    var queuePool = [];
    var queueUsed = 0;
    var occludedList = []; // { enemy, pose } 재사용 풀 참조
    var occludedPool = [];
    var occludedUsed = 0;
    var posePool = [];
    var poseUsed = 0;

    // 탑 경계 13x13 격자 캐시 (탑 목록 변경 시에만 재구성)
    var towerGrid = new Array(GRID_TOTAL);
    var towerBoundPool = new Array(GRID_TOTAL);
    for (var tgIdx = 0; tgIdx < GRID_TOTAL; tgIdx++) {
      towerGrid[tgIdx] = null;
      towerBoundPool[tgIdx] = { minX: 0, maxX: 0, minY: 0, maxY: 0, footY: 0 };
    }
    var towerGridSig = '';

    // 화면 연출 상태
    var elapsedSec = 0;
    var sunriseT = 0;
    var shakeMs = 0;
    var shakeTotalMs = 140;
    var shakePower = 0;

    // 고정 크기 원형 버퍼 입자 풀 (동시 최대 300개, splice/shift 및 객체 재생성 0회)
    var particlePool = new Array(MAX_PARTICLES);
    for (var pi = 0; pi < MAX_PARTICLES; pi++) {
      particlePool[pi] = {
        active: false,
        x: 0, y: 0, vx: 0, vy: 0,
        radius: 0, ttl: 0, maxTtl: 0,
        color: '#0a0c12', kind: 'ink', rot: 0
      };
    }
    var particleCursor = 0;
    var activeParticleCount = 0;
    var frameParticleBudget = FRAME_PARTICLE_BUDGET;
    var frameFloaterBudget = FRAME_FLOATER_BUDGET;

    // 먼지 고리, 시너지 붓 획, 플로팅 숫자
    var dustRings = [];
    var brushSlashes = [];
    var floaters = [];

    // 성능 계측 (?perf=1일 때만 활성)
    var perfSamples = [];
    var perfAvgMs = 0;
    var perfLastMs = 0;

    // 타이틀/배경 부유 입자
    var embers = [];
    for (var ei = 0; ei < 26; ei++) {
      embers.push({
        x: Math.random(),
        y: Math.random(),
        vy: 0.012 + Math.random() * 0.02,
        vx: (Math.random() - 0.5) * 0.008,
        r: 1 + Math.random() * 1.8,
        a: 0.15 + Math.random() * 0.35,
        red: Math.random() < 0.32
      });
    }

    function loadAssets() {
      if (!window.DG_ASSETS || !window.DG_ASSETS.images) return;
      var map = window.DG_ASSETS.images;
      var keys = Object.keys(map);
      for (var i = 0; i < keys.length; i++) {
        (function (key, src) {
          if (typeof src !== 'string' || !src) return;
          var entry = { img: new Image(), loaded: false, failed: false };
          images[key] = entry;
          entry.img.onload = function () {
            entry.loaded = true;
            if (key === 'board' || key === 'ground') groundCacheDirty = true;
          };
          entry.img.onerror = function () {
            entry.failed = true;
          };
          entry.img.src = src;
        })(keys[i], map[keys[i]]);
      }
    }

    function getImg(key) {
      var e = images[key];
      return e && e.loaded && !e.failed ? e.img : null;
    }

    // 스프라이트별 보이는(알파 >= 128) 외곽 비율 1회 계산 캐시 (14px 하한 및 AABB 가림 판정용)
    function getSpriteVisibleRatio(key, img) {
      var cached = visRatioCache[key];
      if (cached) return cached;
      var fallback = { wRatio: 0.78, hRatio: 0.78 };
      try {
        var sw = Math.min(128, img.naturalWidth || img.width || 128);
        var sh = Math.min(128, img.naturalHeight || img.height || 128);
        var c = document.createElement('canvas');
        c.width = sw;
        c.height = sh;
        var cctx = c.getContext('2d');
        cctx.drawImage(img, 0, 0, sw, sh);
        var data = cctx.getImageData(0, 0, sw, sh).data;
        var minX = sw;
        var minY = sh;
        var maxX = -1;
        var maxY = -1;
        for (var y = 0; y < sh; y++) {
          var rowOff = y * sw * 4;
          for (var x = 0; x < sw; x++) {
            if (data[rowOff + x * 4 + 3] >= 128) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX >= minX && maxY >= minY) {
          var wr = clamp((maxX - minX + 1) / sw, 0.35, 1);
          var hr = clamp((maxY - minY + 1) / sh, 0.35, 1);
          cached = { wRatio: wr, hRatio: hr };
          visRatioCache[key] = cached;
          return cached;
        }
      } catch (e) {
        // file:// tainted canvas 폴백
      }
      visRatioCache[key] = fallback;
      return fallback;
    }

    // 피격 합성본 (투명 여백 보존)
    function getHitFlashImg(key, img) {
      var cached = flashCache[key];
      if (cached) return cached;
      var c = document.createElement('canvas');
      var w = Math.min(256, img.naturalWidth || img.width || 128);
      var h = Math.min(256, img.naturalHeight || img.height || 128);
      c.width = w;
      c.height = h;
      var cctx = c.getContext('2d');
      cctx.drawImage(img, 0, 0, w, h);
      cctx.globalCompositeOperation = 'source-atop';
      cctx.fillStyle = 'rgba(255, 244, 232, 0.55)';
      cctx.fillRect(0, 0, w, h);
      flashCache[key] = c;
      return c;
    }

    // 순수 달빛 윤곽선 캔버스 (내부는 투명, 외곽만 달빛색)
    function getMoonOutlineImg(key, img) {
      var cached = outlineCache[key];
      if (cached) return cached;
      var c = document.createElement('canvas');
      var w = Math.min(192, img.naturalWidth || img.width || 128);
      var h = Math.min(192, img.naturalHeight || img.height || 128);
      c.width = w;
      c.height = h;
      var cctx = c.getContext('2d');

      var d = Math.max(1.5, w * 0.012);
      var dirs = [
        [d, 0], [-d, 0], [0, d], [0, -d],
        [d * 0.72, d * 0.72], [-d * 0.72, d * 0.72],
        [d * 0.72, -d * 0.72], [-d * 0.72, -d * 0.72]
      ];
      for (var i = 0; i < dirs.length; i++) {
        cctx.drawImage(img, dirs[i][0], dirs[i][1], w, h);
      }
      cctx.globalCompositeOperation = 'source-in';
      cctx.fillStyle = 'rgba(196, 222, 255, 0.85)';
      cctx.fillRect(0, 0, w, h);

      cctx.globalCompositeOperation = 'destination-out';
      cctx.drawImage(img, 0, 0, w, h);

      outlineCache[key] = c;
      return c;
    }

    // 먹색 적 옅은 달빛 테두리 합성본 (1회 캐시)
    function getDarkRimImg(key, img) {
      var cached = rimCache[key];
      if (cached) return cached;
      var outline = getMoonOutlineImg(key, img);
      var c = document.createElement('canvas');
      var w = Math.min(256, img.naturalWidth || img.width || 128);
      var h = Math.min(256, img.naturalHeight || img.height || 128);
      c.width = w;
      c.height = h;
      var cctx = c.getContext('2d');
      cctx.globalAlpha = 0.42;
      cctx.drawImage(outline, 0, 0, w, h);
      cctx.globalAlpha = 1;
      cctx.drawImage(img, 0, 0, w, h);
      rimCache[key] = c;
      return c;
    }

    // 저주(잿빛) 탑 캐시 (ctx.filter 매 프레임 사용 회피)
    function getDisabledTowerImg(key, img) {
      var cached = disabledCache[key];
      if (cached) return cached;
      var c = document.createElement('canvas');
      var w = Math.min(192, img.naturalWidth || img.width || 128);
      var h = Math.min(192, img.naturalHeight || img.height || 128);
      c.width = w;
      c.height = h;
      var cctx = c.getContext('2d');
      cctx.drawImage(img, 0, 0, w, h);
      try {
        var idata = cctx.getImageData(0, 0, w, h);
        var data = idata.data;
        for (var i = 0; i < data.length; i += 4) {
          if (data[i + 3] === 0) continue;
          var lum = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) * 0.65;
          data[i] = lum;
          data[i + 1] = lum;
          data[i + 2] = lum + 6;
        }
        cctx.putImageData(idata, 0, 0);
      } catch (e) {
        cctx.globalCompositeOperation = 'source-atop';
        cctx.fillStyle = 'rgba(42, 46, 56, 0.62)';
        cctx.fillRect(0, 0, w, h);
      }
      disabledCache[key] = c;
      return c;
    }

    function ensureGridOverlayCache(grid) {
      if (gridOverlayCache) return;
      var cols = grid ? grid.cols : GRID_COLS;
      var rows = grid ? grid.rows : GRID_ROWS;
      var cell = grid ? grid.cell : CELL_SIZE;
      var w = cols * cell;
      var h = rows * cell;
      gridOverlayCache = document.createElement('canvas');
      gridOverlayCache.width = w;
      gridOverlayCache.height = h;
      var gctx = gridOverlayCache.getContext('2d');

      gctx.strokeStyle = 'rgba(232, 224, 207, 0.17)';
      gctx.lineWidth = 1;
      gctx.beginPath();
      for (var c2 = 0; c2 <= cols; c2++) {
        var x = c2 * cell + 0.5;
        gctx.moveTo(x, 0);
        gctx.lineTo(x, h);
      }
      for (var r2 = 0; r2 <= rows; r2++) {
        var y = r2 * cell + 0.5;
        gctx.moveTo(0, y);
        gctx.lineTo(w, y);
      }
      gctx.stroke();
    }

    function rebuildGroundCache(grid) {
      var cols = grid ? grid.cols : GRID_COLS;
      var rows = grid ? grid.rows : GRID_ROWS;
      var cell = grid ? grid.cell : CELL_SIZE;
      var w = cols * cell;
      var h = rows * cell;

      if (!groundCache) {
        groundCache = document.createElement('canvas');
      }
      groundCache.width = w;
      groundCache.height = h;
      var gctx = groundCache.getContext('2d');

      var boardImg = getImg('board');
      var groundImg = getImg('ground');

      if (boardImg) {
        gctx.drawImage(boardImg, 0, 0, w, h);
      } else if (groundImg) {
        var pat = gctx.createPattern(groundImg, 'repeat');
        if (pat) {
          gctx.fillStyle = pat;
          gctx.fillRect(0, 0, w, h);
        } else {
          gctx.drawImage(groundImg, 0, 0, w, h);
        }
        gctx.fillStyle = 'rgba(15, 22, 36, 0.58)';
        gctx.fillRect(0, 0, w, h);
        var vig = gctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.3, w * 0.5, h * 0.5, w * 0.72);
        vig.addColorStop(0, 'rgba(10, 14, 24, 0)');
        vig.addColorStop(1, 'rgba(8, 11, 18, 0.34)');
        gctx.fillStyle = vig;
        gctx.fillRect(0, 0, w, h);
      } else {
        var bgGrad = gctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.08, w * 0.5, h * 0.5, w * 0.74);
        bgGrad.addColorStop(0, '#242c3c');
        bgGrad.addColorStop(1, '#161c28');
        gctx.fillStyle = bgGrad;
        gctx.fillRect(0, 0, w, h);

        for (var r = 0; r < rows; r++) {
          for (var c = 0; c < cols; c++) {
            var hash = ((c * 73856093) ^ (r * 19349663)) & 255;
            var alpha = (hash % 15) * 0.004;
            gctx.fillStyle = (c + r) % 2 === 0
              ? 'rgba(205, 220, 242,' + (0.02 + alpha) + ')'
              : 'rgba(8, 12, 20,' + (0.07 + alpha) + ')';
            gctx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);
          }
        }
      }

      groundCacheDirty = false;
    }

    function updateLayout(rect) {
      if (rect) {
        playRect = { x: rect.x, y: rect.y, w: Math.max(1, rect.w), h: Math.max(1, rect.h) };
      } else {
        playRect = { x: 0, y: 0, w: width, h: height };
      }
      var pad = Math.min(16, Math.min(playRect.w, playRect.h) * 0.03);
      var availW = Math.max(40, playRect.w - pad * 2);
      var availH = Math.max(40, playRect.h - pad * 2);
      var scale = Math.min(availW / WORLD_SIZE, availH / WORLD_SIZE);
      var boardPx = WORLD_SIZE * scale;
      boardLayout = {
        offsetX: playRect.x + (playRect.w - boardPx) * 0.5,
        offsetY: playRect.y + (playRect.h - boardPx) * 0.5,
        scale: scale,
        boardPx: boardPx,
        cellPx: CELL_SIZE * scale
      };

      var inv = 1 / Math.max(0.05, scale);
      visMinX = -boardLayout.offsetX * inv;
      visMinY = -boardLayout.offsetY * inv;
      visMaxX = (width - boardLayout.offsetX) * inv;
      visMaxY = (height - boardLayout.offsetY) * inv;
    }

    function isWorldVisible(x, y, margin) {
      var m = margin || 0;
      return x + m >= visMinX && x - m <= visMaxX && y + m >= visMinY && y - m <= visMaxY;
    }

    function resize(rect) {
      var nextW = Math.max(1, window.innerWidth);
      var nextH = Math.max(1, window.innerHeight);
      var nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      var nextPw = Math.round(nextW * nextDpr);
      var nextPh = Math.round(nextH * nextDpr);

      if (width !== nextW || height !== nextH || dpr !== nextDpr || canvas.width !== nextPw || canvas.height !== nextPh) {
        width = nextW;
        height = nextH;
        dpr = nextDpr;
        canvas.width = nextPw;
        canvas.height = nextPh;
        canvas.style.width = width + 'px';
        canvas.style.height = height + 'px';
      }
      updateLayout(rect);
    }

    function screenToCell(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      var x = clientX - rect.left;
      var y = clientY - rect.top;
      var wx = (x - boardLayout.offsetX) / boardLayout.scale;
      var wy = (y - boardLayout.offsetY) / boardLayout.scale;
      if (wx < 0 || wy < 0 || wx >= WORLD_SIZE || wy >= WORLD_SIZE) return null;
      var c = Math.floor(wx / CELL_SIZE);
      var r = Math.floor(wy / CELL_SIZE);
      if (c < 0 || c >= GRID_COLS || r < 0 || r >= GRID_ROWS) return null;
      return { c: c, r: r };
    }

    function addShake(power, durationMs) {
      shakePower = Math.max(shakePower, power || 4);
      shakeTotalMs = Math.min(150, durationMs || 130);
      shakeMs = shakeTotalMs;
    }

    // 원형 버퍼 슬롯에 입자 기록 (프레임 예산 초과 시 생략, 배열 이동·할당 0회)
    function emitParticle(x, y, vx, vy, radius, maxTtl, color, kind, rot) {
      if (frameParticleBudget <= 0) return false;
      frameParticleBudget--;
      var slot = particlePool[particleCursor];
      particleCursor = (particleCursor + 1) % MAX_PARTICLES;
      if (!slot.active) activeParticleCount++;
      slot.active = true;
      slot.x = x;
      slot.y = y;
      slot.vx = vx;
      slot.vy = vy;
      slot.radius = radius;
      slot.ttl = 0;
      slot.maxTtl = maxTtl;
      slot.color = color;
      slot.kind = kind;
      slot.rot = rot;
      return true;
    }

    // 처치 먹물 튀김 + 타고 남은 부적 재
    function spawnInkBurst(x, y, count, withAsh) {
      if (frameParticleBudget <= 0 || !isWorldVisible(x, y, 36)) return;
      var n = Math.min(count || 11, frameParticleBudget);
      for (var i = 0; i < n; i++) {
        var ang = Math.random() * Math.PI * 2;
        var spd = 28 + Math.random() * 82;
        var isAsh = withAsh && i % 3 === 0;
        emitParticle(
          x + (Math.random() - 0.5) * 8,
          y + (Math.random() - 0.5) * 8,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd - (isAsh ? 22 : 4),
          isAsh ? (1.6 + Math.random() * 2.2) : (2.6 + Math.random() * 5.2),
          isAsh ? (0.48 + Math.random() * 0.36) : (0.3 + Math.random() * 0.28),
          isAsh ? '#d94832' : '#0a0c12',
          isAsh ? 'ash' : 'ink',
          Math.random() * Math.PI * 2
        );
      }
    }

    // 주홍 불티 (포탄 폭발·불타기)
    function spawnEmberSparks(x, y, count, upward) {
      if (frameParticleBudget <= 0 || !isWorldVisible(x, y, 36)) return;
      var n = Math.min(count, frameParticleBudget);
      for (var i = 0; i < n; i++) {
        var ang = upward ? (-Math.PI * 0.5 + (Math.random() - 0.5) * 1.1) : (Math.random() * Math.PI * 2);
        var spd = upward ? (22 + Math.random() * 34) : (36 + Math.random() * 72);
        emitParticle(
          x + (Math.random() - 0.5) * 12,
          y + (Math.random() - 0.5) * 10,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd - (upward ? 16 : 6),
          1.5 + Math.random() * 2.2,
          0.34 + Math.random() * 0.28,
          i % 2 === 0 ? '#f47b42' : '#ffd278',
          'ember',
          0
        );
      }
    }

    // 물방울 (우물 신당)
    function spawnWaterDrops(x, y, count) {
      if (frameParticleBudget <= 0 || !isWorldVisible(x, y, 36)) return;
      var n = Math.min(count, frameParticleBudget);
      for (var i = 0; i < n; i++) {
        var ang = Math.random() * Math.PI * 2;
        var spd = 28 + Math.random() * 54;
        emitParticle(
          x + (Math.random() - 0.5) * 8,
          y + (Math.random() - 0.5) * 8,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd - 14,
          1.8 + Math.random() * 2,
          0.32 + Math.random() * 0.22,
          i % 2 === 0 ? '#84e2f2' : '#d2f6ff',
          'drop',
          0
        );
      }
    }

    // 탑 착지 먹물 먼지 고리
    function spawnDustRing(x, y, maxRadius) {
      if (!isWorldVisible(x, y, (maxRadius || 28) + 12)) return;
      if (dustRings.length >= MAX_RINGS) dustRings.shift();
      dustRings.push({
        x: x,
        y: y,
        maxRadius: maxRadius || 28,
        ttl: 0,
        maxTtl: 0.3
      });
    }

    // 시너지 큰 붓 획
    function spawnSynergySlash(id, x, y) {
      if (!isWorldVisible(x, y, 96)) return;
      if (brushSlashes.length >= MAX_SLASHES) brushSlashes.shift();
      var pal = SYNERGY_COLOR[id] || SYNERGY_COLOR.inferno;
      brushSlashes.push({
        x: x,
        y: y,
        angle: -0.45 + (Math.random() - 0.5) * 0.55,
        len: 76 + Math.random() * 22,
        main: pal.main,
        core: pal.core,
        ttl: 0,
        maxTtl: 0.38
      });
    }

    function addFloater(x, y, text, color, size, vy) {
      if (frameFloaterBudget <= 0 || !isWorldVisible(x, y, 32)) return;
      frameFloaterBudget--;
      if (floaters.length >= MAX_FLOATERS) floaters.shift();
      floaters.push({
        x: x + (Math.random() - 0.5) * 10,
        y: y - 6,
        text: text,
        color: color || '#e8e0cf',
        size: size || 12,
        vy: vy || -28,
        ttl: 0,
        maxTtl: 0.72
      });
    }

    function getOrCreateTowerAnim(uid) {
      var a = towerAnim.get(uid);
      if (!a) {
        a = { dropT: 0, recoilT: 0, recoilAngle: 0, shakeT: 0, gen: animGen };
        towerAnim.set(uid, a);
      }
      return a;
    }

    // 대량 이벤트 스파이크 방지: 화면 안 우선 + 근접 위치 묶기 + 프레임 생성 예산 적용
    function pushEvents(events) {
      if (!Array.isArray(events) || events.length === 0) return;

      var dense = events.length > 24;
      var killBuckets = dense ? Object.create(null) : null;
      var synBuckets = dense ? Object.create(null) : null;
      var slashBudget = 3;

      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        if (!ev) continue;

        if (ev.type === 'hit') {
          if (frameFloaterBudget <= 0) continue;
          if (!isWorldVisible(ev.x, ev.y, 24)) continue;
          if (dense && !ev.crit && (i & 1) === 1) continue;
          var dmg = Math.max(1, Math.round(ev.damage || 0));
          addFloater(
            ev.x,
            ev.y - 8,
            ev.crit ? dmg + '!' : String(dmg),
            ev.crit ? '#f05a44' : '#e8e0cf',
            ev.crit ? 17 : 11,
            ev.crit ? -38 : -24
          );
        } else if (ev.type === 'kill') {
          if (!isWorldVisible(ev.x, ev.y, 36)) continue;
          var skipKillBurst = false;
          if (killBuckets) {
            var kb = ((ev.x >> 5) << 10) | (ev.y >> 5);
            if (killBuckets[kb]) skipKillBurst = true;
            else killBuckets[kb] = true;
          }
          if (!skipKillBurst && frameParticleBudget > 0) {
            spawnInkBurst(ev.x, ev.y, dense ? 5 : 10, true);
          }
          if (ev.gold > 0 && frameFloaterBudget > 0 && !skipKillBurst) {
            addFloater(ev.x, ev.y - 12, '+' + ev.gold + '냥', '#d9b057', 12, -32);
          }
        } else if (ev.type === 'bossDown') {
          if (isWorldVisible(ev.x, ev.y, 64)) {
            spawnInkBurst(ev.x, ev.y, 22, true);
            spawnEmberSparks(ev.x, ev.y, 8, false);
          }
          addShake(6, 150);
        } else if (ev.type === 'synergy') {
          if (!isWorldVisible(ev.x, ev.y, 64)) continue;
          if (synBuckets) {
            var sb = ev.id + ':' + (((ev.x >> 5) << 10) | (ev.y >> 5));
            if (synBuckets[sb]) continue;
            synBuckets[sb] = true;
          }
          var label = SYNERGY_LABEL[ev.id] || ev.id;
          addFloater(ev.x, ev.y - 20, label, '#f4c76b', 18, -36);
          if (slashBudget > 0) {
            slashBudget--;
            spawnSynergySlash(ev.id, ev.x, ev.y);
          }
          if (frameParticleBudget > 0) {
            spawnInkBurst(ev.x, ev.y, dense ? 4 : 8, true);
          }
          addShake(5, 140);
        } else if (ev.type === 'leak') {
          addShake(4.5, 130);
        } else if (ev.type === 'place') {
          var px = (ev.c + 0.5) * CELL_SIZE;
          var py = (ev.r + 0.5) * CELL_SIZE;
          var ta = getOrCreateTowerAnim(ev.uid);
          ta.dropT = 0.2;
          spawnDustRing(px, py + 12, 30);
          spawnInkBurst(px, py + 10, 6, false);
        } else if (ev.type === 'shot') {
          var sa = getOrCreateTowerAnim(ev.uid);
          if (ev.kind === 'bell') {
            sa.shakeT = 0.28;
          } else {
            sa.recoilT = 0.08;
          }
        } else if (ev.type === 'towerDestroyed') {
          addShake(5.5, 145);
        }
      }
    }

    function resetEffects() {
      for (var i = 0; i < MAX_PARTICLES; i++) {
        particlePool[i].active = false;
      }
      particleCursor = 0;
      activeParticleCount = 0;
      frameParticleBudget = FRAME_PARTICLE_BUDGET;
      frameFloaterBudget = FRAME_FLOATER_BUDGET;
      dustRings.length = 0;
      brushSlashes.length = 0;
      floaters.length = 0;
      enemyAnim.clear();
      towerAnim.clear();
      seenEffects.clear();
      towerGridSig = '';
      for (var t = 0; t < GRID_TOTAL; t++) towerGrid[t] = null;
      animGen = 0;
      sunriseT = 0;
      shakeMs = 0;
    }

    function updateVisuals(dtSec, state) {
      elapsedSec += dtSec;
      frameParticleBudget = FRAME_PARTICLE_BUDGET;
      frameFloaterBudget = FRAME_FLOATER_BUDGET;

      if (shakeMs > 0) {
        shakeMs = Math.max(0, shakeMs - dtSec * 1000);
      }
      if (state && state.phase === 'won') {
        sunriseT = Math.min(1, sunriseT + dtSec * 0.42);
      } else {
        sunriseT = Math.max(0, sunriseT - dtSec * 1.2);
      }

      // 배경 부유 입자
      for (var ei = 0; ei < embers.length; ei++) {
        var em = embers[ei];
        em.y -= em.vy * dtSec;
        em.x += em.vx * dtSec;
        if (em.y < -0.04) {
          em.y = 1.04;
          em.x = Math.random();
        }
        if (em.x < -0.04) em.x = 1.04;
        if (em.x > 1.04) em.x = -0.04;
      }

      // 원형 버퍼 입자 업데이트
      if (activeParticleCount > 0) {
        for (var i = 0; i < MAX_PARTICLES; i++) {
          var p = particlePool[i];
          if (!p.active) continue;
          p.ttl += dtSec;
          if (p.ttl >= p.maxTtl) {
            p.active = false;
            activeParticleCount--;
            continue;
          }
          p.x += p.vx * dtSec;
          p.y += p.vy * dtSec;
          if (p.kind === 'drop') {
            p.vy += 120 * dtSec;
          } else if (p.kind === 'ember') {
            p.vy -= 26 * dtSec;
            p.vx *= 0.96;
          } else {
            p.vx *= 0.91;
            p.vy *= 0.91;
          }
        }
      }

      // 착지 먹물 먼지 고리
      for (var di = dustRings.length - 1; di >= 0; di--) {
        dustRings[di].ttl += dtSec;
        if (dustRings[di].ttl >= dustRings[di].maxTtl) dustRings.splice(di, 1);
      }

      // 시너지 큰 붓 획
      for (var si = brushSlashes.length - 1; si >= 0; si--) {
        brushSlashes[si].ttl += dtSec;
        if (brushSlashes[si].ttl >= brushSlashes[si].maxTtl) brushSlashes.splice(si, 1);
      }

      // 플로팅 텍스트
      for (var j = floaters.length - 1; j >= 0; j--) {
        var f = floaters[j];
        f.ttl += dtSec;
        if (f.ttl >= f.maxTtl) {
          floaters.splice(j, 1);
          continue;
        }
        f.y += f.vy * dtSec;
        f.vy *= 0.95;
      }

      if (!state) return;

      animGen++;

      // 적 움직임(걸음 위상·방향·유령 잔상) 갱신
      if (Array.isArray(state.enemies)) {
        for (var k = 0; k < state.enemies.length; k++) {
          var en = state.enemies[k];
          var prev = enemyAnim.get(en.id);
          if (!prev) {
            enemyAnim.set(en.id, {
              x: en.x,
              y: en.y,
              facingLeft: false,
              walkPhase: (en.id * 1.37) % (Math.PI * 2),
              moving: false,
              trail: [],
              trailTimer: 0,
              gen: animGen
            });
          } else {
            var dx = en.x - prev.x;
            var dy = en.y - prev.y;
            var dist = Math.hypot(dx, dy);
            if (dx < -0.15) prev.facingLeft = true;
            else if (dx > 0.15) prev.facingLeft = false;
            prev.moving = dist > 0.08 && !(en.stunMs > 0);
            if (prev.moving) {
              prev.walkPhase += dist * 0.16;
            }
            if (GHOST_KINDS[en.kind]) {
              prev.trailTimer += dtSec;
              if (prev.trailTimer >= 0.065) {
                prev.trailTimer = 0;
                prev.trail.unshift({ x: prev.x, y: prev.y });
                if (prev.trail.length > 2) prev.trail.length = 2;
              }
            }
            prev.x = en.x;
            prev.y = en.y;
            prev.gen = animGen;
          }
        }
        if (enemyAnim.size > state.enemies.length) {
          enemyAnim.forEach(function (val, key) {
            if (val.gen !== animGen) enemyAnim.delete(key);
          });
        }
      }

      // 탑 애니메이션(착지·반동·범종 떨림) 갱신
      if (Array.isArray(state.towers)) {
        for (var t = 0; t < state.towers.length; t++) {
          var tw = state.towers[t];
          var ta = towerAnim.get(tw.uid);
          if (ta) {
            ta.gen = animGen;
            if (ta.dropT > 0) ta.dropT = Math.max(0, ta.dropT - dtSec);
            if (ta.recoilT > 0) ta.recoilT = Math.max(0, ta.recoilT - dtSec);
            if (ta.shakeT > 0) ta.shakeT = Math.max(0, ta.shakeT - dtSec);
            ta.recoilAngle = tw.angle || 0;
          }
        }
        if (towerAnim.size > state.towers.length + 8) {
          towerAnim.forEach(function (val, key) {
            if (val.gen !== animGen) towerAnim.delete(key);
          });
        }
      }

      // 신규 코어 이펙트 감지 -> 불티·물방울 입자 1회 스폰 (예산 내)
      if (Array.isArray(state.effects)) {
        for (var efIdx = 0; efIdx < state.effects.length; efIdx++) {
          var ef = state.effects[efIdx];
          if (seenEffects.has(ef.id)) continue;
          seenEffects.add(ef.id);
          if (frameParticleBudget <= 0 || !isWorldVisible(ef.x, ef.y, 60)) continue;
          if (ef.type === 'blast') {
            spawnEmberSparks(ef.x, ef.y, 6, false);
          } else if (ef.type === 'splash' && ef.tower !== 'oil') {
            spawnWaterDrops(ef.x, ef.y, 5);
          } else if (ef.type === 'burn') {
            spawnEmberSparks(ef.x, ef.y, 3, true);
          }
        }
        if (seenEffects.size > 200) {
          var activeIds = Object.create(null);
          for (var aIdx = 0; aIdx < state.effects.length; aIdx++) activeIds[state.effects[aIdx].id] = true;
          seenEffects.forEach(function (id) {
            if (!activeIds[id]) seenEffects.delete(id);
          });
        }
      }
    }

    // 탑 경계 13x13 격자 캐시 동기화 (탑 구성 변화 시에만 갱신)
    function syncTowerGrid(towers) {
      var len = Array.isArray(towers) ? towers.length : 0;
      var sumUid = 0;
      for (var su = 0; su < len; su++) sumUid += towers[su].uid;
      var sig = len + ':' + sumUid;
      if (sig === towerGridSig) return;
      towerGridSig = sig;
      for (var i = 0; i < GRID_TOTAL; i++) towerGrid[i] = null;
      for (var ti = 0; ti < len; ti++) {
        var tw = towers[ti];
        var cellIdx = tw.r * GRID_COLS + tw.c;
        if (cellIdx < 0 || cellIdx >= GRID_TOTAL) continue;
        var twFootY = (tw.r + 0.94) * CELL_SIZE;
        var cx = (tw.c + 0.5) * CELL_SIZE;
        var sz = tw.kind === 'wall' ? (CELL_SIZE * 1.0) : (CELL_SIZE * 1.1);
        var halfW = sz * 0.5;
        var topY = tw.kind === 'wall' ? (twFootY - CELL_SIZE * 0.94) : (twFootY - sz + 3);
        var b = towerBoundPool[cellIdx];
        b.minX = cx - halfW;
        b.maxX = cx + halfW;
        b.minY = topY;
        b.maxY = twFootY;
        b.footY = twFootY;
        towerGrid[cellIdx] = b;
      }
    }

    // 배경 하늘 (남색 -> 새벽빛, 승리 시 해 뜨는 연출)
    function drawSky(state) {
      var waveRatio = 0;
      if (state) {
        var total = state.totalWaves || 20;
        var w = state.phase === 'won' ? total : (state.wave || 0);
        waveRatio = clamp(w / total, 0, 1);
      }

      var topColor;
      var midColor;
      var botColor;

      if (waveRatio < 0.65) {
        var t1 = waveRatio / 0.65;
        topColor = lerpColor([8, 10, 18], [16, 22, 38], t1);
        midColor = lerpColor([13, 17, 29], [28, 36, 56], t1);
        botColor = lerpColor([18, 22, 34], [46, 44, 58], t1);
      } else {
        var t2 = (waveRatio - 0.65) / 0.35;
        topColor = lerpColor([16, 22, 38], [40, 48, 72], t2);
        midColor = lerpColor([28, 36, 56], [96, 62, 66], t2);
        botColor = lerpColor([46, 44, 58], [166, 86, 62], t2);
      }

      if (sunriseT > 0) {
        topColor = lerpColor([40, 48, 72], [72, 76, 102], sunriseT);
        midColor = lerpColor([96, 62, 66], [176, 98, 70], sunriseT);
        botColor = lerpColor([166, 86, 62], [234, 166, 108], sunriseT);
      }

      var grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, topColor);
      grad.addColorStop(0.58, midColor);
      grad.addColorStop(1, botColor);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      if (sunriseT > 0.01) {
        var sunX = width * 0.5;
        var sunY = lerp(height * 0.78, height * 0.34, sunriseT);
        var sunR = Math.min(width, height) * 0.14;
        var glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.15, sunX, sunY, sunR * 3.4);
        glow.addColorStop(0, 'rgba(246, 212, 150,' + (0.65 * sunriseT) + ')');
        glow.addColorStop(0.35, 'rgba(218, 96, 58,' + (0.36 * sunriseT) + ')');
        glow.addColorStop(1, 'rgba(218, 96, 58, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);

        ctx.beginPath();
        ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(232, 92, 54,' + (0.85 * sunriseT) + ')';
        ctx.fill();
      }

      if (!state || state.phase === 'won' || state.phase === 'lost') {
        drawInkMountains(sunriseT);
      }

      for (var i = 0; i < embers.length; i++) {
        var em = embers[i];
        ctx.fillStyle = em.red
          ? 'rgba(208, 72, 48,' + em.a + ')'
          : 'rgba(232, 224, 207,' + (em.a * 0.45) + ')';
        ctx.beginPath();
        ctx.arc(em.x * width, em.y * height, em.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function drawInkMountains(bright) {
      ctx.save();
      var baseY = height * 0.78;
      ctx.beginPath();
      ctx.moveTo(0, height);
      ctx.lineTo(0, baseY - 30);
      ctx.quadraticCurveTo(width * 0.22, baseY - 120, width * 0.45, baseY - 40);
      ctx.quadraticCurveTo(width * 0.72, baseY - 150, width, baseY - 55);
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = bright > 0.2 ? 'rgba(28, 24, 30, 0.55)' : 'rgba(10, 12, 18, 0.65)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, height);
      ctx.lineTo(0, baseY + 25);
      ctx.quadraticCurveTo(width * 0.28, baseY - 35, width * 0.52, baseY + 12);
      ctx.quadraticCurveTo(width * 0.8, baseY - 48, width, baseY + 15);
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = 'rgba(9, 11, 16, 0.88)';
      ctx.fill();
      ctx.restore();
    }

    // 판 위 새벽빛 색 막 (1~7 달빛 -> 8~15 보랏빛 -> 16~20 붉은 여명, 불투명도 <= 0.15)
    function drawBoardDawnTint(state) {
      var w = state ? (state.wave || 0) : 0;
      var fill = 'rgba(84, 126, 208, 0.08)';
      if (state && state.phase === 'won') {
        fill = 'rgba(240, 164, 92, 0.14)';
      } else if (w <= 7) {
        var t1 = clamp(w / 7, 0, 1);
        fill = 'rgba(' + Math.round(lerp(78, 108, t1)) + ',' + Math.round(lerp(122, 112, t1)) + ',' + Math.round(lerp(208, 200, t1)) + ',' + (0.08 + t1 * 0.02).toFixed(3) + ')';
      } else if (w <= 15) {
        var t2 = clamp((w - 7) / 8, 0, 1);
        fill = 'rgba(' + Math.round(lerp(116, 158, t2)) + ',' + Math.round(lerp(96, 86, t2)) + ',' + Math.round(lerp(192, 154, t2)) + ',' + (0.1 + t2 * 0.02).toFixed(3) + ')';
      } else {
        var t3 = clamp((w - 15) / 5, 0, 1);
        fill = 'rgba(' + Math.round(lerp(182, 226, t3)) + ',' + Math.round(lerp(92, 118, t3)) + ',' + Math.round(lerp(88, 72, t3)) + ',' + (0.11 + t3 * 0.03).toFixed(3) + ')';
      }
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);
    }

    // 판 바깥 테두리 장식
    function drawBoardFrame() {
      var frameImg = getImg('frame');
      if (frameImg) {
        var fSize = WORLD_SIZE * (1600 / 1248);
        var fOff = -(fSize - WORLD_SIZE) * 0.5;
        ctx.drawImage(frameImg, fOff, fOff, fSize, fSize);
      } else {
        ctx.save();
        ctx.strokeStyle = 'rgba(232, 224, 207, 0.28)';
        ctx.lineWidth = 2;
        ctx.strokeRect(-4, -4, WORLD_SIZE + 8, WORLD_SIZE + 8);
        ctx.strokeStyle = 'rgba(12, 14, 20, 0.7)';
        ctx.lineWidth = 1;
        ctx.strokeRect(-1, -1, WORLD_SIZE + 2, WORLD_SIZE + 2);
        ctx.restore();
      }
    }

    function drawPath(path, style) {
      if (!Array.isArray(path) || path.length < 2) return;
      ctx.save();
      ctx.beginPath();
      for (var i = 0; i < path.length; i++) {
        var cx = (path[i].c + 0.5) * CELL_SIZE;
        var cy = (path[i].r + 0.5) * CELL_SIZE;
        if (i === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (style.underStroke) {
        ctx.strokeStyle = style.underStroke;
        ctx.lineWidth = style.width + (style.underExtra || 2.4);
        ctx.setLineDash([]);
        ctx.stroke();
      }

      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = style.width;
      ctx.setLineDash(style.dash);
      ctx.lineDashOffset = -elapsedSec * style.speed;
      ctx.stroke();
      ctx.setLineDash([]);

      if (style.arrows) {
        var stepSeg = style.arrowSpacing || 1.6;
        var flowSpeed = style.arrowSpeed || 0.9;
        var totalSegs = path.length - 1;
        var offset = (elapsedSec * flowSpeed) % stepSeg;
        var aScale = style.arrowScale || 1;

        ctx.fillStyle = style.arrowColor || style.stroke;
        ctx.strokeStyle = style.arrowOutline || style.underStroke || 'rgba(8, 10, 15, 0.65)';
        ctx.lineWidth = 1.4;

        for (var pos = offset; pos < totalSegs; pos += stepSeg) {
          var segIdx = Math.floor(pos);
          if (segIdx < 0 || segIdx >= totalSegs) continue;
          var frac = pos - segIdx;
          var p0 = path[segIdx];
          var p1 = path[segIdx + 1];
          var x0 = (p0.c + 0.5) * CELL_SIZE;
          var y0 = (p0.r + 0.5) * CELL_SIZE;
          var x1 = (p1.c + 0.5) * CELL_SIZE;
          var y1 = (p1.r + 0.5) * CELL_SIZE;
          var mx = x0 + (x1 - x0) * frac;
          var my = y0 + (y1 - y0) * frac;
          if (!isWorldVisible(mx, my, 20)) continue;
          var ang = Math.atan2(y1 - y0, x1 - x0);

          ctx.save();
          ctx.translate(mx, my);
          ctx.rotate(ang);
          ctx.beginPath();
          ctx.moveTo(6.2 * aScale, 0);
          ctx.lineTo(-4.4 * aScale, -4.2 * aScale);
          ctx.lineTo(-2.4 * aScale, 0);
          ctx.lineTo(-4.4 * aScale, 4.2 * aScale);
          ctx.closePath();
          ctx.stroke();
          ctx.fill();
          ctx.restore();
        }
      }
      ctx.restore();
    }

    // 기름 장판: 윤기 도는 검은 먹 웅덩이
    function drawHazards(hazards) {
      if (!Array.isArray(hazards)) return;
      for (var i = 0; i < hazards.length; i++) {
        var h = hazards[i];
        var cx = (h.c + 0.5) * CELL_SIZE;
        var cy = (h.r + 0.5) * CELL_SIZE;
        if (!isWorldVisible(cx, cy, 32)) continue;
        var fade = clamp((h.ttlMs || 1000) / 1000, 0.22, 1);
        var shimmer = 0.5 + 0.5 * Math.sin(elapsedSec * 3.2 + h.id);
        ctx.save();
        ctx.globalAlpha = 0.86 * fade;

        ctx.fillStyle = '#07080c';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 2, CELL_SIZE * 0.45, CELL_SIZE * 0.35, 0.14, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(cx + 9, cy + 5, CELL_SIZE * 0.2, CELL_SIZE * 0.14, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(136, 114, 88, 0.42)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = 'rgba(126, 162, 198,' + (0.18 + shimmer * 0.14) + ')';
        ctx.beginPath();
        ctx.ellipse(cx - 6, cy - 2, CELL_SIZE * 0.18, CELL_SIZE * 0.08, -0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(222, 212, 192,' + (0.1 + shimmer * 0.1) + ')';
        ctx.beginPath();
        ctx.ellipse(cx + 5, cy + 1, CELL_SIZE * 0.08, CELL_SIZE * 0.035, 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 바위 3종 (칸 위치로 결정적 선택: rock.1~3 -> rock -> 3종 수묵 도형)
    function drawRocks(rocks) {
      if (!Array.isArray(rocks)) return;
      var legacyRockImg = getImg('rock');
      for (var i = 0; i < rocks.length; i++) {
        var rk = rocks[i];
        var cx = (rk.c + 0.5) * CELL_SIZE;
        var cy = (rk.r + 0.5) * CELL_SIZE;
        if (!isWorldVisible(cx, cy, 36)) continue;

        var variant = ((rk.c * 7 + rk.r * 13) % 3 + 3) % 3 + 1;
        var rockImg = getImg('rock.' + variant) || legacyRockImg;

        ctx.fillStyle = 'rgba(5, 7, 12, 0.45)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 14, 19, 8, 0, 0, Math.PI * 2);
        ctx.fill();

        if (rockImg) {
          var sz = CELL_SIZE * 0.98;
          ctx.drawImage(rockImg, cx - sz * 0.5, cy - sz * 0.52, sz, sz);
        } else {
          ctx.save();
          ctx.translate(cx, cy);
          if (variant === 1) {
            ctx.fillStyle = '#2d333d';
            ctx.strokeStyle = '#68707d';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(-17, 11);
            ctx.quadraticCurveTo(-20, -6, -6, -14);
            ctx.quadraticCurveTo(10, -16, 18, -1);
            ctx.quadraticCurveTo(20, 12, 10, 14);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = 'rgba(84, 116, 86, 0.45)';
            ctx.beginPath();
            ctx.ellipse(-6, -6, 7, 4, -0.3, 0, Math.PI * 2);
            ctx.fill();
          } else if (variant === 2) {
            ctx.fillStyle = '#312924';
            ctx.strokeStyle = '#74665b';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(-15, 13);
            ctx.lineTo(-12, -10);
            ctx.lineTo(-4, -15);
            ctx.lineTo(4, -9);
            ctx.lineTo(12, -13);
            ctx.lineTo(15, 13);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.strokeStyle = 'rgba(218, 206, 186, 0.22)';
            ctx.beginPath();
            ctx.moveTo(-6, 10); ctx.lineTo(-5, -6);
            ctx.moveTo(4, 11); ctx.lineTo(5, -5);
            ctx.stroke();
          } else {
            ctx.fillStyle = '#363b45';
            ctx.strokeStyle = '#7e8694';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(-11, 14);
            ctx.lineTo(-10, -15);
            ctx.lineTo(0, -18);
            ctx.lineTo(10, -14);
            ctx.lineTo(11, 14);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.strokeStyle = 'rgba(12, 14, 20, 0.72)';
            ctx.beginPath();
            ctx.moveTo(-4, -12); ctx.lineTo(1, -3); ctx.lineTo(-2, 5);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }

    function drawSpawnAndGate(grid) {
      var sx = (grid.spawn.c + 0.5) * CELL_SIZE;
      var sy = (grid.spawn.r + 0.5) * CELL_SIZE;
      var spawnImg = getImg('spawn');

      if (isWorldVisible(sx, sy, 48)) {
        ctx.save();
        ctx.translate(sx, sy);
        if (spawnImg) {
          var ssz = CELL_SIZE * 1.08;
          ctx.drawImage(spawnImg, -ssz * 0.5, -ssz * 0.5, ssz, ssz);
        } else {
          ctx.rotate(elapsedSec * 1.1);
          for (var k = 0; k < 3; k++) {
            ctx.rotate((Math.PI * 2) / 3);
            ctx.strokeStyle = k === 0 ? '#c63b2b' : 'rgba(198, 59, 43, 0.55)';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(0, 0, 16 - k * 3.5, 0, Math.PI * 1.15);
            ctx.stroke();
          }
          ctx.rotate(-elapsedSec * 1.1);
          ctx.fillStyle = '#090a0e';
          ctx.beginPath();
          ctx.arc(0, 0, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f2cdc4';
          ctx.font = 'bold 12px ' + BRUSH_FONT;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('鬼', 0, 1);
        }
        ctx.restore();
      }

      var gx = (grid.goal.c + 0.5) * CELL_SIZE;
      var gy = (grid.goal.r + 0.5) * CELL_SIZE;
      var gateImg = getImg('gate');

      if (isWorldVisible(gx, gy, 48)) {
        ctx.save();
        ctx.translate(gx, gy);
        if (gateImg) {
          var gsz = CELL_SIZE * 1.12;
          ctx.drawImage(gateImg, -gsz * 0.5, -gsz * 0.54, gsz, gsz);
        } else {
          ctx.fillStyle = '#4e1f1b';
          ctx.strokeStyle = '#c9a14a';
          ctx.lineWidth = 1.6;
          ctx.fillRect(-15, -6, 30, 22);
          ctx.strokeRect(-15, -6, 30, 22);

          ctx.fillStyle = '#232833';
          ctx.strokeStyle = '#9aa0ac';
          ctx.beginPath();
          ctx.moveTo(-22, -6);
          ctx.lineTo(-14, -18);
          ctx.lineTo(14, -18);
          ctx.lineTo(22, -6);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#f2e8d4';
          ctx.font = 'bold 13px ' + BRUSH_FONT;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('門', 0, 6);
        }
        ctx.restore();
      }
    }

    // 탑 강화 인장 고리 (Lv2 붉은 회전 고리, Lv3 금빛 이중 고리 + 팔방 눈금)
    function drawTowerLevelRing(cx, footY, level) {
      if (!level || level < 2) return;
      ctx.save();
      ctx.translate(cx, footY - 4);
      ctx.scale(1, 0.52);

      if (level === 2) {
        ctx.rotate(elapsedSec * 0.55);
        ctx.strokeStyle = 'rgba(214, 62, 46, 0.82)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([10, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, 22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(236, 94, 72, 0.9)';
        for (var i = 0; i < 4; i++) {
          var a = (i * Math.PI) * 0.5;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * 22, Math.sin(a) * 22, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.rotate(elapsedSec * 0.42);
        ctx.strokeStyle = 'rgba(232, 188, 84, 0.9)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 23.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(246, 214, 126, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, 18.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(250, 222, 138, 0.92)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (var k = 0; k < 8; k++) {
          var ka = (k * Math.PI) / 4;
          var r0 = k % 2 === 0 ? 17.5 : 19.5;
          var r1 = k % 2 === 0 ? 25.5 : 24;
          ctx.moveTo(Math.cos(ka) * r0, Math.sin(ka) * r0);
          ctx.lineTo(Math.cos(ka) * r1, Math.sin(ka) * r1);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawTowerBody(kind, c, r, angle, level, disabledMs, alpha, uid) {
      var cx = (c + 0.5) * CELL_SIZE;
      var cy = (r + 0.5) * CELL_SIZE;
      var footY = (r + 0.94) * CELL_SIZE;
      if (!isWorldVisible(cx, cy, 48)) return;

      if (alpha == null || alpha >= 0.95) {
        if (kind !== 'wall' && level >= 2) {
          drawTowerLevelRing(cx, footY, level);
        }
      }

      // 움직임(착지 쿵 / 발사 반동 / 범종 떨림)
      var ta = uid != null ? towerAnim.get(uid) : null;
      var offX = 0;
      var offY = 0;
      var sx = 1;
      var sy = 1;
      var rot = 0;

      if (ta) {
        if (ta.dropT > 0) {
          var dp = 1 - ta.dropT / 0.2;
          if (dp < 0.72) {
            var fall = dp / 0.72;
            offY = -26 * (1 - fall * fall);
          } else {
            var bounce = Math.sin(((dp - 0.72) / 0.28) * Math.PI);
            sx = 1 + bounce * 0.055;
            sy = 1 - bounce * 0.055;
          }
        }
        if (ta.recoilT > 0) {
          var rp = Math.sin((ta.recoilT / 0.08) * Math.PI);
          var rAng = typeof angle === 'number' ? angle : (ta.recoilAngle || 0);
          offX -= Math.cos(rAng) * 3.2 * rp;
          offY -= Math.sin(rAng) * 3.2 * rp;
          sx *= 1 + 0.032 * rp;
          sy *= 1 + 0.032 * rp;
        }
        if (ta.shakeT > 0) {
          var sp = ta.shakeT / 0.28;
          rot = Math.sin(elapsedSec * 58) * 0.08 * sp;
          offX += Math.sin(elapsedSec * 66) * 1.8 * sp;
        }
      }

      // 변형(회전·팽창) 적용 후 출력 폭이 칸의 1.15배를 넘지 않도록 배율 제한
      var baseSz = kind === 'wall' ? (CELL_SIZE * 1.0) : (CELL_SIZE * 1.1);
      var outW = baseSz * (Math.abs(sx * Math.cos(rot)) + Math.abs(sy * Math.sin(rot)));
      if (outW > TOWER_MAX_WIDTH) {
        var limitMul = TOWER_MAX_WIDTH / outW;
        sx *= limitMul;
        sy *= limitMul;
      }

      ctx.save();
      if (alpha != null) ctx.globalAlpha = alpha;

      if (alpha == null || alpha >= 0.9) {
        ctx.fillStyle = 'rgba(5, 7, 12, 0.45)';
        ctx.beginPath();
        ctx.ellipse(cx, footY - 2, CELL_SIZE * 0.4, CELL_SIZE * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.translate(cx + offX, footY + offY);
      if (rot !== 0) ctx.rotate(rot);
      if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);

      var isDisabled = disabledMs > 0;
      var key = 'tower.' + kind;
      var img = getImg(key);

      if (img) {
        var drawImg = isDisabled ? getDisabledTowerImg(key, img) : img;
        var drawYTop = kind === 'wall' ? (-CELL_SIZE * 0.94) : (-baseSz + 3);
        ctx.drawImage(drawImg, -baseSz * 0.5, drawYTop, baseSz, baseSz);
      } else {
        ctx.translate(0, -CELL_SIZE * 0.44);
        var glyph = getTowerGlyph(kind);
        var baseFill = isDisabled ? '#30343d' : '#222733';
        var accent = isDisabled ? '#787d87' : '#c9a14a';
        if (!isDisabled) {
          if (kind === 'wall') { baseFill = '#353942'; accent = '#8b909c'; }
          else if (kind === 'archer') { baseFill = '#332920'; accent = '#d8b46a'; }
          else if (kind === 'cannon') { baseFill = '#252124'; accent = '#d85038'; }
          else if (kind === 'talisman') { baseFill = '#222b36'; accent = '#58a8c9'; }
          else if (kind === 'oil') { baseFill = '#1b191d'; accent = '#b07b42'; }
          else if (kind === 'bell') { baseFill = '#2c251d'; accent = '#cfa652'; }
          else if (kind === 'well') { baseFill = '#1d2d34'; accent = '#6cc6d9'; }
        }

        if (kind === 'wall') {
          ctx.fillStyle = baseFill;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.6;
          ctx.fillRect(-19, -19, 38, 38);
          ctx.strokeRect(-19, -19, 38, 38);
          ctx.strokeStyle = 'rgba(12,14,20,0.65)';
          ctx.beginPath();
          ctx.moveTo(-19, 0); ctx.lineTo(19, 0);
          ctx.moveTo(0, -19); ctx.lineTo(0, 0);
          ctx.moveTo(-8, 0); ctx.lineTo(-8, 19);
          ctx.moveTo(9, 0); ctx.lineTo(9, 19);
          ctx.stroke();
        } else if (kind === 'bell' || kind === 'well' || kind === 'oil') {
          ctx.fillStyle = baseFill;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, 17, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillStyle = baseFill;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.8;
          ctx.fillRect(-17, -17, 34, 34);
          ctx.strokeRect(-17, -17, 34, 34);
        }

        if ((kind === 'archer' || kind === 'cannon') && typeof angle === 'number') {
          ctx.save();
          ctx.rotate(angle);
          ctx.strokeStyle = accent;
          ctx.lineWidth = kind === 'cannon' ? 4 : 2;
          ctx.beginPath();
          ctx.moveTo(4, 0);
          ctx.lineTo(19, 0);
          ctx.stroke();
          ctx.restore();
        }

        if (kind === 'talisman') {
          ctx.fillStyle = isDisabled ? '#6b6f78' : '#c63b2b';
          ctx.fillRect(10, -13, 5, 16);
        }

        ctx.fillStyle = isDisabled ? '#a4a8b0' : '#ece4d4';
        ctx.font = 'bold 16px ' + BRUSH_FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(glyph, 0, 1);
      }

      if (isDisabled) {
        ctx.strokeStyle = 'rgba(186, 194, 208, 0.85)';
        ctx.lineWidth = 2;
        var bcy = -CELL_SIZE * 0.46;
        ctx.beginPath();
        ctx.moveTo(-13, bcy - 13);
        ctx.lineTo(13, bcy + 13);
        ctx.moveTo(13, bcy - 13);
        ctx.lineTo(-13, bcy + 13);
        ctx.stroke();
      }

      ctx.restore();
    }

    function drawRangeCircle(cx, cy, rangeCells, isBlocked) {
      if (!rangeCells || rangeCells <= 0) return;
      var r = rangeCells * CELL_SIZE;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = isBlocked ? 'rgba(198, 59, 43, 0.08)' : 'rgba(232, 224, 207, 0.07)';
      ctx.fill();
      ctx.strokeStyle = isBlocked ? 'rgba(224, 84, 64, 0.65)' : 'rgba(232, 224, 207, 0.38)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.restore();
    }

    function drawTelegraphs(telegraphs, towers) {
      if (!Array.isArray(telegraphs) || telegraphs.length === 0) return;
      var towerByUid = Object.create(null);
      if (Array.isArray(towers)) {
        for (var ti = 0; ti < towers.length; ti++) {
          towerByUid[towers[ti].uid] = towers[ti];
        }
      }

      for (var i = 0; i < telegraphs.length; i++) {
        var tg = telegraphs[i];
        var total = tg.totalMs > 0 ? tg.totalMs : 800;
        var ratio = clamp(1 - (tg.ttlMs || 0) / total, 0, 1);

        ctx.save();
        if (tg.type === 'tower') {
          var tw = tg.targetUid != null ? towerByUid[tg.targetUid] : null;
          var x = tw ? tw.c * CELL_SIZE : (tg.x - CELL_SIZE * 0.5);
          var y = tw ? tw.r * CELL_SIZE : (tg.y - CELL_SIZE * 0.5);

          ctx.fillStyle = 'rgba(216, 48, 34, 0.32)';
          ctx.fillRect(x + 2, y + 2 + (CELL_SIZE - 4) * (1 - ratio), CELL_SIZE - 4, (CELL_SIZE - 4) * ratio);

          ctx.strokeStyle = 'rgba(248, 82, 62,' + (0.65 + ratio * 0.35) + ')';
          ctx.lineWidth = 2.4 + ratio * 2;
          ctx.strokeRect(x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4);
        } else {
          var r = tg.radius || CELL_SIZE * 0.65;
          ctx.beginPath();
          ctx.arc(tg.x, tg.y, r, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(198, 42, 32, 0.18)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(244, 78, 58, 0.92)';
          ctx.lineWidth = 2.4;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(tg.x, tg.y, Math.max(2, r * ratio), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(232, 60, 42,' + (0.28 + ratio * 0.36) + ')';
          ctx.fill();
        }
        ctx.restore();
      }
    }

    function drawPreview(preview, state) {
      if (!preview) return;
      var c = preview.c;
      var r = preview.r;
      var cx = (c + 0.5) * CELL_SIZE;
      var cy = (r + 0.5) * CELL_SIZE;
      var ok = preview.canPlace && preview.canPlace.ok;
      var reason = preview.canPlace ? preview.canPlace.reason : null;

      if (preview.range > 0) {
        drawRangeCircle(cx, cy, preview.range, !ok);
      }

      ctx.save();
      ctx.fillStyle = ok ? 'rgba(232, 224, 207, 0.14)' : 'rgba(198, 59, 43, 0.24)';
      ctx.strokeStyle = ok ? 'rgba(232, 224, 207, 0.75)' : '#e04838';
      ctx.lineWidth = 2;
      ctx.fillRect(c * CELL_SIZE + 1, r * CELL_SIZE + 1, CELL_SIZE - 2, CELL_SIZE - 2);
      ctx.strokeRect(c * CELL_SIZE + 1, r * CELL_SIZE + 1, CELL_SIZE - 2, CELL_SIZE - 2);
      ctx.restore();

      if (ok) {
        drawTowerBody(preview.towerId, c, r, 0, 1, 0, 0.62, null);

        if (Array.isArray(preview.path) && Array.isArray(state.path)) {
          var diff = preview.path.length - state.path.length;
          var badge = diff > 0 ? ('+' + diff + '칸') : (diff < 0 ? (diff + '칸') : '+0칸');
          drawCellTag(cx, cy - CELL_SIZE * 0.64, badge, diff > 0 ? '#e0b85c' : '#cfc7b6', '#10131c');
        }
      } else {
        ctx.save();
        ctx.strokeStyle = '#ef4f3c';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 12, cy - 12);
        ctx.lineTo(cx + 12, cy + 12);
        ctx.moveTo(cx + 12, cy - 12);
        ctx.lineTo(cx - 12, cy + 12);
        ctx.stroke();
        ctx.restore();

        var reasonMsg = REASON_TEXT[reason] || '지을 수 없음';
        drawCellTag(cx, cy - CELL_SIZE * 0.64, reasonMsg, '#ffd9d2', '#5c1712');
      }
    }

    function drawCellTag(x, y, text, fg, bg) {
      ctx.save();
      ctx.font = 'bold 12px ' + UI_FONT;
      var padX = 7;
      var w = ctx.measureText(text).width + padX * 2;
      var h = 21;
      var tx = clamp(x, w * 0.5 + 4, WORLD_SIZE - w * 0.5 - 4);
      var ty = y < 14 ? y + CELL_SIZE * 1.24 : y;
      ctx.fillStyle = bg;
      ctx.strokeStyle = fg;
      ctx.lineWidth = 1;
      ctx.fillRect(tx - w * 0.5, ty - h * 0.5, w, h);
      ctx.strokeRect(tx - w * 0.5, ty - h * 0.5, w, h);
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, tx, ty + 0.5);
      ctx.restore();
    }

    // 적 1체의 최종 변형·보이는 외곽 크기(14px 하한 포함)를 1회 계산하여 본체와 달빛 윤곽선이 공유
    function computeEnemyPose(en, scale) {
      var pose = posePool[poseUsed];
      if (!pose) {
        pose = {};
        posePool[poseUsed] = pose;
      }
      poseUsed++;

      var rad = en.radius || 12;
      var anim = enemyAnim.get(en.id);
      var facingLeft = anim ? anim.facingLeft : false;
      var isGhost = !!GHOST_KINDS[en.kind];
      var isStunned = en.stunMs > 0;

      var hopY = 0;
      var tilt = 0;
      var sx = 1;
      var sy = 1;
      var jitterX = 0;

      if (en.flying) {
        var flap = Math.sin(elapsedSec * 9.5 + en.id * 1.1);
        hopY = -11 + flap * 3.4;
        sy = 1 + flap * 0.05;
      } else if (isStunned) {
        jitterX = Math.sin(elapsedSec * 56 + en.id) * 1.4;
      } else if (isGhost) {
        hopY = -2 + Math.sin(elapsedSec * 3.4 + en.id * 1.7) * 3.1;
      } else if (anim && anim.moving) {
        var ph = anim.walkPhase;
        hopY = -Math.abs(Math.sin(ph)) * 2.6;
        tilt = Math.sin(ph) * 0.087;
        var sq = Math.cos(ph * 2) * 0.036;
        sx = 1 + sq;
        sy = 1 - sq;
      }

      var assetKey = en.isBoss ? ('boss.' + en.kind) : ('enemy.' + en.kind);
      var img = getImg(assetKey);
      if (!img) {
        assetKey = 'enemy.' + en.kind;
        img = getImg(assetKey);
      }

      // 걷기 찌그러짐·기울기까지 반영한 화면상 보이는 긴 축에 14px 하한 적용
      var minAxisScale = Math.min(Math.abs(sx), Math.abs(sy));
      var drawRad = Math.max(rad, 7 / (minAxisScale * scale));
      var w = drawRad * 2.4;
      var visHalfW = drawRad;
      var visHalfH = drawRad;

      if (img) {
        var vr = getSpriteVisibleRatio(assetKey, img);
        var cosT = Math.abs(Math.cos(tilt));
        var sinT = Math.abs(Math.sin(tilt));
        var effW = vr.wRatio * Math.abs(sx);
        var effH = vr.hRatio * Math.abs(sy);
        var projW = effW * cosT + effH * sinT;
        var projH = effW * sinT + effH * cosT;
        var maxSpanRatio = Math.max(0.4, Math.max(projW, projH));
        var minSpriteW = 14 / (maxSpanRatio * scale);
        if (minSpriteW > w) {
          w = minSpriteW;
          drawRad = Math.max(drawRad, w / 2.4);
        }
        visHalfW = w * projW * 0.5;
        visHalfH = w * projH * 0.5;
      }

      pose.anim = anim;
      pose.facingLeft = facingLeft;
      pose.isGhost = isGhost;
      pose.isStunned = isStunned;
      pose.hopY = hopY;
      pose.tilt = tilt;
      pose.sx = sx;
      pose.sy = sy;
      pose.drawX = en.x + jitterX;
      pose.drawY = en.y + hopY;
      pose.drawRad = drawRad;
      pose.w = w;
      pose.visHalfW = visHalfW;
      pose.visHalfH = visHalfH;
      pose.footY = en.y + visHalfH * 0.72;
      pose.assetKey = assetKey;
      pose.img = img;
      return pose;
    }

    // 적 1체 그리기 (계산된 pose 공유)
    function drawEnemy(en, pose) {
      var drawRad = pose.drawRad;
      var drawX = pose.drawX;
      var drawY = pose.drawY;
      var img = pose.img;
      var w = pose.w;

      // 그림자 (비행 적은 아래에 분리, 지상 적은 발밑 접지 그림자)
      if (en.flying) {
        ctx.fillStyle = 'rgba(4, 6, 10, 0.56)';
        ctx.beginPath();
        ctx.ellipse(en.x, en.y + 8, drawRad * 0.92, drawRad * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(4, 5, 10, 0.52)';
        ctx.beginPath();
        ctx.ellipse(en.x, en.y + drawRad * 0.66, drawRad * 0.88, drawRad * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 엘리트(붉은) · 보스(금빛) 발밑 오라
      if (en.isBoss || en.elite) {
        ctx.save();
        var pulse = 1 + Math.sin(elapsedSec * (en.isBoss ? 4.5 : 3.4)) * 0.07;
        ctx.translate(en.x, en.y + drawRad * 0.56);
        ctx.scale(1, 0.52);
        ctx.strokeStyle = en.isBoss ? 'rgba(236, 190, 78, 0.92)' : 'rgba(226, 62, 46, 0.88)';
        ctx.lineWidth = en.isBoss ? 3 : 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, drawRad * 1.24 * pulse, 0, Math.PI * 2);
        ctx.stroke();
        if (en.isBoss) {
          ctx.strokeStyle = 'rgba(250, 224, 136, 0.45)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(0, 0, drawRad * 1.44 * pulse, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 상태: 감속(푸른 띠) - 발밑
      if (en.slowMs > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(84, 178, 224, 0.88)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(en.x, en.y + drawRad * 0.56, drawRad * 1.15, drawRad * 0.48, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 유령류 반투명 잔상 2개 (화면 안일 때만)
      if (pose.isGhost && pose.anim && pose.anim.trail && pose.anim.trail.length > 0 && img) {
        for (var tr = pose.anim.trail.length - 1; tr >= 0; tr--) {
          var tp = pose.anim.trail[tr];
          if (!isWorldVisible(tp.x, tp.y, w)) continue;
          ctx.save();
          ctx.globalAlpha = tr === 0 ? 0.26 : 0.13;
          ctx.translate(tp.x, tp.y + pose.hopY);
          if (pose.facingLeft) ctx.scale(-1, 1);
          ctx.drawImage(img, -w * 0.5, -w * 0.5, w, w);
          ctx.restore();
        }
      }

      // 본체 (에셋 우선, 먹색 적은 옅은 달빛 테두리 합성본 사용)
      ctx.save();
      ctx.translate(drawX, drawY);
      if (pose.tilt !== 0) ctx.rotate(pose.tilt);
      if (pose.facingLeft) ctx.scale(-pose.sx, pose.sy);
      else if (pose.sx !== 1 || pose.sy !== 1) ctx.scale(pose.sx, pose.sy);

      if (img) {
        var drawSource;
        if (en.hitFlashMs > 0) {
          drawSource = getHitFlashImg(pose.assetKey, img);
        } else if (DARK_ENEMY_KINDS[en.kind]) {
          drawSource = getDarkRimImg(pose.assetKey, img);
        } else {
          drawSource = img;
        }
        ctx.drawImage(drawSource, -w * 0.5, -w * 0.5, w, w);
      } else {
        var st = ENEMY_FALLBACK[en.kind] || ENEMY_FALLBACK.imp;
        drawFallbackEnemyShape(st, drawRad, en.hitFlashMs > 0, pose.facingLeft);
      }
      ctx.restore();

      // 상태 5종 오버레이
      if (en.oiledMs > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(10, 11, 15, 0.88)';
        ctx.strokeStyle = 'rgba(130, 112, 86, 0.65)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(drawX - drawRad * 0.45, drawY + drawRad * 0.35, 3.6, 0, Math.PI * 2);
        ctx.arc(drawX + drawRad * 0.38, drawY + drawRad * 0.25, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      if (en.wetMs > 0) {
        ctx.save();
        ctx.fillStyle = '#70d2f0';
        for (var wi = 0; wi < 2; wi++) {
          var wx = drawX + (wi === 0 ? -drawRad * 0.55 : drawRad * 0.55);
          var wy = drawY - drawRad * 0.2 + ((elapsedSec * 18 + wi * 6) % 9);
          ctx.beginPath();
          ctx.moveTo(wx, wy - 4);
          ctx.quadraticCurveTo(wx + 3, wy + 1, wx, wy + 3);
          ctx.quadraticCurveTo(wx - 3, wy + 1, wx, wy - 4);
          ctx.fill();
        }
        ctx.restore();
      }

      if (en.burnMs > 0) {
        ctx.save();
        var flicker = Math.sin(elapsedSec * 18 + en.id) * 2.5;
        ctx.fillStyle = 'rgba(232, 82, 42, 0.9)';
        ctx.beginPath();
        ctx.moveTo(drawX - 5, drawY - drawRad * 0.3);
        ctx.quadraticCurveTo(drawX + flicker, drawY - drawRad * 1.45, drawX + 5, drawY - drawRad * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(248, 198, 92, 0.9)';
        ctx.beginPath();
        ctx.moveTo(drawX - 2.5, drawY - drawRad * 0.3);
        ctx.quadraticCurveTo(drawX - flicker * 0.5, drawY - drawRad * 1.05, drawX + 2.5, drawY - drawRad * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (pose.isStunned) {
        ctx.save();
        ctx.fillStyle = '#f2cc68';
        for (var si = 0; si < 3; si++) {
          var sa = elapsedSec * 6 + (si * Math.PI * 2) / 3;
          var sx2 = drawX + Math.cos(sa) * (drawRad * 0.72);
          var sy2 = drawY - drawRad - 4 + Math.sin(sa) * 3;
          ctx.beginPath();
          ctx.arc(sx2, sy2, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (en.hp < en.maxHp || en.elite || en.isBoss) {
        var bw = Math.max(22, drawRad * 2.1);
        var bh = en.isBoss ? 5 : 3.5;
        var bx = drawX - bw * 0.5;
        var by = drawY - drawRad - (pose.isStunned ? 12 : 8);
        var hpRatio = clamp(en.hp / (en.maxHp || 1), 0, 1);

        ctx.fillStyle = 'rgba(9, 10, 14, 0.85)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = en.isBoss ? '#e04534' : (en.elite ? '#d9a443' : '#c63b2b');
        ctx.fillRect(bx, by, bw * hpRatio, bh);
      }
    }

    // 탑에 가려진 적 전용 얇은 달빛색 윤곽선 (몸과 완전히 같은 변형 적용)
    function drawOccludedEnemyOutline(pose) {
      ctx.save();
      ctx.translate(pose.drawX, pose.drawY);
      if (pose.tilt !== 0) ctx.rotate(pose.tilt);
      if (pose.facingLeft) ctx.scale(-pose.sx, pose.sy);
      else if (pose.sx !== 1 || pose.sy !== 1) ctx.scale(pose.sx, pose.sy);
      ctx.globalAlpha = 0.75;

      if (pose.img) {
        var w = pose.w;
        ctx.drawImage(getMoonOutlineImg(pose.assetKey, pose.img), -w * 0.5, -w * 0.5, w, w);
      } else {
        ctx.strokeStyle = 'rgba(196, 222, 255, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, pose.drawRad, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawFallbackEnemyShape(st, r, flash, facingLeft) {
      ctx.fillStyle = flash ? '#f5efe2' : st.fill;
      ctx.strokeStyle = flash ? '#ffffff' : st.stroke;
      ctx.lineWidth = 1.8;

      if (st.shape === 'egg') {
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.78, r * 1.12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (st.shape === 'crow') {
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.5);
        ctx.lineTo(r * 1.25, -r * 0.15);
        ctx.lineTo(r * 0.4, r * 0.65);
        ctx.lineTo(0, r * 0.3);
        ctx.lineTo(-r * 0.4, r * 0.65);
        ctx.lineTo(-r * 1.25, -r * 0.15);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (st.shape === 'shield') {
        ctx.beginPath();
        ctx.moveTo(-r * 0.9, -r * 0.85);
        ctx.lineTo(r * 0.9, -r * 0.85);
        ctx.lineTo(r * 0.9, r * 0.2);
        ctx.lineTo(0, r * 1.05);
        ctx.lineTo(-r * 0.9, r * 0.2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (st.shape === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.15);
        ctx.lineTo(r * 0.95, 0);
        ctx.lineTo(0, r * 1.15);
        ctx.lineTo(-r * 0.95, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (st.shape === 'brute' || st.shape === 'boss_dokkaebi') {
        ctx.beginPath();
        for (var i = 0; i < 6; i++) {
          var a = (i * Math.PI) / 3 - Math.PI / 6;
          var px = Math.cos(a) * r * 1.05;
          var py = Math.sin(a) * r * 1.05;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (st.shape === 'boss_dokkaebi') {
          ctx.beginPath();
          ctx.moveTo(-r * 0.5, -r * 0.7); ctx.lineTo(-r * 0.9, -r * 1.35);
          ctx.moveTo(r * 0.5, -r * 0.7); ctx.lineTo(r * 0.9, -r * 1.35);
          ctx.stroke();
        }
      } else if (st.shape === 'horn') {
        ctx.beginPath();
        ctx.arc(0, 1, r * 0.95, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-r * 0.45, -r * 0.65); ctx.lineTo(-r * 0.8, -r * 1.25);
        ctx.moveTo(r * 0.45, -r * 0.65); ctx.lineTo(r * 0.8, -r * 1.25);
        ctx.stroke();
      } else if (st.shape === 'boss_fox') {
        ctx.strokeStyle = 'rgba(230, 223, 209, 0.7)';
        for (var t = -3; t <= 3; t++) {
          var ta = t * 0.34 + (facingLeft ? 0 : Math.PI);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(ta) * r * 1.45, Math.sin(ta) * r * 1.45);
          ctx.stroke();
        }
        ctx.strokeStyle = st.stroke;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (st.shape === 'boss_reaper') {
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0c0e14';
        ctx.fillRect(-r * 1.25, -r * 0.55, r * 2.5, 4);
        ctx.fillRect(-r * 0.55, -r * 1.15, r * 1.1, r * 0.6);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.fillStyle = (st.shape === 'egg' || st.shape === 'boss_fox' || flash) ? '#141720' : '#f0e9db';
      ctx.font = 'bold ' + Math.max(10, Math.round(r * 0.95)) + 'px ' + BRUSH_FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.glyph, 0, 1);
    }

    // 불빛 레이어 (globalCompositeOperation = 'lighter', 반지름 <= 1칸, 숨 쉬듯)
    function drawLights(state) {
      if (!state || !state.grid) return;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      function drawGlow(sprite, x, y, radius, alpha) {
        if (!isWorldVisible(x, y, radius)) return;
        var r = Math.min(CELL_SIZE, radius);
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
      }

      var sx = (state.grid.spawn.c + 0.5) * CELL_SIZE;
      var sy = (state.grid.spawn.r + 0.5) * CELL_SIZE;
      var spPulse = 0.78 + 0.22 * Math.sin(elapsedSec * 2.8);
      drawGlow(glowSprites.crimson, sx, sy, 42 * spPulse, 0.56);

      var gx = (state.grid.goal.c + 0.5) * CELL_SIZE;
      var gy = (state.grid.goal.r + 0.5) * CELL_SIZE;
      var gtPulse = 0.84 + 0.16 * Math.sin(elapsedSec * 2.3 + 1.1);
      drawGlow(glowSprites.warm, gx - 12, gy + 2, 26 * gtPulse, 0.44);
      drawGlow(glowSprites.warm, gx + 12, gy + 2, 26 * gtPulse, 0.44);

      if (Array.isArray(state.towers)) {
        for (var i = 0; i < state.towers.length; i++) {
          var tw = state.towers[i];
          if (tw.disabledMs > 0) continue;
          var cx = (tw.c + 0.5) * CELL_SIZE;
          var cy = (tw.r + 0.5) * CELL_SIZE;
          var breath = 0.82 + 0.18 * Math.sin(elapsedSec * 2.6 + tw.uid * 1.3);

          if (tw.kind === 'archer') {
            drawGlow(glowSprites.warm, cx, cy - 10, 26 * breath, 0.36);
          } else if (tw.kind === 'cannon') {
            drawGlow(glowSprites.ember, cx - 4, cy - 6, 22 * (0.76 + 0.24 * Math.sin(elapsedSec * 5.2 + tw.uid)), 0.44);
          } else if (tw.kind === 'talisman') {
            drawGlow(glowSprites.charm, cx, cy - 4, 34 * breath, 0.42);
          } else if (tw.kind === 'well') {
            drawGlow(glowSprites.water, cx, cy + 2, 30 * breath, 0.38);
          }
        }
      }

      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    }

    function drawProjectiles(projectiles) {
      if (!Array.isArray(projectiles)) return;
      for (var i = 0; i < projectiles.length; i++) {
        var pr = projectiles[i];
        if (!isWorldVisible(pr.x, pr.y, 24)) continue;
        var ang = Math.atan2(pr.vy || 0, pr.vx || 1);
        ctx.save();
        ctx.translate(pr.x, pr.y);
        ctx.rotate(ang);
        if (pr.tower === 'archer') {
          ctx.fillStyle = 'rgba(238, 232, 218, 0.55)';
          ctx.beginPath();
          ctx.moveTo(6, 0);
          ctx.lineTo(-18, -2.2);
          ctx.lineTo(-14, 0);
          ctx.lineTo(-18, 2.2);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = '#f6efe0';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(-6, 0);
          ctx.lineTo(7, 0);
          ctx.stroke();
          ctx.fillStyle = '#d4422e';
          ctx.fillRect(-7, -1.8, 3, 3.6);
        } else if (pr.tower === 'cannon') {
          ctx.fillStyle = 'rgba(224, 92, 48, 0.45)';
          ctx.beginPath();
          ctx.ellipse(-6, 0, 7, 3, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#14161c';
          ctx.strokeStyle = '#e8613f';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, pr.radius || 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (pr.tower === 'oil') {
          ctx.fillStyle = '#0c0d12';
          ctx.strokeStyle = '#b07b42';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(0, 0, pr.radius || 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (pr.tower === 'well') {
          ctx.fillStyle = '#7cdcf0';
          ctx.beginPath();
          ctx.ellipse(0, 0, 6.5, 3.5, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = '#e8e0cf';
          ctx.beginPath();
          ctx.arc(0, 0, pr.radius || 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    function drawGroundAuraEffects(effects) {
      if (!Array.isArray(effects)) return;
      for (var i = 0; i < effects.length; i++) {
        var ef = effects[i];
        if (ef.type !== 'aura') continue;
        if (!isWorldVisible(ef.x, ef.y, ef.radius || 96)) continue;
        var total = ef.totalMs > 0 ? ef.totalMs : 240;
        var life = clamp((ef.ttlMs || 0) / total, 0, 1);
        var rad = (ef.radius || 72) * (0.78 + (1 - life) * 0.22);

        ctx.save();
        ctx.translate(ef.x, ef.y);
        ctx.rotate(elapsedSec * 0.55 + ef.id * 0.7);
        ctx.globalAlpha = life * 0.58;

        ctx.strokeStyle = 'rgba(116, 198, 240, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([12, 6, 4, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = 'rgba(156, 218, 248, 0.6)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.72, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(218, 86, 66, 0.65)';
        ctx.lineWidth = 1.5;
        for (var k = 0; k < 6; k++) {
          ctx.save();
          ctx.rotate((k * Math.PI) / 3);
          ctx.beginPath();
          ctx.moveTo(rad * 0.76, -4);
          ctx.quadraticCurveTo(rad * 0.86, 0, rad * 0.8, 5);
          ctx.moveTo(rad * 0.88, -3);
          ctx.lineTo(rad * 0.94, 3);
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }
    }

    function drawEffects(effects) {
      if (!Array.isArray(effects)) return;
      for (var i = 0; i < effects.length; i++) {
        var ef = effects[i];
        if (ef.type === 'aura') continue;
        if (!isWorldVisible(ef.x, ef.y, (ef.radius || 64) + 24)) continue;
        var total = ef.totalMs > 0 ? ef.totalMs : 300;
        var life = clamp((ef.ttlMs || 0) / total, 0, 1);
        var prog = 1 - life;

        ctx.save();
        if (ef.type === 'arrow') {
          var dx = ef.x2 - ef.x;
          var dy = ef.y2 - ef.y;
          var len = Math.hypot(dx, dy) || 1;
          var nx = -dy / len;
          var ny = dx / len;
          ctx.fillStyle = 'rgba(244, 236, 220,' + (life * 0.82) + ')';
          ctx.beginPath();
          ctx.moveTo(ef.x2, ef.y2);
          ctx.lineTo(ef.x + nx * 1.8, ef.y + ny * 1.8);
          ctx.lineTo(ef.x - nx * 1.8, ef.y - ny * 1.8);
          ctx.closePath();
          ctx.fill();
        } else if (ef.type === 'blast') {
          var br = (ef.radius || 36) * (0.32 + prog * 0.72);
          ctx.fillStyle = 'rgba(18, 14, 16,' + (life * 0.36) + ')';
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, br, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(12, 13, 18,' + (life * 0.88) + ')';
          ctx.lineWidth = 4.2 * life + 1.2;
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, br, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(232, 86, 44,' + (life * 0.92) + ')';
          ctx.lineWidth = 2.4 * life + 0.8;
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, br * 0.84, 0.2, Math.PI * 1.85);
          ctx.stroke();
        } else if (ef.type === 'ring') {
          var rr = (ef.radius || 72) * (0.22 + prog * 0.82);
          ctx.strokeStyle = 'rgba(14, 16, 22,' + (life * 0.72) + ')';
          ctx.lineWidth = 5 * life + 1.4;
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, rr, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(232, 188, 92,' + (life * 0.92) + ')';
          ctx.lineWidth = 2.8 * life + 1;
          ctx.setLineDash([22, 7, 10, 5]);
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, rr * 0.96, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (ef.type === 'splash') {
          var isOil = ef.tower === 'oil';
          var sr = (ef.radius || 32) * (0.36 + prog * 0.68);
          if (isOil) {
            ctx.fillStyle = 'rgba(10, 12, 16,' + (life * 0.55) + ')';
            ctx.strokeStyle = 'rgba(148, 114, 78,' + (life * 0.72) + ')';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(ef.x, ef.y, sr, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.strokeStyle = 'rgba(116, 222, 242,' + (life * 0.88) + ')';
            ctx.lineWidth = 2.4 * life + 0.8;
            ctx.beginPath();
            ctx.arc(ef.x, ef.y, sr, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = 'rgba(204, 246, 255,' + (life * 0.65) + ')';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(ef.x, ef.y, sr * 0.65, 0, Math.PI * 2);
            ctx.stroke();
          }
        } else if (ef.type === 'heal') {
          ctx.strokeStyle = 'rgba(132, 214, 178,' + (life * 0.78) + ')';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, (ef.radius || 40) * (0.3 + prog * 0.7), 0, Math.PI * 2);
          ctx.stroke();
        } else if (ef.type === 'burn') {
          ctx.fillStyle = 'rgba(232, 86, 42,' + (life * 0.55) + ')';
          ctx.beginPath();
          ctx.arc(ef.x, ef.y - prog * 12, (ef.radius || 10) * life, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    function drawDustRingsAndSlashes() {
      for (var i = 0; i < dustRings.length; i++) {
        var dr = dustRings[i];
        if (!isWorldVisible(dr.x, dr.y, dr.maxRadius + 14)) continue;
        var p = dr.ttl / dr.maxTtl;
        var a = 1 - p;
        ctx.save();
        ctx.translate(dr.x, dr.y);
        ctx.scale(1, 0.5);
        ctx.strokeStyle = 'rgba(18, 20, 26,' + (a * 0.75) + ')';
        ctx.lineWidth = 4 * a + 1;
        ctx.beginPath();
        ctx.arc(0, 0, 8 + dr.maxRadius * p, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(220, 212, 198,' + (a * 0.45) + ')';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 6 + dr.maxRadius * p * 0.85, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      for (var s = 0; s < brushSlashes.length; s++) {
        var sl = brushSlashes[s];
        if (!isWorldVisible(sl.x, sl.y, sl.len + 16)) continue;
        var sp = sl.ttl / sl.maxTtl;
        var sa = sp < 0.25 ? (sp / 0.25) : (1 - (sp - 0.25) / 0.75);
        var halfLen = sl.len * (0.55 + Math.min(1, sp * 3.2) * 0.45);
        var thick = (1 - sp * 0.45) * 9.5;

        ctx.save();
        ctx.translate(sl.x, sl.y);
        ctx.rotate(sl.angle);
        ctx.globalAlpha = clamp(sa, 0, 1);

        ctx.fillStyle = sl.main;
        ctx.beginPath();
        ctx.moveTo(-halfLen, 0);
        ctx.quadraticCurveTo(0, -thick, halfLen, -1);
        ctx.quadraticCurveTo(0, thick * 0.85, -halfLen, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = sl.core;
        ctx.beginPath();
        ctx.moveTo(-halfLen * 0.75, 0);
        ctx.quadraticCurveTo(0, -thick * 0.36, halfLen * 0.82, -0.5);
        ctx.quadraticCurveTo(0, thick * 0.3, -halfLen * 0.75, 0);
        ctx.closePath();
        ctx.fill();

        ctx.restore();
      }
    }

    function drawParticles() {
      if (activeParticleCount <= 0) return;
      for (var i = 0; i < MAX_PARTICLES; i++) {
        var p = particlePool[i];
        if (!p.active) continue;
        if (!isWorldVisible(p.x, p.y, 14)) continue;
        var alpha = 1 - p.ttl / p.maxTtl;
        ctx.save();
        ctx.fillStyle = p.color;
        if (p.kind === 'ash') {
          ctx.globalAlpha = alpha * 0.92;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot + p.ttl * 4);
          var sz = p.radius * (0.5 + alpha * 0.6);
          ctx.fillRect(-sz, -sz * 0.45, sz * 2, sz * 0.9);
        } else if (p.kind === 'ember') {
          ctx.globalAlpha = alpha * 0.95;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * alpha + 0.6, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'drop') {
          ctx.globalAlpha = alpha * 0.85;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * (0.6 + alpha * 0.4), 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.globalAlpha = alpha * 0.78;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * (0.65 + (1 - alpha) * 0.6), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    function drawFloaters() {
      for (var j = 0; j < floaters.length; j++) {
        var f = floaters[j];
        if (!isWorldVisible(f.x, f.y, 32)) continue;
        var fa = 1 - f.ttl / f.maxTtl;
        ctx.save();
        ctx.globalAlpha = clamp(fa * 1.35, 0, 1);
        ctx.font = 'bold ' + f.size + 'px ' + BRUSH_FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(9, 10, 14, 0.88)';
        ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
        ctx.restore();
      }
    }

    function drawPerfHud(renderMs) {
      perfLastMs = renderMs;
      perfSamples.push(renderMs);
      if (perfSamples.length > 60) perfSamples.shift();
      var sum = 0;
      for (var i = 0; i < perfSamples.length; i++) sum += perfSamples[i];
      perfAvgMs = sum / perfSamples.length;
      window.DG_PERF = {
        lastMs: +perfLastMs.toFixed(3),
        avgMs: +perfAvgMs.toFixed(3),
        samples: perfSamples.length,
        particles: activeParticleCount
      };

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var txt = 'render: ' + perfAvgMs.toFixed(2) + 'ms (last ' + perfLastMs.toFixed(2) + 'ms) | p:' + activeParticleCount;
      ctx.font = '12px Consolas, monospace';
      var tw = ctx.measureText(txt).width + 14;
      ctx.fillStyle = 'rgba(8, 10, 16, 0.82)';
      ctx.fillRect(8, height - 30, tw, 22);
      ctx.fillStyle = perfAvgMs <= 6 ? '#9be0a8' : '#f29a76';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, 15, height - 19);
      ctx.restore();
    }

    function allocQueueEntry(isTower, footY, item, pose) {
      var entry = queuePool[queueUsed];
      if (!entry) {
        entry = { isTower: false, footY: 0, item: null, pose: null };
        queuePool[queueUsed] = entry;
      }
      queueUsed++;
      entry.isTower = isTower;
      entry.footY = footY;
      entry.item = item;
      entry.pose = pose;
      return entry;
    }

    function render(state, overlay) {
      var perfStart = PERF_ENABLED && performance.now ? performance.now() : 0;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1. 하늘 및 배경
      drawSky(state);

      if (!state || !state.grid) {
        ctx.restore();
        if (PERF_ENABLED && performance.now) drawPerfHud(performance.now() - perfStart);
        return;
      }

      if (groundCacheDirty) {
        rebuildGroundCache(state.grid);
      }

      // 2. 보드 공간 변환 (+ 짧은 화면 흔들림)
      var sx = 0;
      var sy = 0;
      if (shakeMs > 0) {
        var mag = shakePower * (shakeMs / shakeTotalMs);
        sx = (Math.random() - 0.5) * 2 * mag;
        sy = (Math.random() - 0.5) * 2 * mag;
      }

      ctx.save();
      ctx.translate(boardLayout.offsetX + sx, boardLayout.offsetY + sy);
      ctx.scale(boardLayout.scale, boardLayout.scale);

      // 3. 바닥 (+ frame 에셋 없을 때 외곽 먹 바탕)
      if (!getImg('frame')) {
        ctx.fillStyle = 'rgba(8, 10, 14, 0.82)';
        ctx.fillRect(-6, -6, WORLD_SIZE + 12, WORLD_SIZE + 12);
      }
      if (groundCache) {
        ctx.drawImage(groundCache, 0, 0);
      }

      // 4. 격자선 (탑 고른 동안·미리보기 중에만 조건부 표시)
      if (overlay && overlay.showGrid) {
        ensureGridOverlayCache(state.grid);
        if (gridOverlayCache) ctx.drawImage(gridOverlayCache, 0, 0);
      }

      // 5. 기본 경로선 (화면상 3px 이상, 밝은 한지색 + 흐르는 방향 화살)
      var pathScale = Math.max(0.1, boardLayout.scale || 1);
      var basePathWidth = Math.max(3.6, 3.2 / pathScale);
      var pathArrowScale = Math.max(1.05, 0.85 / pathScale);
      drawPath(state.path, {
        underStroke: 'rgba(8, 10, 15, 0.62)',
        underExtra: Math.max(2.2, 2.0 / pathScale),
        stroke: 'rgba(244, 238, 224, 0.86)',
        arrowColor: 'rgba(252, 247, 236, 0.98)',
        width: basePathWidth,
        dash: [10, 8],
        speed: 26,
        arrows: true,
        arrowSpacing: 1.75,
        arrowSpeed: 0.95,
        arrowScale: pathArrowScale
      });

      // 6. 장판 · 바닥 결계 진 · 바위 · 귀문 · 성문 · 선택 탑 사거리 원
      drawHazards(state.hazards);
      drawGroundAuraEffects(state.effects);
      drawRocks(state.grid.rocks);
      drawSpawnAndGate(state.grid);

      if (overlay && overlay.selectedTower) {
        var stw = overlay.selectedTower;
        var stx = (stw.c + 0.5) * CELL_SIZE;
        var sty = (stw.r + 0.5) * CELL_SIZE;
        if (overlay.selectedRange > 0) {
          drawRangeCircle(stx, sty, overlay.selectedRange, false);
        }
        ctx.save();
        ctx.strokeStyle = '#e05440';
        ctx.lineWidth = 2.4;
        ctx.strokeRect(stw.c * CELL_SIZE + 2, stw.r * CELL_SIZE + 2, CELL_SIZE - 4, CELL_SIZE - 4);
        ctx.restore();
      }

      // 7. 탑과 지상 적을 발밑 y 순서로 섞어서 그리기 (풀 재사용 + 인접 셀 가림 판정)
      syncTowerGrid(state.towers);
      renderQueue.length = 0;
      occludedList.length = 0;
      queueUsed = 0;
      occludedUsed = 0;
      poseUsed = 0;

      if (Array.isArray(state.towers)) {
        for (var ti = 0; ti < state.towers.length; ti++) {
          var tw = state.towers[ti];
          var tcx = (tw.c + 0.5) * CELL_SIZE;
          var tcy = (tw.r + 0.5) * CELL_SIZE;
          if (!isWorldVisible(tcx, tcy, 56)) continue;
          var twFootY = (tw.r + 0.94) * CELL_SIZE;
          renderQueue.push(allocQueueEntry(true, twFootY, tw, null));
        }
      }

      var scaleNow = Math.max(0.1, boardLayout.scale || 1);

      if (Array.isArray(state.enemies)) {
        for (var ei = 0; ei < state.enemies.length; ei++) {
          var en = state.enemies[ei];
          if (en.flying) continue;
          if (!isWorldVisible(en.x, en.y, (en.radius || 12) * 3 + 32)) continue;

          var pose = computeEnemyPose(en, scaleNow);
          renderQueue.push(allocQueueEntry(false, pose.footY, en, pose));

          // 실제 그리기 AABB끼리 인접 탑(주변 3x2 칸)만 검사하여 가림 여부 판단
          var enMinX = pose.drawX - pose.visHalfW;
          var enMaxX = pose.drawX + pose.visHalfW;
          var enMinY = pose.drawY - pose.visHalfH;
          var enMaxY = pose.drawY + pose.visHalfH;
          var ec = clamp(Math.floor(pose.drawX / CELL_SIZE), 0, GRID_COLS - 1);
          var er = clamp(Math.floor(pose.drawY / CELL_SIZE), 0, GRID_ROWS - 1);
          var c0 = ec > 0 ? ec - 1 : 0;
          var c1 = ec < GRID_COLS - 1 ? ec + 1 : GRID_COLS - 1;
          var r0 = er;
          var r1 = er < GRID_ROWS - 1 ? er + 1 : GRID_ROWS - 1;
          var isOccluded = false;

          for (var rr = r0; rr <= r1 && !isOccluded; rr++) {
            var rowBase = rr * GRID_COLS;
            for (var cc = c0; cc <= c1; cc++) {
              var b = towerGrid[rowBase + cc];
              if (!b) continue;
              if (pose.footY < b.footY && enMaxX > b.minX && enMinX < b.maxX && enMaxY > b.minY && enMinY < b.maxY) {
                isOccluded = true;
                break;
              }
            }
          }
          if (isOccluded) {
            var occ = occludedPool[occludedUsed];
            if (!occ) {
              occ = { pose: null };
              occludedPool[occludedUsed] = occ;
            }
            occludedUsed++;
            occ.pose = pose;
            occludedList.push(occ);
          }
        }
      }

      renderQueue.sort(function (a, b) {
        return a.footY - b.footY;
      });

      for (var qi = 0; qi < renderQueue.length; qi++) {
        var entry = renderQueue[qi];
        if (entry.isTower) {
          var tItem = entry.item;
          drawTowerBody(tItem.kind, tItem.c, tItem.r, tItem.angle, tItem.level, tItem.disabledMs, null, tItem.uid);
        } else {
          drawEnemy(entry.item, entry.pose);
        }
      }

      // 탑에 가려진 적만 몸과 같은 변형으로 얇은 달빛색 윤곽선 덧그림
      for (var oi = 0; oi < occludedList.length; oi++) {
        drawOccludedEnemyOutline(occludedList[oi].pose);
      }

      // 8. 비행 적
      if (Array.isArray(state.enemies)) {
        for (var fi = 0; fi < state.enemies.length; fi++) {
          var fen = state.enemies[fi];
          if (!fen.flying) continue;
          if (!isWorldVisible(fen.x, fen.y, (fen.radius || 12) * 3 + 32)) continue;
          drawEnemy(fen, computeEnemyPose(fen, scaleNow));
        }
      }

      // 9. 불빛 (lighter 합성, 반지름 <= 1칸, 숨 쉬듯)
      drawLights(state);

      // 10. 판 위 새벽빛 색 막 (불투명도 <= 0.15)
      drawBoardDawnTint(state);

      // 11. 판 바깥 테두리 장식 (가운데 투명, 판 안 칸을 가리지 않음)
      drawBoardFrame();

      // 12. 투사체 · 수묵 이펙트 · 착지 먼지 고리 · 시너지 붓 획 · 입자
      drawProjectiles(state.projectiles);
      drawEffects(state.effects);
      drawDustRingsAndSlashes();
      drawParticles();

      // 13. 상단 경로 보강 패스 (기름 장판·불빛·새벽빛·폭발·붓 획 위에서도 경로·방향 화살이 또렷하게)
      drawPath(state.path, {
        stroke: 'rgba(248, 243, 232, 0.56)',
        arrowColor: 'rgba(254, 250, 240, 0.94)',
        arrowOutline: 'rgba(8, 10, 15, 0.72)',
        width: Math.max(2.0, 2.0 / pathScale),
        dash: [10, 8],
        speed: 26,
        arrows: true,
        arrowSpacing: 1.75,
        arrowSpeed: 0.95,
        arrowScale: pathArrowScale * 0.94
      });

      // 14. 금색 미리보기 새 경로 + 유령 탑 미리보기 (상단 경로선 위, 예고 아래)
      if (overlay && overlay.preview) {
        if (Array.isArray(overlay.preview.path)) {
          drawPath(overlay.preview.path, {
            underStroke: 'rgba(18, 13, 6, 0.65)',
            underExtra: Math.max(2.4, 2.2 / pathScale),
            stroke: 'rgba(232, 186, 86, 0.94)',
            arrowColor: 'rgba(252, 224, 138, 0.98)',
            width: Math.max(4.0, 3.6 / pathScale),
            dash: [11, 6],
            speed: 38,
            arrows: true,
            arrowSpacing: 1.5,
            arrowSpeed: 1.35,
            arrowScale: pathArrowScale * 1.05
          });
        }
        drawPreview(overlay.preview, state);
      }

      // 15. 보스 예고 (telegraphs — 늘 맨 위)
      drawTelegraphs(state.telegraphs, state.towers);

      // 16. 데미지 · 냥 · 시너지 숫자
      drawFloaters();

      ctx.restore();
      ctx.restore();

      if (PERF_ENABLED && performance.now) {
        drawPerfHud(performance.now() - perfStart);
      }
    }

    loadAssets();

    return {
      resize: resize,
      updateLayout: updateLayout,
      screenToCell: screenToCell,
      updateVisuals: updateVisuals,
      pushEvents: pushEvents,
      addShake: addShake,
      resetEffects: resetEffects,
      render: render,
      getLayout: function () { return boardLayout; }
    };
  }

  window.DG_RENDER = {
    create: createRenderer
  };
  if (window.DG && typeof window.DG === 'object') {
    window.DG.Render = window.DG_RENDER;
  }
})();
