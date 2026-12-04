(function (root, factory) {
  'use strict';
  const data = factory();
  if (typeof module === 'object' && module.exports) module.exports = data;
  else (root.DG ||= {}).DECOR = data;
})(typeof window === 'object' ? window : null, function () {
  'use strict';

  // 맵별 장식 소품 배치 데이터 (화면 전용)
  // 항목: { key, x, y, w, h, layer, flipX, anim }
  // 네모 = [x - w/2, y - h] ~ [x + w/2, y], 판 = 0~624, 테두리 영역 = -88~712
  // 위·아래 판 밖 소품은 PC 가로 최소 테두리(40 월드 px: -40~0, 624~664) 안에서 잘리지 않도록 배치
  return {
    gate: [
      // 판 안 (귀문·성문 칸 내부 under만 — 지을 수 있는 칸과 겹치지 않음)
      { key: 'prop.grass',   x: 16,  y: 334, w: 26, h: 20, layer: 'under', flipX: false, anim: null },
      { key: 'prop.grass',   x: 608, y: 334, w: 26, h: 20, layer: 'under', flipX: true,  anim: null },

      // 판 밖 좌측 (귀문 바깥 석등·군기·옹기)
      { key: 'prop.flag',    x: -46, y: 168, w: 54, h: 78, layer: 'over',  flipX: false, anim: 'flutter' },
      { key: 'prop.lantern', x: -42, y: 274, w: 48, h: 62, layer: 'over',  flipX: false, anim: 'glow' },
      { key: 'prop.lantern', x: -42, y: 396, w: 48, h: 62, layer: 'over',  flipX: false, anim: 'glow' },
      { key: 'prop.urn',     x: -40, y: 508, w: 46, h: 46, layer: 'over',  flipX: false, anim: null },

      // 판 밖 우측 (성문 바깥 석등 한 쌍·군기 한 쌍)
      { key: 'prop.flag',    x: 668, y: 184, w: 56, h: 82, layer: 'over',  flipX: false, anim: 'flutter' },
      { key: 'prop.lantern', x: 664, y: 280, w: 50, h: 64, layer: 'over',  flipX: false, anim: 'glow' },
      { key: 'prop.lantern', x: 664, y: 392, w: 50, h: 64, layer: 'over',  flipX: true,  anim: 'glow' },
      { key: 'prop.flag',    x: 668, y: 506, w: 56, h: 82, layer: 'over',  flipX: true,  anim: 'flutter' },

      // 판 밖 위·아래 테두리 (-38~-2, 626~662 이내)
      { key: 'prop.grass',   x: 180, y: -2,  w: 54, h: 34, layer: 'over',  flipX: false, anim: null },
      { key: 'prop.grass',   x: 442, y: -2,  w: 54, h: 34, layer: 'over',  flipX: true,  anim: null },
      { key: 'prop.grass',   x: 152, y: 662, w: 56, h: 34, layer: 'over',  flipX: false, anim: null },
      { key: 'prop.urn',     x: 498, y: 662, w: 40, h: 36, layer: 'over',  flipX: true,  anim: null }
    ],

    crossroads: [
      // 판 안 바위 칸 위 (중앙 서낭당 바위 기둥 (5,5)-(5,7)·(6,6) 및 (9,2)·(9,10))
      { key: 'prop.tree',      x: 264, y: 356, w: 46, h: 86, layer: 'over', flipX: false, anim: 'flutter' },
      { key: 'prop.cairn',     x: 312, y: 332, w: 42, h: 40, layer: 'over', flipX: false, anim: null },
      { key: 'prop.cairn',     x: 456, y: 140, w: 42, h: 40, layer: 'over', flipX: true,  anim: null },
      { key: 'prop.lantern',   x: 456, y: 524, w: 40, h: 42, layer: 'over', flipX: false, anim: 'glow' },

      // 판 밖 좌측 (서낭당 고목 + 위아래 장승 한 쌍)
      { key: 'prop.jangseung', x: -44, y: 170, w: 62, h: 86, layer: 'over', flipX: false, anim: null },
      { key: 'prop.tree',      x: -44, y: 360, w: 78, h: 104, layer: 'over', flipX: false, anim: 'flutter' },
      { key: 'prop.jangseung', x: -44, y: 520, w: 62, h: 86, layer: 'over', flipX: true,  anim: null },

      // 판 밖 우측 (성문 앞 석등 한 쌍·돌무더기·장승)
      { key: 'prop.cairn',     x: 666, y: 166, w: 56, h: 48, layer: 'over', flipX: false, anim: null },
      { key: 'prop.lantern',   x: 666, y: 276, w: 50, h: 64, layer: 'over', flipX: false, anim: 'glow' },
      { key: 'prop.lantern',   x: 666, y: 396, w: 50, h: 64, layer: 'over', flipX: true,  anim: 'glow' },
      { key: 'prop.jangseung', x: 666, y: 524, w: 58, h: 80, layer: 'over', flipX: true,  anim: null },

      // 판 밖 위·아래 테두리 (-38~-2, 626~662 이내)
      { key: 'prop.cairn',     x: 312, y: -2,  w: 48, h: 36, layer: 'over', flipX: false, anim: null },
      { key: 'prop.cairn',     x: 312, y: 662, w: 48, h: 36, layer: 'over', flipX: true,  anim: null }
    ],

    river: [
      // 판 안 물길 칸(c=6) — under 갈대만
      { key: 'prop.reeds',   x: 306, y: 44,  w: 34, h: 38, layer: 'under', flipX: false, anim: 'flutter' },
      { key: 'prop.reeds',   x: 318, y: 188, w: 32, h: 36, layer: 'under', flipX: true,  anim: 'flutter' },
      { key: 'prop.reeds',   x: 306, y: 332, w: 32, h: 36, layer: 'under', flipX: false, anim: 'flutter' },
      { key: 'prop.reeds',   x: 318, y: 476, w: 32, h: 36, layer: 'under', flipX: true,  anim: 'flutter' },
      { key: 'prop.reeds',   x: 306, y: 620, w: 34, h: 38, layer: 'under', flipX: false, anim: 'flutter' },

      // 판 안 바위 칸 (3,4)·(9,8)
      { key: 'prop.grass',   x: 168, y: 236, w: 40, h: 36, layer: 'over',  flipX: false, anim: null },
      { key: 'prop.grass',   x: 456, y: 428, w: 40, h: 36, layer: 'over',  flipX: true,  anim: null },

      // 판 밖 위·아래 물길 상·하류 나룻배와 강변 갈대 (-38~-2, 626~662 이내)
      { key: 'prop.boat',    x: 312, y: -2,  w: 72, h: 36, layer: 'over',  flipX: false, anim: null },
      { key: 'prop.reeds',   x: 224, y: -2,  w: 44, h: 36, layer: 'over',  flipX: false, anim: 'flutter' },
      { key: 'prop.reeds',   x: 400, y: -2,  w: 44, h: 36, layer: 'over',  flipX: true,  anim: 'flutter' },
      { key: 'prop.boat',    x: 312, y: 662, w: 72, h: 36, layer: 'over',  flipX: true,  anim: null },
      { key: 'prop.reeds',   x: 224, y: 662, w: 44, h: 36, layer: 'over',  flipX: false, anim: 'flutter' },
      { key: 'prop.reeds',   x: 402, y: 662, w: 44, h: 36, layer: 'over',  flipX: true,  anim: 'flutter' },

      // 판 밖 좌·우 여백
      { key: 'prop.reeds',   x: -44, y: 220, w: 54, h: 64, layer: 'over',  flipX: false, anim: 'flutter' },
      { key: 'prop.grass',   x: -42, y: 460, w: 54, h: 42, layer: 'over',  flipX: false, anim: null },
      { key: 'prop.reeds',   x: 666, y: 260, w: 56, h: 64, layer: 'over',  flipX: true,  anim: 'flutter' },
      { key: 'prop.lantern', x: 666, y: 544, w: 48, h: 62, layer: 'over',  flipX: false, anim: 'glow' }
    ],

    ridge: [
      // 판 안 바위 성벽 칸 위 (r=4, r=8 행 내부)
      { key: 'prop.cairn',  x: 72,  y: 236, w: 42, h: 40, layer: 'over', flipX: false, anim: null },
      { key: 'prop.cairn',  x: 552, y: 236, w: 42, h: 40, layer: 'over', flipX: true,  anim: null },
      { key: 'prop.grass',  x: 168, y: 428, w: 42, h: 34, layer: 'over', flipX: false, anim: null },
      { key: 'prop.grass',  x: 456, y: 428, w: 42, h: 34, layer: 'over', flipX: true,  anim: null },

      // 판 밖 좌·우 봉수대(연기)와 성벽 옆 소품
      { key: 'prop.beacon', x: -46, y: 180, w: 70, h: 82, layer: 'over', flipX: false, anim: 'smoke' },
      { key: 'prop.cairn',  x: -44, y: 384, w: 54, h: 46, layer: 'over', flipX: false, anim: null },
      { key: 'prop.flag',   x: -46, y: 506, w: 54, h: 78, layer: 'over', flipX: false, anim: 'flutter' },
      { key: 'prop.beacon', x: 670, y: 180, w: 70, h: 82, layer: 'over', flipX: true,  anim: 'smoke' },
      { key: 'prop.flag',   x: 668, y: 396, w: 54, h: 78, layer: 'over', flipX: true,  anim: 'flutter' },
      { key: 'prop.grass',  x: 668, y: 516, w: 54, h: 38, layer: 'over', flipX: true,  anim: null },

      // 판 밖 위·아래 (-38~-2, 626~662 이내)
      { key: 'prop.cairn',  x: 176, y: -2,  w: 48, h: 36, layer: 'over', flipX: false, anim: null },
      { key: 'prop.grass',  x: 446, y: -2,  w: 54, h: 34, layer: 'over', flipX: true,  anim: null },
      { key: 'prop.cairn',  x: 156, y: 662, w: 48, h: 36, layer: 'over', flipX: false, anim: null },
      { key: 'prop.grass',  x: 472, y: 662, w: 54, h: 34, layer: 'over', flipX: true,  anim: null }
    ]
  };
});
