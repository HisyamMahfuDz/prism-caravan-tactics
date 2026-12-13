// Headless autotest for Prism Caravan v1.1 pure logic (tactics.js).
// Run: node tests/autotactics.mjs
import { forecast, planIntent, planStillLegal, isFlanked, refractionTarget,
  applyBurn, UPGRADES, upgradeBonuses } from '../game/src/tactics.js';
import { TERRAIN } from '../game/src/data.js';

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name); } };

// tiny board: plain sand, one high dune, one cover tile
const grid = [
  '............',
  '....^.......',
  '.....f......',
  '............',
  '............',
];
const terrainAt = (x, y) => TERRAIN[(grid[y] && grid[y][x]) || '.'];
const unit = (o) => ({ dead:false, status:{}, range:[1,1], move:4, dmg:10, hp:20, maxHp:20, ...o });

// --- forecast exactness & modifiers ---
{
  const att = unit({ name:'Safa', side:'hero', x:4, y:3 });
  const def = unit({ name:'Shardling', side:'foe', x:5, y:3, hp:16, maxHp:16 });
  const ally = unit({ name:'Tam', side:'hero', x:6, y:3 });
  const fc = forecast(att, def, { terrainAt, units:[att, def, ally] });
  ok('flank detected opposite ally', isFlanked(att, def, [att, def, ally]));
  ok('flank forecast +50% exact', fc.dmg === 15 && fc.mods.some(m => m.label.includes('FLANK')));
  ok('forecast hpAfter/KO math', fc.hpAfter === 1 && !fc.ko);
  def.hp = 15;
  ok('KO flagged at exact lethal', forecast(att, def, { terrainAt, units:[att, def, ally] }).ko);
  const noFlank = forecast(att, def, { terrainAt, units:[att, def] });
  ok('no flank without opposite ally', noFlank.dmg === 10);
}
{
  const att = unit({ name:'Yara', side:'hero', kind:'archer', x:4, y:1, range:[2,3] }); // on dune
  const def = unit({ name:'Husk', side:'foe', x:5, y:2, hp:24, maxHp:24 });          // in palms
  const fc = forecast(att, def, { terrainAt, units:[att, def] });
  ok('high+cover net forecast', fc.dmg === Math.round(10 * 1.25 * 0.75));
  ok('mods listed for UI', fc.mods.length === 2);
  ok('hit% includes cover/high', fc.hit === 86 - 20 + 10);
}
{
  const boss = unit({ name:'KHARUM', side:'foe', boss:true, x:5, y:3, hp:78, maxHp:78 });
  const att = unit({ name:'Safa', side:'hero', x:4, y:3, dmg:11 });
  ok('boss armour -2 in forecast', forecast(att, boss, { terrainAt, units:[att, boss] }).dmg === 9);
}

// --- prism refraction ---
{
  const mage = unit({ name:'Ilyan', side:'hero', kind:'mage', id:'mage', x:2, y:3, range:[1,3], dmg:12 });
  const first = unit({ name:'A', side:'foe', x:4, y:3, hp:16, maxHp:16 });
  const second = unit({ name:'B', side:'foe', x:6, y:3, hp:16, maxHp:16 });
  const units = [mage, first, second];
  ok('refraction finds foe in line', refractionTarget(mage, first, units) === second);
  const fc = forecast(mage, first, { terrainAt, units });
  ok('refraction forecast half damage', fc.refract && fc.refract.dmg === 6);
  const melee = unit({ name:'Safa', side:'hero', kind:'melee', x:3, y:3 });
  ok('melee does not refract', refractionTarget(melee, first, units) === null);
  const blocker = unit({ name:'Tam', side:'hero', x:5, y:3 });
  ok('friendly body stops beam', refractionTarget(mage, first, [...units, blocker]) === null);
}

