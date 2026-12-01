// 도치의 숲 — 에셋 목록 (팀장 관리). 파일이 없어도 게임은 도형·이모지로 그린다.
// 배경·장식·소리: Patch 무료 에셋 (CREDITS.md 참고). 캐릭터·아이템: codex 내장 image_gen 그림 (assets/art/).
window.DF_ASSETS = {
  images: {
    grass: 'assets/grass.png',
    bush: 'assets/bush.png',
    tree: 'assets/tree.png',
    mushroom: 'assets/mushroom.png',
    // flower, stump: 화풍에 맞는 무료 그림이 없어 비워 둠 (화면이 도형으로 그림)
    player: 'assets/art/player.png',
    'enemy.bag': 'assets/art/enemy_bag.png',
    'enemy.can': 'assets/art/enemy_can.png',
    'enemy.bottle': 'assets/art/enemy_bottle.png',
    'enemy.cap': 'assets/art/enemy_cap.png',
    'enemy.oil': 'assets/art/enemy_oil.png',
    'enemy.foam': 'assets/art/enemy_foam.png',
    'boss.boss_tire': 'assets/art/boss_boss_tire.png',
    'boss.boss_net': 'assets/art/boss_boss_net.png',
    'boss.boss_smog': 'assets/art/boss_boss_smog.png',
    quill: 'assets/art/quill.png',
    leaf: 'assets/art/leaf.png',
    acorn: 'assets/art/acorn.png',
    dew: 'assets/art/dew.png',
    chest: 'assets/art/chest.png'
  },
  sounds: {
    bgm: 'assets/bgm.ogg',
    hit: 'assets/hit.ogg',
    kill: 'assets/kill.ogg',
    pickup: 'assets/pickup.ogg',
    levelup: 'assets/levelup.ogg',
    boss: 'assets/boss.ogg',
    hurt: 'assets/hurt.ogg',
    evolve: 'assets/evolve.ogg',
    chest: 'assets/chest.ogg',
    won: 'assets/won.ogg',
    lost: 'assets/lost.ogg'
  }
};
