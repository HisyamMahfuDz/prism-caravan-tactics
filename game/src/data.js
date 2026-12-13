// Prism Caravan: Shardfall Tactics — original data: classes, foes, missions, terrain.
export const W = 1280, H = 800, COLS = 12, ROWS = 9, TILE = 56;
export const BOARD = { x: 24, y: 88 };
export const VERSION = 'v1.1';

export const TERRAIN = {
  '.': { name: 'Glass sand', cost: 1, cover: 0, desc: 'Open ground.' },
  ',': { name: 'Old caravan road', cost: 1, cover: 0, desc: 'Packed road. Fast and exposed.' },
  'f': { name: 'Palm grove', cost: 2, cover: 20, desc: 'Cover: -20% enemy hit, -25% damage taken.' },
  'b': { name: 'Salt brush', cost: 1, cover: 30, desc: 'Hidden: -30% enemy hit, -25% damage taken.' },
  '^': { name: 'High dune', cost: 2, cover: 10, high: true, desc: 'High ground: +1 range, +25% dmg, +10% hit.' },
  '~': { name: 'Oasis water', cost: 99, cover: 0, block: true, desc: 'Too deep to cross.' },
  '#': { name: 'Prism crystal', cost: 99, cover: 0, block: true, desc: 'Impassable crystal. Blocks movement.' },
  't': { name: 'Caravan tent', cost: 2, cover: 20, desc: 'Cover: -20% enemy hit, -25% damage taken.' },
  's': { name: 'Sun shrine', cost: 1, cover: 10, shrine: true, desc: 'Heals a hero standing here for 5 each round.' },
  'r': { name: 'Ruin stones', cost: 2, cover: 20, desc: 'Cover: -20% enemy hit, -25% damage taken.' },
};

export const HEROES = [
  { id:'captain', name:'Safa', role:'Caravan Captain', kind:'melee', hp:34, move:4, range:[1,1], dmg:11, speed:7, color:'#e4572e', accent:'#ffd166', skin:'#b06a3b', hat:'turban', weapon:'scimitar',
    ability:{ name:'Crescent Cleave', cd:3, desc:'Strike every adjacent foe for 9 damage.' }, blurb:'Front-line leader. Holds the road.' },
  { id:'archer', name:'Yara', role:'Dune Archer', kind:'archer', hp:24, move:4, range:[2,3], dmg:10, speed:9, color:'#1b998b', accent:'#f4f1de', skin:'#8a4f2a', hat:'hood', weapon:'bow',
    ability:{ name:'Rain of Quills', cd:3, desc:'Volley a cross of 5 tiles at range 3 for 7 damage.' }, blurb:'Loves high dunes and long sightlines.' },
  { id:'mage', name:'Ilyan', role:'Prism Mage', kind:'mage', hp:22, move:3, range:[1,3], dmg:12, speed:6, color:'#5b5bd6', accent:'#7bf1d3', skin:'#c98a5a', hat:'point', weapon:'staff',
    ability:{ name:'Prism Nova', cd:4, desc:'Blast a 3x3 area at range 3 for 10 damage.' }, blurb:'Bends desert light through cut glass.' },
  { id:'healer', name:'Noor', role:'Oasis Mender', kind:'healer', hp:26, move:4, range:[1,2], dmg:6, speed:8, color:'#f2b705', accent:'#fff3d6', skin:'#a86438', hat:'veil', weapon:'lantern',
    ability:{ name:'Sunwell', cd:3, desc:'Heal every ally within 2 tiles for 12.' }, blurb:'Keeps the caravan breathing.' },
  { id:'scout', name:'Tam', role:'Shard Scout', kind:'scout', hp:27, move:6, range:[1,1], dmg:9, speed:11, color:'#2e933c', accent:'#ffe66d', skin:'#7c4526', hat:'cap', weapon:'daggers',
    ability:{ name:'Mirage Step', cd:3, desc:'Teleport up to 4 tiles, then still act.' }, blurb:'First over every ridge, last to be caught.' },
];

