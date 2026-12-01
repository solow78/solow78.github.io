(function () {
  'use strict';

  var WORLD_SIZE = 624;
  var CELL_SIZE = 48;
  var GRID_COLS = 13;
  var GRID_ROWS = 13;
  var MAX_PARTICLES = 160;
  var MAX_FLOATERS = 80;

  // 적 kind별 대체 도형 스타일 (에셋 누락/실패 시 한눈에 구분)
  var ENEMY_FALLBACK = {
    imp:           { glyph: '잡', fill: '#222630', stroke: '#8c929e', eye: '#f2efe9', shape: 'imp' },
    runner:        { glyph: '달', fill: '#ddd7c8', stroke: '#7b7870', eye: null,      shape: 'egg' },
    brute:         { glyph: '그', fill: '#191b22', stroke: '#6c5f58', eye: '#d66048', shape: 'brute' },
    crow:          { glyph: '까', fill: '#151820', stroke: '#555b6a', eye: '#e04838', shape: 'crow' },
    splitter:      { glyph: '두', fill: '#484d57', stroke: '#a9a295', eye: '#e2d7be', shape: 'horn' },
    armored:       { glyph: '갑', fill: '#3f4752', stroke: '#aeb7c4', eye: '#d6a44e', shape: 'shield' },
    healer:        { glyph: '무', fill: '#466166', stroke: '#9fd0d4', eye: '#b9f0ee', shape: 'diamond' },
    clone:         { glyph: '분', fill: 'rgba(230,224,212,0.55)', stroke: '#e8c4b4', eye: '#e05440', shape: 'fox' },
    boss_fox:      { glyph: '狐', fill: '#e6dfd1', stroke: '#d64733', eye: '#e04838', shape: 'boss_fox' },
    boss_reaper:   { glyph: '死', fill: '#141720', stroke: '#cfd6e2', eye: '#e8e0cf', shape: 'boss_reaper' },
    boss_plague:   { glyph: '疫', fill: '#2a382e', stroke: '#7da372', eye: '#c4e08a', shape: 'boss_plague' },
    boss_dokkaebi: { glyph: '鬼', fill: '#6b221b', stroke: '#e06244', eye: '#f2c15a', shape: 'boss_dokkaebi' }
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
    if (!window.DG || !DG.Cards || !Array.isArray(DG.Cards.TOWERS)) return null;
    for (var i = 0; i < DG.Cards.TOWERS.length; i++) {
      if (DG.Cards.TOWERS[i].id === kind) return DG.Cards.TOWERS[i];
    }
    return null;
  }

  function getTowerGlyph(kind) {
    var spec = getTowerSpec(kind);
    return spec && spec.icon ? spec.icon : '?';
  }

  function createRenderer(canvas) {
    var ctx = canvas.getContext('2d');
    var width = 1;
    var height = 1;
    var dpr = 1;

    // 보드 배치 계산 결과 (CSS px 기준)
    var playRect = { x: 0, y: 0, w: 1, h: 1 };
    var boardLayout = { offsetX: 0, offsetY: 0, scale: 1, boardPx: 1, cellPx: 1 };

    // 이미지 에셋 캐시
    var images = Object.create(null); // key -> { img, loaded, failed }
    var flashCache = Object.create(null); // key -> HTMLCanvasElement (투명 여백 보존 피격 합성본)
    var groundCache = null;
    var groundCacheDirty = true;

    // 적 이동 방향 추적 (Map<id, { x, facingLeft, gen }>)
    var enemyMotion = new Map();
    var motionGen = 0;

    // 화면 연출 상태
    var elapsedSec = 0;
    var sunriseT = 0;
    var shakeMs = 0;
    var shakeTotalMs = 140;
    var shakePower = 0;

    // 로컬 파티클(먹물 번짐, 부적 재, 불티) & 플로팅 텍스트
    var particles = [];
    var floaters = [];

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
            if (key === 'ground') groundCacheDirty = true;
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

    function getHitFlashImg(key, img) {
      var cached = flashCache[key];
      if (cached) return cached;
      var c = document.createElement('canvas');
      var w = img.naturalWidth || img.width || 128;
      var h = img.naturalHeight || img.height || 128;
      c.width = w;
      c.height = h;
      var cctx = c.getContext('2d');
      cctx.drawImage(img, 0, 0, w, h);
      cctx.globalCompositeOperation = 'source-atop';
      cctx.fillStyle = 'rgba(255, 244, 232, 0.52)';
      cctx.fillRect(0, 0, w, h);
      flashCache[key] = c;
      return c;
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

      var groundImg = getImg('ground');
      if (groundImg) {
        var pat = gctx.createPattern(groundImg, 'repeat');
        if (pat) {
          gctx.fillStyle = pat;
          gctx.fillRect(0, 0, w, h);
        } else {
          gctx.drawImage(groundImg, 0, 0, w, h);
        }
        // 바닥 텍스처 대비를 충분히 낮춰 탑·적·경로가 먼저 보이도록 어두운 반투명 막 적용
        gctx.fillStyle = 'rgba(10, 12, 18, 0.72)';
        gctx.fillRect(0, 0, w, h);
      } else {
        // 어두운 흙·돌 수묵 바닥
        var bgGrad = gctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.08, w * 0.5, h * 0.5, w * 0.72);
        bgGrad.addColorStop(0, '#1d2028');
        bgGrad.addColorStop(1, '#13161e');
        gctx.fillStyle = bgGrad;
        gctx.fillRect(0, 0, w, h);

        // 은은한 돌판 명암(결정적 해시)
        for (var r = 0; r < rows; r++) {
          for (var c = 0; c < cols; c++) {
            var hash = ((c * 73856093) ^ (r * 19349663)) & 255;
            var alpha = (hash % 17) * 0.004;
            gctx.fillStyle = (c + r) % 2 === 0
              ? 'rgba(232, 224, 207,' + (0.015 + alpha) + ')'
              : 'rgba(6, 7, 11,' + (0.08 + alpha) + ')';
            gctx.fillRect(c * cell + 1, r * cell + 1, cell - 2, cell - 2);
          }
        }
      }

      // 격자선 (은은한 먹선)
      gctx.strokeStyle = 'rgba(232, 224, 207, 0.08)';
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

    function spawnInkBurst(x, y, count, withAsh) {
      var n = count || 9;
      for (var i = 0; i < n; i++) {
        if (particles.length >= MAX_PARTICLES) particles.shift();
        var ang = Math.random() * Math.PI * 2;
        var spd = 22 + Math.random() * 68;
        var isAsh = withAsh && i % 3 === 0;
        particles.push({
          x: x + (Math.random() - 0.5) * 8,
          y: y + (Math.random() - 0.5) * 8,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - (isAsh ? 14 : 0),
          radius: isAsh ? (1.5 + Math.random() * 2) : (3 + Math.random() * 5),
          ttl: 0,
          maxTtl: isAsh ? (0.45 + Math.random() * 0.35) : (0.32 + Math.random() * 0.25),
          color: isAsh ? '#c63b2b' : '#090b10',
          ash: isAsh
        });
      }
    }

    function addFloater(x, y, text, color, size, vy) {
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

    function pushEvents(events) {
      if (!Array.isArray(events)) return;
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        if (!ev) continue;
        if (ev.type === 'hit') {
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
          spawnInkBurst(ev.x, ev.y, 10, true);
          if (ev.gold > 0) {
            addFloater(ev.x, ev.y - 12, '+' + ev.gold + '냥', '#d9b057', 12, -32);
          }
        } else if (ev.type === 'bossDown') {
          spawnInkBurst(ev.x, ev.y, 26, true);
          addShake(6, 150);
        } else if (ev.type === 'synergy') {
          var label = SYNERGY_LABEL[ev.id] || ev.id;
          addFloater(ev.x, ev.y - 18, label, '#f4c76b', 18, -36);
          spawnInkBurst(ev.x, ev.y, 12, true);
          addShake(5, 140);
        } else if (ev.type === 'leak') {
          addShake(4.5, 130);
        } else if (ev.type === 'place') {
          spawnInkBurst((ev.c + 0.5) * CELL_SIZE, (ev.r + 0.5) * CELL_SIZE, 6, false);
        } else if (ev.type === 'towerDestroyed') {
          addShake(5.5, 145);
        }
      }
    }

    function resetEffects() {
      particles.length = 0;
      floaters.length = 0;
      enemyMotion.clear();
      motionGen = 0;
      sunriseT = 0;
      shakeMs = 0;
    }

    function updateVisuals(dtSec, state) {
      elapsedSec += dtSec;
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

      // 파티클
      for (var i = particles.length - 1; i >= 0; i--) {
        var p = particles[i];
        p.ttl += dtSec;
        if (p.ttl >= p.maxTtl) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        p.vx *= 0.92;
        p.vy *= 0.92;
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

      // 적 이동 방향 캐시 갱신 (할당 없는 Map + 세대 정리)
      if (state && Array.isArray(state.enemies)) {
        motionGen++;
        for (var k = 0; k < state.enemies.length; k++) {
          var en = state.enemies[k];
          var prev = enemyMotion.get(en.id);
          if (!prev) {
            enemyMotion.set(en.id, { x: en.x, facingLeft: false, gen: motionGen });
          } else {
            var dx = en.x - prev.x;
            if (dx < -0.15) prev.facingLeft = true;
            else if (dx > 0.15) prev.facingLeft = false;
            prev.x = en.x;
            prev.gen = motionGen;
          }
        }
        if (enemyMotion.size > state.enemies.length) {
          enemyMotion.forEach(function (val, key) {
            if (val.gen !== motionGen) enemyMotion.delete(key);
          });
        }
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

      // 승리 시 해 뜨는 연출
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

      // 타이틀 / 결과 배경 수묵 산등성이
      if (!state || state.phase === 'won' || state.phase === 'lost') {
        drawInkMountains(sunriseT);
      }

      // 은은한 밤 부유 불티/안개 점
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
      // 먼 산
      ctx.beginPath();
      ctx.moveTo(0, height);
      ctx.lineTo(0, baseY - 30);
      ctx.quadraticCurveTo(width * 0.22, baseY - 120, width * 0.45, baseY - 40);
      ctx.quadraticCurveTo(width * 0.72, baseY - 150, width, baseY - 55);
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = bright > 0.2 ? 'rgba(28, 24, 30, 0.55)' : 'rgba(10, 12, 18, 0.65)';
      ctx.fill();

      // 가까운 산과 성곽 실루엣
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

      // 어두운 바탕선을 먼저 깔아 바닥 위 경로 가독성 확보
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

      // 진행 방향으로 흐르는 화살촉
      if (style.arrows) {
        var stepSeg = style.arrowSpacing || 1.6;
        var flowSpeed = style.arrowSpeed || 0.9;
        var totalSegs = path.length - 1;
        var offset = (elapsedSec * flowSpeed) % stepSeg;
        var aScale = style.arrowScale || 1;

        ctx.fillStyle = style.arrowColor || style.stroke;
        ctx.strokeStyle = style.underStroke || 'rgba(8, 10, 15, 0.65)';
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

    function drawHazards(hazards) {
      if (!Array.isArray(hazards)) return;
      for (var i = 0; i < hazards.length; i++) {
        var h = hazards[i];
        var cx = (h.c + 0.5) * CELL_SIZE;
        var cy = (h.r + 0.5) * CELL_SIZE;
        var fade = clamp((h.ttlMs || 1000) / 1000, 0.2, 1);
        ctx.save();
        ctx.globalAlpha = 0.78 * fade;
        ctx.fillStyle = '#090a0d';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 2, CELL_SIZE * 0.44, CELL_SIZE * 0.34, 0.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(130, 102, 74, 0.45)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // 기름 표면 광택
        ctx.fillStyle = 'rgba(92, 114, 134, 0.25)';
        ctx.beginPath();
        ctx.ellipse(cx - 5, cy - 2, CELL_SIZE * 0.16, CELL_SIZE * 0.08, -0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    function drawRocks(rocks) {
      if (!Array.isArray(rocks)) return;
      var rockImg = getImg('rock');
      for (var i = 0; i < rocks.length; i++) {
        var rk = rocks[i];
        var cx = (rk.c + 0.5) * CELL_SIZE;
        var cy = (rk.r + 0.5) * CELL_SIZE;
        if (rockImg) {
          var sz = CELL_SIZE * 0.94;
          ctx.drawImage(rockImg, cx - sz * 0.5, cy - sz * 0.5, sz, sz);
        } else {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.fillStyle = '#2b2f38';
          ctx.strokeStyle = '#5a5e69';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(-17, 12);
          ctx.lineTo(-19, -2);
          ctx.lineTo(-8, -16);
          ctx.lineTo(10, -14);
          ctx.lineTo(19, 0);
          ctx.lineTo(14, 14);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.strokeStyle = 'rgba(232, 224, 207, 0.14)';
          ctx.beginPath();
          ctx.moveTo(-10, -10);
          ctx.lineTo(2, -4);
          ctx.lineTo(11, -9);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    function drawSpawnAndGate(grid) {
      // 귀문 (spawn)
      var sx = (grid.spawn.c + 0.5) * CELL_SIZE;
      var sy = (grid.spawn.r + 0.5) * CELL_SIZE;
      var spawnImg = getImg('spawn');

      ctx.save();
      ctx.translate(sx, sy);
      // 회전하는 검붉은 소용돌이 기운
      var sg = ctx.createRadialGradient(0, 0, 2, 0, 0, CELL_SIZE * 0.65);
      sg.addColorStop(0, 'rgba(198, 59, 43, 0.55)');
      sg.addColorStop(0.55, 'rgba(70, 16, 18, 0.35)');
      sg.addColorStop(1, 'rgba(12, 14, 20, 0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, CELL_SIZE * 0.65, 0, Math.PI * 2);
      ctx.fill();

      if (spawnImg) {
        var ssz = CELL_SIZE * 1.05;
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
        ctx.font = 'bold 12px serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('鬼', 0, 1);
      }
      ctx.restore();

      // 성문 (goal)
      var gx = (grid.goal.c + 0.5) * CELL_SIZE;
      var gy = (grid.goal.r + 0.5) * CELL_SIZE;
      var gateImg = getImg('gate');

      ctx.save();
      ctx.translate(gx, gy);
      var gg = ctx.createRadialGradient(0, 0, 4, 0, 0, CELL_SIZE * 0.65);
      gg.addColorStop(0, 'rgba(214, 158, 72, 0.38)');
      gg.addColorStop(1, 'rgba(214, 158, 72, 0)');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(0, 0, CELL_SIZE * 0.65, 0, Math.PI * 2);
      ctx.fill();

      if (gateImg) {
        var gsz = CELL_SIZE * 1.08;
        ctx.drawImage(gateImg, -gsz * 0.5, -gsz * 0.5, gsz, gsz);
      } else {
        // 기와지붕 + 붉은 성문
        ctx.fillStyle = '#4e1f1b';
        ctx.strokeStyle = '#c9a14a';
        ctx.lineWidth = 1.6;
        ctx.fillRect(-15, -6, 30, 22);
        ctx.strokeRect(-15, -6, 30, 22);

        // 지붕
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
        ctx.font = 'bold 13px serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('門', 0, 6);
      }
      ctx.restore();
    }

    function drawTowerBody(kind, cx, cy, angle, level, disabledMs, alpha) {
      ctx.save();
      ctx.translate(cx, cy);
      if (alpha != null) ctx.globalAlpha = alpha;

      var isDisabled = disabledMs > 0;
      if (isDisabled) {
        ctx.filter = 'grayscale(100%) brightness(0.65)';
      }

      var img = getImg('tower.' + kind);
      if (img) {
        var sz = CELL_SIZE * 0.95;
        ctx.drawImage(img, -sz * 0.5, -sz * 0.5, sz, sz);
      } else {
        // 에셋 없을 때 종류별 수묵 도형 + DG.Cards.TOWERS의 icon 한 글자
        var glyph = getTowerGlyph(kind);
        var baseFill = '#222733';
        var accent = '#c9a14a';
        if (kind === 'wall') { baseFill = '#353942'; accent = '#8b909c'; }
        else if (kind === 'archer') { baseFill = '#332920'; accent = '#d8b46a'; }
        else if (kind === 'cannon') { baseFill = '#252124'; accent = '#d85038'; }
        else if (kind === 'talisman') { baseFill = '#222b36'; accent = '#58a8c9'; }
        else if (kind === 'oil') { baseFill = '#1b191d'; accent = '#b07b42'; }
        else if (kind === 'bell') { baseFill = '#2c251d'; accent = '#cfa652'; }
        else if (kind === 'well') { baseFill = '#1d2d34'; accent = '#6cc6d9'; }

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

        // 조준 방향 표시 (archer / cannon)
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

        // 부적 띠 (talisman)
        if (kind === 'talisman') {
          ctx.fillStyle = '#c63b2b';
          ctx.fillRect(10, -13, 5, 16);
        }

        ctx.fillStyle = '#ece4d4';
        ctx.font = 'bold 16px "Batang", "Malgun Gothic", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(glyph, 0, 1);
      }

      ctx.filter = 'none';

      // 레벨 표시 (2레벨 이상 또는 1~3 점)
      if (level && level > 0 && kind !== 'wall') {
        var dotY = 16;
        var spacing = 7;
        var startX = -((level - 1) * spacing) * 0.5;
        for (var lv = 0; lv < level; lv++) {
          ctx.fillStyle = level === 3 ? '#e05440' : '#d6b05c';
          ctx.beginPath();
          ctx.arc(startX + lv * spacing, dotY, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 멈춤(저주) 봉인 표시
      if (isDisabled) {
        ctx.strokeStyle = 'rgba(180, 188, 200, 0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-14, -14);
        ctx.lineTo(14, 14);
        ctx.moveTo(14, -14);
        ctx.lineTo(-14, 14);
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

          // 아래에서 위로 차오르는 붉은 경고 채움
          ctx.fillStyle = 'rgba(216, 48, 34, 0.28)';
          ctx.fillRect(x + 2, y + 2 + (CELL_SIZE - 4) * (1 - ratio), CELL_SIZE - 4, (CELL_SIZE - 4) * ratio);

          // 굵어지는 붉은 테두리
          ctx.strokeStyle = 'rgba(240, 74, 54,' + (0.55 + ratio * 0.45) + ')';
          ctx.lineWidth = 2 + ratio * 2;
          ctx.strokeRect(x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4);
        } else {
          // 'circle'
          var r = tg.radius || CELL_SIZE * 0.65;
          ctx.beginPath();
          ctx.arc(tg.x, tg.y, r, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(198, 42, 32, 0.16)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(232, 72, 54, 0.85)';
          ctx.lineWidth = 2;
          ctx.stroke();

          // ttlMs/totalMs에 맞춰 차오르는 내부 원
          ctx.beginPath();
          ctx.arc(tg.x, tg.y, Math.max(2, r * ratio), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(224, 58, 42,' + (0.24 + ratio * 0.34) + ')';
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

      // 사거리 원
      if (preview.range > 0) {
        drawRangeCircle(cx, cy, preview.range, !ok);
      }

      // 칸 하이라이트
      ctx.save();
      ctx.fillStyle = ok ? 'rgba(232, 224, 207, 0.12)' : 'rgba(198, 59, 43, 0.24)';
      ctx.strokeStyle = ok ? 'rgba(232, 224, 207, 0.7)' : '#e04838';
      ctx.lineWidth = 2;
      ctx.fillRect(c * CELL_SIZE + 1, r * CELL_SIZE + 1, CELL_SIZE - 2, CELL_SIZE - 2);
      ctx.strokeRect(c * CELL_SIZE + 1, r * CELL_SIZE + 1, CELL_SIZE - 2, CELL_SIZE - 2);
      ctx.restore();

      if (ok) {
        drawTowerBody(preview.towerId, cx, cy, 0, 1, 0, 0.62);

        // 경로 변화 (+N칸) 뱃지
        if (Array.isArray(preview.path) && Array.isArray(state.path)) {
          var diff = preview.path.length - state.path.length;
          var badge = diff > 0 ? ('+' + diff + '칸') : (diff < 0 ? (diff + '칸') : '+0칸');
          drawCellTag(cx, cy - CELL_SIZE * 0.62, badge, diff > 0 ? '#e0b85c' : '#cfc7b6', '#10131c');
        }
      } else {
        // 빨간 X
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
        drawCellTag(cx, cy - CELL_SIZE * 0.62, reasonMsg, '#ffd9d2', '#5c1712');
      }
    }

    function drawCellTag(x, y, text, fg, bg) {
      ctx.save();
      ctx.font = 'bold 12px "Malgun Gothic", sans-serif';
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

    function drawEnemy(en) {
      var motion = enemyMotion.get(en.id);
      var facingLeft = motion ? motion.facingLeft : false;
      var rad = en.radius || 12;
      // 작은 화면(375x812, 667x375 등)에서도 적이 화면상 지름 최소 14px 이상으로 보이도록 하한 보장
      var scale = Math.max(0.1, boardLayout.scale || 1);
      var drawRad = Math.max(rad, 7 / scale);
      var drawY = en.flying ? (en.y - 10 + Math.sin(elapsedSec * 7 + en.id) * 2) : en.y;

      // 그림자 (비행 적은 아래에 분리, 지상 적은 발밑 접지 그림자)
      if (en.flying) {
        ctx.save();
        ctx.fillStyle = 'rgba(6, 7, 11, 0.55)';
        ctx.beginPath();
        ctx.ellipse(en.x, en.y + 8, drawRad * 0.9, drawRad * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.save();
        ctx.fillStyle = 'rgba(4, 5, 8, 0.46)';
        ctx.beginPath();
        ctx.ellipse(en.x, drawY + drawRad * 0.72, drawRad * 0.82, drawRad * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 엘리트·보스 오라
      if (en.isBoss || en.elite) {
        ctx.save();
        var pulse = 1 + Math.sin(elapsedSec * (en.isBoss ? 5 : 3.5)) * 0.08;
        ctx.strokeStyle = en.isBoss ? 'rgba(224, 68, 48, 0.85)' : 'rgba(216, 174, 82, 0.8)';
        ctx.lineWidth = en.isBoss ? 2.8 : 2;
        ctx.beginPath();
        ctx.arc(en.x, drawY, drawRad * 1.28 * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 상태: 감속(푸른 띠) - 본체 아래
      if (en.slowMs > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(84, 178, 224, 0.85)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(en.x, drawY + drawRad * 0.55, drawRad * 1.15, drawRad * 0.48, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 본체 (에셋 우선, 없으면 kind별 도형 + 한 글자)
      var assetKey = en.isBoss ? ('boss.' + en.kind) : ('enemy.' + en.kind);
      var img = getImg(assetKey);
      if (!img) {
        assetKey = 'enemy.' + en.kind;
        img = getImg(assetKey);
      }

      ctx.save();
      ctx.translate(en.x, drawY);
      if (img) {
        if (facingLeft) ctx.scale(-1, 1);
        var w = drawRad * 2.4;
        var drawSource = en.hitFlashMs > 0 ? getHitFlashImg(assetKey, img) : img;
        ctx.drawImage(drawSource, -w * 0.5, -w * 0.5, w, w);
      } else {
        var st = ENEMY_FALLBACK[en.kind] || ENEMY_FALLBACK.imp;
        drawFallbackEnemyShape(st, drawRad, en.hitFlashMs > 0, facingLeft);
      }
      ctx.restore();

      // 상태 5종 오버레이
      if (en.oiledMs > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(10, 11, 15, 0.88)';
        ctx.strokeStyle = 'rgba(130, 112, 86, 0.65)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(en.x - drawRad * 0.45, drawY + drawRad * 0.35, 3.6, 0, Math.PI * 2);
        ctx.arc(en.x + drawRad * 0.38, drawY + drawRad * 0.25, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      if (en.wetMs > 0) {
        ctx.save();
        ctx.fillStyle = '#70d2f0';
        for (var wi = 0; wi < 2; wi++) {
          var wx = en.x + (wi === 0 ? -drawRad * 0.55 : drawRad * 0.55);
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
        ctx.moveTo(en.x - 5, drawY - drawRad * 0.3);
        ctx.quadraticCurveTo(en.x + flicker, drawY - drawRad * 1.45, en.x + 5, drawY - drawRad * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(248, 198, 92, 0.9)';
        ctx.beginPath();
        ctx.moveTo(en.x - 2.5, drawY - drawRad * 0.3);
        ctx.quadraticCurveTo(en.x - flicker * 0.5, drawY - drawRad * 1.05, en.x + 2.5, drawY - drawRad * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (en.stunMs > 0) {
        ctx.save();
        ctx.fillStyle = '#f2cc68';
        for (var si = 0; si < 3; si++) {
          var sa = elapsedSec * 6 + (si * Math.PI * 2) / 3;
          var sx = en.x + Math.cos(sa) * (drawRad * 0.72);
          var sy = drawY - drawRad - 4 + Math.sin(sa) * 3;
          ctx.beginPath();
          ctx.arc(sx, sy, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 체력 바 (피해를 입었거나 엘리트/보스일 때)
      if (en.hp < en.maxHp || en.elite || en.isBoss) {
        var bw = Math.max(22, drawRad * 2.1);
        var bh = en.isBoss ? 5 : 3.5;
        var bx = en.x - bw * 0.5;
        var by = drawY - drawRad - (en.stunMs > 0 ? 12 : 8);
        var hpRatio = clamp(en.hp / (en.maxHp || 1), 0, 1);

        ctx.fillStyle = 'rgba(9, 10, 14, 0.85)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = en.isBoss ? '#e04534' : (en.elite ? '#d9a443' : '#c63b2b');
        ctx.fillRect(bx, by, bw * hpRatio, bh);
      }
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
        // 아홉 꼬리 느낌 방사선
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
        // 갓 실루엣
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

      // 한 글자 식별자
      ctx.fillStyle = (st.shape === 'egg' || st.shape === 'boss_fox' || flash) ? '#141720' : '#f0e9db';
      ctx.font = 'bold ' + Math.max(10, Math.round(r * 0.95)) + 'px "Batang", "Malgun Gothic", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.glyph, 0, 1);
    }

    function drawProjectiles(projectiles) {
      if (!Array.isArray(projectiles)) return;
      for (var i = 0; i < projectiles.length; i++) {
        var pr = projectiles[i];
        var ang = Math.atan2(pr.vy || 0, pr.vx || 1);
        ctx.save();
        ctx.translate(pr.x, pr.y);
        ctx.rotate(ang);
        if (pr.tower === 'archer') {
          ctx.strokeStyle = '#efe7d6';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(-7, 0);
          ctx.lineTo(7, 0);
          ctx.stroke();
          ctx.fillStyle = '#c63b2b';
          ctx.fillRect(-8, -2, 3, 4);
        } else if (pr.tower === 'cannon') {
          ctx.fillStyle = '#181a20';
          ctx.strokeStyle = '#e0543c';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, pr.radius || 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (pr.tower === 'oil') {
          ctx.fillStyle = '#121318';
          ctx.strokeStyle = '#b07b42';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(0, 0, pr.radius || 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (pr.tower === 'well') {
          ctx.fillStyle = '#74d2e8';
          ctx.beginPath();
          ctx.ellipse(0, 0, 6, 3.5, 0, 0, Math.PI * 2);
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

    function drawEffects(effects) {
      if (!Array.isArray(effects)) return;
      for (var i = 0; i < effects.length; i++) {
        var ef = effects[i];
        var total = ef.totalMs > 0 ? ef.totalMs : 300;
        var life = clamp((ef.ttlMs || 0) / total, 0, 1);
        var prog = 1 - life;

        ctx.save();
        if (ef.type === 'arrow') {
          ctx.strokeStyle = 'rgba(238, 229, 212,' + (life * 0.85) + ')';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(ef.x, ef.y);
          ctx.lineTo(ef.x2, ef.y2);
          ctx.stroke();
        } else if (ef.type === 'blast') {
          var br = (ef.radius || 36) * (0.35 + prog * 0.7);
          ctx.fillStyle = 'rgba(216, 76, 42,' + (life * 0.32) + ')';
          ctx.strokeStyle = 'rgba(242, 138, 72,' + (life * 0.85) + ')';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, br, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (ef.type === 'aura') {
          ctx.strokeStyle = 'rgba(104, 184, 218,' + (life * 0.55) + ')';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, (ef.radius || 64) * (0.65 + prog * 0.35), 0, Math.PI * 2);
          ctx.stroke();
        } else if (ef.type === 'ring') {
          ctx.strokeStyle = 'rgba(216, 174, 82,' + (life * 0.85) + ')';
          ctx.lineWidth = 3 * life + 1;
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, (ef.radius || 72) * (0.25 + prog * 0.8), 0, Math.PI * 2);
          ctx.stroke();
        } else if (ef.type === 'splash') {
          var isOil = ef.tower === 'oil';
          ctx.fillStyle = isOil
            ? 'rgba(15, 16, 22,' + (life * 0.55) + ')'
            : 'rgba(104, 206, 232,' + (life * 0.38) + ')';
          ctx.strokeStyle = isOil
            ? 'rgba(158, 118, 74,' + (life * 0.7) + ')'
            : 'rgba(164, 230, 246,' + (life * 0.8) + ')';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, (ef.radius || 32) * (0.4 + prog * 0.65), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (ef.type === 'heal') {
          ctx.strokeStyle = 'rgba(132, 214, 178,' + (life * 0.75) + ')';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, (ef.radius || 40) * (0.3 + prog * 0.7), 0, Math.PI * 2);
          ctx.stroke();
        } else if (ef.type === 'burn') {
          ctx.fillStyle = 'rgba(224, 84, 42,' + (life * 0.6) + ')';
          ctx.beginPath();
          ctx.arc(ef.x, ef.y - prog * 10, (ef.radius || 10) * life, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    function drawParticlesAndFloaters() {
      // 먹물 번짐 & 부적 재
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        var alpha = 1 - p.ttl / p.maxTtl;
        ctx.save();
        ctx.globalAlpha = alpha * (p.ash ? 0.9 : 0.75);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * (p.ash ? alpha : (0.6 + (1 - alpha) * 0.7)), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 데미지·냥·시너지 숫자
      for (var j = 0; j < floaters.length; j++) {
        var f = floaters[j];
        var fa = 1 - f.ttl / f.maxTtl;
        ctx.save();
        ctx.globalAlpha = clamp(fa * 1.35, 0, 1);
        ctx.font = 'bold ' + f.size + 'px "Batang", "Malgun Gothic", serif';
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

    function render(state, overlay) {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1. 하늘 및 배경
      drawSky(state);

      if (!state || !state.grid) {
        ctx.restore();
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

      // 판 외곽 먹선 액자
      ctx.fillStyle = 'rgba(8, 10, 14, 0.82)';
      ctx.fillRect(-6, -6, WORLD_SIZE + 12, WORLD_SIZE + 12);
      ctx.strokeStyle = 'rgba(232, 224, 207, 0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(-4, -4, WORLD_SIZE + 8, WORLD_SIZE + 8);

      // 바닥 캐시
      if (groundCache) {
        ctx.drawImage(groundCache, 0, 0);
      }

      // 기름 장판
      drawHazards(state.hazards);

      // 현재 최단 경로 (화면상 3px 이상, 밝은 한지색 + 흐르는 방향 화살)
      var pathScale = Math.max(0.1, boardLayout.scale || 1);
      var basePathWidth = Math.max(3.6, 3.2 / pathScale);
      var pathArrowScale = Math.max(1.05, 0.85 / pathScale);
      drawPath(state.path, {
        underStroke: 'rgba(8, 10, 15, 0.62)',
        underExtra: Math.max(2.2, 2.0 / pathScale),
        stroke: 'rgba(244, 238, 224, 0.84)',
        arrowColor: 'rgba(252, 247, 236, 0.96)',
        width: basePathWidth,
        dash: [10, 8],
        speed: 26,
        arrows: true,
        arrowSpacing: 1.75,
        arrowSpeed: 0.95,
        arrowScale: pathArrowScale
      });

      // 짓기 미리보기 새 경로 (금색으로 구분)
      if (overlay && overlay.preview && Array.isArray(overlay.preview.path)) {
        drawPath(overlay.preview.path, {
          underStroke: 'rgba(18, 13, 6, 0.65)',
          underExtra: Math.max(2.4, 2.2 / pathScale),
          stroke: 'rgba(232, 186, 86, 0.92)',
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

      // 바위 / 귀문 / 성문
      drawRocks(state.grid.rocks);
      drawSpawnAndGate(state.grid);

      // 선택된 탑의 사거리 원 + 선택 테두리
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

      // 탑
      if (Array.isArray(state.towers)) {
        for (var ti = 0; ti < state.towers.length; ti++) {
          var tw = state.towers[ti];
          drawTowerBody(
            tw.kind,
            (tw.c + 0.5) * CELL_SIZE,
            (tw.r + 0.5) * CELL_SIZE,
            tw.angle,
            tw.level,
            tw.disabledMs,
            1
          );
        }
      }

      // 보스 예고 (telegraphs)
      drawTelegraphs(state.telegraphs, state.towers);

      // 짓기 미리보기 유령 탑 / 막힘 표시
      if (overlay && overlay.preview) {
        drawPreview(overlay.preview, state);
      }

      // 적 (지상 먼저, 비행 나중)
      if (Array.isArray(state.enemies)) {
        for (var ei = 0; ei < state.enemies.length; ei++) {
          if (!state.enemies[ei].flying) drawEnemy(state.enemies[ei]);
        }
        for (var fi = 0; fi < state.enemies.length; fi++) {
          if (state.enemies[fi].flying) drawEnemy(state.enemies[fi]);
        }
      }

      // 투사체 / 코어 이펙트 / 로컬 파티클·숫자
      drawProjectiles(state.projectiles);
      drawEffects(state.effects);
      drawParticlesAndFloaters();

      ctx.restore();
      ctx.restore();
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