// --- enemy intent planning: kill > wounded > healer, kiting, telegraph legality ---
function tilesAround(u, move) {
  const out = [];
  for (let y = 0; y < 9; y++) for (let x = 0; x < 12; x++)
    if (Math.abs(x-u.x)+Math.abs(y-u.y) <= move && !(x===u.x&&y===u.y)) out.push({x,y,cost:Math.abs(x-u.x)+Math.abs(y-u.y)});
  return out;
}
{
  const lancer = unit({ name:'Lancer', side:'foe', type:'lancer', x:6, y:3, move:5, dmg:11 });
  const weak = unit({ name:'Tam', side:'hero', id:'scout', x:4, y:3, hp:6, maxHp:27 });
  const tank = unit({ name:'Safa', side:'hero', id:'captain', x:5, y:3, hp:34, maxHp:34 });
  const units = [lancer, weak, tank];
  const plan = planIntent(lancer, { heroes:[weak,tank], foes:[lancer], units,
    tiles:tilesAround(lancer,5), terrainAt, round:1 });
  ok('AI takes the kill', plan.kind==='attack' && plan.target===weak && plan.ko);
  ok('plan legal while target lives', planStillLegal(plan, units));
  weak.dead = true;
  ok('spoiled plan detected', !planStillLegal(plan, units));
}
{
  const spitter = unit({ name:'Spitter', side:'foe', type:'spitter', x:5, y:3, move:3, range:[2,3], dmg:8 });
  const hero = unit({ name:'Safa', side:'hero', x:4, y:3, hp:34, maxHp:34 });
  const plan = planIntent(spitter, { heroes:[hero], foes:[spitter], units:[spitter,hero],
    tiles:tilesAround(spitter,3), terrainAt, round:1 });
  ok('ranged foe kites out of adjacency', plan.dest && Math.abs(plan.dest.x-hero.x)+Math.abs(plan.dest.y-hero.y) >= 2);
}
{
  const acolyte = unit({ name:'Acolyte', side:'foe', type:'acolyte', x:6, y:3, range:[1,2] });
  const wounded = unit({ name:'Warden', side:'foe', x:7, y:3, hp:8, maxHp:34 });
  const hero = unit({ name:'Safa', side:'hero', x:3, y:3 });
  const plan = planIntent(acolyte, { heroes:[hero], foes:[acolyte,wounded], units:[acolyte,wounded,hero],
    tiles:tilesAround(acolyte,4), terrainAt, round:1 });
  ok('acolyte telegraphs heal', plan.kind==='heal' && plan.target===wounded);
}
{
  const boss = unit({ name:'KHARUM', side:'foe', type:'boss', boss:true, x:6, y:3, hp:78, maxHp:78, range:[1,2], dmg:15 });
  const hero = unit({ name:'Safa', side:'hero', x:5, y:3 });
  const plan = planIntent(boss, { heroes:[hero], foes:[boss], units:[boss,hero],
    tiles:tilesAround(boss,3), terrainAt, round:3 });
  ok('boss slam telegraphed round 3 with 3x3', plan.kind==='slam' && plan.tiles.length===9);
  const plan2 = planIntent(boss, { heroes:[hero], foes:[boss], units:[boss,hero],
    tiles:tilesAround(boss,3), terrainAt, round:2 });
  ok('no slam telegraph round 2', plan2.kind!=='slam');
}

// --- status + upgrades ---
{
  const u = unit({}); applyBurn(u, 2); applyBurn(u, 1);
  ok('burn keeps longest duration', u.status.burn === 2);
  ok('upgrade bonuses stack by id', upgradeBonuses(['vitality','edge']).hp===5
    && upgradeBonuses(['vitality','edge']).dmg===2 && upgradeBonuses([]).move===0);
  ok('three upgrade choices', UPGRADES.length===3);
}

// --- full-battle sim: planner never stalls, someone wins ---
{
  const heroes = [0,1,2].map(i => unit({ name:'H'+i, side:'hero', x:1, y:2+i*2, hp:26, maxHp:26, dmg:10 }));
  const foes = [0,1].map(i => unit({ name:'F'+i, side:'foe', x:6, y:3+i*2, hp:16, maxHp:16, dmg:7 }));
  const units = [...heroes, ...foes];
  let rounds = 0;
  while (heroes.some(h=>!h.dead) && foes.some(f=>!f.dead) && rounds < 30) {
    rounds++;
    for (const h of heroes.filter(h=>!h.dead)) {
      const plan = planIntent({ ...h, side:'foe' }, { heroes: foes.filter(f=>!f.dead), foes: heroes,
        units, tiles: tilesAround(h, h.move), terrainAt, round: rounds });
      if (plan && plan.dest) { h.x = plan.dest.x; h.y = plan.dest.y; }
      if (plan && plan.kind==='attack' && plan.target) {
        plan.target.hp -= plan.dmg; if (plan.target.hp<=0) plan.target.dead = true;
      }
    }
    for (const f of foes.filter(f=>!f.dead)) {
      const plan = planIntent(f, { heroes: heroes.filter(h=>!h.dead), foes, units,
        tiles: tilesAround(f, f.move), terrainAt, round: rounds });
      if (plan && plan.dest) { f.x = plan.dest.x; f.y = plan.dest.y; }
      if (plan && plan.kind==='attack' && plan.target) {
        plan.target.hp -= plan.dmg; if (plan.target.hp<=0) plan.target.dead = true;
      }
    }
  }
  ok('sim battle terminates with a winner', rounds < 30 && (heroes.every(h=>h.dead) || foes.every(f=>f.dead)));
  console.log('sim rounds:', rounds, 'heroes left:', heroes.filter(h=>!h.dead).length);
}

console.log(`\n${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
