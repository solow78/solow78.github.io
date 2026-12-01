(function (global) {
  'use strict';

  var DF = (global.DF = global.DF || {});
  var WORLD_SHORT_SIDE = 720;
  var OUTLINE = '#3b2618';
  var MAX_SPROUTS = 80;
  var MAX_PARTICLES = 180;
  var MAX_DAMAGE_NUMBERS = 60;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function hash2D(ix, iy) {
    var n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    var rad = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function createRenderer(canvas) {
    var ctx = canvas.getContext('2d', { alpha: false });
    var viewW = 1280;
    var viewH = 720;
    var dpr = 1;
    var zoom = 1;
    var animTime = 0;

    // 에셋 이미지 저장소
    var images = Object.create(null);
    var grassPattern = null;

    // 이동 방향 추적용 (id -> { x, facingLeft, lastSeen })
    var facingTracker = Object.create(null);
    var playerFacingLeft = false;
    var frameCounter = 0;

    // 일시적 화면 이펙트 (정화 새싹, 데미지 숫자, 부활 파동)
    var sprouts = [];
    var particles = [];
    var damageNumbers = [];
    var pulseRings = [];

    // 타이틀 배경 반딧불
    var titleFireflies = [];
    for (var fi = 0; fi < 28; fi++) {
      titleFireflies.push({
        x: Math.random(),
        y: Math.random(),
        r: 2 + Math.random() * 2.5,
        phase: Math.random() * Math.PI * 2,
        speed: 0.4 + Math.random() * 0.7
      });
    }

    function preloadAssets() {
      var assets = global.DF_ASSETS;
      if (!assets || !assets.images || typeof assets.images !== 'object') {
        return;
      }
      var keys = Object.keys(assets.images);
      for (var i = 0; i < keys.length; i++) {
        (function (key, src) {
          if (typeof src !== 'string' || !src.trim()) return;
          var entry = { img: new Image(), ready: false, failed: false };
          images[key] = entry;
          entry.img.onload = function () {
            entry.ready = entry.img.naturalWidth > 0 && entry.img.naturalHeight > 0;
            if (key === 'grass' && entry.ready) {
              try {
                grassPattern = ctx.createPattern(entry.img, 'repeat');
              } catch (e) {
                grassPattern = null;
              }
            }
          };
          entry.img.onerror = function () {
            entry.failed = true;
            entry.ready = false;
          };
          entry.img.src = src;
        })(keys[i], assets.images[keys[i]]);
      }
    }

    preloadAssets();

    function getImage(key) {
      var entry = images[key];
      if (entry && entry.ready && !entry.failed) {
        return entry.img;
      }
      return null;
    }

    function resize() {
      viewW = Math.max(1, global.innerWidth || canvas.clientWidth || 1280);
      viewH = Math.max(1, global.innerHeight || canvas.clientHeight || 720);
      dpr = Math.min(global.devicePixelRatio || 1, 2);
      canvas.width = Math.round(viewW * dpr);
      canvas.height = Math.round(viewH * dpr);
      canvas.style.width = viewW + 'px';
      canvas.style.height = viewH + 'px';
      zoom = Math.min(viewW, viewH) / WORLD_SHORT_SIDE;
    }

    resize();

    function resetEffects() {
      sprouts.length = 0;
      particles.length = 0;
      damageNumbers.length = 0;
      pulseRings.length = 0;
      facingTracker = Object.create(null);
      playerFacingLeft = false;
    }

    function computeViewBounds(state) {
      var world = (state && state.world) || { width: 3000, height: 2000 };
      var player = (state && state.player) || { x: world.width / 2, y: world.height / 2 };
      var halfWorldW = (viewW / zoom) / 2;
      var halfWorldH = (viewH / zoom) / 2;
      var margin = 72;

      var camX = player.x;
      var camY = player.y;
      if (world.width + margin * 2 <= halfWorldW * 2) {
        camX = world.width / 2;
      } else {
        camX = clamp(camX, halfWorldW - margin, world.width - halfWorldW + margin);
      }
      if (world.height + margin * 2 <= halfWorldH * 2) {
        camY = world.height / 2;
      } else {
        camY = clamp(camY, halfWorldH - margin, world.height - halfWorldH + margin);
      }

      return {
        world: world,
        player: player,
        camX: camX,
        camY: camY,
        visLeft: camX - halfWorldW,
        visRight: camX + halfWorldW,
        visTop: camY - halfWorldH,
        visBottom: camY + halfWorldH
      };
    }

    function isInsideBounds(bounds, x, y, pad) {
      if (!bounds) return true;
      return (
        x >= bounds.visLeft - pad &&
        x <= bounds.visRight + pad &&
        y >= bounds.visTop - pad &&
        y <= bounds.visBottom + pad
      );
    }

    // ==================== 이벤트 → 화면 이펙트 ====================
    function spawnPurify(x, y, isBoss, bounds) {
      if (!isBoss && !isInsideBounds(bounds, x, y, 48)) {
        return;
      }
      if (sprouts.length < MAX_SPROUTS) {
        sprouts.push({
          x: x,
          y: y,
          age: 0,
          life: isBoss ? 1100 : 680,
          scale: isBoss ? 1.85 : 1.0
        });
      }

      var count = isBoss ? 18 : 6;
      var available = MAX_PARTICLES - particles.length;
      if (available <= 0) return;
      var toSpawn = count < available ? count : available;
      for (var i = 0; i < toSpawn; i++) {
        var ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        var spd = (isBoss ? 90 : 45) + Math.random() * (isBoss ? 110 : 55);
        particles.push({
          x: x,
          y: y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 20,
          age: 0,
          life: (isBoss ? 750 : 480) + Math.random() * 180,
          size: (isBoss ? 5 : 3.2) + Math.random() * 2.5,
          color: i % 2 === 0 ? '#a8f582' : '#ffe875'
        });
      }
    }

    function spawnDamageNumber(x, y, damage, bounds) {
      if (damageNumbers.length >= MAX_DAMAGE_NUMBERS) {
        return;
      }
      if (!isInsideBounds(bounds, x, y, 48)) {
        return;
      }
      var val = Math.max(1, Math.round(damage || 0));
      damageNumbers.push({
        x: x + (Math.random() - 0.5) * 16,
        y: y - 10,
        text: String(val),
        age: 0,
        life: 520,
        big: val >= 40
      });
    }

    function handleEvents(events, state) {
      if (!Array.isArray(events) || events.length === 0) return;
      var bounds = state ? computeViewBounds(state) : null;
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        if (!ev || !ev.type) continue;
        if (ev.type === 'hit') {
          spawnDamageNumber(ev.x, ev.y, ev.damage, bounds);
        } else if (ev.type === 'kill') {
          spawnPurify(ev.x, ev.y, false, bounds);
        } else if (ev.type === 'bossDown') {
          spawnPurify(ev.x, ev.y, true, bounds);
        } else if (ev.type === 'revive' && state && state.player) {
          pulseRings.push({
            x: state.player.x,
            y: state.player.y,
            maxRadius: 250,
            age: 0,
            life: 620,
            color: '#ffe570'
          });
        } else if (ev.type === 'evolve' && state && state.player) {
          pulseRings.push({
            x: state.player.x,
            y: state.player.y,
            maxRadius: 180,
            age: 0,
            life: 560,
            color: '#fff29c'
          });
        }
      }
    }

    function updateLocalEffects(dtMs) {
      var dtSec = dtMs / 1000;
      for (var i = sprouts.length - 1; i >= 0; i--) {
        sprouts[i].age += dtMs;
        if (sprouts[i].age >= sprouts[i].life) {
          sprouts.splice(i, 1);
        }
      }
      for (var p = particles.length - 1; p >= 0; p--) {
        var pt = particles[p];
        pt.age += dtMs;
        if (pt.age >= pt.life) {
          particles.splice(p, 1);
        } else {
          pt.x += pt.vx * dtSec;
          pt.y += pt.vy * dtSec;
          pt.vx *= 0.94;
          pt.vy *= 0.94;
        }
      }
      for (var d = damageNumbers.length - 1; d >= 0; d--) {
        var dn = damageNumbers[d];
        dn.age += dtMs;
        if (dn.age >= dn.life) {
          damageNumbers.splice(d, 1);
        } else {
          dn.y -= 36 * dtSec;
        }
      }
      for (var r = pulseRings.length - 1; r >= 0; r--) {
        pulseRings[r].age += dtMs;
        if (pulseRings[r].age >= pulseRings[r].life) {
          pulseRings.splice(r, 1);
        }
      }
    }

    // ==================== 밤 → 새벽 색 보간 ====================
    function getNightOverlay(minutes) {
      var m = clamp(minutes || 0, 0, 600);
      // [분, R, G, B, A]
      var stops = [
        [0, 14, 24, 62, 0.36],     // 20:00 초저녁 밤숲
        [180, 10, 18, 52, 0.44],   // 23:00 깊은 밤
        [360, 12, 20, 56, 0.42],   // 02:00 한밤중
        [460, 44, 38, 86, 0.30],   // 03:40 새벽녘
        [530, 148, 86, 118, 0.18], // 04:50 여명
        [575, 255, 178, 115, 0.14],// 05:35 아침놀
        [600, 255, 236, 170, 0.08] // 06:00 해 뜸
      ];
      for (var i = 0; i < stops.length - 1; i++) {
        var a = stops[i];
        var b = stops[i + 1];
        if (m >= a[0] && m <= b[0]) {
          var t = (m - a[0]) / (b[0] - a[0]);
          return {
            r: Math.round(lerp(a[1], b[1], t)),
            g: Math.round(lerp(a[2], b[2], t)),
            b: Math.round(lerp(a[3], b[3], t)),
            a: lerp(a[4], b[4], t)
          };
        }
      }
      return { r: 255, g: 236, b: 170, a: 0.08 };
    }

    // ==================== 바닥 & 덤불 울타리 ====================
    function drawGround(world, left, right, top, bottom) {
      // 바깥 덤불 영역 배경
      ctx.fillStyle = '#1f3b26';
      ctx.fillRect(left - 20, top - 20, right - left + 40, bottom - top + 40);

      var gx0 = Math.max(0, left);
      var gy0 = Math.max(0, top);
      var gx1 = Math.min(world.width, right);
      var gy1 = Math.min(world.height, bottom);

      if (gx1 > gx0 && gy1 > gy0) {
        if (grassPattern) {
          ctx.fillStyle = grassPattern;
          ctx.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);
        } else {
          ctx.fillStyle = '#5f9c54';
          ctx.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);

          // 화면 안 타일에만 잔잔한 풀잎·밝은 풀 패치 그리기
          var tileSize = 120;
          var txStart = Math.floor(gx0 / tileSize);
          var txEnd = Math.floor(gx1 / tileSize);
          var tyStart = Math.floor(gy0 / tileSize);
          var tyEnd = Math.floor(gy1 / tileSize);

          for (var ty = tyStart; ty <= tyEnd; ty++) {
            for (var tx = txStart; tx <= txEnd; tx++) {
              var h = hash2D(tx, ty);
              var px = tx * tileSize + h * 75 + 20;
              var py = ty * tileSize + hash2D(tx + 17, ty + 31) * 75 + 20;
              if (h > 0.62) {
                ctx.fillStyle = 'rgba(130, 194, 96, 0.35)';
                ctx.beginPath();
                ctx.ellipse(px, py, 26, 14, 0, 0, Math.PI * 2);
                ctx.fill();
              }
              if (h < 0.55) {
                ctx.strokeStyle = '#477d3e';
                ctx.lineWidth = 2.2;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(px - 5, py + 4);
                ctx.lineTo(px - 8, py - 5);
                ctx.moveTo(px, py + 5);
                ctx.lineTo(px, py - 7);
                ctx.moveTo(px + 5, py + 4);
                ctx.lineTo(px + 8, py - 4);
                ctx.stroke();
              }
            }
          }
        }
      }

      // 숲 가장자리 덤불 울타리 (보이는 구간만)
      drawBoundaryBushes(world, left, right, top, bottom);
    }

    function drawSingleBush(x, y, r, bushImg) {
      if (bushImg) {
        var size = r * 2.3;
        ctx.drawImage(bushImg, x - size / 2, y - size / 2, size, size);
        return;
      }
      ctx.fillStyle = '#26532e';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#387640';
      ctx.beginPath();
      ctx.arc(x - r * 0.25, y - r * 0.18, r * 0.68, 0, Math.PI * 2);
      ctx.arc(x + r * 0.28, y - r * 0.12, r * 0.56, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    function drawBoundaryBushes(world, left, right, top, bottom) {
      var bushImg = getImage('bush');
      var step = 56;
      var pad = 60;

      // 위쪽 변
      if (top < pad) {
        var xStart = Math.max(0, Math.floor((left - pad) / step) * step);
        var xEnd = Math.min(world.width, Math.ceil((right + pad) / step) * step);
        for (var x = xStart; x <= xEnd; x += step) {
          drawSingleBush(x, -8, 34, bushImg);
        }
      }
      // 아래쪽 변
      if (bottom > world.height - pad) {
        var bxStart = Math.max(0, Math.floor((left - pad) / step) * step);
        var bxEnd = Math.min(world.width, Math.ceil((right + pad) / step) * step);
        for (var bx = bxStart; bx <= bxEnd; bx += step) {
          drawSingleBush(bx, world.height + 8, 34, bushImg);
        }
      }
      // 왼쪽 변
      if (left < pad) {
        var yStart = Math.max(0, Math.floor((top - pad) / step) * step);
        var yEnd = Math.min(world.height, Math.ceil((bottom + pad) / step) * step);
        for (var y = yStart; y <= yEnd; y += step) {
          drawSingleBush(-8, y, 34, bushImg);
        }
      }
      // 오른쪽 변
      if (right > world.width - pad) {
        var ryStart = Math.max(0, Math.floor((top - pad) / step) * step);
        var ryEnd = Math.min(world.height, Math.ceil((bottom + pad) / step) * step);
        for (var ry = ryStart; ry <= ryEnd; ry += step) {
          drawSingleBush(world.width + 8, ry, 34, bushImg);
        }
      }
    }

    // ==================== 숲 장식 (decor) ====================
    function drawDecor(item) {
      var img = getImage(item.kind);
      var x = item.x;
      var y = item.y;

      if (img) {
        var w = item.kind === 'tree' ? 96 : item.kind === 'stump' ? 46 : 34;
        var h = w * (img.naturalHeight / img.naturalWidth);
        ctx.drawImage(img, x - w / 2, y - h * 0.72, w, h);
        return;
      }

      if (item.kind === 'tree') {
        // 그림자
        ctx.fillStyle = 'rgba(20, 35, 18, 0.24)';
        ctx.beginPath();
        ctx.ellipse(x, y + 10, 34, 15, 0, 0, Math.PI * 2);
        ctx.fill();
        // 기둥
        ctx.fillStyle = '#8b5a34';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 3;
        ctx.beginPath();
        roundRectPath(ctx, x - 10, y - 18, 20, 28, 6);
        ctx.fill();
        ctx.stroke();
        // 나뭇잎 덩어리
        ctx.fillStyle = '#387d43';
        ctx.beginPath();
        ctx.arc(x - 16, y - 28, 22, 0, Math.PI * 2);
        ctx.arc(x + 16, y - 28, 22, 0, Math.PI * 2);
        ctx.arc(x, y - 44, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#53a658';
        ctx.beginPath();
        ctx.arc(x - 8, y - 46, 16, 0, Math.PI * 2);
        ctx.arc(x + 10, y - 36, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y - 35, 32, 0, Math.PI * 2);
        ctx.stroke();
      } else if (item.kind === 'flower') {
        var petalColor = ((Math.round(x) + Math.round(y)) % 2 === 0) ? '#ffdf6b' : '#ffb3c6';
        ctx.fillStyle = petalColor;
        for (var i = 0; i < 5; i++) {
          var ang = (Math.PI * 2 * i) / 5;
          ctx.beginPath();
          ctx.arc(x + Math.cos(ang) * 6, y + Math.sin(ang) * 6, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#f59f2a';
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (item.kind === 'mushroom') {
        ctx.fillStyle = '#f8ecd4';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        roundRectPath(ctx, x - 5, y - 2, 10, 12, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#e0584b';
        ctx.beginPath();
        ctx.arc(x, y - 2, 12, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#fff9ee';
        ctx.beginPath();
        ctx.arc(x - 4, y - 7, 2.3, 0, Math.PI * 2);
        ctx.arc(x + 4, y - 6, 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // stump
        ctx.fillStyle = '#9b6b43';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        roundRectPath(ctx, x - 16, y - 6, 32, 18, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#e8cba2';
        ctx.beginPath();
        ctx.ellipse(x, y - 6, 16, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#b98d5c';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(x, y - 6, 8, 4, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // ==================== 그물 장판 (hazards) ====================
    function drawHazard(h) {
      var r = h.radius || 80;
      var fade = h.ttlMs < 900 ? clamp(h.ttlMs / 900, 0.2, 1) : 1;

      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(h.x, h.y);

      // 반투명 바탕
      ctx.fillStyle = 'rgba(26, 98, 92, 0.36)';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // 그물 격자 클리핑
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.clip();

      ctx.strokeStyle = 'rgba(130, 232, 198, 0.72)';
      ctx.lineWidth = 2;
      var step = 18;
      for (var d = -r * 2; d <= r * 2; d += step) {
        ctx.beginPath();
        ctx.moveTo(d, -r);
        ctx.lineTo(d + r, r);
        ctx.moveTo(d, r);
        ctx.lineTo(d + r, -r);
        ctx.stroke();
      }
      ctx.restore();

      // 가장자리 밧줄 + 주황 부표 점
      ctx.strokeStyle = '#ff9843';
      ctx.lineWidth = 3.5;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#ff8133';
      for (var b = 0; b < 6; b++) {
        var ang = (Math.PI * 2 * b) / 6;
        ctx.beginPath();
        ctx.arc(Math.cos(ang) * r, Math.sin(ang) * r, 5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    // ==================== 픽업 3종 ====================
    function drawPickup(p) {
      var bob = Math.sin(animTime * 0.005 + (p.id || 0)) * 2.5;
      var x = p.x;
      var y = p.y + bob;

      if (p.kind === 'chest') {
        // 황금 후광
        var glow = 26 + Math.sin(animTime * 0.007) * 5;
        ctx.fillStyle = 'rgba(255, 224, 102, 0.35)';
        ctx.beginPath();
        ctx.arc(x, y, glow, 0, Math.PI * 2);
        ctx.fill();

        var chestImg = getImage('chest');
        if (chestImg) {
          var cw = 40;
          var ch = cw * (chestImg.naturalHeight / chestImg.naturalWidth);
          ctx.drawImage(chestImg, x - cw / 2, y - ch / 2, cw, ch);
          return;
        }
        ctx.fillStyle = '#b97738';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        roundRectPath(ctx, x - 16, y - 12, 32, 24, 5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffd352';
        ctx.fillRect(x - 15, y - 3, 30, 5);
        ctx.fillRect(x - 4, y - 5, 8, 9);
        // 작은 잎 장식
        ctx.fillStyle = '#5cc264';
        ctx.beginPath();
        ctx.ellipse(x + 11, y - 12, 6, 3.5, -0.4, 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      if (p.kind === 'acorn') {
        var acornImg = getImage('acorn');
        if (acornImg) {
          var aw = 26;
          var ah = aw * (acornImg.naturalHeight / acornImg.naturalWidth);
          ctx.drawImage(acornImg, x - aw / 2, y - ah / 2, aw, ah);
          return;
        }
        ctx.fillStyle = '#c8803c';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(x, y + 2, 7.5, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#6c4223';
        ctx.beginPath();
        ctx.arc(x, y - 3, 8.5, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(255, 245, 200, 0.85)';
        ctx.beginPath();
        ctx.arc(x - 2.5, y + 2, 2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      // dew (이슬방울)
      var dewImg = getImage('dew');
      if (dewImg) {
        var dw = 20;
        var dh = dw * (dewImg.naturalHeight / dewImg.naturalWidth);
        ctx.drawImage(dewImg, x - dw / 2, y - dh / 2, dw, dh);
        return;
      }
      ctx.fillStyle = '#6ee0ff';
      ctx.strokeStyle = '#1f5e85';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x, y - 9);
      ctx.quadraticCurveTo(x + 8, y + 1, x, y + 8);
      ctx.quadraticCurveTo(x - 8, y + 1, x, y - 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x - 2, y, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // ==================== 캐릭터 스프라이트 공통 헬퍼 ====================
    function drawFlippedSprite(img, x, y, radius, flipLeft, hitFlash) {
      var w = radius * 2.4;
      var h = w * (img.naturalHeight / img.naturalWidth);
      ctx.save();
      ctx.translate(x, y);
      if (flipLeft) {
        ctx.scale(-1, 1);
      }
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      if (hitFlash) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.65;
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
      }
      ctx.restore();
    }

    function trackFacing(id, x) {
      var rec = facingTracker[id];
      if (!rec) {
        rec = { x: x, flipLeft: false, seen: frameCounter };
        facingTracker[id] = rec;
      } else {
        var dx = x - rec.x;
        if (dx < -0.35) rec.flipLeft = true;
        else if (dx > 0.35) rec.flipLeft = false;
        rec.x = x;
        rec.seen = frameCounter;
      }
      return rec.flipLeft;
    }

    // ==================== 도치 (플레이어) ====================
    function drawPlayer(player) {
      if (!player) return;
      var r = player.radius || 20;
      if (player.facing) {
        if (player.facing.x < -0.05) playerFacingLeft = true;
        else if (player.facing.x > 0.05) playerFacingLeft = false;
      }

      // 발밑 그림자
      ctx.fillStyle = 'rgba(18, 28, 18, 0.32)';
      ctx.beginPath();
      ctx.ellipse(player.x, player.y + r * 0.78, r * 0.85, r * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();

      // 감속 상태 표시 (그물 물결)
      if (player.slowMs > 0) {
        ctx.strokeStyle = 'rgba(116, 224, 212, 0.85)';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(player.x, player.y, r + 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 무적 깜빡임
      var blinkAlpha = 1;
      if (player.invulnMs > 0 && Math.floor(animTime / 65) % 2 === 0) {
        blinkAlpha = 0.48;
      }

      ctx.save();
      ctx.globalAlpha = blinkAlpha;

      var playerImg = getImage('player');
      if (playerImg) {
        drawFlippedSprite(playerImg, player.x, player.y, r, playerFacingLeft, false);
        ctx.restore();
        return;
      }

      // 대체 그림: 귀여운 2등신 도치 (오른쪽을 바라보는 기준)
      var bounce = Math.sin(animTime * 0.012) * 1.8;
      ctx.translate(player.x, player.y + bounce);
      if (playerFacingLeft) {
        ctx.scale(-1, 1);
      }

      // 밤색 가시 등껍질
      ctx.fillStyle = '#734427';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3;
      ctx.beginPath();
      var spikes = 9;
      for (var s = 0; s < spikes * 2; s++) {
        var ang = Math.PI * 0.58 + (s / (spikes * 2 - 1)) * Math.PI * 1.15;
        var sr = s % 2 === 0 ? r * 1.2 : r * 0.92;
        var sx = Math.cos(ang) * sr - 3;
        var sy = Math.sin(ang) * sr - 1;
        if (s === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 크림색 몸/얼굴
      ctx.fillStyle = '#f8e6c4';
      ctx.beginPath();
      ctx.ellipse(4, 2, r * 0.82, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 작은 초록 잎 스카프
      ctx.fillStyle = '#4fb35c';
      ctx.beginPath();
      ctx.ellipse(2, r * 0.44, r * 0.52, r * 0.22, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 동그란 눈 & 발그레한 볼 & 코
      ctx.fillStyle = '#241710';
      ctx.beginPath();
      ctx.arc(r * 0.42, -3, 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(r * 0.47, -4.2, 1.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(244, 134, 130, 0.6)';
      ctx.beginPath();
      ctx.arc(r * 0.28, 3.5, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#3b2618';
      ctx.beginPath();
      ctx.arc(r * 0.84, 0.5, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    // ==================== 적 (kind별 구분 + 엘리트 + 피격 깜빡임) ====================
    function drawEnemy(e) {
      var r = e.radius || 18;
      var flipLeft = trackFacing('e_' + e.id, e.x);
      var hitFlash = e.hitFlashMs > 0;

      // 엘리트 강조 오라
      if (e.elite) {
        var pulse = 1 + Math.sin(animTime * 0.008) * 0.08;
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.fillStyle = 'rgba(255, 215, 72, 0.25)';
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.45 * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffd84d';
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 5]);
        ctx.rotate(animTime * 0.002);
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.32, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 발밑 그림자
      ctx.fillStyle = 'rgba(15, 22, 15, 0.28)';
      ctx.beginPath();
      ctx.ellipse(e.x, e.y + r * 0.78, r * 0.78, r * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();

      var img = getImage('enemy.' + e.kind);
      if (img) {
        drawFlippedSprite(img, e.x, e.y, r, flipLeft, hitFlash);
      } else {
        drawFallbackEnemy(e, r, flipLeft, hitFlash);
      }

      // 엘리트 머리 위 왕관 + 체력바
      if (e.elite) {
        drawCrown(e.x, e.y - r - 11, 10);
        if (e.maxHp > 0 && e.hp < e.maxHp) {
          var bw = r * 2.2;
          var ratio = clamp(e.hp / e.maxHp, 0, 1);
          ctx.fillStyle = 'rgba(20, 14, 14, 0.75)';
          ctx.fillRect(e.x - bw / 2, e.y + r + 5, bw, 5);
          ctx.fillStyle = '#ffd454';
          ctx.fillRect(e.x - bw / 2, e.y + r + 5, bw * ratio, 5);
        }
      }
    }

    function drawCrown(cx, cy, size) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = '#ffd54a';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-size, size * 0.5);
      ctx.lineTo(-size * 0.8, -size * 0.5);
      ctx.lineTo(-size * 0.25, 0);
      ctx.lineTo(0, -size * 0.75);
      ctx.lineTo(size * 0.25, 0);
      ctx.lineTo(size * 0.8, -size * 0.5);
      ctx.lineTo(size, size * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    function drawFallbackEnemy(e, r, flipLeft, hitFlash) {
      ctx.save();
      ctx.translate(e.x, e.y);
      if (flipLeft) ctx.scale(-1, 1);

      var wob = Math.sin(animTime * 0.008 + (e.id || 0)) * 2;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.6;

      if (e.kind === 'bag') {
        // 흰 비닐봉지 유령 (손잡이 귀 + 심술 눈)
        ctx.translate(0, wob);
        ctx.fillStyle = hitFlash ? '#ffffff' : '#f4f7fb';
        ctx.beginPath();
        ctx.moveTo(-r * 0.72, -r * 0.2);
        ctx.quadraticCurveTo(-r * 0.8, -r * 1.15, -r * 0.35, -r * 0.95);
        ctx.lineTo(-r * 0.18, -r * 0.35);
        ctx.lineTo(r * 0.18, -r * 0.35);
        ctx.lineTo(r * 0.35, -r * 0.95);
        ctx.quadraticCurveTo(r * 0.8, -r * 1.15, r * 0.72, -r * 0.2);
        ctx.quadraticCurveTo(r * 0.95, r * 0.75, 0, r * 0.85);
        ctx.quadraticCurveTo(-r * 0.95, r * 0.75, -r * 0.72, -r * 0.2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // 심술 눈
        ctx.fillStyle = '#2d3142';
        ctx.beginPath();
        ctx.arc(-r * 0.15, 0, 2.5, 0, Math.PI * 2);
        ctx.arc(r * 0.32, 0, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2d3142';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-r * 0.3, -6);
        ctx.lineTo(-r * 0.02, -3);
        ctx.moveTo(r * 0.48, -6);
        ctx.lineTo(r * 0.2, -3);
        ctx.stroke();
      } else if (e.kind === 'can') {
        // 회색 찌그러진 깡통 + 빨간 띠
        ctx.fillStyle = hitFlash ? '#ffffff' : '#b8c0c9';
        ctx.beginPath();
        roundRectPath(ctx, -r * 0.72, -r * 0.76, r * 1.44, r * 1.46, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = hitFlash ? '#ffffff' : '#e0574a';
        ctx.fillRect(-r * 0.68, -r * 0.12, r * 1.36, r * 0.38);

        ctx.fillStyle = '#222222';
        ctx.beginPath();
        ctx.arc(0, -r * 0.3, 2.4, 0, Math.PI * 2);
        ctx.arc(r * 0.38, -r * 0.3, 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.kind === 'bottle') {
        // 투명 하늘색 페트병 + 파란 뚜껑 모자
        ctx.fillStyle = hitFlash ? '#ffffff' : '#9ee2ff';
        ctx.beginPath();
        roundRectPath(ctx, -r * 0.66, -r * 0.56, r * 1.32, r * 1.4, 8);
        ctx.fill();
        ctx.stroke();

        // 파란 뚜껑 모자
        ctx.fillStyle = hitFlash ? '#ffffff' : '#2e74d4';
        ctx.beginPath();
        roundRectPath(ctx, -r * 0.42, -r * 1.0, r * 0.84, r * 0.48, 4);
        ctx.fill();
        ctx.stroke();

        // 유리 하이라이트
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fillRect(-r * 0.45, -r * 0.35, r * 0.22, r * 0.9);

        ctx.fillStyle = '#1f2e45';
        ctx.beginPath();
        ctx.arc(0, r * 0.06, 2.8, 0, Math.PI * 2);
        ctx.arc(r * 0.34, r * 0.06, 2.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.kind === 'cap') {
        // 작은 파란 병뚜껑
        ctx.fillStyle = hitFlash ? '#ffffff' : '#3a86e8';
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-r * 0.15, -1, 2.6, 0, Math.PI * 2);
        ctx.arc(r * 0.32, -1, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#16253b';
        ctx.beginPath();
        ctx.arc(-r * 0.1, -1, 1.3, 0, Math.PI * 2);
        ctx.arc(r * 0.37, -1, 1.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.kind === 'oil') {
        // 검보라 기름 웅덩이 슬라임 + 무지갯빛 광택
        ctx.fillStyle = hitFlash ? '#ffffff' : '#3d244d';
        ctx.beginPath();
        ctx.ellipse(0, r * 0.1, r * 1.05, r * 0.78, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (!hitFlash) {
          ctx.fillStyle = '#5ee6d0';
          ctx.beginPath();
          ctx.ellipse(-r * 0.32, -r * 0.16, r * 0.26, r * 0.13, -0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#d16ef5';
          ctx.beginPath();
          ctx.ellipse(-r * 0.15, -r * 0.3, r * 0.16, r * 0.09, -0.3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#ffe566';
        ctx.beginPath();
        ctx.arc(r * 0.1, 0, 2.8, 0, Math.PI * 2);
        ctx.arc(r * 0.45, 0, 2.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // foam: 하얀 각진 스티로폼 조각
        ctx.fillStyle = hitFlash ? '#ffffff' : '#f7f8fa';
        ctx.beginPath();
        ctx.moveTo(-r * 0.9, -r * 0.4);
        ctx.lineTo(0, -r * 0.95);
        ctx.lineTo(r * 0.95, -r * 0.35);
        ctx.lineTo(r * 0.72, r * 0.78);
        ctx.lineTo(-r * 0.78, r * 0.62);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#333a44';
        ctx.beginPath();
        ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
        ctx.arc(r * 0.38, -1, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    // ==================== 보스 ====================
    function drawBoss(boss) {
      if (!boss) return;
      var r = boss.radius || 46;
      var flipLeft = trackFacing('boss_' + boss.id, boss.x);
      var hitFlash = boss.hitFlashMs > 0;

      // 격분/보스 오라
      ctx.save();
      ctx.fillStyle = boss.enraged ? 'rgba(255, 82, 64, 0.28)' : 'rgba(255, 130, 82, 0.18)';
      ctx.beginPath();
      ctx.arc(boss.x, boss.y, r * 1.35 + Math.sin(animTime * 0.008) * 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 그림자
      ctx.fillStyle = 'rgba(10, 12, 18, 0.4)';
      ctx.beginPath();
      ctx.ellipse(boss.x, boss.y + r * 0.82, r * 0.92, r * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();

      var img = getImage('boss.' + boss.kind);
      if (img) {
        drawFlippedSprite(img, boss.x, boss.y, r, flipLeft, hitFlash);
        return;
      }

      // 보스 대체 그림 (3종 명확히 구분)
      ctx.save();
      ctx.translate(boss.x, boss.y);
      if (flipLeft) ctx.scale(-1, 1);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3.5;

      if (boss.kind === 'boss_tire') {
        // 타이어 대왕
        ctx.fillStyle = hitFlash ? '#ffffff' : '#2a2d34';
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = hitFlash ? '#ffffff' : '#9aa4b2';
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.54, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        drawCrown(0, -r - 8, 16);

        ctx.fillStyle = '#ff5442';
        ctx.beginPath();
        ctx.arc(-r * 0.12, -4, 5, 0, Math.PI * 2);
        ctx.arc(r * 0.28, -4, 5, 0, Math.PI * 2);
        ctx.fill();
      } else if (boss.kind === 'boss_net') {
        // 폐그물 마녀
        ctx.fillStyle = hitFlash ? '#ffffff' : '#2f7f67';
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.85);
        ctx.lineTo(r * 0.95, r * 0.85);
        ctx.lineTo(-r * 0.95, r * 0.85);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // 주황 부표 지팡이
        ctx.strokeStyle = '#6c4223';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(r * 0.72, -r * 0.65);
        ctx.lineTo(r * 0.72, r * 0.85);
        ctx.stroke();
        ctx.fillStyle = '#ff8133';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(r * 0.72, -r * 0.75, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // 얼굴 & 눈
        ctx.fillStyle = '#25213d';
        ctx.beginPath();
        ctx.arc(0, -r * 0.15, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe55c';
        ctx.beginPath();
        ctx.arc(-6, -r * 0.18, 4.2, 0, Math.PI * 2);
        ctx.arc(10, -r * 0.18, 4.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // boss_smog: 매연 거인
        ctx.fillStyle = hitFlash ? '#ffffff' : '#656c78';
        ctx.beginPath();
        ctx.arc(-r * 0.42, 0, r * 0.62, 0, Math.PI * 2);
        ctx.arc(r * 0.42, 0, r * 0.62, 0, Math.PI * 2);
        ctx.arc(0, -r * 0.34, r * 0.7, 0, Math.PI * 2);
        ctx.arc(0, r * 0.28, r * 0.66, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // 붉은 눈
        ctx.fillStyle = '#ff4238';
        ctx.beginPath();
        ctx.arc(-r * 0.14, -r * 0.12, 6, 0, Math.PI * 2);
        ctx.arc(r * 0.28, -r * 0.12, 6, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    // ==================== 무기 이펙트 (effects) ====================
    function drawEffect(ef) {
      ctx.save();
      if (ef.type === 'aura') {
        var isFairy = ef.skill === 'fairy_ring';
        var ar = ef.radius || 70;
        ctx.translate(ef.x, ef.y);
        ctx.fillStyle = isFairy ? 'rgba(176, 128, 255, 0.20)' : 'rgba(132, 214, 128, 0.20)';
        ctx.beginPath();
        ctx.arc(0, 0, ar, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isFairy ? 'rgba(218, 174, 255, 0.78)' : 'rgba(166, 240, 146, 0.68)';
        ctx.lineWidth = isFairy ? 3.5 : 2.5;
        ctx.setLineDash([8, 6]);
        ctx.rotate(animTime * 0.0012);
        ctx.beginPath();
        ctx.arc(0, 0, ar, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (ef.type === 'orbit') {
        var isCyclone = ef.skill === 'leaf_cyclone';
        var lr = ef.radius || 16;
        ctx.translate(ef.x, ef.y);
        ctx.rotate((ef.angle || 0) + animTime * 0.006);

        var leafImg = getImage('leaf');
        if (leafImg) {
          var lw = lr * 2.4;
          var lh = lw * (leafImg.naturalHeight / leafImg.naturalWidth);
          if (isCyclone) {
            ctx.fillStyle = 'rgba(126, 244, 212, 0.35)';
            ctx.beginPath();
            ctx.arc(0, 0, lr * 1.3, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.drawImage(leafImg, -lw / 2, -lh / 2, lw, lh);
        } else {
          ctx.fillStyle = isCyclone ? '#4ce3b6' : '#58c45e';
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.ellipse(0, 0, lr * 1.1, lr * 0.62, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = '#d4ffd6';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(-lr * 0.7, 0);
          ctx.lineTo(lr * 0.7, 0);
          ctx.stroke();
        }
      } else if (ef.type === 'beam') {
        var isStar = ef.skill === 'starlight';
        var len = ef.length || 320;
        var width = ef.radius || 18;
        ctx.translate(ef.x, ef.y);
        ctx.rotate(ef.angle || 0);

        ctx.fillStyle = isStar ? 'rgba(155, 224, 255, 0.45)' : 'rgba(255, 240, 128, 0.45)';
        ctx.fillRect(0, -width, len, width * 2);

        ctx.fillStyle = isStar ? '#f0fbff' : '#fffbe0';
        ctx.fillRect(0, -width * 0.42, len, width * 0.84);
      } else if (ef.type === 'explosion') {
        var isMeteor = ef.skill === 'oak_meteor';
        var er = ef.radius || 64;
        var alpha = clamp((ef.ttlMs || 150) / 350, 0.15, 0.85);
        ctx.translate(ef.x, ef.y);
        ctx.globalAlpha = alpha;

        ctx.fillStyle = isMeteor ? '#ff8b3d' : '#ffb84d';
        ctx.beginPath();
        ctx.arc(0, 0, er, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fff3b0';
        ctx.beginPath();
        ctx.arc(0, 0, er * 0.56, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isMeteor ? '#ffe27a' : '#ffdf85';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, er, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ef.type === 'charge') {
        ctx.translate(ef.x, ef.y);
        ctx.rotate(ef.angle || 0);
        ctx.strokeStyle = 'rgba(255, 160, 110, 0.65)';
        ctx.lineWidth = 4;
        var cr = ef.radius || 32;
        ctx.beginPath();
        ctx.moveTo(-cr, -cr * 0.45);
        ctx.lineTo(-cr * 2.1, -cr * 0.45);
        ctx.moveTo(-cr, 0);
        ctx.lineTo(-cr * 2.4, 0);
        ctx.moveTo(-cr, cr * 0.45);
        ctx.lineTo(-cr * 2.1, cr * 0.45);
        ctx.stroke();
      }
      ctx.restore();
    }

    // ==================== 투사체 (projectiles) ====================
    function drawProjectile(pr) {
      var r = pr.radius || 7;
      var ang = Math.atan2(pr.vy || 0, pr.vx || 1);

      if (pr.owner === 'enemy') {
        ctx.save();
        ctx.translate(pr.x, pr.y);
        ctx.fillStyle = '#3a1d4f';
        ctx.strokeStyle = '#ff6b9d';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffd6e6';
        ctx.beginPath();
        ctx.arc(-r * 0.28, -r * 0.28, Math.max(1.8, r * 0.28), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      // 플레이어 투사체
      ctx.save();
      ctx.translate(pr.x, pr.y);
      ctx.rotate(ang);

      if (pr.skill === 'acorn_bomb' || pr.skill === 'oak_meteor') {
        var acornImg = getImage('acorn');
        if (acornImg) {
          var aw = r * 2.4;
          var ah = aw * (acornImg.naturalHeight / acornImg.naturalWidth);
          ctx.drawImage(acornImg, -aw / 2, -ah / 2, aw, ah);
        } else {
          ctx.fillStyle = pr.skill === 'oak_meteor' ? '#ff9933' : '#c67d38';
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        var quillImg = getImage('quill');
        if (quillImg) {
          var qw = r * 2.8;
          var qh = qw * (quillImg.naturalHeight / quillImg.naturalWidth);
          ctx.drawImage(quillImg, -qw / 2, -qh / 2, qw, qh);
        } else {
          ctx.fillStyle = pr.skill === 'quill_storm' ? '#ffe066' : '#f2d399';
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(r * 1.6, 0);
          ctx.lineTo(-r * 1.1, -r * 0.65);
          ctx.lineTo(-r * 0.6, 0);
          ctx.lineTo(-r * 1.1, r * 0.65);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // ==================== 보스 예고 (telegraphs) ====================
    function drawTelegraph(tg, visLeft, visRight, visTop, visBottom) {
      var total = tg.totalMs > 0 ? tg.totalMs : 800;
      var progress = clamp(1 - (tg.ttlMs / total), 0, 1);
      var urgent = progress > 0.85;

      if (tg.type === 'line') {
        var len = (typeof tg.length === 'number' && Number.isFinite(tg.length))
          ? Math.max(0, tg.length)
          : 420;
        if (len <= 0) {
          return;
        }
        var halfW = (typeof tg.radius === 'number' && Number.isFinite(tg.radius) && tg.radius > 0)
          ? tg.radius
          : 38;
        var ang = tg.angle || 0;
        var endX = tg.x + Math.cos(ang) * len;
        var endY = tg.y + Math.sin(ang) * len;
        var minX = Math.min(tg.x, endX) - halfW;
        var maxX = Math.max(tg.x, endX) + halfW;
        var minY = Math.min(tg.y, endY) - halfW;
        var maxY = Math.max(tg.y, endY) + halfW;
        if (maxX < visLeft || minX > visRight || maxY < visTop || minY > visBottom) {
          return;
        }

        ctx.save();
        ctx.translate(tg.x, tg.y);
        ctx.rotate(ang);

        var filled = len * progress;

        // 연한 빨강 바탕 영역
        ctx.fillStyle = 'rgba(255, 58, 58, 0.18)';
        ctx.fillRect(0, -halfW, len, halfW * 2);

        // ttlMs/totalMs에 따라 차오르는 진한 빨강 영역
        ctx.fillStyle = urgent ? 'rgba(255, 68, 68, 0.56)' : 'rgba(255, 48, 48, 0.42)';
        ctx.fillRect(0, -halfW, filled, halfW * 2);

        // 또렷한 테두리
        ctx.strokeStyle = urgent ? '#ffffff' : 'rgba(255, 86, 86, 0.95)';
        ctx.lineWidth = urgent ? 3.5 : 2.5;
        ctx.setLineDash([12, 8]);
        ctx.strokeRect(0, -halfW, len, halfW * 2);
        ctx.setLineDash([]);

        // 방향 화살표 표시 (실제 선 길이 내부에만 표시)
        if (len >= 18 && filled >= 12) {
          var arrowLen = Math.min(18, len * 0.45);
          var arrowHalfH = Math.min(12, halfW * 0.6);
          var arrowTip = clamp(filled, arrowLen, len);
          ctx.fillStyle = 'rgba(255, 220, 220, 0.85)';
          ctx.beginPath();
          ctx.moveTo(arrowTip, 0);
          ctx.lineTo(arrowTip - arrowLen, -arrowHalfH);
          ctx.lineTo(arrowTip - arrowLen, arrowHalfH);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else {
        // circle
        var rad = (typeof tg.radius === 'number' && Number.isFinite(tg.radius) && tg.radius > 0)
          ? tg.radius
          : 90;
        if (
          tg.x + rad < visLeft ||
          tg.x - rad > visRight ||
          tg.y + rad < visTop ||
          tg.y - rad > visBottom
        ) {
          return;
        }

        ctx.save();
        ctx.translate(tg.x, tg.y);

        // 외곽 연한 원
        ctx.fillStyle = 'rgba(255, 58, 58, 0.18)';
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();

        // progress에 맞춰 중심에서 차오르는 원
        ctx.fillStyle = urgent ? 'rgba(255, 68, 68, 0.56)' : 'rgba(255, 48, 48, 0.44)';
        ctx.beginPath();
        ctx.arc(0, 0, rad * progress, 0, Math.PI * 2);
        ctx.fill();

        // 외곽 경고선
        ctx.strokeStyle = urgent ? '#ffffff' : 'rgba(255, 86, 86, 0.95)';
        ctx.lineWidth = urgent ? 3.5 : 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();

        ctx.restore();
      }
    }

    // ==================== 정화 새싹 & 파티클 & 데미지 숫자 ====================
    function drawLocalEffects(left, right, top, bottom) {
      // 부활/진화 파동 링
      for (var r = 0; r < pulseRings.length; r++) {
        var ring = pulseRings[r];
        var rt = ring.age / ring.life;
        ctx.save();
        ctx.globalAlpha = 1 - rt;
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = 6 * (1 - rt * 0.6);
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, ring.maxRadius * rt, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 반짝임 파티클
      for (var p = 0; p < particles.length; p++) {
        var pt = particles[p];
        if (pt.x < left || pt.x > right || pt.y < top || pt.y > bottom) continue;
        var alpha = 1 - pt.age / pt.life;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * (0.5 + alpha * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 정화 새싹
      for (var i = 0; i < sprouts.length; i++) {
        var sp = sprouts[i];
        if (sp.x < left || sp.x > right || sp.y < top || sp.y > bottom) continue;
        var t = sp.age / sp.life;
        var pop = t < 0.25 ? (t / 0.25) : 1;
        var fade = t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1;
        var sc = sp.scale * (0.6 + pop * 0.5);

        ctx.save();
        ctx.translate(sp.x, sp.y - t * 14);
        ctx.scale(sc, sc);
        ctx.globalAlpha = clamp(fade, 0, 1);

        // 줄기
        ctx.strokeStyle = '#3f8f46';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(0, 6);
        ctx.lineTo(0, -4);
        ctx.stroke();

        // 양쪽 새싹 잎
        ctx.fillStyle = '#8ef076';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(-5, -5, 6, 3.6, -0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(5, -5, 6, 3.6, 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 데미지 숫자
      if (damageNumbers.length > 0) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (var d = 0; d < damageNumbers.length; d++) {
          var dn = damageNumbers[d];
          if (dn.x < left || dn.x > right || dn.y < top || dn.y > bottom) continue;
          var dt = dn.age / dn.life;
          ctx.globalAlpha = dt > 0.6 ? 1 - (dt - 0.6) / 0.4 : 1;
          ctx.font = dn.big ? '900 18px sans-serif' : '800 14px sans-serif';
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = 'rgba(38, 22, 14, 0.9)';
          ctx.strokeText(dn.text, dn.x, dn.y);
          ctx.fillStyle = dn.big ? '#ffe066' : '#ffffff';
          ctx.fillText(dn.text, dn.x, dn.y);
        }
        ctx.globalAlpha = 1;
      }
    }

    // ==================== 가상 조이스틱 (스크린 좌표) ====================
    function drawJoystick(joy) {
      if (!joy || !joy.active) return;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 외곽 원
      ctx.fillStyle = 'rgba(253, 246, 230, 0.16)';
      ctx.strokeStyle = 'rgba(253, 246, 230, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(joy.originX, joy.originY, joy.maxRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 노브
      ctx.fillStyle = 'rgba(253, 246, 230, 0.78)';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(joy.knobX, joy.knobY, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }

    // ==================== 타이틀/상점용 밤숲 배경 ====================
    function renderTitleBackdrop(dtMs) {
      animTime += dtMs || 16;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      var grad = ctx.createLinearGradient(0, 0, 0, viewH);
      grad.addColorStop(0, '#131d3b');
      grad.addColorStop(0.55, '#1d3247');
      grad.addColorStop(1, '#234535');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, viewW, viewH);

      // 달
      ctx.fillStyle = 'rgba(255, 244, 196, 0.9)';
      ctx.beginPath();
      ctx.arc(viewW * 0.82, viewH * 0.18, Math.min(viewW, viewH) * 0.065, 0, Math.PI * 2);
      ctx.fill();

      // 멀리 있는 숲 실루엣
      ctx.fillStyle = '#183326';
      var step = 80;
      for (var x = -20; x <= viewW + 40; x += step) {
        var r = 45 + (x % 3) * 14;
        ctx.beginPath();
        ctx.arc(x, viewH - 12, r, Math.PI, 0);
        ctx.fill();
      }

      // 반딧불이
      for (var i = 0; i < titleFireflies.length; i++) {
        var f = titleFireflies[i];
        var fx = ((f.x * viewW + Math.sin(animTime * 0.0006 * f.speed + f.phase) * 32) + viewW) % viewW;
        var fy = ((f.y * viewH + Math.cos(animTime * 0.0008 * f.speed + f.phase) * 24) + viewH) % viewH;
        var glowAlpha = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(animTime * 0.003 * f.speed + f.phase));
        ctx.fillStyle = 'rgba(255, 242, 138, ' + glowAlpha.toFixed(2) + ')';
        ctx.beginPath();
        ctx.arc(fx, fy, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ==================== 메인 게임 렌더링 ====================
    function render(state, dtMs, joystick) {
      if (!state) {
        renderTitleBackdrop(dtMs);
        return;
      }

      var stepDt = dtMs || 0;
      animTime += stepDt;
      frameCounter += 1;
      if (state.phase === 'playing' || state.phase === 'won' || state.phase === 'lost') {
        updateLocalEffects(stepDt);
      }

      var bounds = computeViewBounds(state);
      var world = bounds.world;
      var player = bounds.player;
      var camX = bounds.camX;
      var camY = bounds.camY;
      var visLeft = bounds.visLeft;
      var visRight = bounds.visRight;
      var visTop = bounds.visTop;
      var visBottom = bounds.visBottom;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      ctx.translate(viewW / 2, viewH / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-camX, -camY);

      // 1. 숲 바닥 + 가장자리 덤불
      drawGround(world, visLeft, visRight, visTop, visBottom);

      // 2. 장식 (화면 밖 컬링)
      var decor = state.decor;
      if (Array.isArray(decor)) {
        for (var i = 0; i < decor.length; i++) {
          var dc = decor[i];
          if (dc.x < visLeft - 90 || dc.x > visRight + 90 || dc.y < visTop - 100 || dc.y > visBottom + 90) {
            continue;
          }
          drawDecor(dc);
        }
      }

      // 3. 그물 장판 (hazards)
      var hazards = state.hazards;
      if (Array.isArray(hazards)) {
        for (var h = 0; h < hazards.length; h++) {
          var hz = hazards[h];
          var hr = (hz.radius || 80) + 20;
          if (hz.x < visLeft - hr || hz.x > visRight + hr || hz.y < visTop - hr || hz.y > visBottom + hr) {
            continue;
          }
          drawHazard(hz);
        }
      }

      // 4. 바닥형 오라 이펙트 먼저
      var effects = state.effects;
      if (Array.isArray(effects)) {
        for (var ea = 0; ea < effects.length; ea++) {
          var aef = effects[ea];
          if (aef.type !== 'aura') continue;
          var ar = (aef.radius || 80) + 20;
          if (aef.x < visLeft - ar || aef.x > visRight + ar || aef.y < visTop - ar || aef.y > visBottom + ar) {
            continue;
          }
          drawEffect(aef);
        }
      }

      // 5. 픽업 (dew, acorn, chest)
      var pickups = state.pickups;
      if (Array.isArray(pickups)) {
        for (var pi = 0; pi < pickups.length; pi++) {
          var pk = pickups[pi];
          if (pk.x < visLeft - 36 || pk.x > visRight + 36 || pk.y < visTop - 36 || pk.y > visBottom + 36) {
            continue;
          }
          drawPickup(pk);
        }
      }

      // 6. 적 (화면 밖 컬링)
      var enemies = state.enemies;
      if (Array.isArray(enemies)) {
        for (var ei = 0; ei < enemies.length; ei++) {
          var en = enemies[ei];
          var er = (en.radius || 20) * 1.6 + 16;
          if (en.x < visLeft - er || en.x > visRight + er || en.y < visTop - er || en.y > visBottom + er) {
            continue;
          }
          drawEnemy(en);
        }
      }

      // 7. 보스
      if (state.boss) {
        var br = (state.boss.radius || 48) * 1.8 + 20;
        if (
          state.boss.x >= visLeft - br &&
          state.boss.x <= visRight + br &&
          state.boss.y >= visTop - br &&
          state.boss.y <= visBottom + br
        ) {
          drawBoss(state.boss);
        }
      }

      // 8. 플레이어 (도치)
      drawPlayer(player);

      // 9. 나머지 무기 이펙트 (orbit, beam, explosion, charge)
      if (Array.isArray(effects)) {
        for (var ef = 0; ef < effects.length; ef++) {
          var eObj = effects[ef];
          if (eObj.type === 'aura') continue;
          var pad = Math.max(eObj.radius || 40, eObj.length || 40) + 40;
          if (eObj.x < visLeft - pad || eObj.x > visRight + pad || eObj.y < visTop - pad || eObj.y > visBottom + pad) {
            continue;
          }
          drawEffect(eObj);
        }
      }

      ctx.restore();

      // 10. 밤 → 새벽 분위기 색 오버레이 (도치 주변은 살짝 밝게)
      var night = getNightOverlay(state.clock ? state.clock.minutes : 0);
      if (night.a > 0.01) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var pScreenX = (player.x - camX) * zoom + viewW / 2;
        var pScreenY = (player.y - camY) * zoom + viewH / 2;
        var lightR = Math.min(viewW, viewH) * 0.52;
        var grad = ctx.createRadialGradient(pScreenX, pScreenY, lightR * 0.12, pScreenX, pScreenY, lightR);
        var innerA = Math.max(0, night.a * 0.35);
        grad.addColorStop(0, 'rgba(' + night.r + ',' + night.g + ',' + night.b + ',' + innerA.toFixed(3) + ')');
        grad.addColorStop(1, 'rgba(' + night.r + ',' + night.g + ',' + night.b + ',' + night.a.toFixed(3) + ')');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, viewW, viewH);
        ctx.restore();
      }

      // 11. 밤 틴트 위에 그려야 또렷한 전투 요소: 보스 예고, 투사체, 정화 이펙트, 데미지 숫자
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(viewW / 2, viewH / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-camX, -camY);

      var telegraphs = state.telegraphs;
      if (Array.isArray(telegraphs)) {
        for (var ti = 0; ti < telegraphs.length; ti++) {
          drawTelegraph(telegraphs[ti], visLeft, visRight, visTop, visBottom);
        }
      }

      var projectiles = state.projectiles;
      if (Array.isArray(projectiles)) {
        for (var pri = 0; pri < projectiles.length; pri++) {
          var pr = projectiles[pri];
          if (pr.x < visLeft - 30 || pr.x > visRight + 30 || pr.y < visTop - 30 || pr.y > visBottom + 30) {
            continue;
          }
          drawProjectile(pr);
        }
      }

      drawLocalEffects(visLeft - 40, visRight + 40, visTop - 40, visBottom + 40);
      ctx.restore();

      // 12. 터치 가상 조이스틱
      drawJoystick(joystick);

      // 오래된 방향 추적 엔트리 주기적 정리
      if (frameCounter % 180 === 0) {
        var ids = Object.keys(facingTracker);
        for (var k = 0; k < ids.length; k++) {
          if (frameCounter - facingTracker[ids[k]].seen > 120) {
            delete facingTracker[ids[k]];
          }
        }
      }
    }

    return {
      resize: resize,
      resetEffects: resetEffects,
      handleEvents: handleEvents,
      render: render,
      renderTitleBackdrop: renderTitleBackdrop
    };
  }

  DF.createRenderer = createRenderer;
})(window);
