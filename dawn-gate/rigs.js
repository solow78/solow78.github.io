(function (root, factory) {
  'use strict';
  const data = factory();
  if (typeof module === 'object' && module.exports) module.exports = data;
  else (root.DG ||= {}).RIGS = data;
})(typeof window === 'object' ? window : null, function () {
  'use strict';

  return {
    'boss.boss_fox': {
      size: 384,
      parts: [
        { id: 'tails', key: 'rig.boss_fox.tails', x: 28, y: 46, w: 307, h: 292, pivot: [159, 240] },
        { id: 'body', key: 'rig.boss_fox.body', x: 85, y: 185, w: 271, h: 149, pivot: [199, 268] },
        { id: 'head', key: 'rig.boss_fox.head', x: 215, y: 151, w: 127, h: 131, pivot: [277, 263] },
      ]
    },
    'boss.boss_reaper': {
      size: 384,
      parts: [
        { id: 'hem', key: 'rig.boss_reaper.hem', x: 102, y: 187, w: 180, h: 169, pivot: [218, 193] },
        { id: 'body', key: 'rig.boss_reaper.body', x: 109, y: 29, w: 168, h: 240, pivot: [218, 177] },
        { id: 'sleeve', key: 'rig.boss_reaper.sleeve', x: 179, y: 95, w: 95, h: 136, pivot: [199, 137] },
        { id: 'hat', key: 'rig.boss_reaper.hat', x: 144, y: 28, w: 128, h: 50, pivot: [218, 66] },
      ]
    },
    'boss.boss_plague': {
      size: 384,
      parts: [
        { id: 'miasma', key: 'rig.boss_plague.miasma', x: 42, y: 28, w: 179, h: 142, pivot: [157, 112] },
        { id: 'body', key: 'rig.boss_plague.body', x: 41, y: 51, w: 238, h: 305, pivot: [176, 167] },
        { id: 'arm', key: 'rig.boss_plague.arm', x: 188, y: 106, w: 154, h: 143, pivot: [205, 153] },
        { id: 'head', key: 'rig.boss_plague.head', x: 175, y: 28, w: 127, h: 102, pivot: [220, 109] },
      ]
    },
    'boss.boss_dokkaebi': {
      size: 384,
      parts: [
        { id: 'body', key: 'rig.boss_dokkaebi.body', x: 28, y: 32, w: 328, h: 319, pivot: [204, 205] },
        { id: 'head', key: 'rig.boss_dokkaebi.head', x: 186, y: 38, w: 146, h: 143, pivot: [252, 138] },
        { id: 'arm', key: 'rig.boss_dokkaebi.arm', x: 28, y: 34, w: 201, h: 161, pivot: [204, 153] },
      ]
    },
    'enemy.crow': {
      size: 256,
      parts: [
        { id: 'wing_back', key: 'rig.crow.wing_back', x: 18, y: 31, w: 123, h: 178, pivot: [109, 124] },
        { id: 'body', key: 'rig.crow.body', x: 41, y: 95, w: 190, h: 129, pivot: [127, 133] },
        { id: 'wing_front', key: 'rig.crow.wing_front', x: 134, y: 119, w: 104, h: 104, pivot: [154, 131] },
      ]
    },
    'enemy.healer': {
      size: 256,
      parts: [
        { id: 'ribbon', key: 'rig.healer.ribbon', x: 31, y: 18, w: 93, h: 79, pivot: [107, 39] },
        { id: 'body', key: 'rig.healer.body', x: 28, y: 18, w: 165, h: 220, pivot: [124, 134] },
        { id: 'fan', key: 'rig.healer.fan', x: 143, y: 30, w: 85, h: 63, pivot: [185, 77] },
      ]
    },
    'enemy.clone': {
      size: 256,
      parts: [
        { id: 'tail', key: 'rig.clone.tail', x: 22, y: 102, w: 127, h: 136, pivot: [104, 139] },
        { id: 'body', key: 'rig.clone.body', x: 58, y: 18, w: 175, h: 144, pivot: [140, 103] },
      ]
    },
  };
});
