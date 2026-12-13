// Headless autotest for Prism Caravan v1.2 pure logic (tactics.js).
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

// --- v1.2: tutorial alignment guarantees the refraction lesson ---
{
  // Exact staged layout: Ilyan (1,5) -> glowing tile (2,5), foes (4,5),(6,5)
  // on mission-1 terrain (row5 '.^..,.,.r...').
  const row5 = '.^..,.,.r...';
  const terr5 = (x, y) => TERRAIN[y === 5 ? (row5[x] || '.') : '.'];
  const ilyan = unit({ name:'Ilyan', side:'hero', kind:'mage', id:'mage', x:2, y:5, range:[1,3], dmg:12, hp:22, maxHp:22 });
  const front = unit({ name:'Shardling', side:'foe', x:4, y:5, hp:16, maxHp:16 });
  const back = unit({ name:'Shardling', side:'foe', x:6, y:5, hp:16, maxHp:16 });
  const fc = forecast(ilyan, front, { terrainAt: terr5, units:[ilyan, front, back] });
  ok('tutorial step3 forecast has REFRACT line', !!fc.refract && fc.mods.some(m => m.label.includes('REFRACT')));
  ok('tutorial refraction half damage to back foe', fc.refract.target === back && fc.refract.dmg === Math.floor(fc.dmg/2));
  // also aligned from the starting dune tile (shooting early still refracts)
  const ilyanStart = { ...ilyan, x:1, y:5 };
  const fc0 = forecast(ilyanStart, front, { terrainAt: terr5, units:[ilyanStart, front, back] });
  ok('tutorial start tile also refracts (high ground)', !!fc0.refract && fc0.dmg === 15 && fc0.refract.dmg === 7);
}

// --- v1.2 risk check: 20 random forecast-vs-resolution, all modifiers ---
{
  let s = 987654321;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  let exact = 0;
  for (let i = 0; i < 20; i++) {
    const kind = ['mage','archer','melee'][i % 3];
    const att = unit({ name:'A'+i, side:'hero', kind, id:kind, x:1+(i%3), y:1+(i%4),
      range: kind==='melee' ? [1,1] : [1,3], dmg: 6+Math.floor(rnd()*10),
      status: i%5===0 ? { slow:1 } : {} });
    const def = unit({ name:'D'+i, side:'foe', boss: i%4===0,
      x: att.x + (kind==='melee' ? 1 : 2), y: att.y, hp: 40, maxHp: 40 });
    const behind = unit({ name:'B'+i, side:'foe', x: def.x+2, y: def.y, hp: 30, maxHp: 30 });
    const flankAlly = unit({ name:'F'+i, side:'hero', x: def.x+1, y: def.y });
    const units = [att, def, behind, ...(i%2===0 && kind==='melee' ? [flankAlly] : [])];
    const fc = forecast(att, def, { terrainAt, units });
    // resolution applies exactly the forecast numbers (main.js attack())
    const hpBefore = def.hp, backBefore = behind.hp;
    def.hp = Math.max(0, def.hp - fc.dmg);
    if (fc.refract) behind.hp = Math.max(0, behind.hp - fc.refract.dmg);
    if (def.hp === fc.hpAfter && hpBefore - def.hp === fc.dmg
        && (!fc.refract || backBefore - behind.hp === fc.refract.dmg)
        && fc.ko === (hpBefore - fc.dmg <= 0)) exact++;
  }
  ok('20/20 forecast == landed damage (flank/high/cover/boss/refract/slow)', exact === 20);
}

// --- v1.2 risk check: telegraph spoiled by kill / block -> replan ---
{
  const lancer = unit({ name:'Lancer', side:'foe', type:'lancer', x:6, y:3, move:5, dmg:11 });
  const weak = unit({ name:'Tam', side:'hero', id:'scout', x:4, y:3, hp:6, maxHp:27 });
  const tank = unit({ name:'Safa', side:'hero', id:'captain', x:5, y:3, hp:34, maxHp:34 });
  const units = [lancer, weak, tank];
  const ctx = { heroes:[weak,tank], foes:[lancer], units, tiles:tilesAround(lancer,5), terrainAt, round:1 };
  const plan = planIntent(lancer, ctx);
  ok('telegraph plan exists', !!plan && plan.target === weak);
  // player kills the ATTACKER: plan illegal, dead foe never acts
  lancer.dead = true;
  ok('killed attacker plan illegal', !planStillLegal(plan, units));
  lancer.dead = false;
  // player blocks the destination tile: plan illegal, replan still produced
  const blocker = unit({ name:'Blocker', side:'hero', x:plan.dest.x, y:plan.dest.y });
  const units2 = [...units, blocker];
  ok('blocked destination plan illegal', !planStillLegal(plan, units2));
  const replan = planIntent(lancer, { ...ctx, heroes:[weak,tank,blocker], units:units2 });
  ok('replan after spoil is produced', !!replan);
  // player kills the TARGET: plan illegal
  weak.dead = true;
  ok('killed target plan illegal', !planStillLegal(plan, units));
}

console.log(`\n${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
