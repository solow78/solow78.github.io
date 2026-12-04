(function () {
  'use strict';

  var WORLD_SIZE = 624;
  var CELL_SIZE = 48;
  var GRID_COLS = 13;
  var GRID_ROWS = 13;
  var GRID_TOTAL = GRID_COLS * GRID_ROWS;
  var MAX_PARTICLES = 300;
  var MAX_AMBIENT = 60;
  var MAX_DISSOLVES = 24;
  var MAX_RIGGED_NORMALS = 40;
  var FRAME_WORLD_MARGIN = 24;
  var HIGH_LIFT_PX = 5;
  var TERRAIN_CACHE_PAD = 8;
  var ROCK_CACHE_PAD = 24;
  var PATH_WAVE_ALPHA = 0.55;
  var PATH_FADE_SEC = 0.25;
  var DEG = Math.PI / 180;
  var FIVE_COLORS = ['#a44135', '#b89a4a', '#3d5e82', '#c8c0b0', '#486d4c'];
  var RIBBON_ANCHORS = [
    [-0.22, -0.56, 0.17],
    [-0.11, -0.50, 0.20],
    [ 0.01, -0.58, 0.19],
    [ 0.12, -0.51, 0.18],
    [ 0.22, -0.55, 0.16]
  ];
  var MAX_RECT_HALF_W = 2.2; // sqrt(2.2^2 + 1.1^2) = 2.46 <= 2.5px
  var DISSOLVE_CANVAS_DIM = 112;
  var FRAME_PARTICLE_BUDGET = 72;
  var FRAME_FLOATER_BUDGET = 24;
  var MAX_FLOATERS = 80;
  var MAX_RINGS = 24;
  var MAX_SLASHES = 8;
  var TOWER_MAX_WIDTH = CELL_SIZE * 1.15;

  var BRUSH_FONT = "'GowunBatangLocal', \"Batang\", \"Malgun Gothic\", serif";
  var UI_FONT = "\"Malgun Gothic\", \"Apple SD Gothic Neo\", sans-serif";
  var HAS_PATH2D = typeof Path2D === 'function';

  // 상수 대시 배열 (매 프레임 할당 방지)
  var DASH_EMPTY = [];
  var DASH_MAIN = [10, 8];
  var DASH_PREVIEW = [11, 6];
  var DASH_TERRAIN = [4, 4];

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
    terrain: '물길에는 지을 수 없습니다',
    gold: '냥 부족',
    locked: '해금 안 됨',
    phase: '지금은 불가'
  };

  // v1/v2 호환 헬퍼 (코어 v2 미반영 상태에서도 안전)
  function getMapBoardKey(state) {
    var mapId = state && state.map ? state.map : 'gate';
    var maps = window.DG && window.DG.DATA && window.DG.DATA.maps;
    if (Array.isArray(maps)) {
      for (var i = 0; i < maps.length; i++) {
        if (maps[i] && maps[i].id === mapId && maps[i].board) return maps[i].board;
      }
    }
    return mapId === 'gate' ? 'board' : ('board.' + mapId);
  }

  function getSpawns(grid) {
    if (!grid) return [];
    if (Array.isArray(grid.spawns) && grid.spawns.length > 0) return grid.spawns;
    return grid.spawn ? [grid.spawn] : [];
  }

  function getStatePaths(state) {
    if (!state) return [];
    if (Array.isArray(state.paths) && state.paths.length > 0) return state.paths;
    return Array.isArray(state.path) ? [state.path] : [];
  }

  function getPreviewPaths(preview) {
    if (!preview) return null;
    if (Array.isArray(preview.paths) && preview.paths.length > 0) return preview.paths;
    return Array.isArray(preview.path) ? [preview.path] : null;
  }

  function sumPathsLen(paths) {
    if (!Array.isArray(paths)) return 0;
    var sum = 0;
    for (var i = 0; i < paths.length; i++) {
      if (Array.isArray(paths[i])) sum += paths[i].length;
    }
    return sum;
  }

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

  // SPEC-art3b 1절: 적 그림 폭 배율을 한 곳에서 계산 (반지름 13 이하 × 3.4, 일반·엘리트 × 3.0, 보스 × 2.8)
  function getEnemySizeMul(rad, isBoss) {
    if (isBoss) return 2.8;
    return (rad || 12) <= 13 ? 3.4 : 3.0;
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
    var spriteCache = Object.create(null);    // key -> 프리-다운샘플 캔버스 (112/144px)
    var propCache = Object.create(null);      // key -> 소품 프리-다운샘플 캔버스
    var rigPartCache = Object.create(null);   // key -> 부위 프리-다운샘플 캔버스
    var rigPartFlashCache = Object.create(null); // key -> 부위 피격 합성 캔버스
    var flashCache = Object.create(null);     // key -> 피격 합성 캔버스
    var rimCache = Object.create(null);       // key -> 먹색 적 옅은 달빛 테두리 합성 캔버스
    var outlineCache = Object.create(null);   // key -> 탑 뒤 가려진 적 전용 달빛 윤곽선 캔버스
    var disabledCache = Object.create(null);  // key -> 저주(잿빛) 탑 캐시
    var visRatioCache = Object.create(null);  // key -> { wRatio, hRatio } (스프라이트 알파 외곽 치수 1회 캐시)

    // prefers-reduced-motion 감지 (분위기 입자·미세 흔들림 제어)
    var reducedMotion = false;
    var rmMql = null;
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        rmMql = window.matchMedia('(prefers-reduced-motion: reduce)');
        reducedMotion = !!(rmMql && rmMql.matches);
        if (rmMql && typeof rmMql.addEventListener === 'function') {
          rmMql.addEventListener('change', function (ev) { reducedMotion = !!ev.matches; });
        } else if (rmMql && typeof rmMql.addListener === 'function') {
          rmMql.addListener(function (ev) { reducedMotion = !!ev.matches; });
        }
      }
    } catch (e) {
      reducedMotion = false;
    }

    // 소품 분류 캐시 (맵별 1회 계산)
    var decorCacheMapId = '';
    var decorCacheSrcRef = null;
    var decorGroups = { under: [], overInside: [], outside: [], glowInside: [], glowOutside: [], smokeSources: [] };

    // 부위 나누기 일반 적 프레임 카운터 (최대 40마리)
    var riggedNormalCount = 0;
    var groundCache = null;
    var groundCacheDirty = true;
    var groundCacheBoardKey = '';
    var terrainCache = null;
    var terrainCacheDirty = true;
    var terrainCacheGridRef = null;
    var terrainCacheWaterRef = null;
    var terrainCacheHighRef = null;
    var terrainCacheWaterLen = -1;
    var terrainCacheHighLen = -1;
    var terrainCacheHasContent = false;
    var rockCache = null;
    var rockCacheDirty = true;
    var rockCacheMapId = '';
    var rockCacheRocksRef = null;
    var rockCacheRocksLen = -1;
    var rockCacheHasContent = false;
    var gridOverlayCache = null;

    // 경로 Path2D 및 중복 선분 제거 캐시 (state.paths / preview.paths 교체 시에만 갱신)
    var statePathsRef = null;
    var statePathRef = null;
    var statePathGeom = null;
    var previewPathsRef = null;
    var previewPathRef = null;
    var previewPathGeom = null;

    // 재사용 경로 스타일 객체 (매 프레임 객체 생성 0회; SPEC-art3b 4절: 바닥 층에서 화살표 포함 1회만 렌더)
    var basePathStyle = {
      underStroke: 'rgba(8, 10, 15, 0.62)',
      underExtra: 3.2,
      stroke: 'rgba(244, 238, 224, 0.86)',
      arrowColor: 'rgba(252, 247, 236, 0.98)',
      arrowOutline: 'rgba(8, 10, 15, 0.72)',
      width: 3.6,
      dash: DASH_MAIN,
      speed: 26,
      arrows: true,
      arrowSpacing: 1.75,
      arrowSpeed: 0.95,
      arrowScale: 1.05,
      alphaMul: 1
    };
    var previewPathStyle = {
      underStroke: 'rgba(18, 13, 6, 0.65)',
      underExtra: 2.4,
      stroke: 'rgba(232, 186, 86, 0.94)',
      arrowColor: 'rgba(252, 224, 138, 0.98)',
      arrowOutline: 'rgba(18, 13, 6, 0.72)',
      width: 4.0,
      dash: DASH_PREVIEW,
      speed: 38,
      arrows: true,
      arrowSpacing: 1.5,
      arrowSpeed: 1.35,
      arrowScale: 1.1,
      alphaMul: 1
    };
    var pathAlphaMul = 1;
    var lastVisualDtSec = 0;
    var pathAlphaUpdatedInUpdate = false;

    // 새벽빛 색 막 캐시 (wave·phase 바뀔 때만 갱신)
    var dawnTintKey = '';
    var dawnTintFill = 'rgba(84, 126, 208, 0.08)';

    // 불빛·연기·안개 스프라이트 캐시 (lighter·부드러운 수묵 구름용)
    var glowSprites = {
      warm:    makeGlowSprite(246, 146, 74, 0.58),  // 궁수·성문·석등 초롱
      ember:   makeGlowSprite(242, 92, 48, 0.65),   // 화포 심지
      charm:   makeGlowSprite(96, 178, 242, 0.55),  // 결계 부적탑 푸른 빛
      water:   makeGlowSprite(92, 214, 224, 0.52),  // 우물 신당 물빛
      crimson: makeGlowSprite(226, 56, 42, 0.68),   // 귀문 붉은 소용돌이
      smoke:   makeGlowSprite(168, 176, 188, 0.42), // 봉수대 수묵 연기
      mist:    makeGlowSprite(196, 238, 248, 0.36)  // 물길 물안개
    };
    var ridgeShadowStrip = (function () {
      var c = document.createElement('canvas');
      c.width = 1;
      c.height = 4;
      var gctx = c.getContext('2d');
      var grad = gctx.createLinearGradient(0, 0, 0, 4);
      grad.addColorStop(0, 'rgba(4, 6, 11, 0.58)');
      grad.addColorStop(1, 'rgba(4, 6, 11, 0)');
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, 1, 4);
      return c;
    })();
    var frameCache = null;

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

    // 적 체력 바 상단 일괄 그리기용 재사용 풀 (장식·입자·효과 위, 예고·숫자 아래)
    var hpBarPool = [];
    var hpBarUsed = 0;

    // 같은 프레임 생성+피격 대응 대기 맵 (등록 직후 움찔·먹 번짐 적용)
    var pendingHits = new Map();

    // 봉수대 고개 바위 이웃 담·아래 접지 그림자 캐시 (바위 목록·맵 변경 시에만 갱신)
    var ridgeBridgeMapId = '';
    var ridgeBridgeRocksRef = null;
    var ridgeBridgeRocksLen = -1;
    var ridgeBridges = [];
    var ridgeBottomShadows = [];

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

    // 맵별 분위기 입자 고정 풀 (최대 60개, 효과 입자 300개 풀과 완전 별개, 객체 재생성 0회)
    var ambientPool = new Array(MAX_AMBIENT);
    for (var ai = 0; ai < MAX_AMBIENT; ai++) {
      ambientPool[ai] = {
        active: false,
        kind: '',
        under: false,
        x: 0, y: 0, vx: 0, vy: 0,
        r: 1.5, alpha: 0.4, phase: 0, freq: 1,
        ttl: 0, maxTtl: 1, rot: 0, vrot: 0,
        color: '#e8e0cf'
      };
    }
    var ambientActiveCount = 0;
    var ambientMapId = '';
    // 분위기 입자 프레임당 재사용 버퍼 (객체/배열 생성 0회)
    var ambientCounts = {
      lantern_spark: 0, talisman_leaf: 0, mist: 0, firefly: 0,
      ash_drift: 0, autumn_leaf: 0, smoke: 0
    };
    var ambientTargetKinds = ['', '', ''];
    var ambientTargetWants = [0, 0, 0];
    var loadedSmokeBuf = [];

    // 적 쓰러짐 먹물 띠 흩어짐 고정 풀 (동시 최대 24개, 슬롯별 오프스크린 캔버스 재사용)
    var dissolvePool = new Array(MAX_DISSOLVES);
    for (var dsi = 0; dsi < MAX_DISSOLVES; dsi++) {
      var dcv = document.createElement('canvas');
      dcv.width = DISSOLVE_CANVAS_DIM;
      dcv.height = DISSOLVE_CANVAS_DIM;
      dissolvePool[dsi] = {
        active: false,
        x: 0, y: 0, drawW: 48,
        strips: 4, ttl: 0, maxTtl: 0.35, seed: 0,
        canvas: dcv,
        ctx: dcv.getContext('2d')
      };
    }
    var dissolveActiveCount = 0;

    // 보스 마지막 그리기 스냅샷 (bossDown 이벤트용, 재사용 객체)
    var lastBossSnap = {
      valid: false, enemyId: 0, kind: '', isBoss: true,
      lastDrawX: 0, lastDrawY: 0, lastW: 68, lastDrawRad: 24, lastVisualRad: 28,
      lastTilt: 0, lastSx: 1, lastSy: 1, facingLeft: false,
      lastAssetKey: '', lastRigKey: '', lastUseRig: false, lastHitFlash: false,
      lastTelegraphT: 0, lastSmashStrikeT: 0, lastSmashRecoverT: 0,
      lastHealFanT: 0, lastEnraged: false, lastSnapSec: 0
    };

    // 성능 계측 (?perf=1일 때만 활성)
    var perfSamples = [];
    var perfAvgMs = 0;
    var perfMaxMs = 0;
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
            if (key === 'board' || key === 'ground' || key.indexOf('board.') === 0) groundCacheDirty = true;
            if (key === 'tile.water' || key === 'tile.high') terrainCacheDirty = true;
            if (key === 'rock' || key.indexOf('rock.') === 0 || key === 'prop.grass') rockCacheDirty = true;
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

    // 스프라이트별 보이는(알파 >= 128) 외곽 비율·상하단 위치 1회 계산 캐시 (14px 하한·AABB 가림·봉수대 담 발밑 정렬용)
    function getSpriteVisibleRatio(key, img) {
      var cached = visRatioCache[key];
      if (cached) return cached;
      var fallback;
      if (key === 'rock.ridge.1') {
        fallback = { wRatio: 0.85, hRatio: 0.4023, minYRatio: 0.2969, maxYRatio: 0.6992 };
      } else if (key === 'rock.ridge.2') {
        fallback = { wRatio: 0.85, hRatio: 0.4727, minYRatio: 0.2617, maxYRatio: 0.7344 };
      } else {
        fallback = { wRatio: 0.78, hRatio: 0.78, minYRatio: 0.11, maxYRatio: 0.89 };
      }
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
          var minYR = clamp(minY / sh, 0, 1);
          var maxYR = clamp((maxY + 1) / sh, 0, 1);
          cached = { wRatio: wr, hRatio: hr, minYRatio: minYR, maxYRatio: maxYR };
          visRatioCache[key] = cached;
          return cached;
        }
      } catch (e) {
        // file:// tainted canvas 폴백
      }
      visRatioCache[key] = fallback;
      return fallback;
    }

    // 스프라이트 프리-다운샘플 캐시 (256~384px 원본을 매 프레임 축소 샘플링하는 비용 제거)
    function spriteTargetDim(key) {
      return (key && key.indexOf('boss.') === 0) ? 160 : 112;
    }

    function getScaledSprite(key, img) {
      var cached = spriteCache[key];
      if (cached) return cached;
      var nw = img.naturalWidth || img.width || 96;
      var nh = img.naturalHeight || img.height || 96;
      var dim = spriteTargetDim(key);
      if (nw <= dim && nh <= dim) {
        spriteCache[key] = img;
        return img;
      }
      var c = document.createElement('canvas');
      c.width = dim;
      c.height = dim;
      var cctx = c.getContext('2d');
      cctx.drawImage(img, 0, 0, dim, dim);
      spriteCache[key] = c;
      return c;
    }

    // 피격 합성본 (투명 여백 보존)
    function getHitFlashImg(key, img) {
      var cached = flashCache[key];
      if (cached) return cached;
      var src = getScaledSprite(key, img);
      var w = src.width || spriteTargetDim(key);
      var h = src.height || spriteTargetDim(key);
      var c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      var cctx = c.getContext('2d');
      cctx.drawImage(src, 0, 0, w, h);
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
      var src = getScaledSprite(key, img);
      var w = src.width || spriteTargetDim(key);
      var h = src.height || spriteTargetDim(key);
      var c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      var cctx = c.getContext('2d');

      var d = Math.max(1.5, w * 0.016);
      var dirs = [
        [d, 0], [-d, 0], [0, d], [0, -d],
        [d * 0.72, d * 0.72], [-d * 0.72, d * 0.72],
        [d * 0.72, -d * 0.72], [-d * 0.72, -d * 0.72]
      ];
      for (var i = 0; i < dirs.length; i++) {
        cctx.drawImage(src, dirs[i][0], dirs[i][1], w, h);
      }
      cctx.globalCompositeOperation = 'source-in';
      cctx.fillStyle = 'rgba(196, 222, 255, 0.85)';
      cctx.fillRect(0, 0, w, h);

      cctx.globalCompositeOperation = 'destination-out';
      cctx.drawImage(src, 0, 0, w, h);

      outlineCache[key] = c;
      return c;
    }

    // 먹색 적 옅은 달빛 테두리 합성본 (1회 캐시)
    function getDarkRimImg(key, img) {
      var cached = rimCache[key];
      if (cached) return cached;
      var src = getScaledSprite(key, img);
      var outline = getMoonOutlineImg(key, img);
      var w = src.width || spriteTargetDim(key);
      var h = src.height || spriteTargetDim(key);
      var c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      var cctx = c.getContext('2d');
      cctx.globalAlpha = 0.42;
      cctx.drawImage(outline, 0, 0, w, h);
      cctx.globalAlpha = 1;
      cctx.drawImage(src, 0, 0, w, h);
      rimCache[key] = c;
      return c;
    }

    // 저주(잿빛) 탑 캐시 (ctx.filter 매 프레임 사용 회피)
    function getDisabledTowerImg(key, img) {
      var cached = disabledCache[key];
      if (cached) return cached;
      var src = getScaledSprite(key, img);
      var w = src.width || spriteTargetDim(key);
      var h = src.height || spriteTargetDim(key);
      var c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      var cctx = c.getContext('2d');
      cctx.drawImage(src, 0, 0, w, h);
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

    // 소품 프리-다운샘플 캐시 (1회 축소)
    function getPropSprite(key, img) {
      var cached = propCache[key];
      if (cached) return cached;
      var nw = img.naturalWidth || img.width || 128;
      var nh = img.naturalHeight || img.height || 128;
      var maxDim = key === 'prop.tree' ? 192 : 144;
      if (nw <= maxDim && nh <= maxDim) {
        propCache[key] = img;
        return img;
      }
      var ratio = Math.min(maxDim / nw, maxDim / nh);
      var tw = Math.max(1, Math.round(nw * ratio));
      var th = Math.max(1, Math.round(nh * ratio));
      var c = document.createElement('canvas');
      c.width = tw;
      c.height = th;
      var cctx = c.getContext('2d');
      cctx.drawImage(img, 0, 0, tw, th);
      propCache[key] = c;
      return c;
    }

    // 부위 그림 프리-다운샘플 캐시 (매 프레임 원본 축소 금지)
    function getScaledRigPart(part, rigSize, isBoss) {
      var key = part.key;
      var cached = rigPartCache[key];
      if (cached) return cached;
      var img = getImg(key);
      if (!img) return null;
      var targetFull = isBoss ? 160 : 112;
      var scale = Math.min(1, targetFull / Math.max(1, rigSize || 256));
      var nw = img.naturalWidth || img.width || part.w || 32;
      var nh = img.naturalHeight || img.height || part.h || 32;
      if (scale >= 0.99) {
        rigPartCache[key] = img;
        return img;
      }
      var tw = Math.max(2, Math.round(nw * scale));
      var th = Math.max(2, Math.round(nh * scale));
      var c = document.createElement('canvas');
      c.width = tw;
      c.height = th;
      var cctx = c.getContext('2d');
      cctx.drawImage(img, 0, 0, tw, th);
      rigPartCache[key] = c;
      return c;
    }

    // 부위 그림 피격 하얀 번쩍임 캐시 (1회 생성)
    function getFlashRigPart(part, rigSize, isBoss) {
      var key = part.key;
      var cached = rigPartFlashCache[key];
      if (cached) return cached;
      var src = getScaledRigPart(part, rigSize, isBoss);
      if (!src) return null;
      var w = src.width || part.w || 32;
      var h = src.height || part.h || 32;
      var c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      var cctx = c.getContext('2d');
      cctx.drawImage(src, 0, 0, w, h);
      cctx.globalCompositeOperation = 'source-atop';
      cctx.fillStyle = 'rgba(255, 244, 232, 0.55)';
      cctx.fillRect(0, 0, w, h);
      rigPartFlashCache[key] = c;
      return c;
    }

    function isOutOfBoard(item) {
      var x1 = item.x - item.w * 0.5;
      var x2 = item.x + item.w * 0.5;
      var y1 = item.y - item.h;
      var y2 = item.y;
      return x2 <= 0 || x1 >= WORLD_SIZE || y2 <= 0 || y1 >= WORLD_SIZE;
    }

    function getDecorGroups(mapId) {
      var allDecor = (window.DG && window.DG.DECOR) ? window.DG.DECOR : null;
      var list = (allDecor && Array.isArray(allDecor[mapId])) ? allDecor[mapId] : null;
      if (mapId === decorCacheMapId && list === decorCacheSrcRef) {
        return decorGroups;
      }
      decorCacheMapId = mapId;
      decorCacheSrcRef = list;
      decorGroups.under.length = 0;
      decorGroups.overInside.length = 0;
      decorGroups.outside.length = 0;
      decorGroups.glowInside.length = 0;
      decorGroups.glowOutside.length = 0;
      decorGroups.smokeSources.length = 0;

      if (!list) return decorGroups;
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        if (!it || typeof it.key !== 'string') continue;
        var out = isOutOfBoard(it);
        if (out) {
          decorGroups.outside.push(it);
          if (it.anim === 'glow') decorGroups.glowOutside.push(it);
        } else if (it.layer === 'under') {
          decorGroups.under.push(it);
          if (it.anim === 'glow') decorGroups.glowInside.push(it);
        } else {
          decorGroups.overInside.push(it);
          if (it.anim === 'glow') decorGroups.glowInside.push(it);
        }
        if (it.anim === 'smoke') {
          decorGroups.smokeSources.push(it);
        }
      }
      decorGroups.outside.sort(function (a, b) { return a.y - b.y; });
      return decorGroups;
    }

    function isBossKind(kind) {
      return typeof kind === 'string' && kind.indexOf('boss_') === 0;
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

    function rebuildGroundCache(state) {
      var grid = state ? state.grid : null;
      var cols = grid ? grid.cols : GRID_COLS;
      var rows = grid ? grid.rows : GRID_ROWS;
      var cell = grid ? grid.cell : CELL_SIZE;
      var w = cols * cell;
      var h = rows * cell;
      var boardKey = getMapBoardKey(state);

      if (!groundCache) {
        groundCache = document.createElement('canvas');
      }
      groundCache.width = w;
      groundCache.height = h;
      var gctx = groundCache.getContext('2d');

      var boardImg = getImg(boardKey) || getImg('board');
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

      groundCacheBoardKey = boardKey;
      groundCacheDirty = false;
    }

    // 정적 지형(물길 바탕 + 고지대 돌 단) 오프스크린 캐시 — grid/배열 참조 또는 이미지 로드 시에만 갱신 (O(1) 검사)
    function ensureTerrainCache(grid) {
      var water = grid && Array.isArray(grid.water) ? grid.water : null;
      var high = grid && Array.isArray(grid.high) ? grid.high : null;
      var wLen = water ? water.length : 0;
      var hLen = high ? high.length : 0;
      if (
        !terrainCacheDirty &&
        grid === terrainCacheGridRef &&
        water === terrainCacheWaterRef &&
        high === terrainCacheHighRef &&
        wLen === terrainCacheWaterLen &&
        hLen === terrainCacheHighLen
      ) {
        return;
      }
      terrainCacheGridRef = grid;
      terrainCacheWaterRef = water;
      terrainCacheHighRef = high;
      terrainCacheWaterLen = wLen;
      terrainCacheHighLen = hLen;
      terrainCacheDirty = false;

      if (wLen === 0 && hLen === 0) {
        terrainCacheHasContent = false;
        return;
      }
      water = water || [];
      high = high || [];

      var cols = grid ? grid.cols : GRID_COLS;
      var rows = grid ? grid.rows : GRID_ROWS;
      var cell = grid ? grid.cell : CELL_SIZE;
      var w = cols * cell;
      var h = rows * cell;

      if (!terrainCache) {
        terrainCache = document.createElement('canvas');
      }
      terrainCache.width = w + TERRAIN_CACHE_PAD * 2;
      terrainCache.height = h + TERRAIN_CACHE_PAD * 2;
      var tctx = terrainCache.getContext('2d');
      tctx.setTransform(1, 0, 0, 1, 0, 0);
      tctx.clearRect(0, 0, terrainCache.width, terrainCache.height);
      tctx.translate(TERRAIN_CACHE_PAD, TERRAIN_CACHE_PAD);

      var waterImg = getImg('tile.water');
      var highImg = getImg('tile.high');

      // 1) 물길 칸 (tile.water 없으면 짙은 청록 반투명 + 물가 둑 + 칸 경계)
      if (water.length > 0) {
        var waterSet = Object.create(null);
        for (var wi = 0; wi < water.length; wi++) {
          waterSet[water[wi].c + ',' + water[wi].r] = true;
        }
        for (var i = 0; i < water.length; i++) {
          var wc = water[i].c;
          var wr = water[i].r;
          var wx = wc * cell;
          var wy = wr * cell;

          if (waterImg) {
            tctx.drawImage(waterImg, wx, wy, cell, cell);
            tctx.strokeStyle = 'rgba(154, 228, 240, 0.24)';
            tctx.lineWidth = 1;
            tctx.strokeRect(wx + 0.5, wy + 0.5, cell - 1, cell - 1);
          } else {
            tctx.fillStyle = 'rgba(16, 82, 102, 0.68)';
            tctx.fillRect(wx, wy, cell, cell);

            var wGrad = tctx.createLinearGradient(wx, wy, wx + cell, wy);
            wGrad.addColorStop(0, 'rgba(6, 28, 40, 0.34)');
            wGrad.addColorStop(0.5, 'rgba(54, 162, 184, 0.22)');
            wGrad.addColorStop(1, 'rgba(6, 28, 40, 0.34)');
            tctx.fillStyle = wGrad;
            tctx.fillRect(wx, wy, cell, cell);

            // 칸 경계가 보이게 얇은 청록 격자선
            tctx.strokeStyle = 'rgba(156, 232, 244, 0.28)';
            tctx.lineWidth = 1;
            tctx.strokeRect(wx + 0.5, wy + 0.5, cell - 1, cell - 1);
          }

          // 비물길과 맞닿은 변에는 물가 경계선으로 윤곽 강조
          tctx.strokeStyle = 'rgba(128, 214, 230, 0.58)';
          tctx.lineWidth = 2;
          tctx.beginPath();
          if (!waterSet[(wc - 1) + ',' + wr]) {
            tctx.moveTo(wx + 1, wy);
            tctx.lineTo(wx + 1, wy + cell);
          }
          if (!waterSet[(wc + 1) + ',' + wr]) {
            tctx.moveTo(wx + cell - 1, wy);
            tctx.lineTo(wx + cell - 1, wy + cell);
          }
          if (!waterSet[wc + ',' + (wr - 1)]) {
            tctx.moveTo(wx, wy + 1);
            tctx.lineTo(wx + cell, wy + 1);
          }
          if (!waterSet[wc + ',' + (wr + 1)]) {
            tctx.moveTo(wx, wy + cell - 1);
            tctx.lineTo(wx + cell, wy + cell - 1);
          }
          tctx.stroke();
        }
      }

      // 2) 고지대 칸 (SPEC-art3b 2절: 돌로 쌓은 낮은 단 — 윗면 5px 올림, 앞면 5px + 줄눈, 좌우 옆면 3px, 1.5px 밝은 선, 아래 6px 그림자)
      if (high.length > 0) {
        var highSet = Object.create(null);
        for (var hs = 0; hs < high.length; hs++) {
          highSet[high[hs].c + ',' + high[hs].r] = true;
        }

        // Pass 1: 앞면 아래 칸 바깥(아래 이웃 칸)으로 6px 그림자 (0.35 -> 0 그라데이션)
        for (var hs1 = 0; hs1 < high.length; hs1++) {
          var sHc = high[hs1].c;
          var sHr = high[hs1].r;
          if (highSet[sHc + ',' + (sHr + 1)]) continue;
          var sHx = sHc * cell;
          var sHy = sHr * cell;
          var shGrad = tctx.createLinearGradient(sHx, sHy + cell, sHx, sHy + cell + 6);
          shGrad.addColorStop(0, 'rgba(5, 7, 13, 0.35)');
          shGrad.addColorStop(1, 'rgba(5, 7, 13, 0)');
          tctx.fillStyle = shGrad;
          tctx.fillRect(sHx, sHy + cell, cell, 6);
        }

        // Pass 2: 윗면 5px 올림 + 좌우 옆면 3px(앞면보다 밝게) + 앞면 5px(어두운 돌색 + 가로 줄눈)
        for (var hi = 0; hi < high.length; hi++) {
          var hc = high[hi].c;
          var hr = high[hi].r;
          var hx = hc * cell;
          var hy = hr * cell;
          var topY = hy - HIGH_LIFT_PX;

          var openTop = !highSet[hc + ',' + (hr - 1)];
          var openBottom = !highSet[hc + ',' + (hr + 1)];
          var openLeft = !highSet[(hc - 1) + ',' + hr];
          var openRight = !highSet[(hc + 1) + ',' + hr];

          // 윗면 (위로 5 월드 px 올려 그림)
          if (highImg) {
            tctx.drawImage(highImg, hx, topY, cell, cell);
          } else {
            tctx.fillStyle = 'rgba(196, 184, 154, 0.28)';
            tctx.fillRect(hx + 2, topY + 2, cell - 4, cell - 4);

            tctx.strokeStyle = 'rgba(232, 218, 186, 0.78)';
            tctx.lineWidth = 1.8;
            tctx.strokeRect(hx + 2.5, topY + 2.5, cell - 5, cell - 5);

            tctx.strokeStyle = 'rgba(255, 248, 228, 0.36)';
            tctx.lineWidth = 1;
            tctx.strokeRect(hx + 6, topY + 6, cell - 12, cell - 12);

            tctx.strokeStyle = 'rgba(242, 224, 174, 0.72)';
            tctx.lineWidth = 1.6;
            tctx.beginPath();
            tctx.moveTo(hx + cell * 0.5 - 5, topY + cell * 0.5 + 3);
            tctx.lineTo(hx + cell * 0.5, topY + cell * 0.5 - 3);
            tctx.lineTo(hx + cell * 0.5 + 5, topY + cell * 0.5 + 3);
            tctx.stroke();
          }

          // 좌우 옆면 (폭 3px, 앞면보다 조금 밝은 돌색)
          if (openLeft) {
            var leftGrad = tctx.createLinearGradient(hx, topY, hx + 3, topY);
            leftGrad.addColorStop(0, '#3a404d');
            leftGrad.addColorStop(1, '#4c5362');
            tctx.fillStyle = leftGrad;
            tctx.fillRect(hx, topY, 3, cell + (openBottom ? HIGH_LIFT_PX : 0));
            tctx.fillStyle = 'rgba(12, 15, 22, 0.45)';
            tctx.fillRect(hx, topY + 14, 3, 1);
            tctx.fillRect(hx, topY + 31, 3, 1);
          }
          if (openRight) {
            var rightGrad = tctx.createLinearGradient(hx + cell - 3, topY, hx + cell, topY);
            rightGrad.addColorStop(0, '#464c5a');
            rightGrad.addColorStop(1, '#343945');
            tctx.fillStyle = rightGrad;
            tctx.fillRect(hx + cell - 3, topY, 3, cell + (openBottom ? HIGH_LIFT_PX : 0));
            tctx.fillStyle = 'rgba(12, 15, 22, 0.48)';
            tctx.fillRect(hx + cell - 3, topY + 17, 3, 1);
            tctx.fillRect(hx + cell - 3, topY + 34, 3, 1);
          }

          // 앞면 (아래 이웃이 고지대가 아닌 쪽, 높이 5px, 어두운 돌색 + 가로 줄눈 2개)
          if (openBottom) {
            var frontY = hy + cell - HIGH_LIFT_PX;
            var frontGrad = tctx.createLinearGradient(hx, frontY, hx, hy + cell);
            frontGrad.addColorStop(0, '#303440');
            frontGrad.addColorStop(1, '#1d2029');
            tctx.fillStyle = frontGrad;
            tctx.fillRect(hx, frontY, cell, HIGH_LIFT_PX);

            // 가로 줄눈 2개 + 돌 이음매
            tctx.fillStyle = 'rgba(7, 9, 14, 0.72)';
            tctx.fillRect(hx, frontY + 2, cell, 0.9);
            tctx.fillRect(hx, hy + cell - 1, cell, 1);
            tctx.fillStyle = 'rgba(180, 174, 156, 0.16)';
            tctx.fillRect(hx, frontY + 2.9, cell, 0.7);
            tctx.fillStyle = 'rgba(8, 10, 16, 0.62)';
            tctx.fillRect(hx + 12, frontY, 1, 2.2);
            tctx.fillRect(hx + 30, frontY, 1, 2.2);
            tctx.fillRect(hx + 21, frontY + 2.5, 1, 2.5);
            tctx.fillRect(hx + 40, frontY + 2.5, 1, 2.5);
          }
        }

        // Pass 3: 윗면 가장자리 1.5px 밝은 선
        tctx.save();
        tctx.strokeStyle = 'rgba(248, 240, 214, 0.84)';
        tctx.lineWidth = 1.5;
        tctx.beginPath();
        for (var hb = 0; hb < high.length; hb++) {
          var bhc = high[hb].c;
          var bhr = high[hb].r;
          var bhx = bhc * cell;
          var bhy = bhr * cell;
          var bTopY = bhy - HIGH_LIFT_PX;
          var bBotY = bhy + cell - HIGH_LIFT_PX;
          var bOpenTop = !highSet[bhc + ',' + (bhr - 1)];
          var bOpenBottom = !highSet[bhc + ',' + (bhr + 1)];
          var bOpenLeft = !highSet[(bhc - 1) + ',' + bhr];
          var bOpenRight = !highSet[(bhc + 1) + ',' + bhr];
          var lx = bhx + (bOpenLeft ? 3 : 0);
          var rx = bhx + cell - (bOpenRight ? 3 : 0);

          if (bOpenTop) {
            tctx.moveTo(lx, bTopY + 0.75);
            tctx.lineTo(rx, bTopY + 0.75);
          }
          if (bOpenBottom) {
            tctx.moveTo(lx, bBotY - 0.75);
            tctx.lineTo(rx, bBotY - 0.75);
          }
          if (bOpenLeft) {
            tctx.moveTo(lx + 0.75, bTopY);
            tctx.lineTo(lx + 0.75, bBotY);
          }
          if (bOpenRight) {
            tctx.moveTo(rx - 0.75, bTopY);
            tctx.lineTo(rx - 0.75, bBotY);
          }
        }
        tctx.stroke();
        tctx.restore();
      }

      terrainCacheHasContent = true;
    }

    // 물길 위 느린 물결 움직임 (단일 패스로 경량 렌더링)
    function drawWaterRipples(water) {
      if (!Array.isArray(water) || water.length === 0) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(176, 238, 248, 0.34)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (var i = 0; i < water.length; i++) {
        var wc = water[i].c;
        var wr = water[i].r;
        var wx = wc * CELL_SIZE;
        var wy = wr * CELL_SIZE;
        if (!isWorldVisible(wx + CELL_SIZE * 0.5, wy + CELL_SIZE * 0.5, 32)) continue;
        var phase = (elapsedSec * 0.22 + wr * 0.27 + wc * 0.19) % 1;
        var y1 = wy + 7 + phase * (CELL_SIZE - 14);
        var y2 = wy + 7 + ((phase + 0.5) % 1) * (CELL_SIZE - 14);
        var sway = Math.sin(elapsedSec * 1.4 + wr * 0.9) * 2.5;
        ctx.moveTo(wx + 8, y1);
        ctx.quadraticCurveTo(wx + CELL_SIZE * 0.5 + sway, y1 - 3, wx + CELL_SIZE - 8, y1);
        ctx.moveTo(wx + 11, y2);
        ctx.quadraticCurveTo(wx + CELL_SIZE * 0.5 - sway, y2 + 2.5, wx + CELL_SIZE - 11, y2);
      }
      ctx.stroke();
      ctx.restore();
    }

    function updateLayout(rect) {
      var narrowLandscape = false;
      if (rect) {
        narrowLandscape = typeof rect.narrowLandscape === 'boolean'
          ? rect.narrowLandscape
          : (height <= 460 && width > height);
        playRect = { x: rect.x, y: rect.y, w: Math.max(1, rect.w), h: Math.max(1, rect.h), narrowLandscape: narrowLandscape };
      } else {
        narrowLandscape = height <= 460 && width > height;
        playRect = { x: 0, y: 0, w: width, h: height, narrowLandscape: narrowLandscape };
      }
      var pad = Math.min(16, Math.min(playRect.w, playRect.h) * 0.03);
      var availW = Math.max(40, playRect.w - pad * 2);
      var availH = Math.max(40, playRect.h - pad * 2);
      var scale;
      // SPEC-art3b 1절: 넓은 PC 가로(좁은 모바일 가로 제외, 놀이 영역 가로 >= 세로 * 1.2)만 판 위아래 테두리 최소 24 월드 px 확보
      if (!narrowLandscape && playRect.w >= playRect.h * 1.2) {
        var fitWorldH = WORLD_SIZE + FRAME_WORLD_MARGIN * 2;
        scale = Math.min(availW / WORLD_SIZE, playRect.h / fitWorldH);
      } else {
        scale = Math.min(availW / WORLD_SIZE, availH / WORLD_SIZE);
      }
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

    // 적 쓰러짐 먹물 띠 흩어짐 스폰 (고정 풀 24개, 가득 차거나 처음 그리기 전 처치 시 먹물 튀김만; 마지막 자세를 슬롯 캔버스에 1회 합성)
    function spawnDissolve(x, y, kind, isBoss, snap) {
      if (dissolveActiveCount >= MAX_DISSOLVES) return;
      // TRIAGE-art3b #4: 마지막으로 그린 자세가 없는 적(같은 스텝 소환→처치)은 띠 없이 먹물 튀김만 남김
      if (!snap || (isBoss ? !snap.valid : !snap.hasRenderedSnap)) return;
      if (!(snap.lastW > 0)) return;
      var drawX = typeof snap.lastDrawX === 'number' ? snap.lastDrawX : x;
      var drawY = typeof snap.lastDrawY === 'number' ? snap.lastDrawY : y;
      if (!isWorldVisible(drawX, drawY, 80)) return;

      var slot = null;
      for (var i = 0; i < MAX_DISSOLVES; i++) {
        if (!dissolvePool[i].active) {
          slot = dissolvePool[i];
          break;
        }
      }
      if (!slot) return;

      var assetKey = snap.lastAssetKey || (isBoss ? ('boss.' + kind) : ('enemy.' + kind));
      var rigKey = snap.lastRigKey || assetKey;
      var w = snap.lastW;
      var vRad = snap.lastVisualRad > 0 ? snap.lastVisualRad : (w / 2.4);
      var facingLeft = !!snap.facingLeft;
      var tilt = typeof snap.lastTilt === 'number' ? snap.lastTilt : 0;
      var sx = typeof snap.lastSx === 'number' ? snap.lastSx : 1;
      var sy = typeof snap.lastSy === 'number' ? snap.lastSy : 1;
      var hitFlash = !!snap.lastHitFlash;

      // 슬롯 재사용 캔버스에 마지막으로 그린 모습(변환·부위 자세·몸체 출처)을 정확히 1회 합성
      var dim = DISSOLVE_CANVAS_DIM;
      var padW = w * 1.38;
      var dctx = slot.ctx;
      dctx.setTransform(1, 0, 0, 1, 0, 0);
      dctx.clearRect(0, 0, dim, dim);
      dctx.save();
      var toCanvas = dim / Math.max(1, padW);
      dctx.translate(dim * 0.5, dim * 0.5);
      dctx.scale(toCanvas, toCanvas);
      if (tilt !== 0) dctx.rotate(tilt);
      if (facingLeft) dctx.scale(-sx, sy);
      else if (sx !== 1 || sy !== 1) dctx.scale(sx, sy);

      var rig = (snap && snap.lastUseRig) ? getRigIfReady(rigKey) : null;
      var img = getImg(assetKey) || getImg('enemy.' + kind);
      if (rig) {
        drawRiggedEnemyOn(dctx, {
          id: snap.enemyId || 0,
          kind: kind || 'imp',
          isBoss: !!isBoss,
          hitFlash: hitFlash,
          enraged: !!snap.lastEnraged,
          w: w,
          rigKey: rigKey,
          assetKey: assetKey,
          img: img,
          telegraphT: snap.lastTelegraphT || 0,
          smashStrikeT: snap.lastSmashStrikeT || 0,
          smashRecoverT: snap.lastSmashRecoverT || 0,
          healFanT: snap.lastHealFanT || 0,
          timeSec: snap.lastSnapSec != null ? snap.lastSnapSec : elapsedSec
        }, rig);
      } else if (img) {
        var drawSource;
        if (hitFlash) {
          drawSource = getHitFlashImg(assetKey, img);
        } else if (DARK_ENEMY_KINDS[kind]) {
          drawSource = getDarkRimImg(assetKey, img);
        } else {
          drawSource = getScaledSprite(assetKey, img);
        }
        dctx.drawImage(drawSource, -w * 0.5, -w * 0.5, w, w);
      } else {
        var st = ENEMY_FALLBACK[kind] || ENEMY_FALLBACK.imp;
        drawFallbackEnemyShapeOn(dctx, st, vRad, hitFlash, facingLeft);
      }
      dctx.restore();

      slot.active = true;
      slot.x = drawX;
      slot.y = drawY;
      slot.drawW = padW;
      slot.strips = isBoss ? 6 : 4;
      slot.ttl = 0;
      slot.maxTtl = isBoss ? 0.7 : 0.35;
      slot.seed = (drawX * 0.13 + drawY * 0.29) % 6.28;
      dissolveActiveCount++;
    }

    function fillLoadedSmokeSources(mapId) {
      loadedSmokeBuf.length = 0;
      var sources = getDecorGroups(mapId).smokeSources;
      for (var i = 0; i < sources.length; i++) {
        if (getImg(sources[i].key)) loadedSmokeBuf.push(sources[i]);
      }
      return loadedSmokeBuf.length;
    }

    // 분위기 입자 1개 초기화 (할당 없이 기존 슬롯 재사용)
    function initAmbientSlot(slot, kind, mapId, state, randomAge) {
      var groups = getDecorGroups(mapId);
      slot.active = true;
      slot.kind = kind;
      slot.outsideSmoke = false;
      slot.phase = Math.random() * Math.PI * 2;
      slot.rot = Math.random() * Math.PI * 2;
      slot.vrot = (Math.random() - 0.5) * 3.2;

      if (kind === 'lantern_spark') {
        // 정문 앞 마당: 석등·성문 근처에서 오르는 초롱 불티 (r <= 2.5, alpha <= 0.6)
        var sx = 600;
        var sy = 312;
        var glows = groups.glowOutside.length > 0 ? groups.glowOutside : groups.glowInside;
        if (glows.length > 0 && Math.random() < 0.72) {
          var src = glows[(Math.random() * glows.length) | 0];
          sx = src.x + (Math.random() - 0.5) * 26;
          sy = src.y - src.h * 0.62 + (Math.random() - 0.5) * 14;
        } else if (state && state.grid && state.grid.goal) {
          sx = (state.grid.goal.c + 0.5) * CELL_SIZE + (Math.random() - 0.5) * 44;
          sy = (state.grid.goal.r + 0.5) * CELL_SIZE + (Math.random() - 0.5) * 32;
        }
        slot.under = false;
        slot.x = sx;
        slot.y = sy;
        slot.vx = (Math.random() - 0.5) * 10;
        slot.vy = -(14 + Math.random() * 18);
        slot.r = 1.2 + Math.random() * 1.1; // <= 2.3
        slot.alpha = 0.34 + Math.random() * 0.24; // <= 0.58
        slot.freq = 1.8 + Math.random() * 2.2;
        slot.maxTtl = 1.8 + Math.random() * 1.8;
        slot.color = Math.random() < 0.45 ? '#ffd480' : '#f27c42';
      } else if (kind === 'talisman_leaf') {
        // 갈림길 서낭당: 바람에 날리는 종이 부적 조각·잎 (사각형 대각선 반길이 <= 2.5px -> r <= 2.2)
        slot.under = false;
        slot.x = -56 + Math.random() * (WORLD_SIZE + 112);
        slot.y = -48 + Math.random() * (WORLD_SIZE + 96);
        slot.vx = 18 + Math.random() * 20;
        slot.vy = 6 + Math.random() * 12;
        slot.r = 1.4 + Math.random() * 0.8; // <= 2.2 (diag/2 <= 2.46 <= 2.5)
        slot.alpha = 0.34 + Math.random() * 0.22; // <= 0.56
        slot.freq = 1.2 + Math.random() * 1.4;
        slot.maxTtl = 4.2 + Math.random() * 3.2;
        slot.color = Math.random() < 0.45 ? '#d8cfc0' : (Math.random() < 0.5 ? '#c45b42' : '#7b6c4a');
      } else if (kind === 'mist') {
        // 물길 마을: 물길 위를 천천히 흐르는 물안개 덩어리 (4개 완전 중첩 시에도 합 <= 0.058, 새벽빛 0.14 합 <= 0.198 <= 0.20)
        slot.under = true;
        slot.x = 296 + Math.random() * 32;
        slot.y = -24 + Math.random() * (WORLD_SIZE + 48);
        slot.vx = (Math.random() - 0.5) * 3;
        slot.vy = 10 + Math.random() * 8;
        slot.r = 34 + Math.random() * 22;
        slot.alpha = 0.011 + Math.random() * 0.0035; // <= 0.0145 (4 * 0.0145 = 0.058 <= 0.06)
        slot.freq = 0.5 + Math.random() * 0.4;
        slot.maxTtl = 8 + Math.random() * 6;
        slot.color = '#c8eef6';
      } else if (kind === 'firefly') {
        // 물길 마을: 반딧불 (lighter, r <= 2.5, alpha <= 0.6)
        slot.under = false;
        slot.x = 120 + Math.random() * 384;
        slot.y = -20 + Math.random() * (WORLD_SIZE + 40);
        slot.vx = (Math.random() - 0.5) * 14;
        slot.vy = (Math.random() - 0.5) * 12;
        slot.r = 1.4 + Math.random() * 1.0; // <= 2.4
        slot.alpha = 0.32 + Math.random() * 0.26; // <= 0.58
        slot.freq = 1.6 + Math.random() * 1.8;
        slot.maxTtl = 3.6 + Math.random() * 3.4;
        slot.color = Math.random() < 0.55 ? '#c6f092' : '#e6f4a8';
      } else if (kind === 'ash_drift') {
        // 봉수대 고개: 비스듬히 날리는 재 (r <= 2.5, alpha <= 0.6)
        slot.under = false;
        slot.x = -64 + Math.random() * (WORLD_SIZE + 128);
        slot.y = -48 + Math.random() * (WORLD_SIZE + 96);
        slot.vx = 24 + Math.random() * 20;
        slot.vy = 12 + Math.random() * 14;
        slot.r = 1.1 + Math.random() * 1.0; // <= 2.1
        slot.alpha = 0.28 + Math.random() * 0.24; // <= 0.52
        slot.freq = 1.5 + Math.random() * 1.5;
        slot.maxTtl = 3.2 + Math.random() * 2.8;
        slot.color = Math.random() < 0.25 ? '#e09b72' : '#cfc9be';
      } else if (kind === 'autumn_leaf') {
        // 봉수대 고개: 돌며 떨어지는 낙엽 (사각형 대각선 반길이 <= 2.5px -> r <= 2.2)
        slot.under = false;
        slot.x = -48 + Math.random() * (WORLD_SIZE + 96);
        slot.y = -48 + Math.random() * (WORLD_SIZE + 96);
        slot.vx = 16 + Math.random() * 16;
        slot.vy = 16 + Math.random() * 14;
        slot.r = 1.6 + Math.random() * 0.6; // <= 2.2 (diag/2 <= 2.46 <= 2.5)
        slot.alpha = 0.36 + Math.random() * 0.22; // <= 0.58
        slot.freq = 1.8 + Math.random() * 1.6;
        slot.maxTtl = 4.0 + Math.random() * 3.0;
        slot.color = Math.random() < 0.5 ? '#b35736' : '#8c5a32';
      } else {
        // smoke: 그림이 로드된 smoke 소품(봉수대 등) 위치에서만 생성
        if (loadedSmokeBuf.length === 0) {
          slot.active = false;
          return false;
        }
        var sm = loadedSmokeBuf[(Math.random() * loadedSmokeBuf.length) | 0];
        slot.under = true;
        slot.outsideSmoke = false;
        slot.x = sm.x + (Math.random() - 0.5) * 14;
        slot.y = sm.y - sm.h * 0.84;
        slot.vx = 10 + Math.random() * 10;
        slot.vy = -(16 + Math.random() * 12);
        slot.r = 7 + Math.random() * 8;
        slot.alpha = 0.14 + Math.random() * 0.08;
        slot.freq = 0.9 + Math.random() * 0.6;
        slot.maxTtl = 2.6 + Math.random() * 2.0;
        slot.color = '#9aa2ae';
      }

      slot.ttl = randomAge ? (Math.random() * slot.maxTtl) : 0;
      return true;
    }

    function clearAmbientPool() {
      for (var i = 0; i < MAX_AMBIENT; i++) {
        ambientPool[i].active = false;
      }
      ambientActiveCount = 0;
    }

    function updateAmbient(dtSec, state, isPaused) {
      if (isPaused || reducedMotion || !state || !state.grid) return;
      var mapId = state.map || 'gate';
      if (mapId !== ambientMapId) {
        ambientMapId = mapId;
        clearAmbientPool();
      }

      var isDawn = (state.wave || 0) >= 16;
      ambientCounts.lantern_spark = 0;
      ambientCounts.talisman_leaf = 0;
      ambientCounts.mist = 0;
      ambientCounts.firefly = 0;
      ambientCounts.ash_drift = 0;
      ambientCounts.autumn_leaf = 0;
      ambientCounts.smoke = 0;

      // 활성 입자 이동 및 수명 갱신
      for (var i = 0; i < MAX_AMBIENT; i++) {
        var a = ambientPool[i];
        if (!a.active) continue;
        a.ttl += dtSec;
        if (a.ttl >= a.maxTtl) {
          a.active = false;
          ambientActiveCount--;
          continue;
        }
        a.x += a.vx * dtSec;
        a.y += a.vy * dtSec;
        a.rot += a.vrot * dtSec;

        if (a.kind === 'lantern_spark') {
          a.x += Math.sin(elapsedSec * a.freq + a.phase) * 9 * dtSec;
        } else if (a.kind === 'talisman_leaf') {
          a.y += Math.sin(elapsedSec * a.freq + a.phase) * 14 * dtSec;
          if (a.x > WORLD_SIZE + 80) a.x = -72;
          if (a.y > WORLD_SIZE + 72) a.y = -60;
        } else if (a.kind === 'mist') {
          a.x = clamp(a.x + Math.sin(elapsedSec * a.freq + a.phase) * 4 * dtSec, 286, 338);
          if (a.y > WORLD_SIZE + 40) a.y = -32;
        } else if (a.kind === 'firefly') {
          a.vx += Math.cos(elapsedSec * a.freq + a.phase) * 18 * dtSec;
          a.vy += Math.sin(elapsedSec * (a.freq * 0.9) + a.phase) * 18 * dtSec;
          a.vx = clamp(a.vx, -18, 18);
          a.vy = clamp(a.vy, -16, 16);
        } else if (a.kind === 'ash_drift') {
          a.x += Math.sin(elapsedSec * a.freq + a.phase) * 8 * dtSec;
          if (a.x > WORLD_SIZE + 84) a.x = -76;
          if (a.y > WORLD_SIZE + 76) a.y = -64;
        } else if (a.kind === 'autumn_leaf') {
          a.x += Math.cos(elapsedSec * a.freq + a.phase) * 18 * dtSec;
          if (a.x > WORLD_SIZE + 80) a.x = -72;
          if (a.y > WORLD_SIZE + 76) a.y = -64;
        } else if (a.kind === 'smoke') {
          a.x += Math.sin(elapsedSec * a.freq + a.phase) * 6 * dtSec;
        }

        ambientCounts[a.kind]++;
      }

      // 맵별 목표 수량 계산 (할당 0회: 재사용 배열에 기록, 로드된 smoke 소품이 있을 때만 연기 스폰)
      var tCount = 0;
      var smokeReady = fillLoadedSmokeSources(mapId) > 0;
      if (mapId === 'gate') {
        ambientTargetKinds[0] = 'lantern_spark'; ambientTargetWants[0] = isDawn ? 8 : 16; tCount = 1;
      } else if (mapId === 'crossroads') {
        ambientTargetKinds[0] = 'talisman_leaf'; ambientTargetWants[0] = 10; tCount = 1;
      } else if (mapId === 'river') {
        ambientTargetKinds[0] = 'mist'; ambientTargetWants[0] = 4;
        ambientTargetKinds[1] = 'firefly'; ambientTargetWants[1] = isDawn ? 7 : 14;
        tCount = 2;
      } else if (mapId === 'ridge') {
        ambientTargetKinds[0] = 'ash_drift'; ambientTargetWants[0] = 20;
        ambientTargetKinds[1] = 'autumn_leaf'; ambientTargetWants[1] = 8;
        tCount = 2;
        if (smokeReady) {
          ambientTargetKinds[2] = 'smoke'; ambientTargetWants[2] = 12;
          tCount = 3;
        }
      } else if (smokeReady) {
        ambientTargetKinds[0] = 'smoke'; ambientTargetWants[0] = 8; tCount = 1;
      }

      var initialSeed = ambientActiveCount === 0;
      for (var t = 0; t < tCount; t++) {
        var kind = ambientTargetKinds[t];
        var want = ambientTargetWants[t];
        var cur = ambientCounts[kind] || 0;
        while (cur < want && ambientActiveCount < MAX_AMBIENT) {
          var freeIdx = -1;
          for (var s = 0; s < MAX_AMBIENT; s++) {
            if (!ambientPool[s].active) { freeIdx = s; break; }
          }
          if (freeIdx < 0) break;
          if (!initAmbientSlot(ambientPool[freeIdx], kind, mapId, state, initialSeed)) break;
          ambientActiveCount++;
          cur++;
        }
      }
    }

    function applyHitFlinchAndInk(anim, x, y, dense) {
      anim.flinchT = 0.12;
      if (elapsedSec - anim.lastHitInkAt >= 0.15 && frameParticleBudget > 0 && isWorldVisible(x, y, 32)) {
        anim.lastHitInkAt = elapsedSec;
        var inkCnt = Math.min(dense ? 1 : 2, frameParticleBudget);
        var pDirX = anim.hasDir ? anim.dirX : (anim.facingLeft ? -1 : 1);
        var pDirY = anim.hasDir ? anim.dirY : 0;
        for (var hi = 0; hi < inkCnt; hi++) {
          var hang = Math.random() * Math.PI * 2;
          var hspd = 18 + Math.random() * 44;
          emitParticle(
            x + (Math.random() - 0.5) * 6,
            y + (Math.random() - 0.5) * 6,
            Math.cos(hang) * hspd - pDirX * 18,
            Math.sin(hang) * hspd - pDirY * 18,
            2.2 + Math.random() * 3.0,
            0.22 + Math.random() * 0.16,
            '#0a0c12',
            'ink',
            0
          );
        }
      }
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
          // SPEC-art3 4절: 맞을 때 움찔 (0.12초) + 먹 번짐 입자 1~2개 (적당 0.15초 쿨다운, 같은 프레임 생성 적도 대기 후 적용)
          if (ev.targetId != null) {
            var hitAnim = enemyAnim.get(ev.targetId);
            if (hitAnim) {
              applyHitFlinchAndInk(hitAnim, ev.x, ev.y, dense);
            } else if (pendingHits.size < 48) {
              pendingHits.set(ev.targetId, { x: ev.x, y: ev.y, dense: dense });
            }
          }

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
          if (!isWorldVisible(ev.x, ev.y, 48)) continue;
          // SPEC-art3 4절: 일반 적은 마지막으로 그린 모습을 기억해 먹물 띠 4개로 0.35초 흩어짐 (보스는 bossDown에서 0.7초 6띠)
          if (!isBossKind(ev.kind)) {
            var killAnim = ev.enemyId != null ? enemyAnim.get(ev.enemyId) : null;
            spawnDissolve(ev.x, ev.y, ev.kind, false, killAnim);
          }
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
          if (isWorldVisible(ev.x, ev.y, 72)) {
            var bSnap = (lastBossSnap.valid && lastBossSnap.kind === ev.kind) ? lastBossSnap : null;
            spawnDissolve(ev.x, ev.y, ev.kind, true, bSnap);
            spawnInkBurst(ev.x, ev.y, 22, true);
            spawnEmberSparks(ev.x, ev.y, 8, false);
          }
          lastBossSnap.valid = false;
          addShake(6, 150);
        } else if (ev.type === 'bossPattern') {
          // TRIAGE-art3 #4: 대도깨비 내려침은 실제 smash 실행 이벤트에서만 시작 (취소·summon은 평소 자세로 복귀)
          if (ev.kind === 'boss_dokkaebi' && ev.pattern === 'smash') {
            enemyAnim.forEach(function (ea) {
              if (ea.lastKind === 'boss_dokkaebi') {
                ea.smashStrikeT = 0.12;
                ea.smashRecoverT = 0.15;
              }
            });
          }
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
      clearAmbientPool();
      ambientMapId = '';
      for (var ds = 0; ds < MAX_DISSOLVES; ds++) {
        dissolvePool[ds].active = false;
      }
      dissolveActiveCount = 0;
      lastBossSnap.valid = false;
      pendingHits.clear();
      hpBarUsed = 0;
      ridgeBridgeRocksRef = null;
      ridgeBridgeRocksLen = -1;
      ridgeBridges.length = 0;
      ridgeBottomShadows.length = 0;
      rockCacheDirty = true;
      rockCacheRocksRef = null;
      rockCacheRocksLen = -1;
      pathAlphaMul = 1;
      lastVisualDtSec = 0;
      pathAlphaUpdatedInUpdate = false;
      perfSamples.length = 0;
      perfAvgMs = 0;
      perfMaxMs = 0;
      perfLastMs = 0;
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
      statePathsRef = null;
      statePathRef = null;
      statePathGeom = null;
      previewPathsRef = null;
      previewPathRef = null;
      previewPathGeom = null;
      animGen = 0;
      sunriseT = 0;
      shakeMs = 0;
    }

    function stepPathAlpha(dtSec, state, showGrid) {
      var target = (state && state.phase === 'wave' && !showGrid) ? PATH_WAVE_ALPHA : 1;
      if (dtSec <= 0) return;
      var maxDelta = dtSec * ((1 - PATH_WAVE_ALPHA) / PATH_FADE_SEC);
      if (pathAlphaMul < target) {
        pathAlphaMul = Math.min(target, pathAlphaMul + maxDelta);
      } else if (pathAlphaMul > target) {
        pathAlphaMul = Math.max(target, pathAlphaMul - maxDelta);
      }
    }

    function updateVisuals(dtSec, state, isPaused, showGrid) {
      var pausedNow = !!isPaused;
      if (!pausedNow) {
        elapsedSec += dtSec;
      }
      lastVisualDtSec = pausedNow ? 0 : dtSec;
      if (typeof showGrid === 'boolean') {
        stepPathAlpha(lastVisualDtSec, state, showGrid);
        pathAlphaUpdatedInUpdate = true;
      } else {
        pathAlphaUpdatedInUpdate = false;
      }
      frameParticleBudget = FRAME_PARTICLE_BUDGET;
      frameFloaterBudget = FRAME_FLOATER_BUDGET;

      if (shakeMs > 0 && !pausedNow) {
        shakeMs = Math.max(0, shakeMs - dtSec * 1000);
      }
      if (state && state.phase === 'won') {
        sunriseT = Math.min(1, sunriseT + dtSec * 0.42);
      } else {
        sunriseT = Math.max(0, sunriseT - dtSec * 1.2);
      }

      // 배경 부유 입자
      if (!pausedNow && !reducedMotion) {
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
      }

      // 맵별 분위기 입자 (고정 풀 60개, 일시정지 중 멈춤, reduced-motion 끔)
      updateAmbient(dtSec, state, pausedNow);

      // 적 쓰러짐 먹물 띠 흩어짐 갱신
      if (dissolveActiveCount > 0 && !pausedNow) {
        for (var dsi = 0; dsi < MAX_DISSOLVES; dsi++) {
          var ds = dissolvePool[dsi];
          if (!ds.active) continue;
          ds.ttl += dtSec;
          if (ds.ttl >= ds.maxTtl) {
            ds.active = false;
            dissolveActiveCount--;
          }
        }
      }

      // 원형 버퍼 입자 업데이트
      if (activeParticleCount > 0 && !pausedNow) {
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
      if (!pausedNow) {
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
      }

      if (!state) return;

      animGen++;

      // 현재 보스 예고 활성 여부 판정
      var hasTelegraphs = Array.isArray(state.telegraphs) && state.telegraphs.length > 0;
      var telegraphBossId = (hasTelegraphs && state.boss && state.boss.pattern) ? state.boss.id : null;

      // 적 움직임(걸음 위상·방향·유령 잔상·맞음 움찔·보스 예고·치유 부채) 갱신
      if (Array.isArray(state.enemies)) {
        for (var k = 0; k < state.enemies.length; k++) {
          var en = state.enemies[k];
          var prev = enemyAnim.get(en.id);
          if (!prev) {
            var initRad = en.radius || 12;
            var initW = initRad * getEnemySizeMul(initRad, !!en.isBoss);
            prev = {
              enemyId: en.id,
              x: en.x,
              y: en.y,
              dirX: 1,
              dirY: 0,
              hasDir: false,
              facingLeft: false,
              walkPhase: (en.id * 1.37) % (Math.PI * 2),
              moving: false,
              trail: [],
              trailTimer: 0,
              flinchT: 0,
              lastHitInkAt: -10,
              telegraphT: 0,
              smashStrikeT: 0,
              smashRecoverT: 0,
              healFanT: 0,
              lastDrawX: en.x,
              lastDrawY: en.y,
              lastW: initW,
              lastDrawRad: initRad,
              lastVisualRad: initW / 2.4,
              hasRenderedSnap: false,
              lastTilt: 0,
              lastSx: 1,
              lastSy: 1,
              lastAssetKey: en.isBoss ? ('boss.' + en.kind) : ('enemy.' + en.kind),
              lastRigKey: en.isBoss ? ('boss.' + en.kind) : ('enemy.' + en.kind),
              lastKind: en.kind,
              lastIsBoss: !!en.isBoss,
              lastUseRig: false,
              lastHitFlash: false,
              lastTelegraphT: 0,
              lastSmashStrikeT: 0,
              lastSmashRecoverT: 0,
              lastHealFanT: 0,
              lastEnraged: false,
              lastSnapSec: elapsedSec,
              gen: animGen
            };
            enemyAnim.set(en.id, prev);
            // TRIAGE-art3 #13: 생성과 같은 프레임에 피격된 적도 즉시 움찔·먹 번짐 적용
            if (pendingHits.size > 0) {
              var phit = pendingHits.get(en.id);
              if (phit) {
                pendingHits.delete(en.id);
                applyHitFlinchAndInk(prev, phit.x, phit.y, phit.dense);
              }
            }
          } else {
            var dx = en.x - prev.x;
            var dy = en.y - prev.y;
            var dist = Math.hypot(dx, dy);
            if (dist > 0.08) {
              prev.dirX = dx / dist;
              prev.dirY = dy / dist;
              prev.hasDir = true;
            }
            if (dx < -0.15) prev.facingLeft = true;
            else if (dx > 0.15) prev.facingLeft = false;
            prev.moving = dist > 0.08 && !(en.stunMs > 0);
            if (prev.moving && !pausedNow) {
              prev.walkPhase += dist * 0.16;
            }
            if (GHOST_KINDS[en.kind] && !pausedNow) {
              prev.trailTimer += dtSec;
              if (prev.trailTimer >= 0.065) {
                prev.trailTimer = 0;
                prev.trail.unshift({ x: prev.x, y: prev.y });
                if (prev.trail.length > 2) prev.trail.length = 2;
              }
            }
            prev.x = en.x;
            prev.y = en.y;
            prev.lastKind = en.kind;
            prev.gen = animGen;
          }

          if (!pausedNow) {
            if (prev.flinchT > 0) prev.flinchT = Math.max(0, prev.flinchT - dtSec);
            if (prev.healFanT > 0) prev.healFanT = Math.max(0, prev.healFanT - dtSec);
            if (prev.smashStrikeT > 0) {
              prev.smashStrikeT = Math.max(0, prev.smashStrikeT - dtSec);
            } else if (prev.smashRecoverT > 0) {
              prev.smashRecoverT = Math.max(0, prev.smashRecoverT - dtSec);
            }

            // 보스 예고 자세 블렌딩 (0.15초로 들어가고 나옴; 취소·소환은 내려침 없이 자연 복귀)
            var isBossTelegraph = en.isBoss && (telegraphBossId === en.id || (hasTelegraphs && !state.boss));
            if (isBossTelegraph) {
              prev.telegraphT = Math.min(1, prev.telegraphT + dtSec / 0.15);
            } else {
              prev.telegraphT = Math.max(0, prev.telegraphT - dtSec / 0.15);
            }
          }
        }
        if (pendingHits.size > 0) pendingHits.clear();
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
            if (!pausedNow) {
              if (ta.dropT > 0) ta.dropT = Math.max(0, ta.dropT - dtSec);
              if (ta.recoilT > 0) ta.recoilT = Math.max(0, ta.recoilT - dtSec);
              if (ta.shakeT > 0) ta.shakeT = Math.max(0, ta.shakeT - dtSec);
            }
            ta.recoilAngle = tw.angle || 0;
          }
        }
        if (towerAnim.size > state.towers.length + 8) {
          towerAnim.forEach(function (val, key) {
            if (val.gen !== animGen) towerAnim.delete(key);
          });
        }
      }

      // 신규 코어 이펙트 감지 -> 불티·물방울 입자 1회 스폰 + 무녀귀 치유 부채(+20°) 트리거
      if (Array.isArray(state.effects)) {
        for (var efIdx = 0; efIdx < state.effects.length; efIdx++) {
          var ef = state.effects[efIdx];
          if (seenEffects.has(ef.id)) continue;
          seenEffects.add(ef.id);

          // SPEC-art3 3절: heal 효과가 무녀귀 자리 4px 이내에 생기면 fan을 한 번 +20°
          if (ef.type === 'heal' && Array.isArray(state.enemies)) {
            for (var hi2 = 0; hi2 < state.enemies.length; hi2++) {
              var hen = state.enemies[hi2];
              if (hen.kind !== 'healer') continue;
              var hdx = hen.x - ef.x;
              var hdy = hen.y - ef.y;
              if (hdx * hdx + hdy * hdy <= 16) {
                var hanim = enemyAnim.get(hen.id);
                if (hanim) hanim.healFanT = 0.36;
              }
            }
          }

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
        var drawFootY = twFootY - (tw.high ? HIGH_LIFT_PX : 0);
        var cx = (tw.c + 0.5) * CELL_SIZE;
        var sz = tw.kind === 'wall' ? (CELL_SIZE * 1.0) : (CELL_SIZE * 1.1);
        var halfW = sz * 0.5;
        var topY = tw.kind === 'wall' ? (drawFootY - CELL_SIZE * 0.94) : (drawFootY - sz + 3);
        var b = towerBoundPool[cellIdx];
        b.minX = cx - halfW;
        b.maxX = cx + halfW;
        b.minY = topY;
        b.maxY = drawFootY;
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
      var won = !!(state && state.phase === 'won');
      var key = (won ? 'W' : 'N') + w;
      if (key !== dawnTintKey) {
        dawnTintKey = key;
        if (won) {
          dawnTintFill = 'rgba(240, 164, 92, 0.14)';
        } else if (w <= 7) {
          var t1 = clamp(w / 7, 0, 1);
          dawnTintFill = 'rgba(' + Math.round(lerp(78, 108, t1)) + ',' + Math.round(lerp(122, 112, t1)) + ',' + Math.round(lerp(208, 200, t1)) + ',' + (0.08 + t1 * 0.02).toFixed(3) + ')';
        } else if (w <= 15) {
          var t2 = clamp((w - 7) / 8, 0, 1);
          dawnTintFill = 'rgba(' + Math.round(lerp(116, 158, t2)) + ',' + Math.round(lerp(96, 86, t2)) + ',' + Math.round(lerp(192, 154, t2)) + ',' + (0.1 + t2 * 0.02).toFixed(3) + ')';
        } else {
          var t3 = clamp((w - 15) / 5, 0, 1);
          dawnTintFill = 'rgba(' + Math.round(lerp(182, 226, t3)) + ',' + Math.round(lerp(92, 118, t3)) + ',' + Math.round(lerp(88, 72, t3)) + ',' + (0.11 + t3 * 0.03).toFixed(3) + ')';
        }
      }
      ctx.fillStyle = dawnTintFill;
      ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);
    }

    // 판 바깥 테두리 장식 (1600x1600 -> 800x800 1회 프리-다운샘플 캐시)
    function getFrameSprite(img) {
      if (frameCache) return frameCache;
      var nw = img.naturalWidth || img.width || 800;
      if (nw <= 900) {
        frameCache = img;
        return img;
      }
      var c = document.createElement('canvas');
      c.width = 800;
      c.height = 800;
      c.getContext('2d').drawImage(img, 0, 0, 800, 800);
      frameCache = c;
      return c;
    }

    function drawBoardFrame() {
      var frameImg = getImg('frame');
      if (frameImg) {
        var fSize = WORLD_SIZE * (1600 / 1248);
        var fOff = -(fSize - WORLD_SIZE) * 0.5;
        ctx.drawImage(getFrameSprite(frameImg), fOff, fOff, fSize, fSize);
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

    // 경로 목록 -> 중복 방향 선분을 제거한 Path2D + 미리 계산된 화살표 세그먼트 캐시
    function buildPathGeometry(paths) {
      if (!Array.isArray(paths) || paths.length === 0) return null;
      var p2d = HAS_PATH2D ? new Path2D() : null;
      var fallbackSegs = p2d ? null : [];
      var arrowRoutes = [];
      var seenDir = Object.create(null);
      var hasAny = false;

      for (var pi = 0; pi < paths.length; pi++) {
        var path = paths[pi];
        if (!Array.isArray(path) || path.length < 2) continue;
        var routeSegs = [];
        var penDown = false;

        for (var i = 0; i < path.length - 1; i++) {
          var p0 = path[i];
          var p1 = path[i + 1];
          var dirKey = (p0.c << 12) | (p0.r << 8) | (p1.c << 4) | p1.r;
          var dup = !!seenDir[dirKey];
          var x0 = (p0.c + 0.5) * CELL_SIZE;
          var y0 = (p0.r + 0.5) * CELL_SIZE;
          var x1 = (p1.c + 0.5) * CELL_SIZE;
          var y1 = (p1.r + 0.5) * CELL_SIZE;
          var dx = x1 - x0;
          var dy = y1 - y0;
          var invLen = 1 / (Math.hypot(dx, dy) || 1);

          routeSegs.push({
            x0: x0, y0: y0,
            dx: dx, dy: dy,
            cos: dx * invLen,
            sin: dy * invLen,
            dup: dup
          });

          if (!dup) {
            seenDir[dirKey] = true;
            hasAny = true;
            if (p2d) {
              if (!penDown) p2d.moveTo(x0, y0);
              p2d.lineTo(x1, y1);
              penDown = true;
            } else {
              fallbackSegs.push(x0, y0, x1, y1, penDown ? 1 : 0);
              penDown = true;
            }
          } else {
            penDown = false;
          }
        }
        if (routeSegs.length > 0) arrowRoutes.push(routeSegs);
      }

      if (!hasAny) return null;
      return { path2d: p2d, fallbackSegs: fallbackSegs, arrowRoutes: arrowRoutes };
    }

    function getStatePathGeometry(state) {
      var pArr = Array.isArray(state.paths) && state.paths.length > 0 ? state.paths : null;
      var pSingle = !pArr && Array.isArray(state.path) ? state.path : null;
      if (pArr === statePathsRef && pSingle === statePathRef) return statePathGeom;
      statePathsRef = pArr;
      statePathRef = pSingle;
      statePathGeom = buildPathGeometry(pArr || (pSingle ? [pSingle] : null));
      return statePathGeom;
    }

    function getPreviewPathGeometry(preview) {
      if (!preview) return null;
      var pArr = Array.isArray(preview.paths) && preview.paths.length > 0 ? preview.paths : null;
      var pSingle = !pArr && Array.isArray(preview.path) ? preview.path : null;
      if (pArr === previewPathsRef && pSingle === previewPathRef) return previewPathGeom;
      previewPathsRef = pArr;
      previewPathRef = pSingle;
      previewPathGeom = buildPathGeometry(pArr || (pSingle ? [pSingle] : null));
      return previewPathGeom;
    }

    function strokeGeometry(geom) {
      if (geom.path2d) {
        ctx.stroke(geom.path2d);
        return;
      }
      var segs = geom.fallbackSegs;
      ctx.beginPath();
      for (var i = 0; i < segs.length; i += 5) {
        if (!segs[i + 4]) ctx.moveTo(segs[i], segs[i + 1]);
        ctx.lineTo(segs[i + 2], segs[i + 3]);
      }
      ctx.stroke();
    }

    function drawCachedPaths(geom, style) {
      if (!geom) return;
      ctx.save();
      if (style.alphaMul != null && style.alphaMul < 0.999) {
        ctx.globalAlpha *= clamp(style.alphaMul, 0, 1);
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (style.underStroke) {
        ctx.strokeStyle = style.underStroke;
        ctx.lineWidth = style.width + (style.underExtra || 2.4);
        ctx.setLineDash(DASH_EMPTY);
        strokeGeometry(geom);
      }

      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = style.width;
      ctx.setLineDash(style.dash);
      ctx.lineDashOffset = -elapsedSec * style.speed;
      strokeGeometry(geom);
      ctx.setLineDash(DASH_EMPTY);

      // 배치 화살표: 모든 경로의 유일 선분 위 화살표를 단일 Path로 모아 stroke/fill 각 1회
      if (style.arrows) {
        var stepSeg = style.arrowSpacing || 1.6;
        var flowSpeed = style.arrowSpeed || 0.9;
        var offset = (elapsedSec * flowSpeed) % stepSeg;
        var aScale = style.arrowScale || 1;
        var tipX = 6.2 * aScale;
        var backX = -4.4 * aScale;
        var wingY = 4.2 * aScale;
        var notchX = -2.4 * aScale;
        var routes = geom.arrowRoutes;

        ctx.beginPath();
        var arrowCount = 0;
        for (var rIdx = 0; rIdx < routes.length; rIdx++) {
          var segs = routes[rIdx];
          var totalSegs = segs.length;
          for (var pos = offset; pos < totalSegs; pos += stepSeg) {
            var segIdx = pos | 0;
            if (segIdx < 0 || segIdx >= totalSegs) continue;
            var seg = segs[segIdx];
            if (seg.dup) continue;
            var frac = pos - segIdx;
            var mx = seg.x0 + seg.dx * frac;
            var my = seg.y0 + seg.dy * frac;
            if (!isWorldVisible(mx, my, 20)) continue;
            var c = seg.cos;
            var s = seg.sin;
            ctx.moveTo(mx + tipX * c, my + tipX * s);
            ctx.lineTo(mx + backX * c + wingY * s, my + backX * s - wingY * c);
            ctx.lineTo(mx + notchX * c, my + notchX * s);
            ctx.lineTo(mx + backX * c - wingY * s, my + backX * s + wingY * c);
            ctx.closePath();
            arrowCount++;
          }
        }
        if (arrowCount > 0) {
          ctx.fillStyle = style.arrowColor || style.stroke;
          ctx.strokeStyle = style.arrowOutline || style.underStroke || 'rgba(8, 10, 15, 0.65)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.fill();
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

    // 바위 칸 마른 풀 장식 (데이터 없이 코드로, 결정적 조건: (c*5 + r*11) % 10 < 3)
    function drawRockDryGrassOn(targetCtx, cx, cy, c, r, isRidge) {
      var grassImg = getImg('prop.grass');
      var gx = cx + (((c * 13 + r * 7) % 3) - 1) * 7;
      var gy = cy + (isRidge ? 23 : 16);
      if (grassImg) {
        var gsrc = getPropSprite('prop.grass', grassImg);
        var gw = 22;
        var gh = 18;
        targetCtx.save();
        targetCtx.translate(gx, gy);
        if ((c + r) % 2 === 1) targetCtx.scale(-1, 1);
        targetCtx.drawImage(gsrc, -gw * 0.5, -gh, gw, gh);
        targetCtx.restore();
        return;
      }
      // prop.grass 미로드 시 수묵 마른 풀 몇 줄기 대체
      targetCtx.save();
      targetCtx.translate(gx, gy);
      targetCtx.lineCap = 'round';
      targetCtx.strokeStyle = 'rgba(124, 112, 84, 0.72)';
      targetCtx.lineWidth = 1.4;
      targetCtx.beginPath();
      targetCtx.moveTo(-4, 0); targetCtx.quadraticCurveTo(-7, -6, -9, -11);
      targetCtx.moveTo(-1, 0); targetCtx.quadraticCurveTo(-2, -7, -1, -13);
      targetCtx.moveTo(2, 0);  targetCtx.quadraticCurveTo(5, -6, 8, -10);
      targetCtx.moveTo(4, 0);  targetCtx.quadraticCurveTo(8, -4, 11, -7);
      targetCtx.stroke();
      targetCtx.restore();
    }

    function resolveRockAsset(c, r, isRidge, legacyRockImg) {
      var variant = ((c * 7 + r * 13) % 3 + 3) % 3 + 1;
      var rockKey = '';
      var rockImg = null;
      if (isRidge) {
        var rVar = ((c * 7 + r * 13) % 2 + 2) % 2 + 1;
        rockKey = 'rock.ridge.' + rVar;
        rockImg = getImg(rockKey);
        if (!rockImg) {
          rockKey = 'rock.' + variant;
          rockImg = getImg(rockKey);
        }
        if (!rockImg && legacyRockImg) {
          rockKey = 'rock';
          rockImg = legacyRockImg;
        }
      } else {
        rockKey = 'rock.' + variant;
        rockImg = getImg(rockKey);
        if (!rockImg && legacyRockImg) {
          rockKey = 'rock';
          rockImg = legacyRockImg;
        }
      }
      return { variant: variant, rockKey: rockKey, rockImg: rockImg };
    }

    // TRIAGE-art3b #2: 봉수대 바위 알파 하단을 칸 아래쪽 가까이(cy + 23.5)에 정렬하고 위쪽 돌출 <= 7px 보장
    function computeRidgeRockLayout(cy, rockKey, rockImg, scaleMul, isVerticalBridge) {
      var rw = CELL_SIZE * 1.3 * scaleMul;
      var rh = CELL_SIZE * 1.15 * scaleMul;
      var targetFootY = cy + 23.5;
      if (rockImg) {
        var vr = getSpriteVisibleRatio(rockKey, rockImg);
        var minYR = vr.minYRatio != null ? vr.minYRatio : 0.28;
        var maxYR = vr.maxYRatio != null ? vr.maxYRatio : 0.72;
        var footY = isVerticalBridge ? (cy + rh * (maxYR - 0.5)) : targetFootY;
        var topY = footY - rh * maxYR;
        var minAllowedTop = cy - CELL_SIZE * 0.5 - 7;
        var visualTop = topY + rh * minYR;
        if (!isVerticalBridge && visualTop < minAllowedTop) {
          topY += (minAllowedTop - visualTop);
        }
        return {
          rw: rw,
          rh: rh,
          topY: topY,
          actualBottom: topY + rh * maxYR
        };
      }
      // 대체 도형(로컬 하단 y = +12)도 동일하게 칸 아래쪽 가까이 정렬
      var shapeFootY = isVerticalBridge ? (cy + 12 * 1.15 * scaleMul) : targetFootY;
      var shapeCenterY = shapeFootY - 12 * 1.15 * scaleMul;
      var shapeTop = shapeCenterY - 16 * 1.15 * scaleMul;
      var minAllowedShapeTop = cy - CELL_SIZE * 0.5 - 7;
      if (!isVerticalBridge && shapeTop < minAllowedShapeTop) {
        shapeCenterY += (minAllowedShapeTop - shapeTop);
      }
      return {
        rw: rw,
        rh: rh,
        centerY: shapeCenterY,
        actualBottom: shapeCenterY + 12 * 1.15 * scaleMul
      };
    }

    function drawSingleRockOn(targetCtx, cx, cy, c, r, isRidge, scaleMul, legacyRockImg, isVerticalBridge) {
      var res = resolveRockAsset(c, r, isRidge, legacyRockImg);
      var variant = res.variant;
      var rockKey = res.rockKey;
      var rockImg = res.rockImg;

      if (!isRidge && scaleMul >= 0.9) {
        targetCtx.fillStyle = 'rgba(5, 7, 12, 0.45)';
        targetCtx.beginPath();
        targetCtx.ellipse(cx, cy + 14 * scaleMul, 19 * scaleMul, 8 * scaleMul, 0, 0, Math.PI * 2);
        targetCtx.fill();
      }

      if (rockImg) {
        var drawRock = getScaledSprite(rockKey, rockImg);
        if (isRidge) {
          var rl = computeRidgeRockLayout(cy, rockKey, rockImg, scaleMul, !!isVerticalBridge);
          targetCtx.drawImage(drawRock, cx - rl.rw * 0.5, rl.topY, rl.rw, rl.rh);
        } else {
          var sz = CELL_SIZE * 0.98 * scaleMul;
          targetCtx.drawImage(drawRock, cx - sz * 0.5, cy - sz * 0.52, sz, sz);
        }
      } else {
        targetCtx.save();
        if (isRidge) {
          var rsl = computeRidgeRockLayout(cy, rockKey, null, scaleMul, !!isVerticalBridge);
          targetCtx.translate(cx, rsl.centerY);
          targetCtx.scale(1.3 * scaleMul, 1.15 * scaleMul);
        } else {
          targetCtx.translate(cx, cy);
          if (scaleMul !== 1) targetCtx.scale(scaleMul, scaleMul);
        }
        if (isRidge) {
          // 봉수대 고개 무너진 산성 자연석 + 이끼 대체 도형 (돌담 탑과 구분되는 거친 자연석)
          targetCtx.fillStyle = '#30363e';
          targetCtx.strokeStyle = '#6c7580';
          targetCtx.lineWidth = 1.7;
          targetCtx.beginPath();
          targetCtx.moveTo(-20, 12);
          targetCtx.lineTo(-18, -6);
          targetCtx.lineTo(-7, -16);
          targetCtx.lineTo(8, -15);
          targetCtx.lineTo(19, -4);
          targetCtx.lineTo(20, 12);
          targetCtx.closePath();
          targetCtx.fill();
          targetCtx.stroke();
          targetCtx.fillStyle = 'rgba(78, 124, 78, 0.52)';
          targetCtx.beginPath();
          targetCtx.ellipse(-7, -7, 8, 4.5, -0.25, 0, Math.PI * 2);
          targetCtx.ellipse(8, 2, 6.5, 3.5, 0.3, 0, Math.PI * 2);
          targetCtx.fill();
        } else if (variant === 1) {
          targetCtx.fillStyle = '#2d333d';
          targetCtx.strokeStyle = '#68707d';
          targetCtx.lineWidth = 1.6;
          targetCtx.beginPath();
          targetCtx.moveTo(-17, 11);
          targetCtx.quadraticCurveTo(-20, -6, -6, -14);
          targetCtx.quadraticCurveTo(10, -16, 18, -1);
          targetCtx.quadraticCurveTo(20, 12, 10, 14);
          targetCtx.closePath();
          targetCtx.fill();
          targetCtx.stroke();
          targetCtx.fillStyle = 'rgba(84, 116, 86, 0.45)';
          targetCtx.beginPath();
          targetCtx.ellipse(-6, -6, 7, 4, -0.3, 0, Math.PI * 2);
          targetCtx.fill();
        } else if (variant === 2) {
          targetCtx.fillStyle = '#312924';
          targetCtx.strokeStyle = '#74665b';
          targetCtx.lineWidth = 1.6;
          targetCtx.beginPath();
          targetCtx.moveTo(-15, 13);
          targetCtx.lineTo(-12, -10);
          targetCtx.lineTo(-4, -15);
          targetCtx.lineTo(4, -9);
          targetCtx.lineTo(12, -13);
          targetCtx.lineTo(15, 13);
          targetCtx.closePath();
          targetCtx.fill();
          targetCtx.stroke();
          targetCtx.strokeStyle = 'rgba(218, 206, 186, 0.22)';
          targetCtx.beginPath();
          targetCtx.moveTo(-6, 10); targetCtx.lineTo(-5, -6);
          targetCtx.moveTo(4, 11); targetCtx.lineTo(5, -5);
          targetCtx.stroke();
        } else {
          targetCtx.fillStyle = '#363b45';
          targetCtx.strokeStyle = '#7e8694';
          targetCtx.lineWidth = 1.6;
          targetCtx.beginPath();
          targetCtx.moveTo(-11, 14);
          targetCtx.lineTo(-10, -15);
          targetCtx.lineTo(0, -18);
          targetCtx.lineTo(10, -14);
          targetCtx.lineTo(11, 14);
          targetCtx.closePath();
          targetCtx.fill();
          targetCtx.stroke();
          targetCtx.strokeStyle = 'rgba(12, 14, 20, 0.72)';
          targetCtx.beginPath();
          targetCtx.moveTo(-4, -12); targetCtx.lineTo(1, -3); targetCtx.lineTo(-2, 5);
          targetCtx.stroke();
        }
        targetCtx.restore();
      }
    }

    function ensureRidgeBridges(rocks, mapId) {
      if (mapId === ridgeBridgeMapId && rocks === ridgeBridgeRocksRef && rocks.length === ridgeBridgeRocksLen) {
        return;
      }
      ridgeBridgeMapId = mapId;
      ridgeBridgeRocksRef = rocks;
      ridgeBridgeRocksLen = rocks.length;
      ridgeBridges.length = 0;
      ridgeBottomShadows.length = 0;
      if (mapId !== 'ridge' || rocks.length === 0) return;

      var rockSet = Object.create(null);
      for (var rs = 0; rs < rocks.length; rs++) {
        rockSet[rocks[rs].c + ',' + rocks[rs].r] = true;
      }
      for (var j = 0; j < rocks.length; j++) {
        var rj = rocks[j];
        if (!rockSet[rj.c + ',' + (rj.r + 1)]) {
          ridgeBottomShadows.push({
            c: rj.c,
            r: rj.r,
            x: rj.c * CELL_SIZE,
            cy: (rj.r + 0.5) * CELL_SIZE,
            joinLeft: !!rockSet[(rj.c - 1) + ',' + rj.r],
            joinRight: !!rockSet[(rj.c + 1) + ',' + rj.r]
          });
        }
        if (rockSet[(rj.c + 1) + ',' + rj.r]) {
          ridgeBridges.push({
            x: (rj.c + 1) * CELL_SIZE,
            y: (rj.r + 0.5) * CELL_SIZE,
            c: rj.c + 1,
            r: rj.r,
            vertical: false
          });
        }
        if (rockSet[rj.c + ',' + (rj.r + 1)]) {
          ridgeBridges.push({
            x: (rj.c + 0.5) * CELL_SIZE,
            y: (rj.r + 1) * CELL_SIZE,
            c: rj.c,
            r: rj.r + 1,
            vertical: true
          });
        }
      }
    }

    // 정적 바위 층 오프스크린 캐시 (일반 rock.1~3, 봉수대 알파 하단 기준 4px 접지 그림자 + 1.3×1.15배 담 + 0.85배 잇는 돌 + 마른 풀)
    function ensureRockCache(rocks, mapId) {
      var len = Array.isArray(rocks) ? rocks.length : 0;
      if (
        !rockCacheDirty &&
        mapId === rockCacheMapId &&
        rocks === rockCacheRocksRef &&
        len === rockCacheRocksLen
      ) {
        return;
      }
      rockCacheDirty = false;
      rockCacheMapId = mapId;
      rockCacheRocksRef = rocks;
      rockCacheRocksLen = len;

      if (len === 0) {
        rockCacheHasContent = false;
        return;
      }

      if (!rockCache) {
        rockCache = document.createElement('canvas');
      }
      var dim = WORLD_SIZE + ROCK_CACHE_PAD * 2;
      if (rockCache.width !== dim || rockCache.height !== dim) {
        rockCache.width = dim;
        rockCache.height = dim;
      }
      var rctx = rockCache.getContext('2d');
      rctx.setTransform(1, 0, 0, 1, 0, 0);
      rctx.clearRect(0, 0, dim, dim);
      rctx.translate(ROCK_CACHE_PAD, ROCK_CACHE_PAD);

      var legacyRockImg = getImg('rock');
      var isRidge = mapId === 'ridge';

      if (isRidge) {
        ensureRidgeBridges(rocks, mapId);
        // SPEC-art3b 3절 & TRIAGE-art3b #2: 실제 돌 알파 하단 바로 아래에 4px 접지 그림자를 같은 캐시에 밀착 배치
        for (var bs = 0; bs < ridgeBottomShadows.length; bs++) {
          var sh = ridgeBottomShadows[bs];
          var shRes = resolveRockAsset(sh.c, sh.r, true, legacyRockImg);
          var shLayout = computeRidgeRockLayout(sh.cy, shRes.rockKey, shRes.rockImg, 1, false);
          var sx0 = sh.joinLeft ? sh.x : (sh.x + 2);
          var sx1 = sh.joinRight ? (sh.x + CELL_SIZE) : (sh.x + CELL_SIZE - 2);
          rctx.drawImage(ridgeShadowStrip, sx0, shLayout.actualBottom - 0.5, sx1 - sx0, 4);
        }
        // 4방향 이웃한 바위 칸 사이 경계 한가운데에 0.85배 돌덩이를 그려 단단히 이어진 담으로 표현
        for (var j = 0; j < ridgeBridges.length; j++) {
          var br = ridgeBridges[j];
          drawSingleRockOn(rctx, br.x, br.y, br.c, br.r, true, 0.85, legacyRockImg, br.vertical);
        }
      }

      for (var i = 0; i < len; i++) {
        var rk = rocks[i];
        var cx = (rk.c + 0.5) * CELL_SIZE;
        var cy = (rk.r + 0.5) * CELL_SIZE;
        drawSingleRockOn(rctx, cx, cy, rk.c, rk.r, isRidge, 1, legacyRockImg, false);
      }

      // SPEC-art3 1절 & SPEC-art3b 3절: 바위 칸 마른 풀은 담 위에 가려지지 않게 담 전체보다 나중에 그림
      for (var gi = 0; gi < len; gi++) {
        var grk = rocks[gi];
        if (((grk.c * 5 + grk.r * 11) % 10 + 10) % 10 < 3) {
          var gcx = (grk.c + 0.5) * CELL_SIZE;
          var gcy = (grk.r + 0.5) * CELL_SIZE;
          drawRockDryGrassOn(rctx, gcx, gcy, grk.c, grk.r, isRidge);
        }
      }

      rockCacheHasContent = true;
    }

    function drawRocks(rocks, mapId) {
      if (!Array.isArray(rocks) || rocks.length === 0) return;
      ensureRockCache(rocks, mapId);
      if (rockCacheHasContent && rockCache) {
        ctx.drawImage(rockCache, -ROCK_CACHE_PAD, -ROCK_CACHE_PAD);
      }
    }

    // 서낭당 고목 오색천 띠 5개 (crossroads prop.tree 전용, 탁한 오방색, 상수 앵커 재사용)
    function drawFiveColorRibbons(w, h, seed) {
      ctx.save();
      ctx.globalAlpha *= 0.84;
      ctx.lineCap = 'round';
      for (var i = 0; i < 5; i++) {
        var ax = RIBBON_ANCHORS[i][0] * w;
        var ay = RIBBON_ANCHORS[i][1] * h;
        var len = Math.max(8, RIBBON_ANCHORS[i][2] * h);
        var sway = reducedMotion ? 0 : Math.sin(elapsedSec * (2.4 + i * 0.26) + seed + i * 1.1) * (3.6 + i * 0.35);
        var sway2 = reducedMotion ? 0 : Math.cos(elapsedSec * (2.0 + i * 0.22) + seed + i * 0.8) * 2.4;
        ctx.strokeStyle = FIVE_COLORS[i];
        ctx.lineWidth = Math.max(1.8, w * 0.028);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo(ax + sway * 0.55, ay + len * 0.5, ax + sway + sway2 * 0.4, ay + len);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 소품 1개 그리기 (그림이 없으면 오류 없이 건너뜀)
    function drawDecorItem(item, mapId, idx) {
      var img = getImg(item.key);
      if (!img) return;
      var cx = item.x;
      var cy = item.y - item.h * 0.5;
      if (!isWorldVisible(cx, cy, Math.max(item.w, item.h) + 16)) return;

      ctx.save();
      ctx.translate(item.x, item.y);
      if (item.anim === 'flutter' && !reducedMotion) {
        // 위쪽일수록 크게 흔들리는 기울임 (±4도, 1~1.6Hz)
        var freq = 1.12 + ((idx * 7) % 5) * 0.11;
        var ang = Math.sin(elapsedSec * Math.PI * 2 * freq + idx * 1.7 + item.x * 0.03) * (4 * DEG);
        ctx.transform(1, 0, Math.tan(ang), 1, 0, 0);
      }
      if (item.flipX) ctx.scale(-1, 1);

      var src = getPropSprite(item.key, img);
      ctx.drawImage(src, -item.w * 0.5, -item.h, item.w, item.h);

      if (mapId === 'crossroads' && item.key === 'prop.tree') {
        drawFiveColorRibbons(item.w, item.h, idx * 1.3);
      }
      ctx.restore();
    }

    function drawDecorUnder(mapId) {
      var list = getDecorGroups(mapId).under;
      for (var i = 0; i < list.length; i++) {
        drawDecorItem(list[i], mapId, i);
      }
    }

    function drawDecorOutside(mapId) {
      var groups = getDecorGroups(mapId);
      var list = groups.outside;
      for (var i = 0; i < list.length; i++) {
        drawDecorItem(list[i], mapId, i + 32);
      }
      // 판 밖 소품 불빛 (lighter 후 source-over 복구, 그림이 있을 때만)
      var glows = groups.glowOutside;
      if (glows.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (var g = 0; g < glows.length; g++) {
          var it = glows[g];
          if (!getImg(it.key)) continue;
          var gx = it.x;
          var gy = it.y - it.h * 0.62;
          var rad = Math.min(CELL_SIZE, Math.max(24, it.w * 0.72));
          if (!isWorldVisible(gx, gy, rad)) continue;
          var pulse = reducedMotion ? 0.9 : (0.82 + 0.18 * Math.sin(elapsedSec * 2.4 + g * 1.5 + it.x * 0.02));
          var r = rad * pulse;
          ctx.globalAlpha = 0.44;
          ctx.drawImage(glowSprites.warm, gx - r, gy - r, r * 2, r * 2);
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.restore();
      }
      // 판 밖 영역 봉수대 연기 (frame 위, 판 경계 [0..624] 바깥으로 클리핑해 판 안 중복·덮침 제거)
      drawSmokePass(false);
    }

    // 봉수대 연기 단일 패스: 한 종류(glowSprites.smoke)로 1회만 그리되, 판 안(under)과 판 밖(frame 위)을 경계로 클리핑
    function drawSmokePass(insideBoard) {
      if (reducedMotion || ambientActiveCount <= 0) return;
      var hasSmoke = false;
      for (var c = 0; c < MAX_AMBIENT; c++) {
        if (ambientPool[c].active && ambientPool[c].kind === 'smoke') {
          hasSmoke = true;
          break;
        }
      }
      if (!hasSmoke) return;

      ctx.save();
      ctx.beginPath();
      if (insideBoard) {
        ctx.rect(0, 0, WORLD_SIZE, WORLD_SIZE);
        ctx.clip();
      } else {
        ctx.rect(-140, -140, WORLD_SIZE + 280, WORLD_SIZE + 280);
        ctx.rect(0, 0, WORLD_SIZE, WORLD_SIZE);
        ctx.clip('evenodd');
      }
      for (var smi = 0; smi < MAX_AMBIENT; smi++) {
        var sa = ambientPool[smi];
        if (!sa.active || sa.kind !== 'smoke') continue;
        var slife = sa.ttl / sa.maxTtl;
        var sfade = slife < 0.2 ? (slife / 0.2) : (slife > 0.72 ? ((1 - slife) / 0.28) : 1);
        if (sfade <= 0.01) continue;
        var srad = sa.r * (0.9 + slife * 1.8);
        if (!isWorldVisible(sa.x, sa.y, srad + 12)) continue;
        ctx.globalAlpha = Math.min(0.42, sa.alpha * sfade * 2.2);
        ctx.drawImage(glowSprites.smoke, sa.x - srad, sa.y - srad, srad * 2, srad * 2);
      }
      ctx.restore();
    }

    // 분위기 입자 under 층 (물안개 + 판 안쪽 연기 — 경로선 아래)
    function drawAmbientUnder() {
      if (reducedMotion || ambientActiveCount <= 0) return;
      ctx.save();
      for (var i = 0; i < MAX_AMBIENT; i++) {
        var a = ambientPool[i];
        if (!a.active || a.kind !== 'mist') continue;
        if (!isWorldVisible(a.x, a.y, a.r * 2.4 + 12)) continue;
        var life = a.ttl / a.maxTtl;
        var fade = life < 0.2 ? (life / 0.2) : (life > 0.75 ? ((1 - life) / 0.25) : 1);
        if (fade <= 0.01) continue;

        // 물안개 4개가 100% 중첩되어도 합 <= 4 * 0.0145 = 0.058 <= 0.06 (새벽빛 0.14 합 <= 0.198 <= 0.20)
        var rw = a.r * 0.95;
        var rh = a.r * 1.45;
        var centerAlpha = Math.min(0.0145, a.alpha * fade);
        ctx.globalAlpha = centerAlpha / 0.36;
        ctx.drawImage(glowSprites.mist, a.x - rw, a.y - rh, rw * 2, rh * 2);
      }
      ctx.restore();
      drawSmokePass(true);
    }

    // 분위기 입자 over 층 (작은 점: 반지름 <= 2.5px, 불투명도 <= 0.6, lighter 복구)
    function drawAmbientOver() {
      if (reducedMotion || ambientActiveCount <= 0) return;
      var hasGlowDots = false;

      ctx.save();
      for (var i = 0; i < MAX_AMBIENT; i++) {
        var a = ambientPool[i];
        if (!a.active || a.under) continue;
        if (a.kind === 'firefly' || a.kind === 'lantern_spark') {
          hasGlowDots = true;
          continue;
        }
        if (!isWorldVisible(a.x, a.y, 10)) continue;
        var life = a.ttl / a.maxTtl;
        var fade = life < 0.15 ? (life / 0.15) : (life > 0.8 ? ((1 - life) / 0.2) : 1);
        var alpha = Math.min(0.6, a.alpha * fade);
        if (alpha <= 0.01) continue;

        if (a.kind === 'talisman_leaf' || a.kind === 'autumn_leaf') {
          // 사각형 모서리 반지름 = sqrt(hw^2 + (hw*0.5)^2) <= 2.46 <= 2.5px
          var hw = Math.min(MAX_RECT_HALF_W, a.r);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(a.x, a.y);
          ctx.rotate(a.rot);
          ctx.fillStyle = a.color;
          ctx.fillRect(-hw, -hw * 0.5, hw * 2, hw);
          ctx.restore();
        } else {
          // ash_drift
          var rad = Math.min(2.5, a.r);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = a.color;
          ctx.beginPath();
          ctx.arc(a.x, a.y, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      if (hasGlowDots) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (var j = 0; j < MAX_AMBIENT; j++) {
          var g = ambientPool[j];
          if (!g.active || g.under) continue;
          if (g.kind !== 'firefly' && g.kind !== 'lantern_spark') continue;
          if (!isWorldVisible(g.x, g.y, 10)) continue;
          var glife = g.ttl / g.maxTtl;
          var gfade = glife < 0.2 ? (glife / 0.2) : (glife > 0.78 ? ((1 - glife) / 0.22) : 1);
          var twinkle = 0.65 + 0.35 * Math.sin(elapsedSec * (g.freq * 2.2) + g.phase);
          var galpha = Math.min(0.6, g.alpha * gfade * twinkle);
          if (galpha <= 0.01) continue;
          var grad = Math.min(2.5, g.r);
          ctx.globalAlpha = galpha;
          ctx.fillStyle = g.color;
          ctx.beginPath();
          ctx.arc(g.x, g.y, grad, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.restore();
      }
      // 판 밖 봉수대 연기 (frame 위, 상단 경로선·예고 아래)
      if (!reducedMotion && ambientActiveCount > 0) {
        ctx.save();
        for (var smi = 0; smi < MAX_AMBIENT; smi++) {
          var sa = ambientPool[smi];
          if (!sa.active || !sa.outsideSmoke) continue;
          if (!isWorldVisible(sa.x, sa.y, sa.r * 2 + 16)) continue;
          var slife = sa.ttl / sa.maxTtl;
          var sfade = slife < 0.2 ? (slife / 0.2) : (slife > 0.72 ? ((1 - slife) / 0.28) : 1);
          if (sfade <= 0.01) continue;
          var srad = sa.r * (0.7 + slife * 1.35);
          ctx.globalAlpha = Math.min(0.18, sa.alpha * sfade);
          ctx.fillStyle = sa.color;
          ctx.beginPath();
          ctx.arc(sa.x, sa.y, srad, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    function drawSpawnAndGate(grid) {
      var spawns = getSpawns(grid);
      var spawnImg = getImg('spawn');

      for (var si = 0; si < spawns.length; si++) {
        var sx = (spawns[si].c + 0.5) * CELL_SIZE;
        var sy = (spawns[si].r + 0.5) * CELL_SIZE;

        if (!isWorldVisible(sx, sy, 48)) continue;
        ctx.save();
        ctx.translate(sx, sy);
        if (spawnImg) {
          var ssz = CELL_SIZE * 1.08;
          ctx.drawImage(spawnImg, -ssz * 0.5, -ssz * 0.5, ssz, ssz);
        } else {
          ctx.rotate(elapsedSec * 1.1 + si * 0.8);
          for (var k = 0; k < 3; k++) {
            ctx.rotate((Math.PI * 2) / 3);
            ctx.strokeStyle = k === 0 ? '#c63b2b' : 'rgba(198, 59, 43, 0.55)';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(0, 0, 16 - k * 3.5, 0, Math.PI * 1.15);
            ctx.stroke();
          }
          ctx.rotate(-(elapsedSec * 1.1 + si * 0.8));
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

    // 고지대 위 탑 발밑 작은 봉수 표시 (돌담 제외)
    function drawHighBeaconMark(cx, footY, uid) {
      var bx = cx + CELL_SIZE * 0.3;
      var by = footY - 4;
      var flicker = Math.sin(elapsedSec * 10 + (uid || 0) * 1.7) * 1.1;

      ctx.save();
      // 작은 돌 화로 받침
      ctx.fillStyle = '#2d2924';
      ctx.strokeStyle = '#d4b878';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(bx - 5.5, by + 2);
      ctx.lineTo(bx - 4, by - 2.5);
      ctx.lineTo(bx + 4, by - 2.5);
      ctx.lineTo(bx + 5.5, by + 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 바깥 주홍 불꽃
      ctx.fillStyle = 'rgba(236, 94, 46, 0.94)';
      ctx.beginPath();
      ctx.moveTo(bx - 3.6, by - 2.5);
      ctx.quadraticCurveTo(bx + flicker, by - 11.5, bx + 3.6, by - 2.5);
      ctx.closePath();
      ctx.fill();

      // 안쪽 금빛 심지
      ctx.fillStyle = 'rgba(255, 224, 128, 0.96)';
      ctx.beginPath();
      ctx.moveTo(bx - 1.8, by - 2.5);
      ctx.quadraticCurveTo(bx - flicker * 0.4, by - 8.2, bx + 1.8, by - 2.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    function drawTowerBody(kind, c, r, angle, level, disabledMs, alpha, uid, isHigh) {
      var cx = (c + 0.5) * CELL_SIZE;
      var cy = (r + 0.5) * CELL_SIZE;
      // SPEC-art3b 2절: 고지대 칸 탑은 발밑을 5px 위로 올려 단 위에 선 것처럼 그림 (y 정렬 기준은 원래 발밑 유지)
      var footY = (r + 0.94) * CELL_SIZE - (isHigh ? HIGH_LIFT_PX : 0);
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
        var drawImg = isDisabled ? getDisabledTowerImg(key, img) : getScaledSprite(key, img);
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

      if (isHigh && kind !== 'wall' && (alpha == null || alpha >= 0.9)) {
        drawHighBeaconMark(cx, footY, uid);
      }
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
        drawTowerBody(preview.towerId, c, r, 0, 1, 0, 0.62, null, !!preview.isHigh);

        var pvPaths = getPreviewPaths(preview);
        var curPaths = getStatePaths(state);
        if (pvPaths && curPaths.length > 0) {
          var diff = sumPathsLen(pvPaths) - sumPathsLen(curPaths);
          var badge = diff > 0 ? ('+' + diff + '칸') : (diff < 0 ? (diff + '칸') : '+0칸');
          drawCellTag(cx, cy, badge, diff > 0 ? '#e0b85c' : '#cfc7b6', '#10131c');
        }
      } else {
        if (reason !== 'terrain') {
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
        } else {
          ctx.save();
          ctx.strokeStyle = 'rgba(138, 224, 240, 0.85)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash(DASH_TERRAIN);
          ctx.strokeRect(c * CELL_SIZE + 4, r * CELL_SIZE + 4, CELL_SIZE - 8, CELL_SIZE - 8);
          ctx.restore();
        }

        var reasonMsg = REASON_TEXT[reason] || '지을 수 없음';
        drawCellTag(
          cx,
          cy,
          reasonMsg,
          reason === 'terrain' ? '#d4f6ff' : '#ffd9d2',
          reason === 'terrain' ? '#123e4d' : '#5c1712'
        );
      }
    }

    // 캔버스 건설 안내 배지: 보드 배율을 반영해 화면상 최소 11.5px 이상 보장, 보드 가장자리 클램핑
    function drawCellTag(cx, cy, text, fg, bg) {
      var sc = Math.max(0.1, boardLayout.scale || 1);
      var fontPx = Math.max(12, Math.ceil(11.5 / sc));
      var padX = Math.round(fontPx * 0.58);
      var h = Math.round(fontPx * 1.72);
      var margin = Math.max(4, Math.ceil(4 / sc));

      ctx.save();
      ctx.font = 'bold ' + fontPx + 'px ' + UI_FONT;
      var w = ctx.measureText(text).width + padX * 2;
      var halfW = w * 0.5;
      var halfH = h * 0.5;
      var tx = (halfW + margin >= WORLD_SIZE * 0.5)
        ? (WORLD_SIZE * 0.5)
        : clamp(cx, halfW + margin, WORLD_SIZE - halfW - margin);
      var aboveY = cy - CELL_SIZE * 0.5 - halfH - Math.max(4, 3 / sc);
      var belowY = cy + CELL_SIZE * 0.5 + halfH + Math.max(4, 3 / sc);
      var ty = aboveY - halfH < margin ? belowY : aboveY;
      ty = clamp(ty, halfH + margin, WORLD_SIZE - halfH - margin);

      ctx.fillStyle = bg;
      ctx.strokeStyle = fg;
      ctx.lineWidth = Math.max(1, 1.2 / sc);
      ctx.fillRect(tx - halfW, ty - halfH, w, h);
      ctx.strokeRect(tx - halfW, ty - halfH, w, h);
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, tx, ty + 0.5);
      ctx.restore();
    }

    // 부위 리깅 정의 조회 (DG.RIGS 존재 & 모든 부위 이미지 로드 시에만 반환)
    function getRigIfReady(assetKey) {
      var rigs = window.DG && window.DG.RIGS;
      if (!rigs) return null;
      var rig = rigs[assetKey];
      if (!rig || !Array.isArray(rig.parts) || rig.parts.length === 0) return null;
      for (var i = 0; i < rig.parts.length; i++) {
        if (!getImg(rig.parts[i].key)) return null;
      }
      return rig;
    }

    // 적 1체의 최종 변형·보이는 외곽 크기(14px 하한·3.0/2.8 확대·맞음 움찔 포함)를 1회 계산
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
      var flinchOffX = 0;
      var flinchOffY = 0;

      if (en.flying) {
        var flap = reducedMotion ? 0 : Math.sin(elapsedSec * 9.5 + en.id * 1.1);
        hopY = -11 + flap * 3.4;
        sy = 1 + flap * 0.05;
      } else if (isStunned) {
        jitterX = reducedMotion ? 0 : Math.sin(elapsedSec * 56 + en.id) * 1.4;
      } else if (isGhost) {
        hopY = -2 + (reducedMotion ? 0 : Math.sin(elapsedSec * 3.4 + en.id * 1.7) * 3.1);
      } else if (anim && anim.moving) {
        var ph = anim.walkPhase;
        hopY = -Math.abs(Math.sin(ph)) * 2.6;
        tilt = Math.sin(ph) * 0.087;
        var sq = Math.cos(ph * 2) * 0.036;
        sx = 1 + sq;
        sy = 1 - sq;
      }

      // SPEC-art3 4절 & TRIAGE-art3 #13: 맞을 때 움찔 (0.12초, 가로 1.08·세로 0.92, 진행 반대 2px, 0 성분 보존)
      if (anim && anim.flinchT > 0) {
        var fp = Math.sin((anim.flinchT / 0.12) * Math.PI);
        var fmul = en.isBoss ? 0.5 : 1;
        sx *= 1 + 0.08 * fp * fmul;
        sy *= 1 - 0.08 * fp * fmul;
        var pushDirX = anim.hasDir ? anim.dirX : (facingLeft ? -1 : 1);
        var pushDirY = anim.hasDir ? anim.dirY : 0;
        flinchOffX = -pushDirX * 2 * fp * fmul;
        flinchOffY = -pushDirY * 2 * fp * fmul;
      }

      var assetKey = en.isBoss ? ('boss.' + en.kind) : ('enemy.' + en.kind);
      var rigKey = assetKey;
      var img = getImg(assetKey);
      if (!img) {
        assetKey = 'enemy.' + en.kind;
        img = getImg(assetKey);
      }

      var rig = getRigIfReady(rigKey);

      // SPEC-art3 4절: 부위가 없는 보스 예고 자세 폴백 (1.06배 + 앞으로 6도 숙임)
      if (en.isBoss && !rig && anim && anim.telegraphT > 0) {
        var tt = anim.telegraphT;
        var scMul = lerp(1, 1.06, tt);
        sx *= scMul;
        sy *= scMul;
        tilt += (facingLeft ? -1 : 1) * (6 * DEG) * tt;
      }

      // SPEC-art3b 1절 & TRIAGE-art3b #3: 원래 반지름 × 종별 배율을 먼저 구하고, 보이는 크기가 14px 미만일 때만 폭을 키움
      var sizeMul = getEnemySizeMul(rad, en.isBoss);
      var w = rad * sizeMul;
      var visHalfW;
      var visHalfH;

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
        }
        visHalfW = w * projW * 0.5;
        visHalfH = w * projH * 0.5;
      } else {
        // 대체 도형은 visualRad = w / 2.4 반지름으로 그리므로 실제 지름 = (w / 1.2) * minAxisScale
        var minAxisScale = Math.max(0.5, Math.min(Math.abs(sx), Math.abs(sy)));
        var minFallbackW = (14 * 1.2) / (minAxisScale * scale);
        if (minFallbackW > w) {
          w = minFallbackW;
        }
        visHalfW = (w / 2.4) * Math.abs(sx);
        visHalfH = (w / 2.4) * Math.abs(sy);
      }

      // 최종 폭 하나를 부위·그림자·오라·윤곽선·체력 바·쓰러짐에 공통으로 사용
      var drawRad = w / sizeMul;
      var visualRad = w / 2.4;

      pose.anim = anim;
      pose.facingLeft = facingLeft;
      pose.isGhost = isGhost;
      pose.isStunned = isStunned;
      pose.hopY = hopY;
      pose.tilt = tilt;
      pose.sx = sx;
      pose.sy = sy;
      pose.drawX = en.x + jitterX + flinchOffX;
      pose.drawY = en.y + hopY + flinchOffY;
      pose.drawRad = drawRad;
      pose.visualRad = visualRad;
      pose.w = w;
      pose.visHalfW = visHalfW;
      pose.visHalfH = visHalfH;
      pose.footY = en.y + visHalfH * 0.72;
      pose.assetKey = assetKey;
      pose.rigKey = rigKey;
      pose.img = img;
      pose.rig = rig;

      return pose;
    }

    // 부위 그리기 재사용 인자 객체 (프레임당 객체 할당 0회)
    var rigDrawArg = {
      id: 0, kind: '', isBoss: false, hitFlash: false, enraged: false,
      w: 36, rigKey: '', assetKey: '', img: null,
      telegraphT: 0, smashStrikeT: 0, smashRecoverT: 0, healFanT: 0, timeSec: 0
    };

    // 부위 나누기 움직임 그리기 (메인 캔버스·쓰러짐 스냅샷 캔버스 공용)
    function drawRiggedEnemyOn(targetCtx, spec, rig) {
      var w = spec.w;
      var rigSize = rig.size || (spec.isBoss ? 384 : 256);
      var unit = w / rigSize;
      var tt = spec.telegraphT || 0;
      var ph = ((spec.id || 0) * 1.73) % (Math.PI * 2);
      var t = reducedMotion ? 0 : (spec.timeSec != null ? spec.timeSec : elapsedSec);
      var key = spec.rigKey || spec.assetKey;
      var hitFlash = !!spec.hitFlash;

      // 먹색 적은 부위 뒤에 옅은 달빛 윤곽선을 깔아 이음매 노출 없이 바닥에서 띄움
      if (!hitFlash && DARK_ENEMY_KINDS[spec.kind] && spec.img) {
        targetCtx.save();
        targetCtx.globalAlpha *= 0.36;
        targetCtx.drawImage(getMoonOutlineImg(spec.assetKey, spec.img), -w * 0.5, -w * 0.5, w, w);
        targetCtx.restore();
      }

      targetCtx.save();
      targetCtx.translate(-w * 0.5, -w * 0.5);
      targetCtx.scale(unit, unit);

      var parts = rig.parts;
      for (var i = 0; i < parts.length; i++) {
        var pt = parts[i];
        var partImg = hitFlash
          ? getFlashRigPart(pt, rigSize, spec.isBoss)
          : getScaledRigPart(pt, rigSize, spec.isBoss);
        if (!partImg) continue;

        var id = pt.id;
        var rotDeg = 0;
        var scaleP = 1;
        var offY = 0;
        var alphaP = 1;

        if (!reducedMotion) {
          if (key === 'boss.boss_fox') {
            if (id === 'tails') {
              var foxIdle = Math.sin(t * Math.PI * 2 * 0.8 + ph) * 7;
              rotDeg = lerp(foxIdle, 10, tt);
              scaleP = lerp(1, 1.06, tt);
            } else if (id === 'head') {
              var foxHeadIdle = Math.sin(t * Math.PI * 2 * 0.5 + ph + 0.7) * 3;
              rotDeg = lerp(foxHeadIdle, -6, tt);
            }
          } else if (key === 'boss.boss_reaper') {
            if (id === 'hem') {
              rotDeg = Math.sin(t * Math.PI * 2 * 0.6 + ph) * (4 * (1 + tt));
            } else if (id === 'sleeve') {
              var slvIdle = Math.sin(t * Math.PI * 2 * 0.7 + ph + 0.5) * 5;
              rotDeg = lerp(slvIdle, -18, tt);
            } else if (id === 'hat') {
              rotDeg = Math.sin(t * Math.PI * 2 * 0.45 + ph + 1.1) * 2;
            }
          } else if (key === 'boss.boss_plague') {
            if (id === 'miasma') {
              // TRIAGE-art3 #18: 원화 좌표에서 ±3px 이동
              var mWave = Math.sin(t * (Math.PI * 2 / 1.2) + ph);
              offY = mWave * 3;
              var baseAlpha = 0.85 + 0.15 * mWave;
              alphaP = lerp(baseAlpha, 1.0, tt);
              scaleP = lerp(1, 1.25, tt);
            } else if (id === 'arm') {
              var armIdle = Math.sin(t * Math.PI * 2 * 0.5 + ph + 0.4) * 6;
              rotDeg = lerp(armIdle, 12, tt);
            } else if (id === 'head') {
              rotDeg = Math.sin(t * Math.PI * 2 * 0.55 + ph + 1.2) * 3;
            }
          } else if (key === 'boss.boss_dokkaebi') {
            var enragedMul = spec.enraged ? 1.4 : 1.0;
            if (id === 'arm') {
              // TRIAGE-art3 #5: 원화 좌측 몽둥이 기준 예고 +28°(치켜듦) -> smash 실행 -15°(내려침) -> 복귀
              var dokIdle = Math.sin(t * Math.PI * 2 * 0.6 * enragedMul + ph) * 5;
              if (spec.smashStrikeT > 0) {
                var sp = 1 - spec.smashStrikeT / 0.12;
                rotDeg = lerp(28, -15, sp);
              } else if (spec.smashRecoverT > 0) {
                var rp = 1 - spec.smashRecoverT / 0.15;
                rotDeg = lerp(-15, dokIdle, rp);
              } else {
                rotDeg = lerp(dokIdle, 28, tt);
              }
            } else if (id === 'head') {
              rotDeg = Math.sin(t * Math.PI * 2 * 0.55 * enragedMul + ph + 0.8) * 3;
            }
          } else if (key === 'enemy.crow') {
            var flapPhase = t * 9.5 + (spec.id || 0) * 1.1;
            if (id === 'wing_front') {
              rotDeg = Math.sin(flapPhase) * 22;
            } else if (id === 'wing_back') {
              rotDeg = Math.sin(flapPhase + Math.PI) * 22;
            }
          } else if (key === 'enemy.healer') {
            if (id === 'fan') {
              rotDeg = Math.sin(t * Math.PI * 2 * 0.7 + ph + 0.6) * 9;
              if (spec.healFanT > 0) {
                rotDeg += Math.sin((spec.healFanT / 0.36) * Math.PI) * 20;
              }
            } else if (id === 'ribbon') {
              rotDeg = Math.sin(t * Math.PI * 2 * 1.3 + ph) * 10;
            }
          } else if (key === 'enemy.clone') {
            if (id === 'tail') {
              rotDeg = Math.sin(t * Math.PI * 2 * 1.1 + ph) * 10;
            }
          }
        }

        // 화풍 가독성 범위 엄수: 회전 ±30° 이내, 크기 0.9~1.25배 이내
        var rotRad = clamp(rotDeg, -30, 30) * DEG;
        scaleP = clamp(scaleP, 0.9, 1.25);

        var px = pt.pivot ? pt.pivot[0] : (pt.x + pt.w * 0.5);
        var py = pt.pivot ? pt.pivot[1] : (pt.y + pt.h * 0.5);

        targetCtx.save();
        if (alphaP < 0.999) targetCtx.globalAlpha *= clamp(alphaP, 0, 1);
        targetCtx.translate(px, py + offY);
        if (rotRad !== 0) targetCtx.rotate(rotRad);
        if (scaleP !== 1) targetCtx.scale(scaleP, scaleP);
        targetCtx.drawImage(partImg, pt.x - px, pt.y - py, pt.w, pt.h);
        targetCtx.restore();
      }

      targetCtx.restore();
    }

    function recordEnemySnapshot(en, pose, useRig) {
      var anim = pose.anim;
      var enraged = en.hp <= (en.maxHp || 1) * 0.5;
      if (anim) {
        anim.hasRenderedSnap = true;
        anim.enemyId = en.id;
        anim.lastDrawX = pose.drawX;
        anim.lastDrawY = pose.drawY;
        anim.lastW = pose.w;
        anim.lastDrawRad = pose.drawRad;
        anim.lastVisualRad = pose.visualRad;
        anim.lastTilt = pose.tilt;
        anim.lastSx = pose.sx;
        anim.lastSy = pose.sy;
        anim.facingLeft = pose.facingLeft;
        anim.lastAssetKey = pose.assetKey;
        anim.lastRigKey = pose.rigKey;
        anim.lastKind = en.kind;
        anim.lastIsBoss = !!en.isBoss;
        anim.lastUseRig = !!useRig;
        anim.lastHitFlash = en.hitFlashMs > 0;
        anim.lastTelegraphT = anim.telegraphT || 0;
        anim.lastSmashStrikeT = anim.smashStrikeT || 0;
        anim.lastSmashRecoverT = anim.smashRecoverT || 0;
        anim.lastHealFanT = anim.healFanT || 0;
        anim.lastEnraged = enraged;
        anim.lastSnapSec = elapsedSec;
      }
      if (en.isBoss) {
        lastBossSnap.valid = true;
        lastBossSnap.enemyId = en.id;
        lastBossSnap.kind = en.kind;
        lastBossSnap.isBoss = true;
        lastBossSnap.lastDrawX = pose.drawX;
        lastBossSnap.lastDrawY = pose.drawY;
        lastBossSnap.lastW = pose.w;
        lastBossSnap.lastDrawRad = pose.drawRad;
        lastBossSnap.lastVisualRad = pose.visualRad;
        lastBossSnap.lastTilt = pose.tilt;
        lastBossSnap.lastSx = pose.sx;
        lastBossSnap.lastSy = pose.sy;
        lastBossSnap.facingLeft = pose.facingLeft;
        lastBossSnap.lastAssetKey = pose.assetKey;
        lastBossSnap.lastRigKey = pose.rigKey;
        lastBossSnap.lastUseRig = !!useRig;
        lastBossSnap.lastHitFlash = en.hitFlashMs > 0;
        lastBossSnap.lastTelegraphT = anim ? (anim.telegraphT || 0) : 0;
        lastBossSnap.lastSmashStrikeT = anim ? (anim.smashStrikeT || 0) : 0;
        lastBossSnap.lastSmashRecoverT = anim ? (anim.smashRecoverT || 0) : 0;
        lastBossSnap.lastHealFanT = anim ? (anim.healFanT || 0) : 0;
        lastBossSnap.lastEnraged = enraged;
        lastBossSnap.lastSnapSec = elapsedSec;
      }
    }

    function queueEnemyHpBar(bx, by, bw, bh, hpRatio, fillColor) {
      var bar = hpBarPool[hpBarUsed];
      if (!bar) {
        bar = { x: 0, y: 0, w: 0, h: 0, ratio: 0, color: '#c63b2b' };
        hpBarPool[hpBarUsed] = bar;
      }
      hpBarUsed++;
      bar.x = bx;
      bar.y = by;
      bar.w = bw;
      bar.h = bh;
      bar.ratio = hpRatio;
      bar.color = fillColor;
    }

    // TRIAGE-art3 #1: 적 체력 바를 장식·입자·효과 뒤, 보스 예고·숫자 앞에서 일괄 그리기
    function drawEnemyHpBars() {
      if (hpBarUsed <= 0) return;
      for (var i = 0; i < hpBarUsed; i++) {
        var b = hpBarPool[i];
        ctx.fillStyle = 'rgba(9, 10, 14, 0.85)';
        ctx.fillRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
        ctx.fillStyle = b.color;
        ctx.fillRect(b.x, b.y, b.w * b.ratio, b.h);
      }
    }

    // 적 1체 그리기 (계산된 pose 공유)
    function drawEnemy(en, pose) {
      var drawRad = pose.drawRad;
      var vRad = pose.visualRad || drawRad;
      var drawX = pose.drawX;
      var drawY = pose.drawY;
      var img = pose.img;
      var w = pose.w;

      // 그림자 (비행 적은 아래에 분리, 지상 적은 발밑 접지 그림자 — 새 크기에 맞춤)
      if (en.flying) {
        ctx.fillStyle = 'rgba(4, 6, 10, 0.56)';
        ctx.beginPath();
        ctx.ellipse(en.x, en.y + 9, vRad * 0.92, vRad * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(4, 5, 10, 0.52)';
        ctx.beginPath();
        ctx.ellipse(en.x, en.y + vRad * 0.66, vRad * 0.88, vRad * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 엘리트(붉은) · 보스(금빛) 발밑 오라 (새 크기에 맞춤)
      if (en.isBoss || en.elite) {
        ctx.save();
        var pulse = reducedMotion ? 1 : (1 + Math.sin(elapsedSec * (en.isBoss ? 4.5 : 3.4)) * 0.07);
        ctx.translate(en.x, en.y + vRad * 0.56);
        ctx.scale(1, 0.52);
        ctx.strokeStyle = en.isBoss ? 'rgba(236, 190, 78, 0.92)' : 'rgba(226, 62, 46, 0.88)';
        ctx.lineWidth = en.isBoss ? 3 : 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, vRad * 1.24 * pulse, 0, Math.PI * 2);
        ctx.stroke();
        if (en.isBoss) {
          ctx.strokeStyle = 'rgba(250, 224, 136, 0.45)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(0, 0, vRad * 1.44 * pulse, 0, Math.PI * 2);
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
        ctx.ellipse(en.x, en.y + vRad * 0.56, vRad * 1.15, vRad * 0.48, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 유령류 반투명 잔상 2개 (화면 안일 때만)
      if (pose.isGhost && pose.anim && pose.anim.trail && pose.anim.trail.length > 0 && img) {
        var trailSrc = getScaledSprite(pose.assetKey, img);
        for (var tr = pose.anim.trail.length - 1; tr >= 0; tr--) {
          var tp = pose.anim.trail[tr];
          if (!isWorldVisible(tp.x, tp.y, w)) continue;
          ctx.save();
          ctx.globalAlpha = tr === 0 ? 0.26 : 0.13;
          ctx.translate(tp.x, tp.y + pose.hopY);
          if (pose.facingLeft) ctx.scale(-1, 1);
          ctx.drawImage(trailSrc, -w * 0.5, -w * 0.5, w, w);
          ctx.restore();
        }
      }

      // 부위 나누기 적용 여부 (보스는 늘 부위, 일반 적은 40마리 상한)
      var useRig = false;
      if (pose.rig) {
        if (en.isBoss) {
          useRig = true;
        } else if (riggedNormalCount < MAX_RIGGED_NORMALS) {
          useRig = true;
          riggedNormalCount++;
        }
      }

      // TRIAGE-art3 #3: 처치 시 마지막으로 그린 모습(위치·변환·부위 자세)을 정확히 재현하도록 기록
      recordEnemySnapshot(en, pose, useRig);

      // 본체 (부위 나누기 우선 -> 통째 프리-다운샘플 캐시 -> 대체 도형)
      if (useRig) {
        var an = pose.anim;
        rigDrawArg.id = en.id;
        rigDrawArg.kind = en.kind;
        rigDrawArg.isBoss = !!en.isBoss;
        rigDrawArg.hitFlash = en.hitFlashMs > 0;
        rigDrawArg.enraged = en.hp <= (en.maxHp || 1) * 0.5;
        rigDrawArg.w = w;
        rigDrawArg.rigKey = pose.rigKey;
        rigDrawArg.assetKey = pose.assetKey;
        rigDrawArg.img = img;
        rigDrawArg.telegraphT = an ? (an.telegraphT || 0) : 0;
        rigDrawArg.smashStrikeT = an ? (an.smashStrikeT || 0) : 0;
        rigDrawArg.smashRecoverT = an ? (an.smashRecoverT || 0) : 0;
        rigDrawArg.healFanT = an ? (an.healFanT || 0) : 0;
        rigDrawArg.timeSec = elapsedSec;

        ctx.save();
        ctx.translate(drawX, drawY);
        if (pose.tilt !== 0) ctx.rotate(pose.tilt);
        if (pose.facingLeft) ctx.scale(-pose.sx, pose.sy);
        else if (pose.sx !== 1 || pose.sy !== 1) ctx.scale(pose.sx, pose.sy);
        drawRiggedEnemyOn(ctx, rigDrawArg, pose.rig);
        ctx.restore();
      } else if (img) {
        var drawSource;
        if (en.hitFlashMs > 0) {
          drawSource = getHitFlashImg(pose.assetKey, img);
        } else if (DARK_ENEMY_KINDS[en.kind]) {
          drawSource = getDarkRimImg(pose.assetKey, img);
        } else {
          drawSource = getScaledSprite(pose.assetKey, img);
        }
        if (pose.tilt === 0 && !pose.facingLeft && pose.sx === 1 && pose.sy === 1) {
          ctx.drawImage(drawSource, drawX - w * 0.5, drawY - w * 0.5, w, w);
        } else {
          ctx.save();
          ctx.translate(drawX, drawY);
          if (pose.tilt !== 0) ctx.rotate(pose.tilt);
          if (pose.facingLeft) ctx.scale(-pose.sx, pose.sy);
          else if (pose.sx !== 1 || pose.sy !== 1) ctx.scale(pose.sx, pose.sy);
          ctx.drawImage(drawSource, -w * 0.5, -w * 0.5, w, w);
          ctx.restore();
        }
      } else {
        ctx.save();
        ctx.translate(drawX, drawY);
        if (pose.tilt !== 0) ctx.rotate(pose.tilt);
        if (pose.facingLeft) ctx.scale(-pose.sx, pose.sy);
        else if (pose.sx !== 1 || pose.sy !== 1) ctx.scale(pose.sx, pose.sy);
        var st = ENEMY_FALLBACK[en.kind] || ENEMY_FALLBACK.imp;
        drawFallbackEnemyShapeOn(ctx, st, vRad, en.hitFlashMs > 0, pose.facingLeft);
        ctx.restore();
      }

      // 상태 5종 오버레이 (새 크기에 맞춤)
      if (en.oiledMs > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(10, 11, 15, 0.88)';
        ctx.strokeStyle = 'rgba(130, 112, 86, 0.65)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(drawX - vRad * 0.45, drawY + vRad * 0.35, 3.6, 0, Math.PI * 2);
        ctx.arc(drawX + vRad * 0.38, drawY + vRad * 0.25, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      if (en.wetMs > 0) {
        ctx.save();
        ctx.fillStyle = '#70d2f0';
        for (var wi = 0; wi < 2; wi++) {
          var wx = drawX + (wi === 0 ? -vRad * 0.55 : vRad * 0.55);
          var wy = drawY - vRad * 0.2 + ((elapsedSec * 18 + wi * 6) % 9);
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
        ctx.moveTo(drawX - 5, drawY - vRad * 0.3);
        ctx.quadraticCurveTo(drawX + flicker, drawY - vRad * 1.45, drawX + 5, drawY - vRad * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(248, 198, 92, 0.9)';
        ctx.beginPath();
        ctx.moveTo(drawX - 2.5, drawY - vRad * 0.3);
        ctx.quadraticCurveTo(drawX - flicker * 0.5, drawY - vRad * 1.05, drawX + 2.5, drawY - vRad * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (pose.isStunned) {
        ctx.save();
        ctx.fillStyle = '#f2cc68';
        for (var si = 0; si < 3; si++) {
          var sa = elapsedSec * 6 + (si * Math.PI * 2) / 3;
          var sx2 = drawX + Math.cos(sa) * (vRad * 0.72);
          var sy2 = drawY - vRad - 4 + Math.sin(sa) * 3;
          ctx.beginPath();
          ctx.arc(sx2, sy2, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (en.hp < en.maxHp || en.elite || en.isBoss) {
        var bw = Math.max(24, vRad * 2.05);
        var bh = en.isBoss ? 5.5 : 3.8;
        var bx = drawX - bw * 0.5;
        var by = drawY - vRad - (pose.isStunned ? 13 : 9);
        var hpRatio = clamp(en.hp / (en.maxHp || 1), 0, 1);
        var barCol = en.isBoss ? '#e04534' : (en.elite ? '#d9a443' : '#c63b2b');
        queueEnemyHpBar(bx, by, bw, bh, hpRatio, barCol);
      }
    }

    // 적 쓰러짐 먹물 띠 흩어짐 그리기 (슬롯 캔버스에 합성된 마지막 자세를 4/6개 가로 띠로 분할)
    function drawDissolves() {
      if (dissolveActiveCount <= 0) return;
      var dim = DISSOLVE_CANVAS_DIM;
      for (var i = 0; i < MAX_DISSOLVES; i++) {
        var d = dissolvePool[i];
        if (!d.active) continue;
        if (!isWorldVisible(d.x, d.y, d.drawW + 32)) continue;
        var p = clamp(d.ttl / d.maxTtl, 0, 1);
        var alpha = (1 - p) * (1 - p * 0.35);
        if (alpha <= 0.01) continue;

        var strips = d.strips;
        var w = d.drawW;
        var stripH = w / strips;
        var srcStripH = dim / strips;

        ctx.save();
        ctx.translate(d.x, d.y);

        for (var s = 0; s < strips; s++) {
          var dir = (s % 2 === 0 ? -1 : 1);
          var rise = p * p * (18 + (strips - s) * 6.5) + p * 6;
          var driftX = dir * p * (7 + s * 2.8) + Math.sin(d.seed + s * 1.7) * p * 4;
          var gapY = (s - (strips - 1) * 0.5) * p * 4.5;
          var dy = -w * 0.5 + s * stripH - rise + gapY;

          ctx.globalAlpha = clamp(alpha * (1 - (s / strips) * 0.12), 0, 1);
          ctx.drawImage(
            d.canvas,
            0, s * srcStripH, dim, srcStripH,
            -w * 0.5 + driftX, dy, w, stripH
          );
          // 먹물 번짐 잔선
          ctx.fillStyle = 'rgba(10, 12, 18,' + (alpha * 0.42) + ')';
          ctx.fillRect(-w * 0.26 + driftX * 1.15, dy + stripH * 0.42, w * 0.52, Math.max(1.4, stripH * 0.18));
        }

        ctx.restore();
      }
    }

    // 탑에 가려진 적 전용 얇은 달빛색 윤곽선 (몸과 완전히 같은 변형·새 크기 적용)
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
        ctx.arc(0, 0, pose.visualRad || pose.drawRad, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawFallbackEnemyShapeOn(targetCtx, st, r, flash, facingLeft) {
      targetCtx.fillStyle = flash ? '#f5efe2' : st.fill;
      targetCtx.strokeStyle = flash ? '#ffffff' : st.stroke;
      targetCtx.lineWidth = 1.8;

      if (st.shape === 'egg') {
        targetCtx.beginPath();
        targetCtx.ellipse(0, 0, r * 0.78, r * 1.12, 0, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.stroke();
      } else if (st.shape === 'crow') {
        targetCtx.beginPath();
        targetCtx.moveTo(0, -r * 0.5);
        targetCtx.lineTo(r * 1.25, -r * 0.15);
        targetCtx.lineTo(r * 0.4, r * 0.65);
        targetCtx.lineTo(0, r * 0.3);
        targetCtx.lineTo(-r * 0.4, r * 0.65);
        targetCtx.lineTo(-r * 1.25, -r * 0.15);
        targetCtx.closePath();
        targetCtx.fill();
        targetCtx.stroke();
      } else if (st.shape === 'shield') {
        targetCtx.beginPath();
        targetCtx.moveTo(-r * 0.9, -r * 0.85);
        targetCtx.lineTo(r * 0.9, -r * 0.85);
        targetCtx.lineTo(r * 0.9, r * 0.2);
        targetCtx.lineTo(0, r * 1.05);
        targetCtx.lineTo(-r * 0.9, r * 0.2);
        targetCtx.closePath();
        targetCtx.fill();
        targetCtx.stroke();
      } else if (st.shape === 'diamond') {
        targetCtx.beginPath();
        targetCtx.moveTo(0, -r * 1.15);
        targetCtx.lineTo(r * 0.95, 0);
        targetCtx.lineTo(0, r * 1.15);
        targetCtx.lineTo(-r * 0.95, 0);
        targetCtx.closePath();
        targetCtx.fill();
        targetCtx.stroke();
      } else if (st.shape === 'brute' || st.shape === 'boss_dokkaebi') {
        targetCtx.beginPath();
        for (var i = 0; i < 6; i++) {
          var a = (i * Math.PI) / 3 - Math.PI / 6;
          var px = Math.cos(a) * r * 1.05;
          var py = Math.sin(a) * r * 1.05;
          if (i === 0) targetCtx.moveTo(px, py);
          else targetCtx.lineTo(px, py);
        }
        targetCtx.closePath();
        targetCtx.fill();
        targetCtx.stroke();
        if (st.shape === 'boss_dokkaebi') {
          targetCtx.beginPath();
          targetCtx.moveTo(-r * 0.5, -r * 0.7); targetCtx.lineTo(-r * 0.9, -r * 1.35);
          targetCtx.moveTo(r * 0.5, -r * 0.7); targetCtx.lineTo(r * 0.9, -r * 1.35);
          targetCtx.stroke();
        }
      } else if (st.shape === 'horn') {
        targetCtx.beginPath();
        targetCtx.arc(0, 1, r * 0.95, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.stroke();
        targetCtx.beginPath();
        targetCtx.moveTo(-r * 0.45, -r * 0.65); targetCtx.lineTo(-r * 0.8, -r * 1.25);
        targetCtx.moveTo(r * 0.45, -r * 0.65); targetCtx.lineTo(r * 0.8, -r * 1.25);
        targetCtx.stroke();
      } else if (st.shape === 'boss_fox') {
        targetCtx.strokeStyle = 'rgba(230, 223, 209, 0.7)';
        for (var t = -3; t <= 3; t++) {
          var ta = t * 0.34 + (facingLeft ? 0 : Math.PI);
          targetCtx.beginPath();
          targetCtx.moveTo(0, 0);
          targetCtx.lineTo(Math.cos(ta) * r * 1.45, Math.sin(ta) * r * 1.45);
          targetCtx.stroke();
        }
        targetCtx.strokeStyle = st.stroke;
        targetCtx.beginPath();
        targetCtx.arc(0, 0, r, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.stroke();
      } else if (st.shape === 'boss_reaper') {
        targetCtx.beginPath();
        targetCtx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.stroke();
        targetCtx.fillStyle = '#0c0e14';
        targetCtx.fillRect(-r * 1.25, -r * 0.55, r * 2.5, 4);
        targetCtx.fillRect(-r * 0.55, -r * 1.15, r * 1.1, r * 0.6);
      } else {
        targetCtx.beginPath();
        targetCtx.arc(0, 0, r, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.stroke();
      }

      targetCtx.fillStyle = (st.shape === 'egg' || st.shape === 'boss_fox' || flash) ? '#141720' : '#f0e9db';
      targetCtx.font = 'bold ' + Math.max(10, Math.round(r * 0.95)) + 'px ' + BRUSH_FONT;
      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'middle';
      targetCtx.fillText(st.glyph, 0, 1);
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

      var spawns = getSpawns(state.grid);
      for (var si = 0; si < spawns.length; si++) {
        var sx = (spawns[si].c + 0.5) * CELL_SIZE;
        var sy = (spawns[si].r + 0.5) * CELL_SIZE;
        var spPulse = 0.78 + 0.22 * Math.sin(elapsedSec * 2.8 + si * 1.2);
        drawGlow(glowSprites.crimson, sx, sy, 42 * spPulse, 0.56);
      }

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
          var highLift = tw.high ? HIGH_LIFT_PX : 0;
          var cy = (tw.r + 0.5) * CELL_SIZE - highLift;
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
          if (tw.high && tw.kind !== 'wall') {
            drawGlow(glowSprites.warm, cx + CELL_SIZE * 0.3, (tw.r + 0.94) * CELL_SIZE - highLift - 8, 16 * breath, 0.3);
          }
        }
      }

      // 판 안 소품 불빛 (anim === 'glow', 그림이 로드된 항목만)
      var insideGlows = getDecorGroups(state.map || 'gate').glowInside;
      for (var gi = 0; gi < insideGlows.length; gi++) {
        var git = insideGlows[gi];
        if (!getImg(git.key)) continue;
        var gPulse = reducedMotion ? 0.9 : (0.82 + 0.18 * Math.sin(elapsedSec * 2.5 + gi * 1.4));
        drawGlow(glowSprites.warm, git.x, git.y - git.h * 0.6, Math.min(CELL_SIZE, Math.max(22, git.w * 0.7)) * gPulse, 0.42);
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
      ctx.save();
      for (var i = 0; i < MAX_PARTICLES; i++) {
        var p = particlePool[i];
        if (!p.active) continue;
        if (!isWorldVisible(p.x, p.y, 14)) continue;
        var alpha = 1 - p.ttl / p.maxTtl;
        ctx.fillStyle = p.color;
        if (p.kind === 'ash') {
          ctx.save();
          ctx.globalAlpha = alpha * 0.92;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot + p.ttl * 4);
          var sz = p.radius * (0.5 + alpha * 0.6);
          ctx.fillRect(-sz, -sz * 0.45, sz * 2, sz * 0.9);
          ctx.restore();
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
      }
      ctx.restore();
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
      if (renderMs > perfMaxMs) perfMaxMs = renderMs;
      perfSamples.push(renderMs);
      if (perfSamples.length > 60) perfSamples.shift();
      var sum = 0;
      var winMax = 0;
      for (var i = 0; i < perfSamples.length; i++) {
        sum += perfSamples[i];
        if (perfSamples[i] > winMax) winMax = perfSamples[i];
      }
      perfAvgMs = sum / perfSamples.length;
      window.DG_PERF = {
        lastMs: +perfLastMs.toFixed(3),
        avgMs: +perfAvgMs.toFixed(3),
        maxMs: +winMax.toFixed(3),
        peakMs: +perfMaxMs.toFixed(3),
        samples: perfSamples.length,
        particles: activeParticleCount,
        ambient: ambientActiveCount,
        dissolves: dissolveActiveCount,
        riggedNormals: riggedNormalCount
      };

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var txt = 'render: ' + perfAvgMs.toFixed(2) + 'ms (max ' + winMax.toFixed(2) + 'ms) | p:' + activeParticleCount + '+' + ambientActiveCount + ' | rig:' + riggedNormalCount;
      ctx.font = '12px Consolas, monospace';
      var tw = ctx.measureText(txt).width + 14;
      ctx.fillStyle = 'rgba(8, 10, 16, 0.82)';
      ctx.fillRect(8, height - 30, tw, 22);
      ctx.fillStyle = perfAvgMs <= 6 ? '#9be0a8' : '#f29a76';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, 15, height - 19);
      ctx.restore();
    }

    // kindType: 0 = tower, 1 = enemy, 2 = decor(over inside)
    function allocQueueEntry(kindType, footY, item, pose, idx) {
      var entry = queuePool[queueUsed];
      if (!entry) {
        entry = { kindType: 0, footY: 0, item: null, pose: null, idx: 0 };
        queuePool[queueUsed] = entry;
      }
      queueUsed++;
      entry.kindType = kindType;
      entry.footY = footY;
      entry.item = item;
      entry.pose = pose;
      entry.idx = idx || 0;
      return entry;
    }

    function render(state, overlay) {
      var perfStart = PERF_ENABLED && performance.now ? performance.now() : 0;
      riggedNormalCount = 0;
      hpBarUsed = 0;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1. 하늘 및 배경
      drawSky(state);

      if (!state || !state.grid) {
        ctx.restore();
        if (PERF_ENABLED && performance.now) drawPerfHud(performance.now() - perfStart);
        return;
      }

      var mapId = state.map || 'gate';
      var curBoardKey = getMapBoardKey(state);
      if (groundCacheDirty || curBoardKey !== groundCacheBoardKey) {
        rebuildGroundCache(state);
      }
      ensureTerrainCache(state.grid);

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

      // 3.5. 지형(물길·고지대 돌 단 — 늘 경로선·예고보다 아래)
      if (terrainCacheHasContent && terrainCache) {
        ctx.drawImage(terrainCache, -TERRAIN_CACHE_PAD, -TERRAIN_CACHE_PAD);
      }
      if (state.grid.water && state.grid.water.length > 0) {
        drawWaterRipples(state.grid.water);
      }

      // 3.7. 판 안 under 소품 & 분위기 입자 under 층(물안개·연기 — 경로선 앞)
      drawDecorUnder(mapId);
      drawAmbientUnder();

      // 4. 격자선 (탑 고른 동안·미리보기 중에만 조건부 표시)
      if (overlay && overlay.showGrid) {
        ensureGridOverlayCache(state.grid);
        if (gridOverlayCache) ctx.drawImage(gridOverlayCache, 0, 0);
      }

      // 5. 경로선 (SPEC-art3b 4절: 바닥 층에서 화살표 포함 1회만, 밑선 +1px, 최소 3 CSS px, 웨이브 중·탑 미선택 시 55% 부드러운 전환)
      if (!pathAlphaUpdatedInUpdate) {
        stepPathAlpha(lastVisualDtSec, state, !!(overlay && overlay.showGrid));
        lastVisualDtSec = 0;
      }
      pathAlphaUpdatedInUpdate = false;
      var stateGeom = getStatePathGeometry(state);
      var pathScale = Math.max(0.1, boardLayout.scale || 1);
      var basePathWidth = Math.max(3.6, 3.2 / pathScale);
      var pathArrowScale = Math.max(1.05, 0.85 / pathScale);
      basePathStyle.width = basePathWidth;
      basePathStyle.underExtra = Math.max(3.2, 3.0 / pathScale);
      basePathStyle.arrowScale = pathArrowScale;
      basePathStyle.alphaMul = pathAlphaMul;
      drawCachedPaths(stateGeom, basePathStyle);

      // 6. 장판 · 바닥 결계 진 · 바위(봉수대 이어진 담 + 바위 칸 마른 풀) · 귀문 · 성문 · 선택 탑 사거리 원
      drawHazards(state.hazards);
      drawGroundAuraEffects(state.effects);
      drawRocks(state.grid.rocks, mapId);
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

      // 7. 탑 · 지상 적 · 판 안 over 소품을 발밑 y 순서로 섞어서 그리기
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
          renderQueue.push(allocQueueEntry(0, twFootY, tw, null, 0));
        }
      }

      var overDecor = getDecorGroups(mapId).overInside;
      for (var di = 0; di < overDecor.length; di++) {
        var dit = overDecor[di];
        if (!getImg(dit.key)) continue;
        renderQueue.push(allocQueueEntry(2, dit.y, dit, null, di + 16));
      }

      var scaleNow = Math.max(0.1, boardLayout.scale || 1);

      if (Array.isArray(state.enemies)) {
        for (var ei = 0; ei < state.enemies.length; ei++) {
          var en = state.enemies[ei];
          if (en.flying) continue;
          if (!isWorldVisible(en.x, en.y, (en.radius || 12) * 3.6 + 36)) continue;

          var pose = computeEnemyPose(en, scaleNow);
          renderQueue.push(allocQueueEntry(1, pose.footY, en, pose, 0));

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
        if (entry.kindType === 0) {
          var tItem = entry.item;
          drawTowerBody(tItem.kind, tItem.c, tItem.r, tItem.angle, tItem.level, tItem.disabledMs, null, tItem.uid, !!tItem.high);
        } else if (entry.kindType === 1) {
          drawEnemy(entry.item, entry.pose);
        } else {
          drawDecorItem(entry.item, mapId, entry.idx);
        }
      }

      // 탑에 가려진 적만 몸과 같은 변형으로 얇은 달빛색 윤곽선 덧그림
      for (var oi = 0; oi < occludedList.length; oi++) {
        drawOccludedEnemyOutline(occludedList[oi].pose);
      }

      // 7.5. 쓰러짐 먹물 띠 흩어짐
      drawDissolves();

      // 8. 비행 적
      if (Array.isArray(state.enemies)) {
        for (var fi = 0; fi < state.enemies.length; fi++) {
          var fen = state.enemies[fi];
          if (!fen.flying) continue;
          if (!isWorldVisible(fen.x, fen.y, (fen.radius || 12) * 3.6 + 36)) continue;
          drawEnemy(fen, computeEnemyPose(fen, scaleNow));
        }
      }

      // 9. 불빛 (lighter 합성, 반지름 <= 1칸, 숨 쉬듯)
      drawLights(state);

      // 10. 판 위 새벽빛 색 막 (불투명도 <= 0.14; 물안개 <= 0.055와 합계 <= 0.20)
      drawBoardDawnTint(state);

      // 11. 판 바깥 테두리 장식 (가운데 투명) & 테두리 위 판 밖 소품
      drawBoardFrame();
      drawDecorOutside(mapId);

      // 11.5. 분위기 입자 over 층 (작은 점 r <= 2.5, alpha <= 0.6 — 경로선·예고·숫자 아래)
      drawAmbientOver();

      // 12. 투사체 · 수묵 이펙트 · 착지 먼지 고리 · 시너지 붓 획 · 효과 입자
      drawProjectiles(state.projectiles);
      drawEffects(state.effects);
      drawDustRingsAndSlashes();
      drawParticles();

      // 13. 금색 미리보기 새 경로 + 유령 탑 미리보기 (적 위에 또렷하게, 체력 바·예고 아래)
      if (overlay && overlay.preview) {
        var pvGeom = getPreviewPathGeometry(overlay.preview);
        if (pvGeom) {
          previewPathStyle.width = Math.max(4.0, 3.6 / pathScale);
          previewPathStyle.underExtra = Math.max(2.4, 2.2 / pathScale);
          previewPathStyle.arrowScale = pathArrowScale * 1.05;
          drawCachedPaths(pvGeom, previewPathStyle);
        }
        drawPreview(overlay.preview, state);
      }

      // 14.5. 적 체력 바 일괄 그리기 (TRIAGE-art3 #1: 모든 장식·탑·불빛·새벽 막·입자·효과 위, 보스 예고·숫자 아래)
      drawEnemyHpBars();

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
