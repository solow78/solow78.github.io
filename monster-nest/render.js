(function () {
  'use strict';

  window.MN = window.MN || {};

  const WORLD_W = 448;
  const WORLD_H = 384;
  const GRID_X = 64;
  const GRID_Y = 64;
  const CELL = 64;
  const COLS = 5;
  const ROWS = 4;
  const LOOP_LEN = 1408;

  const MAX_FLOAT_TEXTS = 70;
  const SMALL_DMG_SKIP_THRESHOLD = 42;
  const MAX_PARTICLES = 220;

  let canvas = null;
  let ctx = null;
  let viewW = 448;
  let viewH = 384;
  let dpr = 1;
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let hasSized = false;

  // 오프스크린 정적 배경 캐시
  let bgCanvas = null;
  let bgDirty = true;

  // 이미지 캐시
  const images = Object.create(null); // key -> { img, ready, failed }

  // 화면 전용 시각 상태 (게임 시간과 독립)
  const eggAnims = Object.create(null);    // slot -> { startMs, durMs, tier, color }
  const shotAnims = Object.create(null);   // slot -> { startMs, durMs }
  const particles = [];                    // { x, y, vx, vy, r, color, alpha, lifeMs, maxMs, kind }
  const floatTexts = [];                   // { x, y, vy, text, color, size, bold, lifeMs, maxMs, isCrit }
  let screenFlash = null;                  // { color, alpha, lifeMs, maxMs }
  let lastRenderNow = 0;

  // 기본 등급 색 (MN.Units.TIERS가 있으면 거기서 읽음)
  const FALLBACK_TIER_COLORS = {
    common: '#d9d4c7',
    rare: '#4f8fe8',
    epic: '#a65fe6',
    legend: '#e8b445',
    mythic: '#e5483f'
  };

  const ENEMY_FALLBACK = {
    hound:         { color: '#584863', stroke: '#9b7eb0', eye: '#e88b3a', label: '개', shape: 'diamond' },
    bat:           { color: '#3b3c5e', stroke: '#7b7fb5', eye: '#f2994a', label: '박', shape: 'wing' },
    beetle:        { color: '#3d4540', stroke: '#9aa88c', eye: '#e08934', label: '갑', shape: 'hex' },
    troll:         { color: '#3b4e38', stroke: '#7ba368', eye: '#eb8b34', label: '트', shape: 'bulky' },
    boss_ogre:     { color: '#5a352e', stroke: '#d66e52', eye: '#ff9d3b', label: '오', shape: 'boss_horn' },
    boss_scorpion: { color: '#592836', stroke: '#d9536f', eye: '#ffaa3b', label: '전', shape: 'boss_claw' },
    boss_basilisk: { color: '#2b4f3d', stroke: '#7bc96f', eye: '#ffe047', label: '바', shape: 'boss_serpent' },
    boss_drake:    { color: '#33242b', stroke: '#e85d3f', eye: '#ff7b29', label: '룡', shape: 'boss_wing' }
  };

  function getTierColor(tierId) {
    if (window.MN && MN.Units && Array.isArray(MN.Units.TIERS)) {
      for (let i = 0; i < MN.Units.TIERS.length; i++) {
        if (MN.Units.TIERS[i].id === tierId) return MN.Units.TIERS[i].color;
      }
    }
    return FALLBACK_TIER_COLORS[tierId] || '#d9d4c7';
  }

  function slotCenter(slot) {
    const c = slot % COLS;
    const r = (slot / COLS) | 0;
    return {
      x: GRID_X + (c + 0.5) * CELL,
      y: GRID_Y + (r + 0.5) * CELL,
      c: c,
      r: r
    };
  }

  function loadImages() {
    const assets = window.MN_ASSETS;
    if (!assets || !assets.images) return;
    const map = assets.images;
    const keys = Object.keys(map);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const src = map[key];
      if (!src || typeof src !== 'string') continue;
      const entry = { img: new Image(), ready: false, failed: false };
      entry.img.onload = function () {
        entry.ready = entry.img.naturalWidth > 0;
        if (key === 'ground' || key === 'nest') {
          bgDirty = true;
        }
      };
      entry.img.onerror = function () {
        entry.failed = true;
      };
      entry.img.src = src;
      images[key] = entry;
    }
  }

  function getReadyImage(key) {
    const entry = images[key];
    if (entry && entry.ready && !entry.failed) return entry.img;
    return null;
  }

  // ===================== 오프스크린 배경 캐시 =====================
  function rebuildBackground() {
    if (!bgCanvas) {
      bgCanvas = document.createElement('canvas');
      bgCanvas.width = WORLD_W;
      bgCanvas.height = WORLD_H;
    }
    const g = bgCanvas.getContext('2d');
    g.clearRect(0, 0, WORLD_W, WORLD_H);

    // 1) 길(바깥 고리) 어두운 흙 바탕
    const groundImg = getReadyImage('ground');
    if (groundImg) {
      const pat = g.createPattern(groundImg, 'repeat');
      if (pat) {
        g.fillStyle = pat;
        g.fillRect(0, 0, WORLD_W, WORLD_H);
      } else {
        g.drawImage(groundImg, 0, 0, WORLD_W, WORLD_H);
      }
      // 어두운 밤의 숲 톤 보정
      g.fillStyle = 'rgba(14, 18, 13, 0.42)';
      g.fillRect(0, 0, WORLD_W, WORLD_H);
    } else {
      g.fillStyle = '#1b1d17';
      g.fillRect(0, 0, WORLD_W, WORLD_H);
      // 은은한 어두운 흙 자갈 결
      g.fillStyle = 'rgba(42, 39, 30, 0.55)';
      for (let i = 0; i < 160; i++) {
        const px = (i * 73 + 19) % WORLD_W;
        const py = (i * 97 + 31) % WORLD_H;
        const sz = (i % 3) + 1.5;
        g.fillRect(px, py, sz, sz);
      }
      // 길 안쪽 그림자 띠
      g.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      g.lineWidth = 6;
      g.strokeRect(3, 3, WORLD_W - 6, WORLD_H - 6);
    }

    // 길 중심선 희미한 발자국/트랙
    g.save();
    g.strokeStyle = 'rgba(182, 162, 120, 0.12)';
    g.lineWidth = 2;
    g.setLineDash([8, 10]);
    g.strokeRect(32, 32, WORLD_W - 64, WORLD_H - 64);
    g.restore();

    // 길 방향 표시 (시계 방향 은은한 화살표)
    drawPathArrow(g, 144, 32, 0);
    drawPathArrow(g, 304, 32, 0);
    drawPathArrow(g, 416, 144, Math.PI * 0.5);
    drawPathArrow(g, 416, 256, Math.PI * 0.5);
    drawPathArrow(g, 304, 352, Math.PI);
    drawPathArrow(g, 144, 352, Math.PI);
    drawPathArrow(g, 32, 256, -Math.PI * 0.5);
    drawPathArrow(g, 32, 144, -Math.PI * 0.5);

    // 적 등장 지점 (32, 32) 안개 문 표식
    g.save();
    const spawnGrad = g.createRadialGradient(32, 32, 4, 32, 32, 24);
    spawnGrad.addColorStop(0, 'rgba(116, 72, 145, 0.42)');
    spawnGrad.addColorStop(1, 'rgba(20, 14, 28, 0)');
    g.fillStyle = spawnGrad;
    g.beginPath();
    g.arc(32, 32, 24, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(165, 118, 198, 0.45)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(32, 32, 14, 0, Math.PI * 2);
    g.stroke();
    g.restore();

    // 2) 가운데 둥지 영역 (5x4 칸 = 320x256, 왼쪽 위 64,64)
    g.save();
    // 요새 돌/나무 외곽 테두리
    g.fillStyle = '#121510';
    g.fillRect(GRID_X - 4, GRID_Y - 4, COLS * CELL + 8, ROWS * CELL + 8);

    const nestImg = getReadyImage('nest');
    if (nestImg) {
      const pat2 = g.createPattern(nestImg, 'repeat');
      if (pat2) {
        g.fillStyle = pat2;
        g.fillRect(GRID_X, GRID_Y, COLS * CELL, ROWS * CELL);
      } else {
        g.drawImage(nestImg, GRID_X, GRID_Y, COLS * CELL, ROWS * CELL);
      }
      g.fillStyle = 'rgba(34, 29, 20, 0.28)';
      g.fillRect(GRID_X, GRID_Y, COLS * CELL, ROWS * CELL);
    } else {
      // 밝은 흙·짚 느낌의 둥지 바닥
      const nestGrad = g.createLinearGradient(GRID_X, GRID_Y, GRID_X, GRID_Y + ROWS * CELL);
      nestGrad.addColorStop(0, '#332e22');
      nestGrad.addColorStop(1, '#29241b');
      g.fillStyle = nestGrad;
      g.fillRect(GRID_X, GRID_Y, COLS * CELL, ROWS * CELL);

      // 미세한 짚·흙 질감
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const sx = GRID_X + c * CELL;
          const sy = GRID_Y + r * CELL;
          const isOuter = r === 0 || r === ROWS - 1 || c === 0 || c === COLS - 1;
          g.fillStyle = isOuter ? 'rgba(210, 182, 128, 0.045)' : 'rgba(18, 15, 11, 0.14)';
          g.fillRect(sx + 2, sy + 2, CELL - 4, CELL - 4);
        }
      }
      g.strokeStyle = 'rgba(186, 154, 96, 0.12)';
      g.lineWidth = 1;
      for (let i = 0; i < 65; i++) {
        const x = GRID_X + ((i * 59 + 11) % (COLS * CELL - 8)) + 4;
        const y = GRID_Y + ((i * 43 + 7) % (ROWS * CELL - 8)) + 4;
        g.beginPath();
        g.moveTo(x - 3, y - 1);
        g.lineTo(x + 3, y + 1);
        g.stroke();
      }
    }

    // 둥지 외곽 금속 프레임
    g.strokeStyle = '#6c5a3d';
    g.lineWidth = 2.5;
    g.strokeRect(GRID_X - 1, GRID_Y - 1, COLS * CELL + 2, ROWS * CELL + 2);

    // 각 칸 기본 테두리 (빈 칸은 희미하게)
    g.strokeStyle = 'rgba(188, 162, 114, 0.2)';
    g.lineWidth = 1;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        g.strokeRect(GRID_X + c * CELL + 2.5, GRID_Y + r * CELL + 2.5, CELL - 5, CELL - 5);
      }
    }
    g.restore();

    bgDirty = false;
  }

  function drawPathArrow(g, x, y, rad) {
    g.save();
    g.translate(x, y);
    g.rotate(rad);
    g.strokeStyle = 'rgba(217, 178, 108, 0.24)';
    g.lineWidth = 2;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(-6, -5);
    g.lineTo(4, 0);
    g.lineTo(-6, 5);
    g.stroke();
    g.restore();
  }

  // ===================== 파티클 & 연출 API =====================
  function spawnParticles(x, y, count, opts) {
    for (let i = 0; i < count; i++) {
      if (particles.length >= MAX_PARTICLES) {
        particles.shift();
      }
      const angle = (opts.angleBase || 0) + Math.random() * Math.PI * 2;
      const spd = (opts.speedMin || 15) + Math.random() * ((opts.speedMax || 60) - (opts.speedMin || 15));
      particles.push({
        x: x + (Math.random() - 0.5) * (opts.spread || 6),
        y: y + (Math.random() - 0.5) * (opts.spread || 6),
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd + (opts.vyBias || 0),
        r: (opts.rMin || 2) + Math.random() * ((opts.rMax || 5) - (opts.rMin || 2)),
        color: opts.color || '#2c2233',
        alpha: opts.alpha || 0.85,
        lifeMs: opts.lifeMs || 500,
        maxMs: opts.lifeMs || 500,
        kind: opts.kind || 'dot'
      });
    }
  }

  function pushFloatText(x, y, text, opts) {
    if (!opts.isCrit && floatTexts.length >= SMALL_DMG_SKIP_THRESHOLD && opts.isDamage) {
      return;
    }
    if (floatTexts.length >= MAX_FLOAT_TEXTS) {
      floatTexts.shift();
    }
    floatTexts.push({
      x: x + (Math.random() - 0.5) * 14,
      y: y + (Math.random() - 0.5) * 6,
      vy: opts.vy || -26,
      text: text,
      color: opts.color || '#ede6d6',
      size: opts.size || 11,
      bold: Boolean(opts.bold),
      lifeMs: opts.lifeMs || 650,
      maxMs: opts.lifeMs || 650,
      isCrit: Boolean(opts.isCrit)
    });
  }

  function triggerScreenFlash(color, alpha, durationMs) {
    screenFlash = {
      color: color,
      alpha: alpha,
      lifeMs: durationMs,
      maxMs: durationMs
    };
  }

  function triggerEggHatch(slot, tier, uid) {
    const color = getTierColor(tier);
    const isHigh = tier === 'epic' || tier === 'legend' || tier === 'mythic';
    const isTop = tier === 'legend' || tier === 'mythic';
    eggAnims[slot] = {
      startMs: performance.now(),
      durMs: isHigh ? 580 : 500,
      tier: tier,
      color: color,
      uid: uid != null ? uid : null,
      burstDone: false
    };
    if (isTop) {
      triggerScreenFlash(color, tier === 'mythic' ? 0.34 : 0.24, 340);
    }
  }

  function triggerBurstAtSlot(slot, tier, big) {
    const pos = slotCenter(slot);
    const color = getTierColor(tier);
    spawnParticles(pos.x, pos.y, big ? 26 : 14, {
      color: color,
      speedMin: 28,
      speedMax: big ? 110 : 75,
      rMin: 2,
      rMax: big ? 5.5 : 4,
      lifeMs: big ? 620 : 450,
      kind: 'spark'
    });
    if (tier === 'legend' || tier === 'mythic') {
      triggerScreenFlash(color, tier === 'mythic' ? 0.36 : 0.22, 320);
    }
  }

  function triggerGambleSmoke() {
    spawnParticles(WORLD_W * 0.5, WORLD_H * 0.5, 18, {
      color: '#46414b',
      speedMin: 12,
      speedMax: 45,
      vyBias: -14,
      rMin: 6,
      rMax: 14,
      spread: 40,
      alpha: 0.7,
      lifeMs: 750,
      kind: 'mist'
    });
  }

  function triggerShotRecoil(slot) {
    shotAnims[slot] = {
      startMs: performance.now(),
      durMs: 130
    };
  }

  function onHit(x, y, damage, crit) {
    const val = Math.max(1, Math.round(damage));
    pushFloatText(x, y - 10, crit ? val + '!' : String(val), {
      color: crit ? '#ffd257' : '#f2ead8',
      size: crit ? 15 : 11,
      bold: crit,
      vy: crit ? -34 : -24,
      lifeMs: crit ? 780 : 560,
      isCrit: crit,
      isDamage: true
    });
  }

  function onKill(x, y, gold, stones, isBoss) {
    // 처치 시 검은 안개 흩어짐 (피/붉은 파편 없음)
    spawnParticles(x, y, isBoss ? 24 : 9, {
      color: '#251d2e',
      speedMin: 14,
      speedMax: isBoss ? 72 : 42,
      vyBias: -10,
      rMin: isBoss ? 6 : 4,
      rMax: isBoss ? 14 : 9,
      spread: isBoss ? 18 : 8,
      alpha: 0.85,
      lifeMs: isBoss ? 820 : 540,
      kind: 'mist'
    });
    spawnParticles(x, y, isBoss ? 10 : 3, {
      color: '#6b4f85',
      speedMin: 12,
      speedMax: 36,
      vyBias: -14,
      rMin: 2,
      rMax: 5,
      alpha: 0.55,
      lifeMs: 480,
      kind: 'mist'
    });

    if (gold > 0) {
      pushFloatText(x, y - 14, '+' + gold + 'G', {
        color: '#f2c766',
        size: isBoss ? 14 : 11,
        bold: true,
        vy: -22,
        lifeMs: 720,
        isCrit: false,
        isDamage: false
      });
    }
    if (stones > 0) {
      pushFloatText(x, y - 26, '+' + stones + '석', {
        color: '#6ce3d6',
        size: 13,
        bold: true,
        vy: -26,
        lifeMs: 920,
        isCrit: true,
        isDamage: false
      });
    }
  }

  function resetEffects() {
    particles.length = 0;
    floatTexts.length = 0;
    screenFlash = null;
    for (const k in eggAnims) delete eggAnims[k];
    for (const k in shotAnims) delete shotAnims[k];
  }

  function updateVfx(dtMs, now, state) {
    const dt = dtMs / 1000;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.lifeMs -= dtMs;
      if (p.lifeMs <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      if (p.kind === 'mist') {
        p.r += dt * 7;
      }
    }

    for (let i = floatTexts.length - 1; i >= 0; i--) {
      const f = floatTexts[i];
      f.lifeMs -= dtMs;
      if (f.lifeMs <= 0) {
        floatTexts.splice(i, 1);
        continue;
      }
      f.y += f.vy * dt;
      f.vy *= 0.95;
    }

    if (screenFlash) {
      screenFlash.lifeMs -= dtMs;
      if (screenFlash.lifeMs <= 0) screenFlash = null;
    }

    for (const key in eggAnims) {
      const slotIdx = Number(key);
      const anim = eggAnims[key];
      const curUnit = state && state.slots ? state.slots[slotIdx] : null;
      if (!curUnit || (anim.uid !== null && curUnit.uid !== anim.uid)) {
        delete eggAnims[key];
        continue;
      }
      const elapsed = now - anim.startMs;
      if (!anim.burstDone && elapsed >= anim.durMs * 0.7) {
        anim.burstDone = true;
        const pos = slotCenter(slotIdx);
        const isHigh = anim.tier === 'epic' || anim.tier === 'legend' || anim.tier === 'mythic';
        spawnParticles(pos.x, pos.y, isHigh ? 24 : 12, {
          color: anim.color,
          speedMin: 26,
          speedMax: isHigh ? 105 : 68,
          rMin: 2,
          rMax: isHigh ? 5.5 : 3.5,
          lifeMs: isHigh ? 580 : 400,
          kind: 'spark'
        });
      }
      if (elapsed >= anim.durMs) {
        delete eggAnims[key];
      }
    }

    for (const key in shotAnims) {
      if (now - shotAnims[key].startMs >= shotAnims[key].durMs) {
        delete shotAnims[key];
      }
    }
  }

  // ===================== 개별 그리기 헬퍼 =====================
  function drawTelegraphs(g, telegraphs, now) {
    if (!telegraphs || telegraphs.length === 0) return;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.015);
    for (let i = 0; i < telegraphs.length; i++) {
      const tg = telegraphs[i];
      const total = Math.max(1, tg.totalMs || 1000);
      const progress = Math.max(0, Math.min(1, 1 - (tg.ttlMs / total)));

      if (tg.type === 'circle') {
        const r = tg.radius || 64;
        g.save();
        // 바깥 경계 원
        g.fillStyle = 'rgba(218, 48, 42, 0.14)';
        g.beginPath();
        g.arc(tg.x, tg.y, r, 0, Math.PI * 2);
        g.fill();

        // 진행도에 따라 차오르는 내부 원
        g.fillStyle = 'rgba(232, 62, 54, 0.30)';
        g.beginPath();
        g.arc(tg.x, tg.y, r * progress, 0, Math.PI * 2);
        g.fill();

        g.strokeStyle = 'rgba(255, 98, 88, ' + (0.65 + pulse * 0.35).toFixed(2) + ')';
        g.lineWidth = 2.2;
        g.beginPath();
        g.arc(tg.x, tg.y, r, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      } else if (tg.type === 'slot' && typeof tg.slot === 'number' && tg.slot >= 0 && tg.slot < 20) {
        const pos = slotCenter(tg.slot);
        const sx = GRID_X + pos.c * CELL;
        const sy = GRID_Y + pos.r * CELL;
        g.save();
        // 배경 붉은 음영
        g.fillStyle = 'rgba(214, 45, 38, 0.18)';
        g.fillRect(sx + 2, sy + 2, CELL - 4, CELL - 4);

        // 아래에서 위로 차오르는 예고 채움
        const fillH = (CELL - 4) * progress;
        g.fillStyle = 'rgba(235, 64, 52, 0.38)';
        g.fillRect(sx + 2, sy + CELL - 2 - fillH, CELL - 4, fillH);

        // 맥박치는 굵은 붉은 테두리
        g.strokeStyle = 'rgba(255, 92, 82, ' + (0.72 + pulse * 0.28).toFixed(2) + ')';
        g.lineWidth = 3;
        g.strokeRect(sx + 2.5, sy + 2.5, CELL - 5, CELL - 5);

        // 상단 경고 표식
        g.fillStyle = '#ffdedb';
        g.font = '700 12px "Malgun Gothic", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'top';
        g.fillText('석화!', pos.x, sy + 4);
        g.restore();
      }
    }
  }

  function drawSlotHighlights(g, state, viewCtx, now) {
    const mergeable = viewCtx.mergeableSlots;
    const selectedSlot = viewCtx.selectedSlot;
    const hoverSlot = viewCtx.hoverSlot;
    const dragFrom = viewCtx.dragFromSlot;
    const derivedMap = viewCtx.derivedMap;

    const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);

    // 1) 합성 가능 표시 (미리 계산된 mergeableSlots만 읽음)
    if (mergeable) {
      for (let i = 0; i < 20; i++) {
        if (!mergeable[i]) continue;
        const unitSlot = state.slots[i];
        if (!unitSlot) continue;
        const pos = slotCenter(i);
        const sx = GRID_X + pos.c * CELL;
        const sy = GRID_Y + pos.r * CELL;
        const col = getTierColor(unitSlot.tier);

        g.save();
        g.strokeStyle = col;
        g.globalAlpha = 0.45 + pulse * 0.5;
        g.lineWidth = 2.2;
        g.strokeRect(sx + 3.5, sy + 3.5, CELL - 7, CELL - 7);

        // 우측 상단 합성 가능 점 3개 표식
        g.globalAlpha = 0.95;
        g.fillStyle = col;
        for (let k = 0; k < 3; k++) {
          g.beginPath();
          g.arc(sx + CELL - 16 + k * 4.5, sy + 8.5, 1.8, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
      }
    }

    // 2) 선택된 칸: 사거리 원 + 버프 범위 + 테두리 강조
    if (selectedSlot !== null && selectedSlot >= 0 && selectedSlot < 20) {
      const selUnit = state.slots[selectedSlot];
      const pos = slotCenter(selectedSlot);
      const sx = GRID_X + pos.c * CELL;
      const sy = GRID_Y + pos.r * CELL;

      if (selUnit && window.MN && MN.Units) {
        const meta = (derivedMap && derivedMap[selUnit.id]) || MN.Units.get(selUnit.id);
        if (meta) {
          // 버프 범위 표시
          if (meta.buffAtkSpd > 0 && meta.buffScope) {
            g.save();
            g.fillStyle = 'rgba(232, 180, 69, 0.12)';
            g.strokeStyle = 'rgba(232, 180, 69, 0.45)';
            g.lineWidth = 1.2;
            for (let i = 0; i < 20; i++) {
              if (i === selectedSlot) continue;
              const p2 = slotCenter(i);
              const inScope = meta.buffScope === 'all' ||
                (Math.abs(p2.c - pos.c) <= 1 && Math.abs(p2.r - pos.r) <= 1);
              if (inScope) {
                g.fillRect(GRID_X + p2.c * CELL + 3, GRID_Y + p2.r * CELL + 3, CELL - 6, CELL - 6);
              }
            }
            g.restore();
          }

          // 사거리 원
          if (meta.range > 0) {
            const rangePx = meta.range * CELL;
            g.save();
            g.fillStyle = 'rgba(232, 180, 69, 0.08)';
            g.beginPath();
            g.arc(pos.x, pos.y, rangePx, 0, Math.PI * 2);
            g.fill();

            g.strokeStyle = 'rgba(235, 184, 86, 0.68)';
            g.lineWidth = 1.6;
            g.setLineDash([6, 4]);
            g.beginPath();
            g.arc(pos.x, pos.y, rangePx, 0, Math.PI * 2);
            g.stroke();
            g.restore();
          }
        }
      }

      g.save();
      g.strokeStyle = '#ebb856';
      g.lineWidth = 2.6;
      g.strokeRect(sx + 2, sy + 2, CELL - 4, CELL - 4);
      g.restore();
    }

    // 3) 드래그 대상 / 마우스 호버 칸 하이라이트
    if (dragFrom !== null && hoverSlot !== null && hoverSlot >= 0 && hoverSlot < 20 && hoverSlot !== dragFrom) {
      const pos = slotCenter(hoverSlot);
      g.save();
      g.fillStyle = 'rgba(235, 184, 86, 0.22)';
      g.fillRect(GRID_X + pos.c * CELL + 2, GRID_Y + pos.r * CELL + 2, CELL - 4, CELL - 4);
      g.strokeStyle = '#ffd67a';
      g.lineWidth = 2.2;
      g.strokeRect(GRID_X + pos.c * CELL + 2, GRID_Y + pos.r * CELL + 2, CELL - 4, CELL - 4);
      g.restore();
    }
  }

  function drawUnitSprite(g, unitSlot, cx, cy, now, alphaOverride) {
    const unitDef = window.MN && MN.Units ? MN.Units.get(unitSlot.id) : null;
    const tierColor = getTierColor(unitSlot.tier);
    const isMythic = unitSlot.tier === 'mythic';
    const isPetrified = unitSlot.petrifiedMs > 0;

    // 공격 방향 계산
    let facing = 1;
    let tilt = 0;
    if (unitSlot.targetX !== null && unitSlot.targetX !== undefined) {
      const dx = unitSlot.targetX - cx;
      const dy = (unitSlot.targetY || cy) - cy;
      if (dx < -2) facing = -1;
      const angle = Math.atan2(dy, Math.abs(dx) + 18);
      tilt = Math.max(-0.16, Math.min(0.16, angle * 0.25)) * facing;
    }

    // 공격 반동
    let recoilX = 0;
    let recoilY = 0;
    const sa = shotAnims[unitSlot._slotIndex];
    if (sa) {
      const t = Math.min(1, (now - sa.startMs) / sa.durMs);
      const kick = Math.sin(t * Math.PI) * 3.5;
      recoilX = facing * kick;
      recoilY = -kick * 0.35;
    }

    g.save();
    if (typeof alphaOverride === 'number') {
      g.globalAlpha = alphaOverride;
    }
    g.translate(cx + recoilX, cy + recoilY);

    // 등급 색 받침 빛
    const basePulse = isMythic ? (0.55 + 0.45 * Math.sin(now * 0.007)) : 1;
    const glowGrad = g.createRadialGradient(0, 6, 4, 0, 6, 28);
    glowGrad.addColorStop(0, isPetrified ? 'rgba(130, 134, 138, 0.35)' : hexToRgba(tierColor, isMythic ? 0.42 * basePulse : 0.28));
    glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = glowGrad;
    g.beginPath();
    g.arc(0, 6, 28, 0, Math.PI * 2);
    g.fill();

    // 받침 링
    g.strokeStyle = isPetrified ? '#7e8488' : hexToRgba(tierColor, isMythic ? 0.65 + 0.35 * basePulse : 0.65);
    g.lineWidth = isMythic ? 2.4 : 1.6;
    g.beginPath();
    g.ellipse(0, 14, 21, 9, 0, 0, Math.PI * 2);
    g.stroke();

    // 에셋 이미지 또는 대체 도형
    const img = getReadyImage('unit.' + unitSlot.id);
    if (img) {
      g.save();
      g.rotate(tilt);
      if (facing < 0) g.scale(-1, 1);
      if (isPetrified) {
        g.filter = 'grayscale(100%) brightness(0.75)';
      }
      const size = CELL * 0.9; // 칸 크기의 약 90%
      g.drawImage(img, -size * 0.5, -size * 0.5, size, size);
      g.restore();
    } else {
      // 대체 그림: 어두운 금속 문양 + 등급 색 테두리 + 공격 방향 표식 + 아이콘 한 글자
      g.save();
      g.rotate(tilt);

      // 몸체 원/방패
      const bodyR = isMythic ? 21 : (unitSlot.tier === 'legend' ? 20 : 18.5);
      g.fillStyle = isPetrified ? '#4b4f52' : '#1f231e';
      g.beginPath();
      g.arc(0, -1, bodyR, 0, Math.PI * 2);
      g.fill();

      // 방향 삼각 표식
      g.fillStyle = isPetrified ? '#808589' : tierColor;
      g.beginPath();
      g.moveTo(facing * (bodyR + 4.5), -1);
      g.lineTo(facing * (bodyR - 2.5), -5.5);
      g.lineTo(facing * (bodyR - 2.5), 3.5);
      g.closePath();
      g.fill();

      // 등급 색 테두리
      g.strokeStyle = isPetrified ? '#8d9296' : tierColor;
      g.lineWidth = isMythic ? 2.6 : 2;
      g.beginPath();
      g.arc(0, -1, bodyR, 0, Math.PI * 2);
      g.stroke();

      // 내부 장식선
      g.strokeStyle = 'rgba(255, 245, 220, 0.14)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(0, -1, bodyR - 3.5, 0, Math.PI * 2);
      g.stroke();

      // 아이콘 한 글자
      const iconChar = unitDef && unitDef.icon ? unitDef.icon : unitSlot.id.slice(0, 1).toUpperCase();
      g.fillStyle = isPetrified ? '#c4c8cc' : '#f4eee0';
      g.font = '700 17px "Batang", "AppleMyungjo", Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(iconChar, 0, 0);
      g.restore();
    }

    // 석화 오버레이 (잿빛 균열 + 남은 시간 바)
    if (isPetrified) {
      g.save();
      g.fillStyle = 'rgba(128, 134, 140, 0.36)';
      g.beginPath();
      g.arc(0, -1, 21, 0, Math.PI * 2);
      g.fill();

      g.strokeStyle = '#313538';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(-8, -10);
      g.lineTo(-1, -1);
      g.lineTo(7, -6);
      g.moveTo(-1, -1);
      g.lineTo(4, 10);
      g.stroke();

      const ratio = Math.min(1, unitSlot.petrifiedMs / 4000);
      g.fillStyle = 'rgba(0, 0, 0, 0.7)';
      g.fillRect(-18, -26, 36, 4);
      g.fillStyle = '#b4bbc2';
      g.fillRect(-18, -26, 36 * ratio, 4);
      g.restore();
    }

    g.restore();
  }

  function drawEggHatch(g, slot, anim, now) {
    const pos = slotCenter(slot);
    const t = Math.min(1, (now - anim.startMs) / anim.durMs);
    const isHigh = anim.tier === 'epic' || anim.tier === 'legend' || anim.tier === 'mythic';

    g.save();
    g.translate(pos.x, pos.y);

    if (t < 0.72) {
      // 0~0.42: 흔들림, 0.42~0.72: 금 + 빛 샘
      const shakePhase = t < 0.45 ? t / 0.45 : 1;
      const angle = Math.sin(t * 48) * (0.26 * (1 - shakePhase * 0.25));
      g.rotate(angle);

      // 등급 색 오라
      const glowR = 16 + t * (isHigh ? 24 : 14);
      const grad = g.createRadialGradient(0, 0, 2, 0, 0, glowR);
      grad.addColorStop(0, hexToRgba(anim.color, 0.55 * t));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, glowR, 0, Math.PI * 2);
      g.fill();

      // 알 본체
      g.fillStyle = '#332d24';
      g.strokeStyle = '#b9a684';
      g.lineWidth = 2;
      g.beginPath();
      g.ellipse(0, 1, 14, 18, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();

      // 금 가기 (0.42 이후)
      if (t >= 0.42) {
        g.strokeStyle = anim.color;
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(-6, -7);
        g.lineTo(1, -1);
        g.lineTo(-4, 5);
        g.lineTo(5, 11);
        g.stroke();
      }
    } else {
      // 깨지며 빛 파동 확산
      const bt = (t - 0.72) / 0.28;
      const ringR = 12 + bt * (isHigh ? 46 : 30);
      g.strokeStyle = hexToRgba(anim.color, (1 - bt) * 0.9);
      g.lineWidth = isHigh ? 4 * (1 - bt) + 1 : 2.5 * (1 - bt) + 0.5;
      g.beginPath();
      g.arc(0, 0, ringR, 0, Math.PI * 2);
      g.stroke();

      if (isHigh) {
        g.strokeStyle = hexToRgba('#fff5d6', (1 - bt) * 0.7);
        g.lineWidth = 1.6;
        g.beginPath();
        g.arc(0, 0, ringR * 0.65, 0, Math.PI * 2);
        g.stroke();
      }
    }
    g.restore();
  }

  function drawEnemy(g, enemy, stateBoss, now) {
    const modD = ((enemy.d % LOOP_LEN) + LOOP_LEN) % LOOP_LEN;
    // 아래쪽 길(704 ~ 1088)을 지날 때 왼쪽으로 이동 → 그림 좌우 반전
    const facing = (modD >= 704 && modD < 1088) ? -1 : 1;
    const r = enemy.radius || 12;
    const bob = Math.sin(now * 0.012 + enemy.id * 1.7) * 1.3;
    const x = enemy.x;
    const y = enemy.y + bob;

    const isBoss = Boolean(enemy.isBoss);
    const isElite = Boolean(enemy.elite);
    const isShielded = isBoss && stateBoss && stateBoss.id === enemy.id && stateBoss.shieldMs > 0;
    const isEnraged = isBoss && stateBoss && stateBoss.id === enemy.id && stateBoss.enraged;

    g.save();
    g.translate(x, y);

    // 바닥 그림자
    g.fillStyle = 'rgba(0, 0, 0, 0.42)';
    g.beginPath();
    g.ellipse(0, r * 0.75, r * 0.9, r * 0.42, 0, 0, Math.PI * 2);
    g.fill();

    // 엘리트/보스 오라
    if (isBoss || isElite) {
      const auraR = r * (isBoss ? 1.55 : 1.38);
      const auraColor = isEnraged
        ? 'rgba(235, 68, 52, 0.38)'
        : (isBoss ? 'rgba(166, 54, 72, 0.34)' : 'rgba(180, 102, 232, 0.32)');
      const grad = g.createRadialGradient(0, 0, r * 0.3, 0, 0, auraR);
      grad.addColorStop(0, auraColor);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, auraR, 0, Math.PI * 2);
      g.fill();
    }

    // 감속 상태: 발밑 푸른 띠
    if (enemy.slowMs > 0) {
      g.strokeStyle = 'rgba(84, 178, 245, 0.85)';
      g.lineWidth = 2.2;
      g.beginPath();
      g.ellipse(0, r * 0.6, r * 1.05, r * 0.5, 0, 0, Math.PI * 2);
      g.stroke();
    }

    // 에셋 이미지 또는 대체 도형
    const imgKey = isBoss ? ('boss.' + enemy.kind) : ('enemy.' + enemy.kind);
    const img = getReadyImage(imgKey);
    if (img) {
      g.save();
      if (facing < 0) g.scale(-1, 1);
      const drawW = r * 2.6;
      const ratio = img.naturalHeight / (img.naturalWidth || 1);
      const drawH = drawW * ratio;
      g.drawImage(img, -drawW * 0.5, -drawH * 0.55, drawW, drawH);
      if (enemy.hitFlashMs > 0) {
        g.globalCompositeOperation = 'source-atop';
        g.fillStyle = 'rgba(255, 250, 235, 0.55)';
        g.fillRect(-drawW * 0.5, -drawH * 0.55, drawW, drawH);
      }
      g.restore();
    } else {
      const style = ENEMY_FALLBACK[enemy.kind] || ENEMY_FALLBACK.hound;
      drawEnemyFallbackShape(g, style, r, facing, enemy.hitFlashMs > 0, now, enemy.id);
    }

    // 보스 보호막 빛
    if (isShielded) {
      const sp = 0.65 + 0.35 * Math.sin(now * 0.014);
      g.save();
      g.strokeStyle = 'rgba(130, 198, 255, ' + sp.toFixed(2) + ')';
      g.fillStyle = 'rgba(92, 168, 245, 0.16)';
      g.lineWidth = 2.6;
      drawPolygonPath(g, 0, 0, r * 1.35, 6, now * 0.0012);
      g.fill();
      g.stroke();
      g.restore();
    }

    // 상태이상 2: 독 (녹색 거품)
    if (enemy.poisonMs > 0) {
      g.fillStyle = 'rgba(104, 219, 98, 0.85)';
      for (let b = 0; b < 3; b++) {
        const phase = ((now * 0.004 + b * 0.33 + enemy.id * 0.2) % 1);
        const bx = (b - 1) * (r * 0.45);
        const by = r * 0.2 - phase * (r * 1.3);
        g.beginPath();
        g.arc(bx, by, 2.2 * (1 - phase * 0.4), 0, Math.PI * 2);
        g.fill();
      }
    }

    // 상태이상 3: 기절 (머리 위 별)
    if (enemy.stunMs > 0) {
      g.save();
      const sy = -r - 7;
      for (let s = 0; s < 2; s++) {
        const a = now * 0.01 + s * Math.PI;
        const sx = Math.cos(a) * (r * 0.55);
        const oy = Math.sin(a) * 2.5;
        g.fillStyle = '#ffe066';
        g.beginPath();
        g.arc(sx, sy + oy, 2.6, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }

    // 상태이상 4: 방어 깎기 (금 간 방패)
    if (enemy.shredMs > 0) {
      g.save();
      const sx = r + 5;
      const sy = -r * 0.3;
      g.fillStyle = '#6d7882';
      g.strokeStyle = '#d6c8a8';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(sx, sy - 5);
      g.lineTo(sx + 4.5, sy - 3);
      g.lineTo(sx + 3.5, sy + 2.5);
      g.lineTo(sx, sy + 5.5);
      g.lineTo(sx - 3.5, sy + 2.5);
      g.lineTo(sx - 4.5, sy - 3);
      g.closePath();
      g.fill();
      g.stroke();
      // 금
      g.strokeStyle = '#e5483f';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(sx - 1, sy - 3.5);
      g.lineTo(sx + 1, sy);
      g.lineTo(sx - 1.5, sy + 3.5);
      g.stroke();
      g.restore();
    }

    // 체력 바
    const hpRatio = Math.max(0, Math.min(1, enemy.hp / (enemy.maxHp || 1)));
    if (isBoss || isElite || hpRatio < 0.999) {
      const bw = isBoss ? r * 2.4 : (isElite ? r * 2.0 : Math.max(20, r * 1.8));
      const bh = isBoss ? 5 : 3.5;
      const by = -r - (isBoss ? 11 : 7);
      g.fillStyle = 'rgba(0, 0, 0, 0.72)';
      g.fillRect(-bw * 0.5 - 0.5, by - 0.5, bw + 1, bh + 1);
      g.fillStyle = isBoss ? '#e5483f' : (isElite ? '#c06ef2' : (hpRatio > 0.45 ? '#6db862' : '#de614b'));
      g.fillRect(-bw * 0.5, by, bw * hpRatio, bh);
    }

    g.restore();
  }

  function drawEnemyFallbackShape(g, st, r, facing, hitFlash, now, id) {
    g.save();
    if (facing < 0) g.scale(-1, 1);

    g.fillStyle = hitFlash ? '#efe7d8' : st.color;
    g.strokeStyle = hitFlash ? '#ffffff' : st.stroke;
    g.lineWidth = 1.8;

    if (st.shape === 'diamond') {
      g.beginPath();
      g.moveTo(r * 1.1, 0);
      g.lineTo(0, -r * 0.85);
      g.lineTo(-r * 1.0, 0);
      g.lineTo(0, r * 0.85);
      g.closePath();
      g.fill();
      g.stroke();
    } else if (st.shape === 'wing' || st.shape === 'boss_wing') {
      const flap = Math.sin(now * 0.02 + id) * (r * 0.28);
      g.beginPath();
      g.moveTo(r * 0.95, 0);
      g.lineTo(-r * 0.3, -r * 1.05 + flap);
      g.lineTo(-r * 1.0, -r * 0.25);
      g.lineTo(-r * 0.3, r * 1.05 - flap);
      g.closePath();
      g.fill();
      g.stroke();
    } else if (st.shape === 'hex') {
      drawPolygonPath(g, 0, 0, r * 0.98, 6, 0);
      g.fill();
      g.stroke();
    } else {
      // 묵직한 야수/보스 원형 + 뿔/돌기
      g.beginPath();
      g.arc(0, 0, r * 0.96, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      if (st.shape.indexOf('boss_') === 0) {
        g.beginPath();
        g.moveTo(-r * 0.55, -r * 0.7);
        g.lineTo(-r * 0.9, -r * 1.35);
        g.lineTo(-r * 0.15, -r * 0.9);
        g.moveTo(r * 0.55, -r * 0.7);
        g.lineTo(r * 0.9, -r * 1.35);
        g.lineTo(r * 0.15, -r * 0.9);
        g.fill();
        g.stroke();
      }
    }

    // 빛나는 주황 눈 (안개 야수 특징)
    if (!hitFlash) {
      g.fillStyle = st.eye;
      g.beginPath();
      g.arc(r * 0.42, -r * 0.18, Math.max(1.8, r * 0.14), 0, Math.PI * 2);
      g.fill();
    }
    g.restore();

    // 한 글자 구분자 (뒤집지 않음)
    g.fillStyle = hitFlash ? '#1e1c1a' : '#f2ece0';
    g.font = '700 ' + Math.round(Math.max(10, r * 0.9)) + 'px "Malgun Gothic", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(st.label, 0, 1);
  }

  function drawPolygonPath(g, cx, cy, r, sides, rot) {
    g.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rot + (i * Math.PI * 2) / sides;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
  }

  function drawCoreEffects(g, effects) {
    if (!effects || effects.length === 0) return;
    for (let i = 0; i < effects.length; i++) {
      const ef = effects[i];
      const total = Math.max(1, ef.totalMs || 250);
      const t = Math.max(0, Math.min(1, 1 - ef.ttlMs / total));
      const alpha = Math.max(0, 1 - t);

      g.save();
      if (ef.type === 'shot') {
        const unit = ef.unitId && window.MN && MN.Units ? MN.Units.get(ef.unitId) : null;
        const isMagic = unit && unit.dmgType === 'magic';
        const col = unit ? getTierColor(unit.tier) : '#e8d4a2';
        g.strokeStyle = isMagic ? hexToRgba(col, alpha * 0.9) : hexToRgba('#f2e2ba', alpha * 0.85);
        g.lineWidth = isMagic ? 2.6 : 1.8;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(ef.x, ef.y);
        g.lineTo(ef.x2, ef.y2);
        g.stroke();

        // 착탄 섬광 점
        g.fillStyle = hexToRgba(col, alpha);
        g.beginPath();
        g.arc(ef.x2, ef.y2, 3.5 * (1 - t * 0.4), 0, Math.PI * 2);
        g.fill();
      } else if (ef.type === 'splash') {
        const r = Math.max(8, (ef.radius || 40) * (0.35 + t * 0.7));
        g.strokeStyle = hexToRgba('#ebb856', alpha * 0.75);
        g.fillStyle = hexToRgba('#d99838', alpha * 0.16);
        g.lineWidth = 2;
        g.beginPath();
        g.arc(ef.x, ef.y, r, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      } else if (ef.type === 'crit') {
        const r = 10 + t * 14;
        g.strokeStyle = hexToRgba('#ffd766', alpha);
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(ef.x - r, ef.y);
        g.lineTo(ef.x + r, ef.y);
        g.moveTo(ef.x, ef.y - r);
        g.lineTo(ef.x, ef.y + r);
        g.stroke();
      } else if (ef.type === 'poison') {
        const r = Math.max(8, (ef.radius || 28) * (0.4 + t * 0.6));
        g.fillStyle = hexToRgba('#62c95d', alpha * 0.24);
        g.beginPath();
        g.arc(ef.x, ef.y, r, 0, Math.PI * 2);
        g.fill();
      } else if (ef.type === 'roar') {
        const r = Math.max(16, (ef.radius || 128) * (0.25 + t * 0.8));
        g.strokeStyle = hexToRgba('#e55347', alpha * 0.85);
        g.lineWidth = 3 * alpha + 0.5;
        g.beginPath();
        g.arc(ef.x, ef.y, r, 0, Math.PI * 2);
        g.stroke();
      } else if (ef.type === 'buff') {
        const r = 14 + t * 24;
        g.strokeStyle = hexToRgba('#f2c863', alpha * 0.75);
        g.lineWidth = 1.8;
        g.beginPath();
        g.arc(ef.x, ef.y, r, 0, Math.PI * 2);
        g.stroke();
      } else if (ef.type === 'merge' || ef.type === 'summon') {
        const r = 14 + t * 34;
        g.strokeStyle = hexToRgba('#f5d07a', alpha * 0.85);
        g.lineWidth = 2.6 * alpha + 0.5;
        g.beginPath();
        g.arc(ef.x, ef.y, r, 0, Math.PI * 2);
        g.stroke();
      }
      g.restore();
    }
  }

  function drawParticlesAndTexts(g) {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const a = Math.max(0, (p.lifeMs / p.maxMs) * p.alpha);
      g.save();
      g.globalAlpha = a;
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(p.x, p.y, Math.max(0.5, p.r), 0, Math.PI * 2);
      g.fill();
      g.restore();
    }

    for (let i = 0; i < floatTexts.length; i++) {
      const f = floatTexts[i];
      const ratio = Math.max(0, f.lifeMs / f.maxMs);
      g.save();
      g.globalAlpha = Math.min(1, ratio * 1.4);
      g.font = (f.bold ? '700 ' : '600 ') + f.size + 'px "Malgun Gothic", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = f.isCrit ? 3 : 2;
      g.strokeStyle = 'rgba(10, 12, 10, 0.85)';
      g.strokeText(f.text, f.x, f.y);
      g.fillStyle = f.color;
      g.fillText(f.text, f.x, f.y);
      g.restore();
    }
  }

  function hexToRgba(hex, alpha) {
    if (!hex || hex[0] !== '#') return 'rgba(232, 180, 69, ' + alpha + ')';
    const clean = hex.slice(1);
    const num = parseInt(clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha.toFixed(3) + ')';
  }

  // ===================== 메인 렌더 =====================
  function render(state, viewCtx) {
    if (!ctx || !state) return;
    const now = performance.now();
    const dtMs = lastRenderNow ? Math.min(50, Math.max(0, now - lastRenderNow)) : 16;
    lastRenderNow = now;
    updateVfx(dtMs, now, state);

    if (bgDirty) rebuildBackground();

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 캔버스 여백 채우기 (밤의 숲 먹색)
    ctx.fillStyle = '#0c110d';
    ctx.fillRect(0, 0, viewW, viewH);

    // 월드 좌표 변환
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    // 1. 배경 (숲/길/둥지)
    ctx.drawImage(bgCanvas, 0, 0);

    // 2. 칸 하이라이트 (합성 가능, 선택 사거리, 드래그 대상)
    drawSlotHighlights(ctx, state, viewCtx, now);

    // 3. 보스 예고 (바닥/칸)
    drawTelegraphs(ctx, state.telegraphs, now);

    // 4. 몬스터 (20칸)
    const dragFrom = viewCtx.dragFromSlot;
    for (let i = 0; i < 20; i++) {
      const unitSlot = state.slots[i];
      let egg = eggAnims[i];
      if (egg && (!unitSlot || (egg.uid !== null && unitSlot.uid !== egg.uid))) {
        delete eggAnims[i];
        egg = null;
      }
      if (egg && (now - egg.startMs) < egg.durMs * 0.72) {
        drawEggHatch(ctx, i, egg, now);
        continue;
      }
      if (unitSlot) {
        const pos = slotCenter(i);
        // 내부 렌더링용 임시 슬롯 인덱스 참조 없이 별도 전달
        const drawObj = {
          id: unitSlot.id,
          tier: unitSlot.tier,
          petrifiedMs: unitSlot.petrifiedMs,
          targetX: unitSlot.targetX,
          targetY: unitSlot.targetY,
          _slotIndex: i
        };
        const alpha = (dragFrom === i && viewCtx.dragging) ? 0.35 : 1;
        drawUnitSprite(ctx, drawObj, pos.x, pos.y, now, alpha);
      }
      if (egg) {
        drawEggHatch(ctx, i, egg, now);
      }
    }

    // 5. 적 (일반 먼저, 보스 마지막)
    if (state.enemies && state.enemies.length > 0) {
      let bossEnemy = null;
      for (let i = 0; i < state.enemies.length; i++) {
        const e = state.enemies[i];
        if (e.isBoss) {
          bossEnemy = e;
        } else {
          drawEnemy(ctx, e, state.boss, now);
        }
      }
      if (bossEnemy) {
        drawEnemy(ctx, bossEnemy, state.boss, now);
      }
    }

    // 6. 코어 전투 이펙트
    drawCoreEffects(ctx, state.effects);

    // 7. 화면 파티클 & 데미지/골드 숫자
    drawParticlesAndTexts(ctx);

    // 8. PC 드래그 고스트
    if (viewCtx.dragging && dragFrom !== null && state.slots[dragFrom]) {
      const u = state.slots[dragFrom];
      const fromPos = slotCenter(dragFrom);
      ctx.save();
      ctx.strokeStyle = 'rgba(235, 184, 86, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(fromPos.x, fromPos.y);
      ctx.lineTo(viewCtx.dragX, viewCtx.dragY);
      ctx.stroke();
      ctx.restore();

      drawUnitSprite(ctx, {
        id: u.id,
        tier: u.tier,
        petrifiedMs: u.petrifiedMs,
        targetX: null,
        targetY: null,
        _slotIndex: -1
      }, viewCtx.dragX, viewCtx.dragY, now, 0.85);
    }

    // 9. 적 80% 초과 위험 비네트
    if (state.enemyLimit > 0 && state.enemies.length > state.enemyLimit * 0.8) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.009);
      ctx.save();
      ctx.strokeStyle = 'rgba(229, 72, 63, ' + (0.22 + pulse * 0.3).toFixed(2) + ')';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, WORLD_W - 8, WORLD_H - 8);
      ctx.restore();
    }

    // 10. 전설/신화 화면 번쩍임
    if (screenFlash) {
      const a = (screenFlash.lifeMs / screenFlash.maxMs) * screenFlash.alpha;
      ctx.save();
      ctx.fillStyle = hexToRgba(screenFlash.color, a);
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);
      ctx.restore();
    }

    ctx.restore();
  }

  // ===================== 초기화 & 좌표 변환 =====================
  function resize() {
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const nextW = Math.max(1, Math.floor(rect.width));
    const nextH = Math.max(1, Math.floor(rect.height));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetCw = Math.max(1, Math.floor(nextW * nextDpr));
    const targetCh = Math.max(1, Math.floor(nextH * nextDpr));

    if (hasSized && nextW === viewW && nextH === viewH && nextDpr === dpr &&
        canvas.width === targetCw && canvas.height === targetCh) {
      return;
    }

    hasSized = true;
    viewW = nextW;
    viewH = nextH;
    dpr = nextDpr;
    canvas.width = targetCw;
    canvas.height = targetCh;

    // 448x384 월드가 항상 100% 보이도록 맞춤
    const pad = 6;
    const availW = Math.max(1, viewW - pad * 2);
    const availH = Math.max(1, viewH - pad * 2);
    scale = Math.min(availW / WORLD_W, availH / WORLD_H);
    offsetX = (viewW - WORLD_W * scale) * 0.5;
    offsetY = (viewH - WORLD_H * scale) * 0.5;
  }

  function clientToWorld(clientX, clientY) {
    if (!canvas) return { x: -1, y: -1 };
    const rect = canvas.getBoundingClientRect();
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    return {
      x: (lx - offsetX) / (scale || 1),
      y: (ly - offsetY) / (scale || 1)
    };
  }

  function worldToSlot(wx, wy) {
    if (wx < GRID_X || wx >= GRID_X + COLS * CELL) return -1;
    if (wy < GRID_Y || wy >= GRID_Y + ROWS * CELL) return -1;
    const c = Math.floor((wx - GRID_X) / CELL);
    const r = Math.floor((wy - GRID_Y) / CELL);
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return -1;
    return r * COLS + c;
  }

  function init(canvasEl) {
    canvas = canvasEl;
    ctx = canvas.getContext('2d');
    loadImages();
    bgDirty = true;
    resize();
  }

  window.MN.Render = {
    WORLD_W: WORLD_W,
    WORLD_H: WORLD_H,
    init: init,
    resize: resize,
    render: render,
    clientToWorld: clientToWorld,
    worldToSlot: worldToSlot,
    triggerEggHatch: triggerEggHatch,
    triggerBurstAtSlot: triggerBurstAtSlot,
    triggerGambleSmoke: triggerGambleSmoke,
    triggerShotRecoil: triggerShotRecoil,
    onHit: onHit,
    onKill: onKill,
    resetEffects: resetEffects
  };
})();