export const FOES = {
  shardling:{ name:'Shardling', hp:16, move:4, range:[1,1], dmg:7, speed:8, color:'#37c8d9', shape:'shard', desc:'Fast crystal skitterer.' },
  husk:{ name:'Salt Husk', hp:24, move:3, range:[1,1], dmg:9, speed:5, color:'#d9c7a7', shape:'husk', desc:'Slow, stubborn, hits hard.' },
  spitter:{ name:'Brine Spitter', hp:18, move:3, range:[2,3], dmg:8, speed:7, color:'#7ac74f', shape:'spitter', desc:'Lobs stinging brine from afar.' },
  lancer:{ name:'Glass Lancer', hp:22, move:5, range:[1,1], dmg:11, speed:10, color:'#ef476f', shape:'lancer', desc:'Charges the weakest hero.' },
  warden:{ name:'Dune Warden', hp:34, move:3, range:[1,1], dmg:12, speed:4, color:'#8d6e63', shape:'warden', desc:'A wall of stone and old banners.' },
  hexer:{ name:'Mirage Hexer', hp:19, move:3, range:[1,3], dmg:10, speed:6, color:'#9b5de5', shape:'hexer', desc:'Folds light into burning darts.' },
  scuttler:{ name:'Crab Scuttler', hp:20, move:5, range:[1,1], dmg:8, speed:9, color:'#f4845f', shape:'crab', desc:'Sideways, snapping, relentless.' },
  acolyte:{ name:'Prism Acolyte', hp:21, move:4, range:[1,2], dmg:9, speed:7, color:'#00bbf9', shape:'acolyte', desc:'Heals its crystal kin.' },
  boss:{ name:'KHARUM, THE SHARDFALL KING', hp:78, move:3, range:[1,2], dmg:15, speed:6, color:'#ff3860', shape:'boss', desc:'Slams a 3x3 area every third round.' },
};

export const MISSIONS = [
  {
    id:0, title:'1 · The Broken Well', place:'Oasis of Nine Palms', par:6, limit:12,
    objective:'Defeat all 8 crystal raiders', reward:'Unlock: Salt Road Ambush',
    story:'The well rope is cut and shardlings nest in the palms. Take the oasis back before dusk.',
    map:[
      '....ff..#...',
      '.b..~~..f.r.',
      '..,~~~,.^...',
      'f..,.,.b..#.',
      '..t.,s,....f',
      '.^..,.,.r...',
      '...b~~..f...',
      '.r..~~..b.t.',
      '....ff...^..',
    ],
    heroes:[[0,4],[1,3],[1,5],[0,2],[2,4]],
    foes:[['shardling',8,1],['shardling',9,3],['husk',8,4],['spitter',10,2],['scuttler',8,6],['shardling',10,5],['husk',9,7],['spitter',11,4]],
  },
  {
    id:1, title:'2 · Salt Road Ambush', place:'The White Causeway', par:7, limit:14,
    objective:'Defeat all 10 ambushers — hold the shrine', reward:'Unlock: Throne of Shards',
    story:'Glass lancers spring from the salt brush. The shrine at the causeway heart mends whoever holds it.',
    map:[
      'b..#....#..b',
      '.^^.,,,.^^..',
      '..f.,~~,.f..',
      '.r..,~~,..r.',
      '....,ss,....',
      '.t..,~~,..t.',
      '..b.,~~,.b..',
      '.^^.,,,.^^..',
      'f..#....#..f',
    ],
    heroes:[[1,4],[0,3],[0,5],[1,6],[2,4]],
    foes:[['lancer',8,2],['lancer',8,6],['shardling',9,4],['hexer',10,1],['warden',9,3],['spitter',10,7],['scuttler',8,4],['acolyte',11,4],['husk',9,5],['shardling',10,3]],
  },
  {
    id:2, title:'3 · Throne of Shards', place:'Kharum’s Glass Court', par:8, limit:16,
    objective:'Shatter KHARUM and his 9 guards', reward:'Campaign complete — caravan legend',
    story:'The Shardfall King has turned the court into a prism maze. Break the throne, free the road.',
    map:[
      '#..f....f..#',
      '.r..^^^^..r.',
      '..b.#..#.b..',
      '.^..~~~~..^.',
      '....~ss~....',
      '.t..~~~~..t.',
      '..f.#..#.f..',
      '.^^..rr..^^.',
      '#...b..b...#',
    ],
    heroes:[[0,4],[1,3],[1,5],[0,6],[2,4]],
    foes:[['boss',9,4],['warden',8,3],['warden',8,5],['hexer',10,2],['hexer',10,6],['lancer',7,4],['acolyte',11,4],['spitter',9,1],['spitter',9,7],['shardling',7,2]],
  },
];
