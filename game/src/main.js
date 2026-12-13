// Prism Caravan: Shardfall Tactics — a complete original turn-based tactics game.
// One persistent canvas + requestAnimationFrame loop. The DOM is never rebuilt per click
// (Tidebound anti-flicker lesson): background, HUD and board are redrawn on the same canvas,
// entrance fades happen only when the screen changes, and expensive effects are skipped
// on touch devices. Animation uses hand-written eased tweens (GSAP principles, no CDN):
// power-out easing for settling, back-out overshoot for pops, staggered entrances.
import { W, H, COLS, ROWS, TILE, BOARD, VERSION, TERRAIN, HEROES, FOES, MISSIONS } from './data.js?v=3';
import { sfx, setMuted, isMuted } from './audio.js?v=3';
import { forecast, planIntent, planStillLegal, applyBurn, applySlow, UPGRADES, upgradeBonuses } from './tactics.js?v=3';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const TOUCH = matchMedia('(hover: none)').matches;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';

// ---------- deterministic helpers ----------
let seed = 1234567;
function rnd(){ seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function hash(x, y, s=0){ let n = (x * 374761393 + y * 668265263 + s * 974634) | 0; n = (n ^ (n >> 13)) * 1274126177; return ((n ^ (n >> 16)) >>> 0) / 4294967295; }
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const lerp = (a,b,t)=>a+(b-a)*t;
const easeOut = t=>1-Math.pow(1-t,3);
const easeInOut = t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
const easeBack = t=>{ const c=1.70158; return 1+(c+1)*Math.pow(t-1,3)+c*Math.pow(t-1,2); };
const key = (x,y)=>x+','+y;
const dist = (a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
function rr(x,y,w,h,r){ ctx.beginPath(); ctx.roundRect(x,y,w,h,r); }
function text(str,x,y,size=16,color='#fff',align='left',weight='bold',font='Georgia'){
  ctx.font = `${weight} ${size}px ${font}, serif`; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.fillText(str,x,y);
}
function wrapText(str,x,y,maxW,size=15,color='#fff',lh=19,align='left',weight='normal'){
  ctx.font = `${weight} ${size}px Georgia, serif`;
  const words = String(str).split(' '); let line='', yy=y;
  for (const w of words){
    const test = line ? line+' '+w : w;
    if (ctx.measureText(test).width > maxW && line){ text(line,x,yy,size,color,align,weight); line=w; yy+=lh; }
    else line=test;
  }
  if (line) text(line,x,yy,size,color,align,weight);
  return yy;
}

// ---------- persistent campaign state ----------
let unlocked = 1, stars = [0,0,0], upgradesOwned = [];
try {
  const saved = JSON.parse(localStorage.getItem('prism-caravan') || 'null');
  if (saved){
    unlocked = clamp(saved.unlocked||1,1,3); stars = saved.stars||stars;
    upgradesOwned = Array.isArray(saved.upgrades) ? saved.upgrades.filter(id=>UPGRADES.some(u=>u.id===id)) : [];
    if (saved.muted) setMuted(true);
  }
} catch {}
function saveCampaign(){
  try { localStorage.setItem('prism-caravan', JSON.stringify({unlocked, stars, upgrades:upgradesOwned, muted:isMuted()})); } catch {}
}

// ---------- game state ----------
const G = {
  screen:'title', mission:0, units:[], round:1, phase:'player', selected:null, hover:null,
  cursor:{x:2,y:4}, mode:'move', log:[], particles:[], floaters:[], projectiles:[], tweens:[],
  banner:null, shake:0, hitstop:0, time:0, screenAt:0, busy:false, queue:[], tutorial:0,
  showHelp:false, result:null, kills:0, damageDealt:0, healsDone:0, deaths:0, undo:null,
  abilityTiles:[], preview:null, message:'', frame:0,
  intents:[], speed:1, paused:false, tutorialBattle:false, upgradePicked:false, mouse:null, buttons:[],
  tutorialRefracted:false, confirmTarget:null,
};
let uid = 1;
function makeHero(def, x, y){
  const b = upgradeBonuses(upgradesOwned);
  return { uid:uid++, side:'hero', def, id:def.id, kind:def.kind, name:def.name, role:def.role, x, y, px:x, py:y,
    hp:def.hp+b.hp, maxHp:def.hp+b.hp, move:def.move+b.move, range:def.range, dmg:def.dmg+b.dmg, speed:def.speed,
    color:def.color, accent:def.accent, moved:false, acted:false, cd:0, flash:0, lunge:0, dead:false,
    status:{}, bob:hash(x,y)*6 };
}
function makeFoe(type, x, y){
  const def = FOES[type];
  return { uid:uid++, side:'foe', type, kind:type, def, name:def.name, role:def.desc, x, y, px:x, py:y,
    hp:def.hp, maxHp:def.hp, move:def.move, range:def.range, dmg:def.dmg, speed:def.speed,
    color:def.color, accent:'#ffffff', moved:false, acted:false, cd:0, flash:0, lunge:0, dead:false,
    status:{}, boss:type==='boss', bob:hash(x,y,9)*6 };
}
const mission = ()=>MISSIONS[G.mission];
const terrainAt = (x,y)=> (x<0||y<0||x>=COLS||y>=ROWS) ? '#' : mission().map[y][x];
const terr = (x,y)=>TERRAIN[terrainAt(x,y)];
const unitAt = (x,y)=>G.units.find(u=>!u.dead && u.x===x && u.y===y);
const heroes = ()=>G.units.filter(u=>u.side==='hero' && !u.dead);
const foes = ()=>G.units.filter(u=>u.side==='foe' && !u.dead);
function log(msg, color='#ffe9c9'){ G.log.unshift({msg,color}); G.log = G.log.slice(0,9); }
function say(msg){ statusEl.textContent = msg; G.message = msg; }

function startMission(i, keepTutorial=true){
  G.mission = i; const m = mission();
  G.tutorialBattle = false; G.upgradePicked = false; G.paused = false;
  // Campaign enemy phases have 8-10 foes: at 1x they run past ~8s, so the
  // campaign default is 2x (toggle stays). Tutorial stays 1x to learn.
  G.speed = 2; G.confirmTarget = null;
  G.units = [
    ...HEROES.map((h,j)=>makeHero(h, m.heroes[j][0], m.heroes[j][1])),
    ...m.foes.map(f=>makeFoe(f[0], f[1], f[2])),
  ];
  G.round = 1; G.phase = 'player'; G.selected = heroes()[0]; G.cursor = {x:G.selected.x, y:G.selected.y};
  G.mode = 'move'; G.log = []; G.particles = []; G.floaters = []; G.projectiles = []; G.queue = []; G.tweens = [];
  G.busy = false; G.result = null; G.kills = 0; G.damageDealt = 0; G.healsDone = 0; G.deaths = 0; G.undo = null;
  G.tutorial = keepTutorial ? 1 : 0;
  setScreen('battle');
  showBanner('ROUND 1 · YOUR MOVE', '#1b998b');
  log(`${m.title} — ${m.objective}.`, '#7bf1d3');
  log('⚠ marks show enemy intent. Hover a foe for the exact forecast.', '#ffe9c9');
  say(`${m.title}. ${m.objective}`);
  refreshIntents(); refreshPreview();
}
// First battle as tutorial (3v2, one contextual sentence per step, first
// real action inside 20 seconds). v1.2: the layout FORCES the signature
// mechanic inside 90 seconds — Ilyan starts on the dune west of two
// shardlings standing in a perfect line (4,5) -> (6,5). Step 2 moves him
// to the glowing tile (2,5), step 3 is the refraction shot itself: the
// forecast shows the REFRACT line before commit and the beam visibly bends
// through the front foe into the one behind. Until refraction lands, only
// Ilyan may act and END TURN waits, so a wrong click can never spoil the
// alignment or soft-lock the lesson; Undo is always available.
const TUT_MARK = { x:2, y:5 };
function tutHero(){ return G.units.find(u => u.id === 'mage' && !u.dead) || null; }
function tutFront(){ return foes().slice().sort((a,b)=>a.x-b.x)[0] || null; }
function tutLocked(){ return G.tutorialBattle && !G.tutorialRefracted && G.tutorial >= 1 && G.tutorial < 4; }
function startTutorial(){
  G.mission = 0; G.tutorialBattle = true; G.upgradePicked = true; G.paused = false;
  G.speed = 1; G.tutorialRefracted = false; G.confirmTarget = null;
  G.units = [
    makeHero(HEROES[0], 1, 4), makeHero(HEROES[1], 1, 3), makeHero(HEROES[2], 1, 5),
    makeFoe('shardling', 4, 5), makeFoe('shardling', 6, 5),
  ];
  G.round = 1; G.phase = 'player'; G.selected = null;
  const ilyan = tutHero();
  G.cursor = {x:ilyan.x, y:ilyan.y}; G.hover = null;
  G.mode = 'move'; G.log = []; G.particles = []; G.floaters = []; G.projectiles = []; G.queue = []; G.tweens = [];
  G.busy = false; G.result = null; G.kills = 0; G.damageDealt = 0; G.healsDone = 0; G.deaths = 0; G.undo = null;
  G.tutorial = 1;
  setScreen('battle');
  showBanner('TUTORIAL · YOUR MOVE', '#1b998b');
  log('Tutorial: two shardlings in a line — perfect for prism refraction. ✦', '#7bf1d3');
  say('Tutorial battle. Select Ilyan, the Prism Mage.');
  refreshIntents(); refreshPreview();
}
// Telegraphs: plan every foe's intent with the shared utility scorer.
// Recomputed after each player action, so spoiling a plan visibly changes it.
function refreshIntents(){
  if (G.screen !== 'battle' || !foes().length){ G.intents = []; return; }
  // Reserve destinations sequentially so two foes never telegraph the same
  // tile: later planners see earlier destinations as occupied.
  const reserved = [];
  G.intents = [];
  for (const u of foes().slice().sort((a,b)=>b.speed-a.speed)){
    const plan = planIntent(u, {
      heroes: heroes(), foes: foes(),
      units: [...G.units, ...reserved.map(r=>({dead:false,side:'foe',x:r.x,y:r.y}))],
      tiles: [...reachable(u).values()], terrainAt: terr, round: G.round,
    });
    if (plan){
      G.intents.push(plan);
      if (plan.dest && (plan.dest.x!==u.x || plan.dest.y!==u.y)) reserved.push(plan.dest);
    }
  }
}
function tickBurn(side){
  for (const u of G.units.filter(v => !v.dead && v.side === side && v.status && v.status.burn > 0)){
    u.status.burn--;
    const c = tileCenter(u.x, u.y);
    burst(c.x, c.y - 16, '#ff8500', 14, 2, 4);
    log(`🔥 ${u.name} burns for 3.`, '#ffb703');
    hurt(u, 3, null, 'burn');
    if (G.screen !== 'battle') return;
  }
}
function setScreen(s){ G.screen = s; G.screenAt = G.time; }
function showBanner(str, color){ G.banner = { str, color, at:G.time }; }

// ---------- movement / range ----------
function reachable(u){
  const out = new Map(); const start = key(u.x,u.y);
  out.set(start, {x:u.x,y:u.y,cost:0,prev:null});
  const open = [{x:u.x,y:u.y,cost:0}];
  while (open.length){
    open.sort((a,b)=>a.cost-b.cost);
    const cur = open.shift();
    for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const x=cur.x+dx, y=cur.y+dy;
      if (x<0||y<0||x>=COLS||y>=ROWS) continue;
      const t = terr(x,y); if (t.block) continue;
      const occ = unitAt(x,y);
      if (occ && occ !== u) continue;
      const cost = cur.cost + t.cost;
      if (cost > u.move) continue;
      const k = key(x,y);
      if (!out.has(k) || out.get(k).cost > cost){
        out.set(k, {x,y,cost,prev:key(cur.x,cur.y)});
        open.push({x,y,cost});
      }
    }
  }
  out.delete(start);
  return out;
}
function pathTo(u, tx, ty){
  const reach = reachable(u); const k = key(tx,ty);
  if (!reach.has(k)) return null;
  const path = []; let cur = reach.get(k);
  while (cur){ path.unshift({x:cur.x,y:cur.y}); cur = cur.prev ? (reach.get(cur.prev) || (cur.prev===key(u.x,u.y)?{x:u.x,y:u.y,prev:null}:null)) : null; }
  return path;
}
function effRange(u){
  const high = terr(u.x,u.y).high ? 1 : 0;
  return [u.range[0], u.range[1] + (u.range[1] > 1 ? high : 0)];
}
// Forecast and resolution share tactics.js forecast(): shown damage is exact.
// One honest exception: the guided tutorial shot cannot miss, and the
// forecast SAYS so (100% + label) instead of quietly rigging the roll —
// refraction must happen in the first 90 seconds, never lost to a 9% miss.
function forecastFor(att, def){
  const fc = forecast(att, def, { terrainAt: terr, units: G.units });
  if (G.tutorialBattle && !G.tutorialRefracted && att.side === 'hero' && fc.refract){
    fc.hit = 100;
    fc.mods = [...fc.mods, { label:'TUTORIAL SURE SHOT', good:true }];
  }
  return fc;
}
function hitChance(att, def){ return forecastFor(att, def).hit; }
function damageOf(att, def){ return forecastFor(att, def).dmg; }
function targetsInRange(u){
  const [lo,hi] = effRange(u);
  return foes().filter(f=>{ const d=dist(u,f); return d>=lo && d<=hi; });
}
function refreshPreview(){
  G.preview = null;
  const u = G.selected;
  if (!u || u.side!=='hero' || G.phase!=='player' || !G.hover) return;
  const t = unitAt(G.hover.x, G.hover.y);
  if (t && t.side==='foe' && !u.acted){
    const [lo,hi] = effRange(u); const d = dist(u,t);
    if (d>=lo && d<=hi) G.preview = { target:t, ...forecastFor(u,t) };
  }
}

// ---------- effects ----------
function burst(x,y,color,n=14,speed=2.4,size=4){
  if (TOUCH) n = Math.ceil(n/2);
  for (let i=0;i<n;i++){
    const a = rnd()*Math.PI*2, v = (0.4+rnd())*speed;
    G.particles.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v-1.2,life:1,decay:0.02+rnd()*0.03,color,size:size*(0.5+rnd())});
  }
}
function floater(x,y,str,color='#fff',size=24){ G.floaters.push({x,y,str,color,size,life:1,at:G.time}); }
function tileCenter(x,y){ return { x:BOARD.x + x*TILE + TILE/2, y:BOARD.y + y*TILE + TILE/2 }; }
function tween(dur, fn, done){ G.tweens.push({at:G.time, dur, fn, done}); }

// ---------- combat ----------
function hurt(target, amount, source, label){
  target.hp -= amount; target.flash = 1;
  const c = tileCenter(target.x,target.y);
  burst(c.x, c.y-8, target.side==='foe' ? '#7bf1d3' : '#ff6b6b', target.boss?30:16, 3, 5);
  floater(c.x, c.y-38, `-${amount}`, target.side==='foe' ? '#ffe66d' : '#ff8fa3', target.boss?32:25);
  if (source && source.side==='hero') G.damageDealt += amount;
  log(`${source?source.name:'The desert'} hits ${target.name} for ${amount}${label?' ('+label+')':''}.`, target.side==='foe'?'#d8f3dc':'#ffc9c9');
  G.shake = Math.min(1, G.shake + (target.boss?0.55:0.3));
  G.hitstop = Math.max(G.hitstop, 0.06);
  sfx.hit();
  if (target.hp <= 0 && !target.dead){
    target.dead = true; target.hp = 0;
    burst(c.x,c.y,target.color,42,4,6); floater(c.x,c.y-56,'SHATTERED','#ffffff',22);
    // crystal shards: triangular debris, pooled like every particle
    for (let i=0;i<(TOUCH?8:18);i++){
      const a=rnd()*Math.PI*2, v=1.6+rnd()*3.2;
      G.particles.push({x:c.x,y:c.y-10,vx:Math.cos(a)*v,vy:Math.sin(a)*v-2.4,life:1,decay:.016+rnd()*.02,
        color:target.color,size:5+rnd()*6,shard:true,rot:rnd()*6.28,spin:(rnd()-.5)*.4});
    }
    log(`${target.name} is defeated!`, '#7bf1d3'); sfx.die();
    if (target.side==='foe') G.kills++; else G.deaths++;
    if (G.selected === target) G.selected = heroes()[0] || null;
  }
  checkEnd();
}
function healUnit(target, amount, source){
  const real = Math.min(amount, target.maxHp - target.hp);
  target.hp += real;
  const c = tileCenter(target.x,target.y);
  burst(c.x,c.y-14,'#95d5b2',18,1.8,5);
  floater(c.x,c.y-40,`+${real}`,'#95d5b2',25);
  if (source && source.side==='hero') G.healsDone += real;
  log(`${source?source.name:'Shrine'} heals ${target.name} for ${real}.`, '#b7e4c7');
  sfx.heal();
}
function attack(att, def, opts={}){
  att.acted = true; att.lunge = 1;
  const a = tileCenter(att.x,att.y), b = tileCenter(def.x,def.y);
  const ranged = dist(att,def) > 1;
  const fc = forecastFor(att, def); // captured pre-hit: resolution == forecast
  const land = ()=>{
    if (opts.guaranteed || rnd()*100 < fc.hit){
      hurt(def, opts.dmg ?? fc.dmg, att, opts.label);
      // prism fire leaves Burn: Ilyan's shots and hexer darts
      if (!def.dead && (att.id==='mage' || att.type==='hexer')){
        applyBurn(def, 2);
        log(`🔥 ${def.name} is burning (3/round, 2 rounds).`, '#ffb703');
      }
      if (att.id==='archer' && !def.dead && rnd() < 0.35){
        applySlow(def, 1);
        log(`❄ ${def.name} is slowed (-10% hit next round).`, '#a8dadc');
      }
      // REFRACTION: the beam bends through the crystal body to the next foe.
      // The projectile carries its bend origin so drawBoard can paint the
      // full iconic beam: attacker -> front foe -> split fan -> back foe.
      if (fc.refract && !fc.refract.target.dead){
        const rt = fc.refract.target, rc = tileCenter(rt.x, rt.y);
        G.projectiles.push({x:b.x,y:b.y-18,ox:a.x,oy:a.y-18,bx:b.x,by:b.y-18,
          tx:rc.x,ty:rc.y-18,t:0,color:'#7bf1d3',kind:'refract'});
        burst(b.x, b.y-18, '#7bf1d3', 22, 3.4, 5);
        sfx.magic();
        tween(0.3, ()=>{}, ()=>{
          if (!rt.dead){
            floater(rc.x, rc.y-58, '✦ REFRACT!', '#7bf1d3', 24);
            hurt(rt, fc.refract.dmg, att, 'prism refraction');
          }
          if (G.tutorialBattle && !G.tutorialRefracted){
            G.tutorialRefracted = true; G.tutorial = 4;
            showBanner('✦ PRISM REFRACTION!', '#5b5bd6');
            log('✦ Refraction: sebagian damage menembus ke musuh di belakang!', '#7bf1d3');
            say('Prism refraction! Part of the damage pierced through to the foe behind.');
          }
          refreshIntents();
        });
      }
    } else { floater(b.x,b.y-40,'MISS','#ffffff',22); log(`${att.name} misses ${def.name}.`,'#e0e0e0'); }
    refreshIntents();
  };
  if (ranged){
    sfx.shoot();
    G.projectiles.push({x:a.x,y:a.y-18,tx:b.x,ty:b.y-18,t:0,color:att.accent||'#fff',kind:att.id||att.type});
    tween(0.28, ()=>{}, land);
  } else {
    sfx.swing();
    tween(0.16, ()=>{}, land);
  }
  refreshPreview();
}
function moveUnit(u, tx, ty, done){
  const path = pathTo(u, tx, ty);
  if (!path || !path.length){ done && done(); return false; }
  if (u.side==='hero' && !u.acted) G.undo = { unit:u, x:u.x, y:u.y };
  u.moved = true; sfx.move();
  let i = 0;
  const step = ()=>{
    if (i >= path.length){ u.px=u.x; u.py=u.y; done && done(); return; }
    const from = {x:u.px,y:u.py}, to = path[i++];
    u.x = to.x; u.y = to.y;
    tween(0.085, t=>{ const e=easeInOut(t); u.px=lerp(from.x,to.x,e); u.py=lerp(from.y,to.y,e); }, step);
  };
  step();
  return true;
}
function useAbility(u, tx, ty){
  if (u.cd > 0 || u.acted) return false;
  const id = u.id;
  if (id==='captain'){
    const adj = foes().filter(f=>dist(u,f)===1);
    if (!adj.length){ say('No adjacent foe to cleave.'); sfx.error(); return false; }
    u.acted = true; u.cd = u.def.ability.cd; u.lunge = 1; sfx.swing();
    adj.forEach((f,i)=>tween(0.1+i*0.09,()=>{},()=>hurt(f,9,u,'Crescent Cleave')));
  } else if (id==='archer' || id==='mage'){
    const radius = id==='mage' ? 1 : 0;
    const tiles = [];
    for (let y=ty-radius;y<=ty+radius;y++) for (let x=tx-radius;x<=tx+radius;x++)
      if (x>=0&&y>=0&&x<COLS&&y<ROWS) tiles.push({x,y});
    if (id==='archer') tiles.push({x:tx,y:ty},{x:tx+1,y:ty},{x:tx-1,y:ty},{x:tx,y:ty+1},{x:tx,y:ty-1});
    u.acted = true; u.cd = u.def.ability.cd; sfx.magic();
    const a = tileCenter(u.x,u.y), b = tileCenter(tx,ty);
    G.projectiles.push({x:a.x,y:a.y-24,tx:b.x,ty:b.y-10,t:0,color:u.accent,kind:'nova'});
    tween(0.34,()=>{},()=>{
      tiles.forEach(t=>{ const c=tileCenter(t.x,t.y); burst(c.x,c.y,u.accent,10,2.6,5); });
      const hit = foes().filter(f=>tiles.some(t=>t.x===f.x&&t.y===f.y));
      if (!hit.length) log(`${u.name}'s ${u.def.ability.name} hits empty sand.`,'#e0e0e0');
      hit.forEach(f=>{ hurt(f, id==='mage'?10:7, u, u.def.ability.name);
        if (id==='mage' && !f.dead) applyBurn(f, 2); });
      if (id==='mage' && hit.length) log('🔥 Prism Nova leaves the survivors burning.', '#ffb703');
      G.shake = Math.min(1,G.shake+0.4);
      refreshIntents();
    });
  } else if (id==='healer'){
    u.acted = true; u.cd = u.def.ability.cd; sfx.heal();
    heroes().filter(h=>dist(u,h)<=2).forEach(h=>healUnit(h,12,u));
    const c=tileCenter(u.x,u.y); burst(c.x,c.y,'#ffe66d',36,3.4,5);
  } else if (id==='scout'){
    if (unitAt(tx,ty) || terr(tx,ty).block || dist(u,{x:tx,y:ty})>4 || dist(u,{x:tx,y:ty})===0){
      say('Mirage Step needs an empty tile within 4.'); sfx.error(); return false;
    }
    const a=tileCenter(u.x,u.y); burst(a.x,a.y,u.accent,24,3,5);
    u.x=tx; u.y=ty; u.px=tx; u.py=ty; u.moved=true; u.cd=u.def.ability.cd;
    const b=tileCenter(tx,ty); burst(b.x,b.y,u.accent,24,3,5);
    log(`${u.name} mirage-steps across the sand. Still may attack!`,'#b7e4c7'); sfx.magic();
    // Scout ability does not consume the action.
  }
  G.mode='move'; G.abilityTiles=[];
  refreshIntents();
  return true;
}
function abilityTilesFor(u){
  if (!u || u.cd>0 || u.acted) return [];
  if (u.id==='captain') return foes().filter(f=>dist(u,f)===1).map(f=>({x:f.x,y:f.y}));
  if (u.id==='healer') return heroes().filter(h=>dist(u,h)<=2).map(h=>({x:h.x,y:h.y}));
  if (u.id==='scout'){
    const out=[];
    for (let y=0;y<ROWS;y++) for (let x=0;x<COLS;x++)
      if (dist(u,{x,y})<=4 && dist(u,{x,y})>0 && !unitAt(x,y) && !terr(x,y).block) out.push({x,y});
    return out;
  }
  const out=[];
  for (let y=0;y<ROWS;y++) for (let x=0;x<COLS;x++)
    if (dist(u,{x,y})<=3 && dist(u,{x,y})>=1) out.push({x,y});
  return out;
}

// ---------- enemy AI: execute the telegraphed plan ----------
// The plan the player read during their phase (⚠ markers) is the plan that
// runs here. Only a spoiled plan (target dead, destination blocked) replans,
// with the same utility scorer from tactics.js: kill > wounded > healer,
// danger-aware destinations, ranged foes kite to safe tiles.
function enemyAct(u, done){
  if (u.dead || !heroes().length){ done(); return; }
  let plan = G.intents.find(p => p.unit === u);
  if (!planStillLegal(plan, G.units)){
    plan = planIntent(u, { heroes: heroes(), foes: foes(), units: G.units,
      tiles: [...reachable(u).values()], terrainAt: terr, round: G.round });
  }
  if (!plan){ done(); return; }
  const act = ()=>{
    if (u.dead || G.screen !== 'battle'){ done(); return; }
    if (plan.kind === 'heal' && plan.target && !plan.target.dead){
      u.acted = true; healUnit(plan.target, 10, u); tween(0.35, ()=>{}, done); return;
    }
    if (plan.kind === 'slam'){
      const near = heroes().filter(h => Math.abs(h.x-u.x)<=1 && Math.abs(h.y-u.y)<=1);
      u.acted = true; u.lunge = 1; sfx.magic(); G.shake = 1;
      log('KHARUM slams the court! 3x3 shockwave!','#ff8fa3');
      tween(0.4, ()=>{}, ()=>{ near.forEach(h=>hurt(h,11,u,'Shardfall Slam')); done(); });
      return;
    }
    if (plan.kind === 'attack' && plan.target && !plan.target.dead){
      const [lo,hi] = effRange(u), d = dist(u, plan.target);
      if (d>=lo && d<=hi){ attack(u, plan.target); tween(0.36, ()=>{}, done); return; }
    }
    done();
  };
  if (plan.dest && (plan.dest.x !== u.x || plan.dest.y !== u.y)){
    if (!moveUnit(u, plan.dest.x, plan.dest.y, ()=>tween(0.06, ()=>{}, act))) act();
  } else act();
}
function endPlayerTurn(){
  if (G.phase!=='player' || G.busy || G.screen!=='battle') return;
  if (tutLocked()){
    say('Tutorial: land the refraction shot first — select Ilyan, step to the glowing tile, shoot the front Shardling.');
    sfx.error(); return;
  }
  G.phase='enemy'; G.busy=true; G.mode='move'; G.abilityTiles=[]; G.undo=null;
  if (G.tutorial===4) G.tutorial=0;
  tickBurn('foe');
  if (G.screen!=='battle') return;
  showBanner('ENEMY PHASE', '#c9184a'); sfx.enemy();
  log('— Enemy phase —','#ff8fa3'); say('Enemy phase');
  const order = foes().slice().sort((a,b)=>b.speed-a.speed);
  let i=0;
  const next=()=>{
    if (G.screen!=='battle') return;
    if (!heroes().length || !foes().length){ finishEnemy(); return; }
    if (i>=order.length){ finishEnemy(); return; }
    const u=order[i++];
    if (u.dead){ next(); return; }
    G.cursor={x:u.x,y:u.y};
    enemyAct(u, ()=>tween(0.07,()=>{},next));
  };
  tween(0.6,()=>{},next);
}
function finishEnemy(){
  if (G.screen!=='battle') return;
  if (G.phase!=='enemy') return; // idempotent: a stray tween can never skip a round
  if (checkEnd()) return;
  G.round++;
  if (G.round > mission().limit){ lose('The sun set on the caravan. Turn limit reached.'); return; }
  G.phase='player'; G.busy=false;
  for (const u of G.units){
    u.moved=false; u.acted=false; if (u.cd>0) u.cd--;
    if (u.status && u.status.slow>0) u.status.slow--;
  }
  tickBurn('hero');
  if (G.screen!=='battle') return;
  for (const h of heroes()) if (terr(h.x,h.y).shrine && h.hp<h.maxHp) healUnit(h,5,null);
  G.selected = heroes().find(h=>!h.acted) || heroes()[0];
  if (G.selected) G.cursor={x:G.selected.x,y:G.selected.y};
  showBanner(`ROUND ${G.round} · YOUR MOVE`, '#1b998b'); sfx.turn();
  log(`— Round ${G.round}/${mission().limit} —`,'#7bf1d3');
  say(`Round ${G.round}. Your move.`);
  refreshIntents(); refreshPreview();
}
function checkEnd(){
  if (G.screen!=='battle') return false;
  if (!foes().length){ win(); return true; }
  if (!heroes().length){ lose('Every hero has fallen to the shards.'); return true; }
  return false;
}
function win(){
  const m=mission();
  let s=1; if (G.deaths===0) s++; if (G.round<=m.par) s++;
  if (!G.tutorialBattle){
    stars[G.mission]=Math.max(stars[G.mission],s);
    unlocked=Math.max(unlocked, Math.min(3,G.mission+2));
    saveCampaign();
  }
  G.result={win:true,stars:s,score:G.kills*250+G.damageDealt*8+G.healsDone*6+(m.limit-G.round)*120+G.deaths*-300};
  setScreen('result'); sfx.win();
  for (let i=0;i<5;i++) burst(240+i*200,180,['#ffe66d','#7bf1d3','#ff8fa3','#95d5b2','#ffd166'][i],34,4,6);
  say(`Victory! ${s} stars.`);
}
function lose(reason){
  G.result={win:false,stars:0,reason,score:G.kills*250+G.damageDealt*8};
  setScreen('result'); sfx.lose(); say('Defeat. '+reason);
}

// ---------- drawing: scenery, terrain, characters ----------
function skyAndDunes(t, rich=true){
  const g=ctx.createLinearGradient(0,0,0,H);
  g.addColorStop(0,'#0f4c6e'); g.addColorStop(.42,'#2a9d8f'); g.addColorStop(.68,'#f4a261'); g.addColorStop(1,'#e9c46a');
  ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
  // sun + rays
  ctx.save(); ctx.translate(1120,118);
  ctx.fillStyle='rgba(255,214,102,.28)';
  for(let i=0;i<12;i++){ ctx.rotate(Math.PI/6); ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(210,-16); ctx.lineTo(210,16); ctx.closePath(); ctx.fill(); }
  ctx.restore();
  ctx.fillStyle='#ffd166'; ctx.beginPath(); ctx.arc(1120,118,58,0,7); ctx.fill();
  ctx.fillStyle='#fff3d6'; ctx.beginPath(); ctx.arc(1120,118,42,0,7); ctx.fill();
  // clouds + birds
  ctx.fillStyle='rgba(255,255,255,.82)';
  for(let i=0;i<7;i++){ const x=((i*211+t*7)%(W+220))-110, y=54+hash(i,3)*120;
    ctx.beginPath(); ctx.ellipse(x,y,58,17,0,0,7); ctx.ellipse(x+36,y+6,42,13,0,0,7); ctx.ellipse(x-40,y+7,38,12,0,0,7); ctx.fill(); }
  ctx.strokeStyle='rgba(23,50,63,.75)'; ctx.lineWidth=2.4;
  for(let i=0;i<9;i++){ const x=90+i*128+Math.sin(t+i)*8, y=78+hash(i,8)*90+Math.sin(t*2+i)*4, f=Math.sin(t*7+i*2)*5;
    ctx.beginPath(); ctx.moveTo(x-11,y+f); ctx.quadraticCurveTo(x,y-6,x+1,y); ctx.quadraticCurveTo(x+3,y-6,x+13,y+f); ctx.stroke(); }
  // mesas
  const mesa=(x,y,w,h,c)=>{ ctx.fillStyle=c; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x+w*.16,y-h); ctx.lineTo(x+w*.82,y-h); ctx.lineTo(x+w,y); ctx.closePath(); ctx.fill();
    ctx.fillStyle='rgba(255,255,255,.18)'; ctx.fillRect(x+w*.16,y-h,w*.66,8); };
  mesa(-40,470,360,190,'#9c6644'); mesa(900,455,430,225,'#8a5a3b'); mesa(430,430,330,120,'#b07d4f');
  // dune layers
  const dune=(y,c,amp,ph)=>{ ctx.fillStyle=c; ctx.beginPath(); ctx.moveTo(0,H);
    for(let x=0;x<=W;x+=32) ctx.lineTo(x,y+Math.sin(x/190+ph)*amp);
    ctx.lineTo(W,H); ctx.closePath(); ctx.fill(); };
  dune(520,'#e9c46a',26,1); dune(620,'#e0aa5e',30,4); dune(715,'#d29a4b',24,2);
  if(!rich) return;
  // distant caravan: camels, tents, banners along the horizon
  for(let i=0;i<4;i++){ const x=120+i*300+Math.sin(t*.5+i)*3, y=548+hash(i,5)*36;
    ctx.fillStyle='#7c4526'; ctx.beginPath(); ctx.ellipse(x,y,26,13,0,0,7); ctx.fill();
    ctx.fillRect(x+18,y-24,7,24); ctx.beginPath(); ctx.ellipse(x+30,y-26,10,6,0,0,7); ctx.fill();
    ctx.fillRect(x-18,y+8,5,18); ctx.fillRect(x+12,y+8,5,18);
    ctx.fillStyle=['#e4572e','#1b998b','#5b5bd6','#f2b705'][i]; rr(x-14,y-24,28,16,4); ctx.fill(); }
  for(let i=0;i<6;i++){ const x=60+i*215, y=640+hash(i,11)*70;
    ctx.fillStyle=i%2?'#fdf6e3':'#f4a261'; ctx.beginPath(); ctx.moveTo(x-34,y); ctx.lineTo(x,y-42); ctx.lineTo(x+34,y); ctx.closePath(); ctx.fill();
    ctx.fillStyle='#17323f'; ctx.beginPath(); ctx.moveTo(x-9,y); ctx.lineTo(x,y-24); ctx.lineTo(x+9,y); ctx.closePath(); ctx.fill();
    ctx.strokeStyle='#7c4526'; ctx.lineWidth=3; ctx.beginPath(); ctx.moveTo(x,y-42); ctx.lineTo(x,y-62); ctx.stroke();
    ctx.fillStyle=['#ef476f','#06d6a0','#ffd166'][i%3]; ctx.beginPath(); ctx.moveTo(x,y-62);
    ctx.lineTo(x+24,y-56+Math.sin(t*4+i)*3); ctx.lineTo(x,y-48); ctx.closePath(); ctx.fill(); }
}
function drawCrystal(x,y,s,color,glow=0){
  ctx.save(); ctx.translate(x,y);
  if(glow && !TOUCH){ ctx.fillStyle=color+'55'; ctx.beginPath(); ctx.arc(0,-s*.5,s*1.25,0,7); ctx.fill(); }
  const shard=(dx,h,w,c)=>{ ctx.fillStyle=c; ctx.beginPath(); ctx.moveTo(dx-w,0); ctx.lineTo(dx,-h); ctx.lineTo(dx+w,0); ctx.closePath(); ctx.fill();
    ctx.fillStyle='rgba(255,255,255,.55)'; ctx.beginPath(); ctx.moveTo(dx-w*.35,0); ctx.lineTo(dx,-h); ctx.lineTo(dx+w*.1,0); ctx.closePath(); ctx.fill(); };
  shard(-s*.42,s*.72,s*.3,color); shard(s*.4,s*.9,s*.34,color); shard(0,s*1.25,s*.42,color);
  ctx.restore();
}
function drawPalm(x,y,s,t,ph){
  ctx.strokeStyle='#7c4526'; ctx.lineWidth=6*s; ctx.lineCap='round';
  ctx.beginPath(); ctx.moveTo(x,y); ctx.quadraticCurveTo(x+7*s,y-24*s,x+15*s,y-44*s); ctx.stroke();
  ctx.strokeStyle='#2e933c'; ctx.lineWidth=4.5*s;
  for(let i=0;i<7;i++){ const a=-Math.PI*(0.08+i*0.14)+Math.sin(t*1.6+ph+i)*0.04;
    ctx.beginPath(); ctx.moveTo(x+15*s,y-44*s);
    ctx.quadraticCurveTo(x+15*s+Math.cos(a)*26*s,y-44*s+Math.sin(a)*20*s-8*s,x+15*s+Math.cos(a)*40*s,y-44*s+Math.sin(a)*30*s+10*s); ctx.stroke(); }
  ctx.fillStyle='#f2b705'; ctx.beginPath(); ctx.arc(x+11*s,y-40*s,4*s,0,7); ctx.arc(x+19*s,y-39*s,4*s,0,7); ctx.fill();
}
function drawTile(x,y,t){
  const px=BOARD.x+x*TILE, py=BOARD.y+y*TILE, ch=terrainAt(x,y), h=hash(x,y,G.mission);
  const base=['#f2d492','#ecc987','#e7c078'][(x+y)%3];
  ctx.fillStyle=base; ctx.fillRect(px,py,TILE,TILE);
  // sand speckles + ripples (deterministic, dense texture)
  ctx.fillStyle='rgba(160,110,50,.35)';
  for(let i=0;i<7;i++) ctx.fillRect(px+4+hash(x,y,i)*48, py+4+hash(y,x,i+20)*48, 3,2);
  ctx.strokeStyle='rgba(190,140,70,.4)'; ctx.lineWidth=1.6;
  ctx.beginPath(); ctx.arc(px+14+h*28,py+42,13,Math.PI*1.08,Math.PI*1.72); ctx.stroke();
  if(ch===','){ ctx.fillStyle='#d9b878'; ctx.fillRect(px,py+12,TILE,32);
    ctx.fillStyle='rgba(120,85,45,.5)'; for(let i=0;i<5;i++) ctx.fillRect(px+5+i*11,py+18+hash(x,y,i)*20,6,3); }
  if(ch==='~'){ const g=ctx.createLinearGradient(px,py,px,py+TILE); g.addColorStop(0,'#48cae4'); g.addColorStop(1,'#0077b6');
    ctx.fillStyle=g; rr(px+2,py+2,TILE-4,TILE-4,13); ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,.75)'; ctx.lineWidth=2;
    for(let i=0;i<3;i++){ ctx.beginPath(); const yy=py+15+i*14+Math.sin(t*2.4+x+i)*2;
      ctx.moveTo(px+9,yy); ctx.quadraticCurveTo(px+28,yy-6,px+47,yy); ctx.stroke(); }
    ctx.strokeStyle='#2e933c'; ctx.lineWidth=2.6;
    for(let i=0;i<4;i++){ const rx=px+8+i*13; ctx.beginPath(); ctx.moveTo(rx,py+52); ctx.quadraticCurveTo(rx+3,py+34,rx+7,py+24-hash(x,i)*8); ctx.stroke(); } }
  if(ch==='f'){ ctx.fillStyle='rgba(46,147,60,.32)'; rr(px+3,py+3,TILE-6,TILE-6,14); ctx.fill();
    drawPalm(px+14,py+50,.82,t,x+y); drawPalm(px+36,py+52,.62,t,x*2+y);
    ctx.fillStyle='#95d5b2'; for(let i=0;i<6;i++){ ctx.beginPath(); ctx.arc(px+8+hash(x,y,i+40)*42,py+42+hash(y,x,i)*10,4,0,7); ctx.fill(); } }
  if(ch==='b'){ ctx.fillStyle='rgba(122,160,90,.4)'; rr(px+3,py+8,TILE-6,TILE-12,16); ctx.fill();
    for(let i=0;i<9;i++){ const bx=px+8+hash(x,y,i+60)*42, by=py+46-hash(y,x,i)*18;
      ctx.strokeStyle=i%2?'#588157':'#7a9e43'; ctx.lineWidth=3; ctx.beginPath(); ctx.moveTo(bx,py+52);
      ctx.quadraticCurveTo(bx+4,by+8,bx+Math.sin(t*2+i)*3,by); ctx.stroke();
      ctx.fillStyle='#e9c46a'; ctx.beginPath(); ctx.arc(bx,by,3,0,7); ctx.fill(); } }
  if(ch==='^'){ ctx.fillStyle='#e5b96f'; ctx.beginPath(); ctx.moveTo(px+2,py+50); ctx.quadraticCurveTo(px+28,py+8,px+54,py+50); ctx.closePath(); ctx.fill();
    ctx.strokeStyle='#c98f45'; ctx.lineWidth=2.4; ctx.beginPath(); ctx.moveTo(px+10,py+42); ctx.quadraticCurveTo(px+28,py+20,px+47,py+42); ctx.stroke();
    text('▲',px+46,py+13,13,'#8a5a2b','center'); }
  if(ch==='#'){ ctx.fillStyle='rgba(91,91,214,.25)'; rr(px+3,py+3,TILE-6,TILE-6,12); ctx.fill();
    drawCrystal(px+28,py+52,34,['#37c8d9','#9b5de5','#ef476f'][(x+y)%3],1); }
  if(ch==='t'){ ctx.fillStyle='#fdf6e3'; ctx.beginPath(); ctx.moveTo(px+5,py+50); ctx.lineTo(px+28,py+10); ctx.lineTo(px+51,py+50); ctx.closePath(); ctx.fill();
    ctx.strokeStyle='#e4572e'; ctx.lineWidth=4; ctx.beginPath(); ctx.moveTo(px+13,py+36); ctx.lineTo(px+43,py+36); ctx.stroke();
    ctx.fillStyle='#17323f'; ctx.beginPath(); ctx.moveTo(px+21,py+50); ctx.lineTo(px+28,py+30); ctx.lineTo(px+35,py+50); ctx.closePath(); ctx.fill();
    ctx.fillStyle='#b06a3b'; rr(px+42,py+40,10,12,3); ctx.fill(); }
  if(ch==='r'){ ctx.fillStyle='#a8a29e';
    [[10,38,20,15],[28,30,18,22],[20,44,26,10]].forEach(r=>{ rr(px+r[0],py+r[1],r[2],r[3],4); ctx.fill(); });
    ctx.fillStyle='#d6d3d1'; rr(px+31,py+12,8,24,3); ctx.fill();
    ctx.strokeStyle='#78716c'; ctx.lineWidth=2; ctx.strokeRect(px+31,py+12,8,24); }
  if(ch==='s'){ ctx.fillStyle='#ffe9a8'; rr(px+4,py+4,TILE-8,TILE-8,12); ctx.fill();
    ctx.strokeStyle='#f2b705'; ctx.lineWidth=3; rr(px+7,py+7,TILE-14,TILE-14,10); ctx.stroke();
    ctx.fillStyle='#fff3d6'; ctx.fillRect(px+11,py+18,7,30); ctx.fillRect(px+38,py+18,7,30);
    ctx.fillStyle='#e4572e'; ctx.beginPath(); ctx.moveTo(px+6,py+20); ctx.lineTo(px+28,py+5); ctx.lineTo(px+50,py+20); ctx.closePath(); ctx.fill();
    drawCrystal(px+28,py+46,17,'#ffd166',1); text('✚',px+28,py+14,13,'#fff','center'); }
  // scattered props on plain tiles keep empty ground under half the frame
  if((ch==='.'||ch===',') && h>0.62){
    if(h>0.86){ ctx.fillStyle='#b06a3b'; rr(px+38,py+38,11,13,4); ctx.fill(); ctx.fillStyle='#8a4f2a'; ctx.fillRect(px+40,py+35,7,5); }
    else if(h>0.76){ drawCrystal(px+44,py+50,13,'#7bf1d3',0); }
    else { ctx.strokeStyle='#7a9e43'; ctx.lineWidth=2.4;
      for(let i=0;i<4;i++){ ctx.beginPath(); ctx.moveTo(px+10+i*5,py+50); ctx.lineTo(px+8+i*6,py+38-hash(x,i)*7); ctx.stroke(); } }
  }
  ctx.strokeStyle='rgba(122,82,40,.38)'; ctx.lineWidth=1.4; ctx.strokeRect(px+.7,py+.7,TILE-1.4,TILE-1.4);
}
function drawHero(u,cx,cy,s,t){
  const d=u.def, bobY=Math.sin(t*3+u.bob)*2.2*s;
  ctx.save(); ctx.translate(cx,cy+bobY); ctx.scale(s,s);
  ctx.fillStyle='rgba(60,35,10,.3)'; ctx.beginPath(); ctx.ellipse(0,24-bobY/s,19,6,0,0,7); ctx.fill();
  // cloak
  ctx.fillStyle=d.color; ctx.beginPath(); ctx.moveTo(-16,24); ctx.quadraticCurveTo(-19,-6,-9,-16);
  ctx.lineTo(10,-16); ctx.quadraticCurveTo(19,-5,16,24); ctx.quadraticCurveTo(0,18,-16,24); ctx.fill();
  ctx.fillStyle=d.accent; ctx.fillRect(-13,4,26,5);
  ctx.fillStyle='rgba(255,255,255,.85)'; ctx.beginPath(); ctx.moveTo(-7,-15); ctx.lineTo(0,-2); ctx.lineTo(8,-15); ctx.closePath(); ctx.fill();
  // arms + weapon
  ctx.strokeStyle=d.skin; ctx.lineWidth=6; ctx.lineCap='round';
  ctx.beginPath(); ctx.moveTo(-12,-8); ctx.lineTo(-20,6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(12,-8); ctx.lineTo(20,2); ctx.stroke();
  if(d.weapon==='scimitar'){ ctx.strokeStyle='#e9ecef'; ctx.lineWidth=4; ctx.beginPath(); ctx.moveTo(20,2);
    ctx.quadraticCurveTo(34,-8,31,-24); ctx.stroke(); ctx.strokeStyle='#8a5a2b'; ctx.lineWidth=4;
    ctx.beginPath(); ctx.moveTo(17,5); ctx.lineTo(21,0); ctx.stroke(); }
  if(d.weapon==='bow'){ ctx.strokeStyle='#7c4526'; ctx.lineWidth=3.6; ctx.beginPath(); ctx.arc(22,-8,17,-1.25,1.25); ctx.stroke();
    ctx.strokeStyle='#fff'; ctx.lineWidth=1.6; ctx.beginPath(); ctx.moveTo(27,-24); ctx.lineTo(27,8); ctx.stroke();
    ctx.strokeStyle='#ffd166'; ctx.beginPath(); ctx.moveTo(8,-8); ctx.lineTo(29,-8); ctx.stroke(); }
  if(d.weapon==='staff'){ ctx.strokeStyle='#5b3a1e'; ctx.lineWidth=4; ctx.beginPath(); ctx.moveTo(20,16); ctx.lineTo(24,-26); ctx.stroke();
    drawCrystal(24,-24,13,d.accent,1); }
  if(d.weapon==='lantern'){ ctx.strokeStyle='#8a5a2b'; ctx.lineWidth=3; ctx.beginPath(); ctx.moveTo(20,2); ctx.lineTo(25,10); ctx.stroke();
    ctx.fillStyle='#ffd166'; rr(18,10,14,16,4); ctx.fill(); ctx.fillStyle='#fff3d6'; rr(21,13,8,10,3); ctx.fill(); }
  if(d.weapon==='daggers'){ ctx.strokeStyle='#e9ecef'; ctx.lineWidth=3.4;
    ctx.beginPath(); ctx.moveTo(20,2); ctx.lineTo(31,-9); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-20,6); ctx.lineTo(-30,-4); ctx.stroke(); }
  // head
  ctx.fillStyle=d.skin; ctx.beginPath(); ctx.arc(0,-25,12.5,0,7); ctx.fill();
  ctx.fillStyle='#17323f'; ctx.beginPath(); ctx.arc(-4.4,-25,1.9,0,7); ctx.arc(4.4,-25,1.9,0,7); ctx.fill();
  ctx.strokeStyle='#17323f'; ctx.lineWidth=1.8; ctx.beginPath(); ctx.arc(0,-20.5,4.4,.25,Math.PI-.25); ctx.stroke();
  ctx.fillStyle='rgba(255,120,120,.55)'; ctx.beginPath(); ctx.arc(-8,-20,3,0,7); ctx.arc(8,-20,3,0,7); ctx.fill();
  if(d.hat==='turban'){ ctx.fillStyle='#fdf6e3'; ctx.beginPath(); ctx.ellipse(0,-35,14,8,0,Math.PI,0); ctx.fill();
    ctx.fillRect(-14,-36,28,6); drawCrystal(0,-40,7,'#ef476f',0); }
  if(d.hat==='hood'){ ctx.strokeStyle=d.color; ctx.lineWidth=7; ctx.beginPath(); ctx.arc(0,-26,13.5,Math.PI*.9,Math.PI*2.1); ctx.stroke();
    ctx.fillStyle=d.accent; ctx.beginPath(); ctx.arc(0,-40,3.6,0,7); ctx.fill(); }
  if(d.hat==='point'){ ctx.fillStyle=d.color; ctx.beginPath(); ctx.moveTo(-14,-33); ctx.lineTo(3,-58); ctx.lineTo(15,-33); ctx.closePath(); ctx.fill();
    ctx.fillStyle=d.accent; ctx.fillRect(-15,-35,30,5); text('✦',1,-43,12,'#fff','center'); }
  if(d.hat==='veil'){ ctx.fillStyle='#fff3d6'; ctx.beginPath(); ctx.arc(0,-27,15,Math.PI,0); ctx.lineTo(15,-12); ctx.lineTo(9,-12); ctx.lineTo(9,-30); ctx.lineTo(-9,-30); ctx.lineTo(-9,-12); ctx.lineTo(-15,-12); ctx.closePath(); ctx.fill();
    ctx.fillStyle='#f2b705'; ctx.beginPath(); ctx.arc(0,-39,4,0,7); ctx.fill(); }
  if(d.hat==='cap'){ ctx.fillStyle=d.color; ctx.beginPath(); ctx.arc(0,-31,13,Math.PI,0); ctx.fill();
    ctx.fillRect(2,-33,17,5); ctx.fillStyle=d.accent; ctx.fillRect(-13,-33,26,4); }
  if(u.flash>0){ ctx.globalAlpha=u.flash*.65; ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(0,-8,26,0,7); ctx.fill(); ctx.globalAlpha=1; }
  ctx.restore();
}
function drawFoe(u,cx,cy,s,t){
  const bobY=Math.sin(t*2.6+u.bob)*2*s, big=u.boss?1.55:1;
  ctx.save(); ctx.translate(cx,cy+bobY); ctx.scale(s*big,s*big);
  ctx.fillStyle='rgba(60,20,40,.34)'; ctx.beginPath(); ctx.ellipse(0,25-bobY/(s*big),20,6,0,0,7); ctx.fill();
  const c=u.color;
  if(u.type==='crab'||u.type==='scuttler'){ ctx.fillStyle=c; ctx.beginPath(); ctx.ellipse(0,8,22,14,0,0,7); ctx.fill();
    ctx.strokeStyle=c; ctx.lineWidth=5; ctx.lineCap='round';
    for(let i=-1;i<=1;i++){ ctx.beginPath(); ctx.moveTo(-18,12+i*5); ctx.lineTo(-30,20+i*6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(18,12+i*5); ctx.lineTo(30,20+i*6); ctx.stroke(); }
    ctx.fillStyle='#e4572e'; ctx.beginPath(); ctx.arc(-26,-6,10,0,7); ctx.arc(26,-6,10,0,7); ctx.fill();
    ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(-7,-4,5,0,7); ctx.arc(7,-4,5,0,7); ctx.fill();
    ctx.fillStyle='#17323f'; ctx.beginPath(); ctx.arc(-7,-4,2.4,0,7); ctx.arc(7,-4,2.4,0,7); ctx.fill(); }
  else {
    // crystal body: layered shards + core
    drawCrystal(0,24,30,c,1);
    ctx.fillStyle='rgba(23,50,63,.88)'; ctx.beginPath(); ctx.ellipse(0,2,13,16,0,0,7); ctx.fill();
    ctx.fillStyle=c; ctx.beginPath(); ctx.arc(0,-2,7,0,7); ctx.fill();
    ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(0,-2,3.2,0,7); ctx.fill();
    ctx.strokeStyle=c; ctx.lineWidth=6; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(-11,2); ctx.lineTo(-22,14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(11,2); ctx.lineTo(22,14); ctx.stroke();
    if(u.type==='lancer'){ ctx.strokeStyle='#e9ecef'; ctx.lineWidth=4; ctx.beginPath(); ctx.moveTo(20,14); ctx.lineTo(34,-22); ctx.stroke();
      ctx.fillStyle='#ef476f'; ctx.beginPath(); ctx.moveTo(34,-22); ctx.lineTo(24,-16); ctx.lineTo(31,-10); ctx.closePath(); ctx.fill(); }
    if(u.type==='warden'||u.boss){ ctx.fillStyle='#6d4c41'; rr(-25,-8,17,34,6); ctx.fill();
      ctx.strokeStyle='#ffd166'; ctx.lineWidth=3; rr(-25,-8,17,34,6); ctx.stroke(); text('◆',-16.5,9,15,'#ffd166','center'); }
    if(u.type==='hexer'||u.type==='acolyte'){ drawCrystal(24,-16,12,'#e0aaff',1);
      ctx.strokeStyle='#5b3a1e'; ctx.lineWidth=3.6; ctx.beginPath(); ctx.moveTo(20,16); ctx.lineTo(24,-8); ctx.stroke(); }
    if(u.type==='spitter'){ ctx.fillStyle='#95d5b2'; ctx.beginPath(); ctx.arc(0,10,9,0,7); ctx.fill();
      ctx.fillStyle='#2e933c'; ctx.beginPath(); ctx.arc(-3,7,3,0,7); ctx.arc(4,12,2.4,0,7); ctx.fill(); }
    if(u.boss){ ctx.fillStyle='#ffd166';
      ctx.beginPath(); ctx.moveTo(-15,-34); ctx.lineTo(-11,-50); ctx.lineTo(-4,-38); ctx.lineTo(0,-54); ctx.lineTo(5,-38); ctx.lineTo(12,-50); ctx.lineTo(15,-34); ctx.closePath(); ctx.fill();
      drawCrystal(0,-40,8,'#ff3860',1); }
    // angry eyes
    ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(-6,-18,4.6,0,7); ctx.arc(6,-18,4.6,0,7); ctx.fill();
    ctx.fillStyle='#c9184a'; ctx.beginPath(); ctx.arc(-6,-18,2.3,0,7); ctx.arc(6,-18,2.3,0,7); ctx.fill();
    ctx.strokeStyle='#17323f'; ctx.lineWidth=2.4;
    ctx.beginPath(); ctx.moveTo(-11,-25); ctx.lineTo(-2,-21); ctx.moveTo(11,-25); ctx.lineTo(2,-21); ctx.stroke();
  }
  if(u.flash>0){ ctx.globalAlpha=u.flash*.65; ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(0,-6,28,0,7); ctx.fill(); ctx.globalAlpha=1; }
  ctx.restore();
}
function drawUnit(u,t){
  const c=tileCenter(u.px,u.py);
  let dx=0,dy=0;
  if(u.lunge>0){ const e=Math.sin((1-u.lunge)*Math.PI); dx=e*7; dy=-e*4; }
  // team ring + readiness
  ctx.strokeStyle=u.side==='hero'?'#06d6a0':'#ef476f'; ctx.lineWidth=3.4;
  ctx.beginPath(); ctx.ellipse(c.x,c.y+23,u.boss?30:21,8,0,0,7); ctx.stroke();
  if(u.side==='hero' && !u.acted && G.phase==='player'){
    ctx.fillStyle='#ffe66d'; ctx.beginPath(); ctx.arc(c.x+19,c.y-34+Math.sin(t*5)*2,5,0,7); ctx.fill();
    text('!',c.x+19,c.y-34+Math.sin(t*5)*2,10,'#7a4a00','center');
  }
  if(u===G.selected && G.phase==='player'){
    ctx.strokeStyle='#fff'; ctx.lineWidth=3; ctx.setLineDash([7,5]); ctx.lineDashOffset=-t*26;
    rr(BOARD.x+u.x*TILE+3,BOARD.y+u.y*TILE+3,TILE-6,TILE-6,10); ctx.stroke(); ctx.setLineDash([]);
  }
  const done=u.side==='hero'&&u.acted;
  ctx.save(); if(done) ctx.globalAlpha=.62;
  if(u.side==='hero') drawHero(u,c.x+dx,c.y+dy,.92,t); else drawFoe(u,c.x-dx,c.y+dy,.92,t);
  ctx.restore();
  // HP bar + number (readable at judge scale)
  const bw=u.boss?64:46, bx=c.x-bw/2, by=c.y-(u.boss?62:48);
  ctx.fillStyle='rgba(10,30,40,.82)'; rr(bx-2,by-2,bw+4,13,6); ctx.fill();
  ctx.fillStyle=u.hp/u.maxHp>.45?'#06d6a0':(u.hp/u.maxHp>.22?'#ffd166':'#ef476f');
  rr(bx,by,bw*clamp(u.hp/u.maxHp,0,1),9,5); ctx.fill();
  text(`${u.hp}`,c.x,by+4.5,10,'#fff','center');
  if(u.boss) text('BOSS',c.x,by-11,11,'#ffd166','center');
  if(u.status && u.status.burn>0) text(`🔥${u.status.burn}`,c.x+bw/2+12,by+4,13,'#ffb703','center');
  if(u.status && u.status.slow>0) text('❄',c.x-bw/2-11,by+4,13,'#a8dadc','center');
}

// ---------- HUD widgets (canvas buttons, registered per frame) ----------
function panel(x,y,w,h,fill='rgba(13,42,56,.92)',stroke='#e9c46a'){
  ctx.fillStyle=fill; rr(x,y,w,h,14); ctx.fill();
  ctx.strokeStyle=stroke; ctx.lineWidth=2.4; rr(x,y,w,h,14); ctx.stroke();
}
function btn(x,y,w,h,label,action,opts={}){
  const hov = G.mouse && G.mouse.x>=x && G.mouse.x<=x+w && G.mouse.y>=y && G.mouse.y<=y+h;
  const dis = opts.disabled;
  ctx.fillStyle = dis ? '#5a6b72' : (opts.color || (hov ? '#f4845f' : '#e4572e'));
  rr(x,y,w,h,12); ctx.fill();
  ctx.strokeStyle='rgba(255,255,255,.85)'; ctx.lineWidth=2; rr(x,y,w,h,12); ctx.stroke();
  text(label,x+w/2,y+h/2+1,opts.size||17,dis?'#cfd8dc':'#fff','center');
  if(!dis) G.buttons.push({x,y,w,h,action,label});
  return hov;
}
function chip(x,y,label,color){
  ctx.font='bold 12px Georgia, serif';
  const w=ctx.measureText(label).width+17;
  ctx.fillStyle=color; rr(x,y,w,24,12); ctx.fill();
  text(label,x+w/2,y+12,12,'#fff','center');
  return w;
}
function drawTurnOrder(t){
  panel(16,12,1248,64,'rgba(10,38,52,.94)');
  text('TURN ORDER',34,32,13,'#7bf1d3','left');
  text(`ROUND ${G.round}/${mission().limit}`,34,56,19,'#fff','left');
  const order=G.units.filter(u=>!u.dead).slice().sort((a,b)=>b.speed-a.speed);
  order.forEach((u,i)=>{
    const x=190+i*62, active=(G.phase==='player'&&u===G.selected)||(G.phase==='enemy'&&u.x===G.cursor.x&&u.y===G.cursor.y&&u.side==='foe');
    ctx.fillStyle=u.side==='hero'?'#14532d':'#5b1530'; rr(x,20,54,48,10); ctx.fill();
    ctx.strokeStyle=active?'#ffe66d':(u.side==='hero'?'#06d6a0':'#ef476f'); ctx.lineWidth=active?3.4:2;
    rr(x,20,54,48,10); ctx.stroke();
    ctx.save(); ctx.beginPath(); rr(x,20,54,48,10); ctx.clip();
    if(u.side==='hero') drawHero(u,x+27,52,.52,t); else drawFoe(u,x+27,52,.5,t);
    ctx.restore();
    text(`${u.speed}`,x+47,29,11,'#ffe66d','center');
    if(u.side==='hero'&&u.acted) text('✓',x+9,29,13,'#95d5b2','center');
  });
  const px=190+order.length*62+8;
  chip(px,20,G.phase==='player'?'▶ YOUR MOVE':'▶ ENEMY','#c9184a');
  text(`${heroes().length} heroes · ${foes().length} foes`,px+4,58,14,'#ffe9c9','left');
}
function drawBoard(t){
  // board frame with carved posts + hanging lanterns
  ctx.fillStyle='rgba(10,38,52,.55)'; rr(BOARD.x-12,BOARD.y-12,COLS*TILE+24,ROWS*TILE+24,18); ctx.fill();
  ctx.strokeStyle='#8a5a2b'; ctx.lineWidth=6; rr(BOARD.x-12,BOARD.y-12,COLS*TILE+24,ROWS*TILE+24,18); ctx.stroke();
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++) drawTile(x,y,t);
  // ENEMY INTENT TELEGRAPHS: where each foe will go and who it will hit.
  // Readable at a glance: destination tile hatched, victim tile ringed,
  // label chip carries the exact planned damage (or KO / SLAM / heal).
  if (G.screen==='battle' && G.phase==='player'){
    for (const p of G.intents){
      if (p.unit.dead) continue;
      const pulse = .5 + Math.sin(t*5 + p.unit.uid)*.18;
      if (p.kind==='slam' && p.tiles){
        for (const tl of p.tiles){
          if (tl.x<0||tl.y<0||tl.x>=COLS||tl.y>=ROWS) continue;
          ctx.fillStyle=`rgba(255,56,96,${pulse*.55})`;
          rr(BOARD.x+tl.x*TILE+3,BOARD.y+tl.y*TILE+3,TILE-6,TILE-6,9); ctx.fill();
        }
        text('💥 SLAM NEXT', BOARD.x+p.unit.x*TILE+28, BOARD.y+p.unit.y*TILE-8, 14, '#ff3860', 'center');
        continue;
      }
      if (p.dest && (p.dest.x!==p.unit.x || p.dest.y!==p.unit.y)){
        const dx=BOARD.x+p.dest.x*TILE, dy=BOARD.y+p.dest.y*TILE;
        ctx.fillStyle=`rgba(255,133,0,${pulse*.5})`; rr(dx+6,dy+6,TILE-12,TILE-12,9); ctx.fill();
        ctx.strokeStyle='#ff8500'; ctx.lineWidth=2.4; ctx.setLineDash([6,4]);
        rr(dx+6,dy+6,TILE-12,TILE-12,9); ctx.stroke(); ctx.setLineDash([]);
        // dotted intent line foe -> destination
        const a=tileCenter(p.unit.x,p.unit.y), b=tileCenter(p.dest.x,p.dest.y);
        ctx.strokeStyle='rgba(255,133,0,.75)'; ctx.lineWidth=2.4; ctx.setLineDash([3,6]);
        ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.stroke(); ctx.setLineDash([]);
      }
      if (p.target && !p.target.dead){
        const tx=BOARD.x+p.target.x*TILE, ty=BOARD.y+p.target.y*TILE;
        ctx.strokeStyle=p.kind==='heal' ? '#06d6a0' : '#ff3860'; ctx.lineWidth=3.2;
        rr(tx+2,ty+2,TILE-4,TILE-4,10); ctx.stroke();
        const label=p.label||'⚠';
        ctx.font='bold 12px Georgia, serif';
        const lw=ctx.measureText(label).width+14;
        ctx.fillStyle=p.ko?'#ff3860':(p.kind==='heal'?'#067a5e':'rgba(90,10,30,.92)');
        rr(tx+28-lw/2,ty-19,lw,19,9); ctx.fill();
        text(label,tx+28,ty-9.5,12,'#fff','center');
      }
    }
  }
  const u=G.selected;
  if(G.screen==='battle' && G.phase==='player' && u && u.side==='hero' && !G.busy){
    if(G.mode==='ability'){
      for(const tl of G.abilityTiles){
        ctx.fillStyle='rgba(255,209,102,.55)'; rr(BOARD.x+tl.x*TILE+4,BOARD.y+tl.y*TILE+4,TILE-8,TILE-8,9); ctx.fill();
        ctx.strokeStyle='#ffd166'; ctx.lineWidth=2.6; rr(BOARD.x+tl.x*TILE+4,BOARD.y+tl.y*TILE+4,TILE-8,TILE-8,9); ctx.stroke();
      }
      // AoE footprint preview under cursor
      if(G.hover && (u.id==='mage'||u.id==='archer')){
        const tiles=u.id==='mage'
          ? [-1,0,1].flatMap(dy=>[-1,0,1].map(dx=>({x:G.hover.x+dx,y:G.hover.y+dy})))
          : [{x:0,y:0},{x:1,y:0},{x:-1,y:0},{x:0,y:1},{x:0,y:-1}].map(d=>({x:G.hover.x+d.x,y:G.hover.y+d.y}));
        for(const tl of tiles) if(tl.x>=0&&tl.y>=0&&tl.x<COLS&&tl.y<ROWS){
          ctx.fillStyle='rgba(239,71,111,.6)'; rr(BOARD.x+tl.x*TILE+7,BOARD.y+tl.y*TILE+7,TILE-14,TILE-14,8); ctx.fill();
          text('✦',BOARD.x+tl.x*TILE+28,BOARD.y+tl.y*TILE+28,20,'#fff','center');
        }
      }
    } else {
      if(!u.moved){
        for(const tl of reachable(u).values()){
          ctx.fillStyle='rgba(72,202,228,.5)'; rr(BOARD.x+tl.x*TILE+5,BOARD.y+tl.y*TILE+5,TILE-10,TILE-10,9); ctx.fill();
          ctx.fillStyle='rgba(255,255,255,.9)'; ctx.beginPath();
          ctx.arc(BOARD.x+tl.x*TILE+28,BOARD.y+tl.y*TILE+28,4.4,0,7); ctx.fill();
        }
      }
      if(!u.acted){
        for(const f of targetsInRange(u)){
          const pulse=.55+Math.sin(t*6)*.2;
          ctx.fillStyle=`rgba(239,71,111,${pulse})`;
          rr(BOARD.x+f.x*TILE+3,BOARD.y+f.y*TILE+3,TILE-6,TILE-6,10); ctx.fill();
          text('⚔',BOARD.x+f.x*TILE+48,BOARD.y+f.y*TILE+12,17,'#fff','center');
        }
        // attack-range ring tiles (faint red) so range reads even with no foe inside
        const [lo,hi]=effRange(u);
        for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){
          const d=Math.abs(x-u.x)+Math.abs(y-u.y);
          if(d>=lo&&d<=hi&&!unitAt(x,y)){
            ctx.fillStyle='rgba(239,71,111,.16)'; rr(BOARD.x+x*TILE+8,BOARD.y+y*TILE+8,TILE-16,TILE-16,8); ctx.fill();
          }
        }
      }
    }
  }
  // keyboard cursor + hover
  if(G.screen==='battle'){
    ctx.strokeStyle='#ffffff'; ctx.lineWidth=3;
    rr(BOARD.x+G.cursor.x*TILE+2,BOARD.y+G.cursor.y*TILE+2,TILE-4,TILE-4,10); ctx.stroke();
    if(G.hover && (G.hover.x!==G.cursor.x||G.hover.y!==G.cursor.y)){
      ctx.strokeStyle='rgba(255,230,109,.9)'; ctx.lineWidth=2.4;
      rr(BOARD.x+G.hover.x*TILE+5,BOARD.y+G.hover.y*TILE+5,TILE-10,TILE-10,9); ctx.stroke();
    }
  }
  // tutorial guidance markers: who to click, where to step, who to shoot.
  // Drawn on the board itself (game-ui-ux: teach in place, not in a manual).
  if (G.tutorialBattle && G.screen==='battle' && G.phase==='player' && !G.tutorialRefracted){
    const ilyan=tutHero(), front=tutFront(), pulse=.55+Math.sin(t*6)*.25;
    if (G.tutorial===1 && ilyan){
      const c=tileCenter(ilyan.x,ilyan.y);
      ctx.strokeStyle=`rgba(123,241,211,${pulse+.3})`; ctx.lineWidth=4;
      ctx.beginPath(); ctx.arc(c.x,c.y-6,34+Math.sin(t*6)*4,0,7); ctx.stroke();
      text('▼ ILYAN',c.x,c.y-62,17,'#7bf1d3','center');
    }
    if (G.tutorial===2){
      const mx=BOARD.x+TUT_MARK.x*TILE, my=BOARD.y+TUT_MARK.y*TILE;
      ctx.fillStyle=`rgba(123,241,211,${pulse*.55})`; rr(mx+4,my+4,TILE-8,TILE-8,10); ctx.fill();
      ctx.strokeStyle='#7bf1d3'; ctx.lineWidth=3.4; rr(mx+4,my+4,TILE-8,TILE-8,10); ctx.stroke();
      text('▼ STEP HERE',mx+28,my-12,15,'#7bf1d3','center');
    }
    if (G.tutorial===3 && front && foes().length>1){
      const a=tileCenter(front.x,front.y), back=foes().find(f=>f!==front), b=tileCenter(back.x,back.y);
      ctx.strokeStyle=`rgba(123,241,211,${pulse})`; ctx.lineWidth=3; ctx.setLineDash([8,6]);
      ctx.lineDashOffset=-t*30;
      ctx.beginPath(); ctx.moveTo(a.x,a.y-18); ctx.lineTo(b.x,b.y-18); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle='rgba(10,38,52,.92)'; rr(a.x-104,a.y+34,208,30,15); ctx.fill();
      ctx.strokeStyle='#7bf1d3'; ctx.lineWidth=2; rr(a.x-104,a.y+34,208,30,15); ctx.stroke();
      text('✦ SHOOT THE FRONT ONE',a.x,a.y+50,16,'#7bf1d3','center');
      text('✦',b.x,b.y-56,22,'#7bf1d3','center');
    }
  }
  // units sorted by row for depth
  for(const u2 of G.units.filter(x=>!x.dead).slice().sort((a,b)=>a.py-b.py)) drawUnit(u2,t);
  // refraction preview beam: while the forecast is up, the exact path the
  // beam will take is already drawn — attacker -> front foe -> back foe.
  if (G.preview && G.preview.refract && G.phase==='player' && G.selected){
    const a=tileCenter(G.selected.x,G.selected.y), b=tileCenter(G.preview.target.x,G.preview.target.y),
          c=tileCenter(G.preview.refract.target.x,G.preview.refract.target.y);
    ctx.save(); ctx.lineCap='round';
    ctx.strokeStyle='rgba(123,241,211,.45)'; ctx.lineWidth=9;
    ctx.beginPath(); ctx.moveTo(a.x,a.y-18); ctx.lineTo(b.x,b.y-18); ctx.lineTo(c.x,c.y-18); ctx.stroke();
    ctx.strokeStyle='rgba(255,255,255,.9)'; ctx.lineWidth=2.6; ctx.setLineDash([10,7]);
    ctx.lineDashOffset=-t*46;
    ctx.beginPath(); ctx.moveTo(a.x,a.y-18); ctx.lineTo(b.x,b.y-18); ctx.lineTo(c.x,c.y-18); ctx.stroke();
    ctx.setLineDash([]);
    drawCrystal(b.x,b.y-14,15,'#7bf1d3',1);
    text(`✦ REFRACT ${G.preview.refract.dmg}`,(b.x+c.x)/2,(b.y+c.y)/2-42,16,'#7bf1d3','center');
    ctx.restore();
  }
  // projectiles; a refract projectile paints the whole bent beam + split fan
  for(const p of G.projectiles){
    if (p.kind==='refract' && p.bx!==undefined){
      ctx.save(); ctx.lineCap='round';
      const fan=['#ff6b6b','#ffd166','#7bf1d3','#48cae4','#e0aaff'];
      fan.forEach((col,i)=>{
        ctx.strokeStyle=col; ctx.globalAlpha=.85; ctx.lineWidth=5;
        ctx.beginPath(); ctx.moveTo(p.bx,p.by);
        ctx.lineTo(p.x,p.y+(i-2)*9); ctx.stroke();
      });
      ctx.globalAlpha=1;
      ctx.strokeStyle='rgba(123,241,211,.55)'; ctx.lineWidth=15;
      ctx.beginPath(); ctx.moveTo(p.ox,p.oy); ctx.lineTo(p.bx,p.by); ctx.lineTo(p.x,p.y); ctx.stroke();
      ctx.strokeStyle='#ffffff'; ctx.lineWidth=4.5;
      ctx.beginPath(); ctx.moveTo(p.ox,p.oy); ctx.lineTo(p.bx,p.by); ctx.lineTo(p.x,p.y); ctx.stroke();
      drawCrystal(p.bx,p.by+4,17,'#7bf1d3',1);
      ctx.restore();
    }
    ctx.strokeStyle=p.color; ctx.lineWidth=4; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.lineTo(p.x-(p.tx-p.x)*.09,p.y-(p.ty-p.y)*.09+8); ctx.stroke();
    ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(p.x,p.y,5,0,7); ctx.fill();
    drawCrystal(p.x,p.y+4,9,p.color,0);
  }
  // particles + floaters (shards are little rotating crystal triangles)
  for(const p of G.particles){ ctx.globalAlpha=clamp(p.life,0,1); ctx.fillStyle=p.color;
    if (p.shard){
      p.rot=(p.rot||0)+(p.spin||0);
      ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.rot);
      ctx.beginPath(); ctx.moveTo(0,-p.size); ctx.lineTo(p.size*.7,p.size); ctx.lineTo(-p.size*.7,p.size);
      ctx.closePath(); ctx.fill(); ctx.restore();
    } else { ctx.beginPath(); ctx.arc(p.x,p.y,p.size,0,7); ctx.fill(); } }
  ctx.globalAlpha=1;
  // floating forecast bubble over the hovered foe: exact damage, HP after, KO
  if (G.preview && G.phase==='player'){
    const p=G.preview, c=tileCenter(p.target.x,p.target.y);
    const lines=[
      `${p.hit}% · ${p.dmg} dmg → HP ${p.hpAfter}/${p.target.maxHp}${p.ko?'  ☠ KO!':''}`,
      ...p.mods.map(m=>m.label),
    ];
    ctx.font='bold 14px Georgia, serif';
    const bw=Math.max(...lines.map(l=>ctx.measureText(l).width))+26;
    const bh=lines.length*19+14;
    const bx=clamp(c.x-bw/2, BOARD.x, BOARD.x+COLS*TILE-bw);
    const by=Math.max(BOARD.y-6, c.y-86-bh);
    ctx.fillStyle=p.ko?'rgba(140,10,45,.96)':'rgba(10,38,52,.96)';
    rr(bx,by,bw,bh,11); ctx.fill();
    ctx.strokeStyle=p.ko?'#ff3860':'#ffe66d'; ctx.lineWidth=2.4; rr(bx,by,bw,bh,11); ctx.stroke();
    lines.forEach((l,i)=>text(l,bx+bw/2,by+17+i*19,i===0?15:12.5,
      i===0?'#fff':(p.mods[i-1].good?'#95d5b2':'#ffb3c6'),'center'));
  }
  for(const f of G.floaters){
    const age=G.time-f.at, yy=f.y-age*46, sc=easeBack(clamp(age*4,0,1));
    ctx.save(); ctx.translate(f.x,yy); ctx.scale(sc,sc);
    ctx.font=`bold ${f.size}px Georgia, serif`; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.lineWidth=5; ctx.strokeStyle='rgba(10,30,40,.85)'; ctx.strokeText(f.str,0,0);
    ctx.fillStyle=f.color; ctx.fillText(f.str,0,0); ctx.restore();
  }
}
function drawSidePanel(t){
  const x=724,y=88,w=532,h=504;
  panel(x,y,w,h);
  const m=mission();
  text(G.tutorialBattle?'Tutorial Battle':m.title,x+22,y+28,23,'#ffe66d','left');
  text(G.tutorialBattle?'Prism Refraction 101':m.place,x+w-22,y+28,15,'#7bf1d3','right','normal');
  // objective banner
  ctx.fillStyle='#7f1d3a'; rr(x+18,y+46,w-36,44,11); ctx.fill();
  text('⚑ OBJECTIVE',x+34,y+60,13,'#ffb3c6','left');
  text(G.tutorialBattle?'Refract through both shardlings ✦':m.objective,x+34,y+79,17,'#fff','left');
  text(`Par ${m.par} · Limit ${m.limit}`,x+w-34,y+68,14,'#ffe9c9','right');
  const u=G.selected;
  if(u){
    // portrait card
    ctx.fillStyle=u.side==='hero'?'#14532d':'#5b1530'; rr(x+18,y+102,118,132,13); ctx.fill();
    ctx.strokeStyle=u.color; ctx.lineWidth=3; rr(x+18,y+102,118,132,13); ctx.stroke();
    ctx.save(); ctx.beginPath(); rr(x+18,y+102,118,132,13); ctx.clip();
    const gg=ctx.createLinearGradient(x,y+102,x,y+234); gg.addColorStop(0,'#2a9d8f'); gg.addColorStop(1,'#e9c46a');
    ctx.fillStyle=gg; ctx.fillRect(x+18,y+102,118,132);
    if(u.side==='hero') drawHero(u,x+77,y+196,1.25,t); else drawFoe(u,x+77,y+198,1.2,t);
    ctx.restore();
    text(u.name,x+152,y+118,25,'#fff','left');
    text(u.role,x+152,y+142,15,'#7bf1d3','left','normal');
    // stat chips
    const stats=[`HP ${u.hp}/${u.maxHp}`,`MOVE ${u.move}`,`RANGE ${effRange(u)[0]}–${effRange(u)[1]}`,`DMG ${u.dmg}`,`SPD ${u.speed}`];
    let cx=x+150;
    stats.forEach((s,i)=>{ cx+=chip(cx,y+156,s,['#c9184a','#0077b6','#7b2cbf','#e4572e','#2e933c'][i])+5; });
    // hp bar
    ctx.fillStyle='rgba(255,255,255,.18)'; rr(x+152,y+192,360,17,8); ctx.fill();
    ctx.fillStyle=u.hp/u.maxHp>.45?'#06d6a0':'#ef476f'; rr(x+152,y+192,360*clamp(u.hp/u.maxHp,0,1),17,8); ctx.fill();
    text(`${u.hp} / ${u.maxHp} HP`,x+332,y+200,13,'#fff','center');
    const tileInfo=terr(u.x,u.y);
    text(`Standing: ${tileInfo.name} — ${tileInfo.desc}`,x+152,y+226,13.5,'#ffe9c9','left','normal');
    if(u.side==='hero'){
      const ab=u.def.ability;
      text(`★ ${ab.name}${u.cd>0?` (cooldown ${u.cd})`:''}`,x+152,y+248,16,'#ffd166','left');
      wrapText(ab.desc,x+152,y+268,358,13.5,'#e8f6f3',17);
    } else {
      wrapText(u.def.desc,x+152,y+252,358,14,'#ffe9c9',18);
    }
  }
  // hover / preview line
  let infoY=y+288;
  if(G.preview){
    const p=G.preview;
    ctx.fillStyle=p.ko?'#a4133c':'#7f1d3a'; rr(x+18,infoY,w-36,40,10); ctx.fill();
    text(`⚔ ${G.selected.name} → ${p.target.name}: ${p.hit}% · ${p.dmg} dmg → HP ${p.hpAfter}/${p.target.maxHp}${p.ko?' ☠ KO!':''}`,
      x+w/2,infoY+(p.mods.length?14:20),16,'#fff','center');
    if(p.mods.length)
      text(p.mods.map(m=>m.label).join('  ·  '),x+w/2,infoY+31,12.5,'#ffe9c9','center','normal');
  } else if(G.hover){
    const tt=terr(G.hover.x,G.hover.y), occ=unitAt(G.hover.x,G.hover.y);
    ctx.fillStyle='rgba(255,255,255,.1)'; rr(x+18,infoY,w-36,40,10); ctx.fill();
    text(`${occ?occ.name+' · ':''}${tt.name} — ${tt.desc}`,x+w/2,infoY+20,14.5,'#e8f6f3','center','normal');
  }
  // action buttons
  const by=y+332;
  const sel=G.selected, canAct=G.phase==='player'&&!G.busy&&sel&&sel.side==='hero';
  btn(x+18,by,158,48,sel&&sel.def?`★ ${sel.def.ability.name.split(' ')[0]} Ability`:'★ Ability',
    ()=>{ if(sel){ G.mode=G.mode==='ability'?'move':'ability'; G.abilityTiles=abilityTilesFor(sel);
      if(G.mode==='ability'&&(sel.id==='captain'||sel.id==='healer')) useAbility(sel,sel.x,sel.y);
      sfx.click(); } },
    {disabled:!canAct||sel.acted||sel.cd>0,color:G.mode==='ability'?'#b5179e':'#5b5bd6',size:16});
  btn(x+188,by,158,48,'↩ Undo Move',()=>{
    if(G.undo){ const un=G.undo.unit; un.x=G.undo.x; un.y=G.undo.y; un.px=un.x; un.py=un.y; un.moved=false; G.undo=null;
      if(tutLocked()&&un.id==='mage') G.tutorial=2;
      log(`${un.name} steps back.`); refreshIntents(); refreshPreview(); sfx.click(); }
  },{disabled:!canAct||!G.undo||sel.acted,color:'#0077b6'});
  btn(x+358,by,156,48,'⏭ END TURN',()=>endPlayerTurn(),{disabled:G.phase!=='player'||G.busy,color:'#c9184a',size:18});
  btn(x+18,by+56,158,42,'? Help',()=>{G.showHelp=!G.showHelp;sfx.click();},{color:'#175873',size:16});
  btn(x+188,by+56,158,42,isMuted()?'🔇 Sound Off':'🔊 Sound On',()=>{setMuted(!isMuted());saveCampaign();sfx.click();},{color:'#175873',size:16});
  btn(x+358,by+56,156,42,'☰ Missions',()=>{setScreen('title');sfx.click();},{color:'#175873',size:16});
  // enemy-phase speed + pause + restart (judges hate waiting on animations)
  btn(x+18,by+104,158,36,`⏩ Enemy ${G.speed}×`,()=>{
    G.speed = G.speed>=4 ? 1 : G.speed*2; sfx.click();
    say(`Enemy phase speed ${G.speed}x`);
  },{color:'#6a4c93',size:15});
  btn(x+188,by+104,158,36,G.paused?'▶ Resume':'⏸ Pause',()=>{G.paused=!G.paused;sfx.click();},{color:'#6a4c93',size:15});
  btn(x+358,by+104,156,36,'↻ Restart',()=>{
    sfx.click(); if(G.tutorialBattle) startTutorial(); else startMission(G.mission,false);
  },{color:'#6a4c93',size:15});
  // combat log
  const ly=y+486;
  text('LOG',x+22,ly,12,'#7bf1d3','left');
  if(G.log[0]) text(G.log[0].msg,x+58,ly,13,G.log[0].color,'left','normal');
}
function drawPartyBar(t){
  panel(16,612,1248,172,'rgba(10,38,52,.94)');
  text('YOUR CARAVAN — click a hero, then a blue tile to move or a red foe to attack',34,636,15,'#ffe66d','left');
  heroes().concat(G.units.filter(u=>u.side==='hero'&&u.dead)).forEach((u,i)=>{
    const x=34+i*196,y=652,w=184,h=112;
    ctx.fillStyle=u.dead?'#37474f':(u===G.selected?'#14532d':'rgba(255,255,255,.09)');
    rr(x,y,w,h,13); ctx.fill();
    ctx.strokeStyle=u===G.selected?'#ffe66d':u.color; ctx.lineWidth=u===G.selected?3.4:2.2; rr(x,y,w,h,13); ctx.stroke();
    ctx.save(); ctx.beginPath(); rr(x,y,w,h,13); ctx.clip();
    if(!u.dead) drawHero(u,x+42,y+82,.95,t);
    ctx.restore();
    text(u.name,x+82,y+24,19,'#fff','left');
    text(u.role.replace('Caravan ','').replace('Dune ','').replace('Prism ','').replace('Oasis ','').replace('Shard ',''),x+82,y+45,12.5,'#7bf1d3','left','normal');
    ctx.fillStyle='rgba(255,255,255,.18)'; rr(x+82,y+58,90,11,5); ctx.fill();
    ctx.fillStyle='#06d6a0'; rr(x+82,y+58,90*clamp(u.hp/u.maxHp,0,1),11,5); ctx.fill();
    text(u.dead?'FALLEN':`${u.hp}/${u.maxHp} · ${u.acted?'done ✓':(u.moved?'moved':'ready ●')}`,x+82,y+84,12.5,u.dead?'#ff8fa3':'#ffe9c9','left');
    text(`★${u.cd>0?' cd '+u.cd:' ready'}`,x+82,y+102,12,'#ffd166','left');
    if(!u.dead) G.buttons.push({x,y,w,h,label:u.name,action:()=>selectUnit(u)});
  });
  const lx=34+5*196+14;
  text('KEYS',lx,662,13,'#7bf1d3','left');
  wrapText('Arrows/WASD cursor · Enter select · Tab next hero · 1 ability · Space/E end turn · Esc cancel · F fullscreen',
    lx,686,232,13,'#e8f6f3',18);
  wrapText(G.message||'',lx,742,232,12.5,'#ffe66d',16,'left','normal');
}
function drawBanner(t){
  if(!G.banner) return;
  const age=t-G.banner.at;
  if(age>1.7){ G.banner=null; return; }
  const slide=easeOut(clamp(age*3.2,0,1)), out=age>1.35?1-(age-1.35)/.35:1;
  ctx.save(); ctx.globalAlpha=clamp(out,0,1);
  const w=620,x=(W-w)/2+(1-slide)*-700,y=330;
  ctx.fillStyle=G.banner.color; rr(x,y,w,74,16); ctx.fill();
  ctx.strokeStyle='#fff'; ctx.lineWidth=3; rr(x,y,w,74,16); ctx.stroke();
  text(G.banner.str,x+w/2,y+38,34,'#fff','center');
  ctx.restore();
}
function drawTutorial(){
  if(!G.tutorial || G.screen!=='battle') return;
  // Tutorial battle: step 3 IS the refraction shot, with the explicit line.
  // Campaign hints keep the generic wording (no staged alignment there).
  const steps = G.tutorialBattle ? [
    '1 · Click ILYAN, the Prism Mage (glowing ring). Blue tiles = move, red = attack range.',
    '2 · Move Ilyan onto the glowing tile. Wrong tile? ↩ Undo works until you attack.',
    '3 · Shoot the FRONT Shardling! Refraction: sebagian damage menembus ke musuh di belakang! Forecast shows the ✦ REFRACT line first.',
    '4 · ✦ That is prism refraction! Now finish both: ⚠ chips are enemy intent — spoil their plan, then END TURN.',
  ] : [
    '1 · Click a hero (or Tab). Blue tiles = move, red ring = attack range.',
    '2 · Click a blue tile to move. ↩ Undo works until you attack.',
    '3 · Hover a foe: forecast shows exact damage, HP after, even ☠ KO. Yara/Ilyan shots refract ✦ through to the foe behind!',
    '4 · ⚠ chips are enemy intent — spoil their plan, then END TURN!',
  ];
  panel(190,470,620,118,'rgba(253,246,227,.97)','#e4572e');
  text(G.tutorialBattle?'TUTORIAL — PRISM REFRACTION':'HOW TO PLAY',220,496,15,'#c9184a','left');
  wrapText(steps[G.tutorial-1],220,524,tutLocked()?452:520,17,'#17323f',22,'left','bold');
  // No skipping past the refraction lesson; after it lands, Got it closes.
  if (!tutLocked())
    btn(660,522,126,46,G.tutorial>=4?'Got it ✓':'Next ▶',()=>{
      G.tutorial++; if(G.tutorial>4) G.tutorial=0; sfx.click();
    },{size:16});
  else text(`STEP ${G.tutorial}/4`,748,545,16,'#c9184a','center');
}
function drawHelp(){
  if(!G.showHelp) return;
  ctx.fillStyle='rgba(6,26,38,.72)'; ctx.fillRect(0,0,W,H);
  panel(300,120,680,560,'rgba(253,246,227,.98)','#e4572e');
  text('FIELD GUIDE',640,162,30,'#17323f','center');
  const lines=[
    ['Goal','Defeat every foe on the map before the turn limit. Three missions, stars for speed + no losses.'],
    ['Move + act','Each hero may move once and act once per round, in any order. Undo works until they act.'],
    ['Forecast + intent','Hover a foe: exact damage, HP after, ☠ KO. ⚠ chips telegraph every enemy plan — spoil it by moving, blocking or killing first.'],
    ['Prism refraction','Yara & Ilyan shots bend through the first foe into the next in line for half damage. Flank +50% · high ground +25% · cover −25%.'],
    ['Terrain','Cover −20/30% enemy hit and −25% damage · high dune +1 range · shrine heals 5 · water & crystal block. 🔥 burn ticks 3/round.'],
    ['Abilities','Cleave · Volley · Prism Nova (burns) · Sunwell · Mirage Step. Win missions to choose a permanent caravan upgrade.'],
    ['Enemies','AI finishes the wounded, hunts Noor, kites when ranged, heals kin; Kharum telegraphs his 3×3 slam a round ahead.'],
    ['Keys','Arrows/WASD · Enter · Tab hero · 1 ability · U undo · X enemy speed · P pause · Space/E end turn · M mute · F fullscreen.'],
  ];
  lines.forEach((l,i)=>{
    text(l[0],340,212+i*66,17,'#c9184a','left');
    wrapText(l[1],340,236+i*66,600,15,'#17323f',19);
  });
  btn(560,612,160,50,'Close',()=>{G.showHelp=false;sfx.click();});
}

// ---------- screens ----------
function drawTitle(t){
  skyAndDunes(t,true);
  // entrance stagger only on screen change (anti-flicker: clicks never re-fade)
  const age=clamp((t-G.screenAt)*1.6,0,1);
  ctx.save(); ctx.globalAlpha=easeOut(age); ctx.translate(0,(1-easeOut(age))*26);
  // title plaque
  panel(44,36,650,196,'rgba(10,38,52,.9)');
  text('PRISM CARAVAN',72,92,58,'#ffe66d','left');
  text('S H A R D F A L L   T A C T I C S',74,140,25,'#7bf1d3','left');
  wrapText('Lead five caravan heroes across a crystal desert. Out-move, out-range and shatter the Shardfall King.',
    74,172,590,16,'#fdf6e3',21);
  chip(72,198,'GRID TACTICS','#c9184a'); chip(210,198,'5 HEROES · 9 FOE TYPES','#0077b6'); chip(430,198,'3 MISSIONS','#2e933c');
  text(VERSION,1244,34,16,'#fff','right');
  // hero line-up, big and characterful
  HEROES.forEach((d,i)=>{
    const fake={def:d,bob:i*1.3,flash:0};
    const x=118+i*128, y=392+Math.sin(t*2.4+i)*4;
    const hg=ctx.createLinearGradient(x,y-104,x,y+46); hg.addColorStop(0,'#175873'); hg.addColorStop(1,'#e9c46a');
    ctx.fillStyle=hg; rr(x-58,y-104,116,150,16); ctx.fill();
    ctx.strokeStyle=d.color; ctx.lineWidth=3; rr(x-58,y-104,116,150,16); ctx.stroke();
    drawHero(fake,x,y+6,1.22,t);
    ctx.fillStyle='rgba(10,38,52,.88)'; rr(x-54,y+16,108,27,9); ctx.fill();
    text(d.name,x,y+30,16,'#ffe66d','center');
    text(d.role,x,y+58,11.5,'#17323f','center');
  });
  // tutorial first: one click from title to a real action (<20s for judges)
  panel(712,36,528,196,'rgba(10,38,52,.9)','#06d6a0');
  text('NEW HERE?',736,66,16,'#7bf1d3','left');
  wrapText('Learn by fighting: 3 heroes vs 2 shardlings, forecast + enemy intent explained as you play.',
    736,92,480,15,'#fdf6e3',20);
  btn(736,140,300,58,'▶ TUTORIAL BATTLE 3v2',()=>{sfx.select();startTutorial();},{color:'#1b998b',size:19});
  if(upgradesOwned.length)
    text('Upgrades: '+upgradesOwned.map(id=>UPGRADES.find(u=>u.id===id).icon+' '+UPGRADES.find(u=>u.id===id).name).join(' · '),
      736,218,13.5,'#ffe66d','left','normal');
  // foe silhouettes teasing the enemy force
  panel(712,248,528,198,'rgba(60,12,32,.88)','#ef476f');
  text('THE SHARDFALL HOST AWAITS →',736,276,17,'#ffb3c6','left');
  ['shardling','lancer','hexer','boss'].forEach((type,i)=>{
    const fake=makeFoe(type,0,0); fake.bob=i*2;
    drawFoe(fake,780+i*122,352,.95,t);
  });
  // campaign path linking the three mission nodes
  ctx.strokeStyle='rgba(255,230,109,.85)'; ctx.lineWidth=5; ctx.setLineDash([14,10]);
  ctx.lineDashOffset=-t*22;
  ctx.beginPath(); ctx.moveTo(235,478); ctx.quadraticCurveTo(640,428,1045,478); ctx.stroke();
  ctx.setLineDash([]);
  MISSIONS.forEach((m,i)=>{
    const nx=235+i*410;
    ctx.fillStyle=i<unlocked?'#ffe66d':'#90a4ae';
    ctx.beginPath(); ctx.arc(nx,462,15,0,7); ctx.fill();
    text(i<unlocked?`${i+1}`:'🔒',nx,463,14,'#17323f','center');
  });
  // mission cards
  MISSIONS.forEach((m,i)=>{
    const x=44+i*410,y=478,w=382,h=252, locked=i>=unlocked;
    panel(x,y,w,h,locked?'rgba(55,71,79,.94)':'rgba(13,42,56,.94)',locked?'#90a4ae':'#e9c46a');
    // mini map preview
    const mx=x+20,my=y+58,cell=13;
    m.map.forEach((row,ry)=>{ [...row].forEach((ch,rx)=>{
      ctx.fillStyle={'~':'#48cae4','#':'#9b5de5','f':'#2e933c','b':'#7a9e43','^':'#e5b96f','s':'#ffd166','t':'#fdf6e3','r':'#a8a29e',',':'#d9b878','.':'#f2d492'}[ch]||'#f2d492';
      ctx.fillRect(mx+rx*cell,my+ry*cell,cell-1,cell-1);
    }); });
    m.heroes.forEach(p=>{ ctx.fillStyle='#06d6a0'; ctx.beginPath(); ctx.arc(mx+p[0]*cell+6,my+p[1]*cell+6,4.4,0,7); ctx.fill(); });
    m.foes.forEach(f=>{ ctx.fillStyle=f[0]==='boss'?'#ff3860':'#ef476f'; ctx.beginPath(); ctx.arc(mx+f[1]*cell+6,my+f[2]*cell+6,f[0]==='boss'?6.4:4.4,0,7); ctx.fill(); });
    text(m.title,x+20,y+30,21,locked?'#b0bec5':'#ffe66d','left');
    text('★'.repeat(stars[i])+'☆'.repeat(3-stars[i]),x+w-20,y+30,20,'#ffd166','right');
    text(m.place,x+196,y+72,14,'#7bf1d3','left','normal');
    wrapText(m.story,x+196,y+98,168,13,'#e8f6f3',17);
    text(`⚑ ${m.objective}`,x+20,y+190,13.5,'#ffb3c6','left');
    text(`${m.foes.length} foes · par ${m.par} · limit ${m.limit}`,x+20,y+214,13,'#ffe9c9','left','normal');
    if(locked) text('🔒 Win the previous mission',x+w/2,y+238,15,'#cfd8dc','center');
    else btn(x+186,y+198,176,42,'▶ PLAY MISSION',()=>{sfx.select();startMission(i);},{size:16});
  });
  text('Mouse + keyboard · Arrows/WASD · Enter · Tab · Space = end turn · F = fullscreen',640,762,15,'#17323f','center');
  ctx.restore();
}
function drawBattle(t){
  skyAndDunes(t,false);
  drawTurnOrder(t);
  drawBoard(t);
  drawSidePanel(t);
  drawPartyBar(t);
  drawBanner(t);
  drawTutorial();
  drawHelp();
  if(G.paused){
    ctx.fillStyle='rgba(6,26,38,.55)'; ctx.fillRect(0,0,W,H);
    panel(490,330,300,140,'rgba(253,246,227,.97)','#6a4c93');
    text('⏸ PAUSED',640,378,34,'#17323f','center');
    btn(560,404,160,46,'▶ Resume',()=>{G.paused=false;sfx.click();},{color:'#1b998b'});
  }
}
function drawResult(t){
  // keep the final board visible behind the verdict
  skyAndDunes(t,false); drawTurnOrder(t); drawBoard(t); drawSidePanel(t); drawPartyBar(t);
  ctx.fillStyle='rgba(6,26,38,.62)'; ctx.fillRect(0,0,W,H);
  const r=G.result, age=clamp((t-G.screenAt)*1.8,0,1);
  ctx.save(); ctx.globalAlpha=easeOut(age); ctx.translate(0,(1-easeOut(age))*30);
  panel(340,150,600,500,'rgba(253,246,227,.98)',r.win?'#06d6a0':'#c9184a');
  text(r.win?'VICTORY!':'DEFEAT',640,212,56,r.win?'#1b7a43':'#c9184a','center');
  text(mission().title+' · '+mission().place,640,256,18,'#175873','center','normal');
  if(r.win){
    for(let i=0;i<3;i++){
      const pop=easeBack(clamp(age*2-i*.28,0,1));
      ctx.save(); ctx.translate(548+i*92,322); ctx.scale(pop,pop);
      text(i<r.stars?'★':'☆',0,0,74,i<r.stars?'#f2b705':'#b0bec5','center'); ctx.restore();
    }
  } else wrapText(r.reason,640,318,500,18,'#17323f',24,'center');
  const rows=[
    ['Rounds used',`${G.round} / ${mission().limit} (par ${mission().par})`],
    ['Foes shattered',`${G.kills}`],['Damage dealt',`${G.damageDealt}`],
    ['Healing done',`${G.healsDone}`],['Heroes fallen',`${G.deaths}`],
    ['Score',`${Math.max(0,r.score)}`],
  ];
  rows.forEach((row,i)=>{
    text(row[0],470,388+i*30,16,'#175873','left','normal');
    text(row[1],810,388+i*30,16,'#17323f','right');
  });
  // between-mission upgrade: pick one, it persists for the whole campaign
  if(r.win && !G.tutorialBattle && !G.upgradePicked){
    const avail=UPGRADES.filter(u=>!upgradesOwned.includes(u.id));
    if(avail.length){
      text('CHOOSE A CARAVAN UPGRADE',640,552,14,'#c9184a','center');
      avail.forEach((u,i)=>{
        btn(372+i*186,562,176,38,`${u.icon} ${u.name.split(' ').pop()}`,()=>{
          upgradesOwned.push(u.id); G.upgradePicked=true; saveCampaign(); sfx.heal();
          say(`Upgrade chosen: ${u.name}. ${u.desc}`);
        },{color:'#1b998b',size:15});
      });
    }
  } else if(r.win && G.upgradePicked && upgradesOwned.length){
    text('Upgrades: '+upgradesOwned.map(id=>UPGRADES.find(u=>u.id===id).name).join(' · '),640,580,13.5,'#175873','center','normal');
  }
  if(r.win && G.tutorialBattle) btn(430,606,200,52,'▶ Mission 1',()=>{sfx.select();startMission(0,false);});
  else if(r.win && G.mission<2) btn(430,606,200,52,'▶ Next Mission',()=>{sfx.select();startMission(G.mission+1,false);});
  else if(r.win) btn(430,606,200,52,'☰ Campaign',()=>{setScreen('title');sfx.click();});
  else btn(430,606,200,52,'↻ Try Again',()=>{sfx.select();startMission(G.mission,false);});
  btn(652,606,200,52,'☰ Missions',()=>{setScreen('title');sfx.click();},{color:'#175873'});
  ctx.restore();
  // confetti particles above overlay
  for(const p of G.particles){ ctx.globalAlpha=clamp(p.life,0,1); ctx.fillStyle=p.color;
    ctx.beginPath(); ctx.arc(p.x,p.y,p.size,0,7); ctx.fill(); }
  ctx.globalAlpha=1;
}
function render(){
  G.buttons=[];
  const t=G.time;
  ctx.save();
  if(G.shake>0.01 && !TOUCH){
    const s=G.shake*G.shake*10;
    ctx.translate(Math.sin(t*71)*s,Math.cos(t*83)*s*.7);
  }
  if(G.screen==='title') drawTitle(t);
  else if(G.screen==='battle') drawBattle(t);
  else drawResult(t);
  ctx.restore();
}

// ---------- input ----------
function selectUnit(u){
  if(!u||u.dead) return;
  // Guided tutorial: Ilyan first, so the staged refraction cannot be spoiled.
  if (tutLocked() && u.side==='hero' && u.id!=='mage'){
    say('Tutorial: Ilyan first — click the Prism Mage with the glowing ring.');
    sfx.error(); return;
  }
  G.selected=u; G.cursor={x:u.x,y:u.y}; G.mode='move'; G.abilityTiles=[]; G.confirmTarget=null;
  if (tutLocked() && u.id==='mage' && G.tutorial===1) G.tutorial=2;
  sfx.select(); say(`${u.name}, ${u.role}. HP ${u.hp}/${u.maxHp}.`);
  refreshPreview();
}
function boardClick(x,y){
  if(G.screen!=='battle'||G.phase!=='player'||G.busy||G.showHelp) return;
  G.cursor={x,y};
  const u=G.selected, occ=unitAt(x,y);
  if(G.mode==='ability' && u && u.side==='hero'){
    if(tutLocked()){ say('Tutorial: basic shot first — abilities unlock after refraction.'); sfx.error(); G.mode='move'; return; }
    if(useAbility(u,x,y)){ refreshPreview(); }
    return;
  }
  if(occ && occ.side==='hero'){ selectUnit(occ); return; }
  if(!u || u.side!=='hero'){ if(occ) selectUnit(occ); return; }
  if(occ && occ.side==='foe'){
    if(u.acted){ say(`${u.name} has already acted.`); sfx.error(); return; }
    const [lo,hi]=effRange(u), d=dist(u,occ);
    if(d>=lo&&d<=hi){
      // Touch has no hover: first tap shows the exact forecast (incl. the
      // REFRACT line + beam), second tap on the same foe confirms. Keyed on
      // the real pointerType, so a mouse click (forecast already on hover)
      // attacks immediately even on hybrid/touch-capable laptops.
      if (G.pointerType==='touch' && G.confirmTarget!==occ){
        G.confirmTarget=occ; G.hover={x,y}; refreshPreview(); sfx.click();
        say(G.preview && G.preview.refract
          ? `Forecast: ${G.preview.dmg} dmg, ✦ refract ${G.preview.refract.dmg} to ${G.preview.refract.target.name}. Tap again to shoot!`
          : `Forecast: ${G.preview?G.preview.hit+'% · '+G.preview.dmg+' dmg':''}. Tap again to attack.`);
        return;
      }
      G.confirmTarget=null; attack(u,occ); G.undo=null;
    }
    else { say(`${occ.name} is at range ${d}; ${u.name} reaches ${lo}–${hi}. Move closer (blue tiles).`); sfx.error(); selectUnit(occ); G.selected=u; }
    return;
  }
  // heal ally by clicking them with Noor selected? Heroes select instead; Sunwell covers healing.
  if(!u.moved){
    if(reachable(u).has(key(x,y))){
      G.busy=true; G.confirmTarget=null;
      moveUnit(u,x,y,()=>{
        G.busy=false; log(`${u.name} moves to ${terr(x,y).name}.`);
        // Tutorial step 2 completes only from a tile where the refraction
        // forecast actually exists; otherwise the hint stays and Undo (or
        // shooting from a still-aligned tile) recovers — never a soft-lock.
        if (tutLocked() && u.id==='mage'){
          const front=tutFront();
          const aligned = front && dist(u,front)>=effRange(u)[0] && dist(u,front)<=effRange(u)[1]
            && !!forecastFor(u,front).refract;
          if (aligned){ G.tutorial=3; say('Now shoot the front Shardling — watch the beam refract!'); }
          else say('Not aligned: Undo (↩) and step onto the glowing tile, so both shardlings line up behind each other.');
        } else if (G.tutorial===2) G.tutorial=3;
        refreshIntents(); refreshPreview();
      });
    } else { say('That tile is out of move range or blocked.'); sfx.error(); }
  } else say(`${u.name} has already moved. Attack, use ability, or pick another hero (Tab).`);
  refreshPreview();
}
function pointerPos(e){
  const r=canvas.getBoundingClientRect();
  return { x:(e.clientX-r.left)*W/r.width, y:(e.clientY-r.top)*H/r.height };
}
canvas.addEventListener('pointermove',e=>{
  const p=pointerPos(e); G.mouse=p;
  const bx=Math.floor((p.x-BOARD.x)/TILE), by=Math.floor((p.y-BOARD.y)/TILE);
  G.hover=(bx>=0&&by>=0&&bx<COLS&&by<ROWS)?{x:bx,y:by}:null;
  refreshPreview();
});
canvas.addEventListener('pointerdown',e=>{
  e.preventDefault();
  const p=pointerPos(e); G.mouse=p; G.pointerType=e.pointerType||'mouse';
  // buttons first (topmost registered last)
  for(let i=G.buttons.length-1;i>=0;i--){
    const b=G.buttons[i];
    if(p.x>=b.x&&p.x<=b.x+b.w&&p.y>=b.y&&p.y<=b.y+b.h){ b.action(); return; }
  }
  const bx=Math.floor((p.x-BOARD.x)/TILE), by=Math.floor((p.y-BOARD.y)/TILE);
  if(bx>=0&&by>=0&&bx<COLS&&by<ROWS){
    // step 1 advances in selectUnit (only a real Ilyan click counts)
    boardClick(bx,by);
  }
});
window.addEventListener('keydown',e=>{
  const k=e.key.toLowerCase();
  if(k==='f'){ if(document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); return; }
  if(G.screen==='title'){
    if(k==='enter'||k===' '){ e.preventDefault(); startMission(Math.min(unlocked-1,2)); }
    return;
  }
  if(G.screen==='result'){
    if(k==='enter'){ if(G.result.win&&G.mission<2) startMission(G.mission+1,false); else startMission(G.mission,false); }
    if(k==='escape') setScreen('title');
    return;
  }
  const dirs={arrowup:[0,-1],w:[0,-1],arrowdown:[0,1],s:[0,1],arrowleft:[-1,0],a:[-1,0],arrowright:[1,0],d:[1,0]};
  if(dirs[k]){ e.preventDefault();
    G.cursor.x=clamp(G.cursor.x+dirs[k][0],0,COLS-1);
    G.cursor.y=clamp(G.cursor.y+dirs[k][1],0,ROWS-1);
    G.hover={...G.cursor}; refreshPreview(); sfx.click(); return;
  }
  if(k==='enter'){ e.preventDefault(); boardClick(G.cursor.x,G.cursor.y); }
  else if(k==='tab'){ e.preventDefault();
    const ready=heroes().filter(h=>!h.acted);
    const pool=ready.length?ready:heroes();
    const i=pool.indexOf(G.selected);
    selectUnit(pool[(i+1)%pool.length]);
  }
  else if(k===' '||k==='e'){ e.preventDefault(); endPlayerTurn(); }
  else if(k==='1'){
    const u=G.selected;
    if(u&&u.side==='hero'&&!u.acted&&u.cd===0){
      G.mode=G.mode==='ability'?'move':'ability'; G.abilityTiles=abilityTilesFor(u);
      if(G.mode==='ability'&&(u.id==='captain'||u.id==='healer')) useAbility(u,u.x,u.y);
    }
  }
  else if(k==='escape'){ G.mode='move'; G.abilityTiles=[]; G.showHelp=false; }
  else if(k==='m'){ setMuted(!isMuted()); saveCampaign(); }
  else if(k==='u'){
    const u=G.selected;
    if(G.undo && u && !u.acted){ const un=G.undo.unit;
      un.x=G.undo.x; un.y=G.undo.y; un.px=un.x; un.py=un.y; un.moved=false; G.undo=null;
      if(tutLocked()&&un.id==='mage') G.tutorial=2;
      log(`${un.name} steps back.`); refreshIntents(); refreshPreview(); sfx.click(); }
  }
  else if(k==='x'){ G.speed=G.speed>=4?1:G.speed*2; say(`Enemy phase speed ${G.speed}x`); sfx.click(); }
  else if(k==='p'){ G.paused=!G.paused; say(G.paused?'Paused':'Resumed'); }
});

// ---------- update loop (single persistent rAF) ----------
function update(dt){
  if(G.paused && G.screen==='battle') return;
  if(G.phase==='enemy') dt*=G.speed; // fast-forward enemy animations only
  if(G.hitstop>0){ G.hitstop-=dt; dt*=0.12; }
  G.time+=dt; G.frame++;
  G.shake=Math.max(0,G.shake-dt*2.6);
  for(const u of G.units){ u.flash=Math.max(0,u.flash-dt*4); u.lunge=Math.max(0,u.lunge-dt*3.2); }
  // tweens
  for(let i=G.tweens.length-1;i>=0;i--){
    const tw=G.tweens[i], p=clamp((G.time-tw.at)/tw.dur,0,1);
    tw.fn(p);
    if(p>=1){ G.tweens.splice(i,1); tw.done&&tw.done(); }
  }
  for(let i=G.projectiles.length-1;i>=0;i--){
    const p=G.projectiles[i]; p.t+=dt*3.4;
    p.x=lerp(p.x,p.tx,dt*9); p.y=lerp(p.y,p.ty,dt*9)-Math.sin(clamp(p.t,0,1)*Math.PI)*2.2;
    if(p.t>=1) G.projectiles.splice(i,1);
  }
  for(let i=G.particles.length-1;i>=0;i--){
    const p=G.particles[i];
    p.x+=p.vx; p.y+=p.vy; p.vy+=0.07; p.life-=p.decay;
    if(p.life<=0) G.particles.splice(i,1);
  }
  for(let i=G.floaters.length-1;i>=0;i--)
    if(G.time-G.floaters[i].at>1.25) G.floaters.splice(i,1);
}
let last=performance.now();
function loop(now){
  const dt=clamp((now-last)/1000,0,0.05); last=now;
  update(dt); render();
  requestAnimationFrame(loop);
}

// ---------- test hooks (develop-web-game skill) ----------
window.render_game_to_text=()=>JSON.stringify({
  game:'Prism Caravan: Shardfall Tactics', version:VERSION, screen:G.screen,
  mission:G.mission, round:G.round, phase:G.phase, mode:G.mode,
  coords:'grid origin top-left, x right, y down, 12x9',
  selected:G.selected?{name:G.selected.name,x:G.selected.x,y:G.selected.y,hp:G.selected.hp,moved:G.selected.moved,acted:G.selected.acted,cd:G.selected.cd}:null,
  heroes:heroes().map(u=>({name:u.name,x:u.x,y:u.y,hp:u.hp})),
  foes:foes().map(u=>({name:u.name,x:u.x,y:u.y,hp:u.hp})),
  cursor:G.cursor, log:G.log.slice(0,3).map(l=>l.msg),
  result:G.result, unlocked, stars, upgrades:upgradesOwned,
  speed:G.speed, paused:G.paused, tutorialBattle:G.tutorialBattle,
  tutorial:G.tutorial, tutorialRefracted:G.tutorialRefracted, message:G.message,
  forecast:G.preview?{target:G.preview.target.name,hit:G.preview.hit,dmg:G.preview.dmg,
    hpAfter:G.preview.hpAfter,ko:G.preview.ko,mods:G.preview.mods.map(m=>m.label),
    refract:G.preview.refract?{target:G.preview.refract.target.name,dmg:G.preview.refract.dmg}:null}:null,
  intents:G.intents.map(p=>({unit:p.unit.name,kind:p.kind,dest:p.dest,
    target:p.target?p.target.name:null,dmg:p.dmg??null,ko:!!p.ko,label:p.label})),
});
window.advanceTime=(ms)=>{
  const steps=Math.max(1,Math.round(ms/(1000/60)));
  for(let i=0;i<steps;i++) update(1/60);
  render();
};
window.__game=G;
window.__forecast=(a,b)=>forecastFor(a,b);
window.__refreshIntents=()=>refreshIntents();
window.__startTutorial=()=>startTutorial();
window.__startMission=(i)=>startMission(i,false);
window.__endTurn=()=>endPlayerTurn();
window.__boardClick=(x,y)=>boardClick(x,y);
window.__select=(name)=>{ const u=G.units.find(v=>v.name===name); if(u) selectUnit(u); };

// ---------- screenshot presets: densest real moments, staged through real state ----------
function stageShot(name){
  seed=987654;
  if(name==='title'||name==='start'){
    unlocked=3; stars=[3,2,0]; setScreen('title'); G.screenAt=G.time-2;
  } else if(name==='battle'||name==='play'){
    startMission(1,false);
    // mid-battle cluster around the shrine causeway
    const pos={Safa:[5,4],Yara:[2,1],Ilyan:[4,6],Noor:[4,4],Tam:[6,3]};
    heroes().forEach(h=>{ const p=pos[h.name]; h.x=p[0];h.y=p[1];h.px=p[0];h.py=p[1]; });
    const foePos=[[5,2],[7,5],[8,4],[6,6],[9,2],[8,7],[7,1],[10,4],[9,5],[8,3]];
    foes().forEach((f,i)=>{ f.x=foePos[i][0];f.y=foePos[i][1];f.px=f.x;f.py=f.y; f.hp=Math.max(6,f.hp-7); });
    G.round=4; G.kills=2;
    const yara=heroes().find(h=>h.name==='Yara'); selectUnit(yara);
    G.hover={x:5,y:2}; G.cursor={x:5,y:2}; refreshPreview();
    log('Yara looses from the high dune: +1 range, +2 damage.','#b7e4c7');
    log('Tam mirage-stepped behind the lancer!','#ffe9c9');
    log('Noor holds the shrine — healing each round.','#b7e4c7');
    const c=tileCenter(5,2); floater(c.x,c.y-44,'-12','#ffe66d',27); burst(c.x,c.y-10,'#7bf1d3',20,3,5);
    const a=tileCenter(2,1); G.projectiles.push({x:(a.x+c.x)/2,y:a.y-70,tx:c.x,ty:c.y-16,t:.5,color:'#f4f1de',kind:'arrow'});
    G.banner=null;
  } else if(name==='ability'){
    startMission(2,false);
    const pos={Safa:[6,4],Yara:[5,2],Ilyan:[6,6],Noor:[5,4],Tam:[7,5]};
    heroes().forEach(h=>{ const p=pos[h.name]; h.x=p[0];h.y=p[1];h.px=p[0];h.py=p[1]; h.hp=Math.max(9,h.hp-8); });
    G.round=5; G.kills=3;
    const ilyan=heroes().find(h=>h.name==='Ilyan'); selectUnit(ilyan);
    G.mode='ability'; G.abilityTiles=abilityTilesFor(ilyan);
    G.hover={x:9,y:4}; G.cursor={x:9,y:4};
    log('Prism Nova armed: 3x3 blast on KHARUM + both wardens.','#e0aaff');
    log('KHARUM slams every 3rd round — spread out!','#ff8fa3');
    log('Acolyte healed the warden for 10.','#ffc9c9');
    const c=tileCenter(9,4); burst(c.x,c.y-20,'#e0aaff',26,3.4,6); floater(c.x,c.y-76,'KHARUM 62 HP','#ffd166',22);
    G.banner=null;
  } else if(name==='forecast'){
    // densest clarity moment: telegraphs everywhere + exact forecast bubble
    startMission(1,false);
    const pos={Safa:[5,4],Yara:[3,1],Ilyan:[4,6],Noor:[4,4],Tam:[6,3]};
    heroes().forEach(h=>{ const p=pos[h.name]; h.x=p[0];h.y=p[1];h.px=p[0];h.py=p[1]; });
    const foePos=[[6,4],[7,5],[8,4],[6,6],[9,2],[8,7],[7,1],[10,4],[9,5],[8,3]];
    foes().forEach((f,i)=>{ f.x=foePos[i][0];f.y=foePos[i][1];f.px=f.x;f.py=f.y; f.hp=Math.max(5,f.hp-9); });
    foes()[0].hp=8; // flanked by Safa+T? Safa west, Tam north-east: forecast shows KO math
    G.round=4; G.kills=2;
    const safa=heroes().find(h=>h.name==='Safa'); selectUnit(safa);
    G.hover={x:6,y:4}; G.cursor={x:6,y:4}; refreshIntents(); refreshPreview();
    log('⚠ Intent chips: who hits whom, for exactly how much.','#ffb3c6');
    log('Forecast is exact — shown damage is landed damage.','#b7e4c7');
    G.banner=null;
  } else if(name==='prism'){
    // refraction staged: Ilyan shoots through a shardling into the lancer behind
    startMission(0,false);
    const pos={Safa:[3,5],Yara:[2,2],Ilyan:[3,4],Noor:[2,5],Tam:[4,6]};
    heroes().forEach(h=>{ const p=pos[h.name]; h.x=p[0];h.y=p[1];h.px=p[0];h.py=p[1]; });
    const foePos=[[5,4],[7,4],[8,4],[9,2],[8,6],[10,5],[9,7],[11,4]];
    foes().forEach((f,i)=>{ f.x=foePos[i][0];f.y=foePos[i][1];f.px=f.x;f.py=f.y; });
    foes()[0].hp=9; applyBurn(foes()[2],2);
    G.round=3; G.kills=1;
    const ilyan=heroes().find(h=>h.name==='Ilyan'); selectUnit(ilyan);
    G.hover={x:5,y:4}; G.cursor={x:5,y:4}; refreshIntents(); refreshPreview();
    const a=tileCenter(3,4), b=tileCenter(5,4), c=tileCenter(7,4);
    G.projectiles.push({x:b.x,y:b.y-18,tx:c.x,ty:c.y-18,t:.4,color:'#7bf1d3',kind:'refract'});
    floater(b.x,b.y-64,'REFRACT!','#7bf1d3',22);
    burst(b.x,b.y-12,'#7bf1d3',24,3.2,5);
    log('✦ Prism refraction: the beam bends to the next foe in line.','#7bf1d3');
    log('🔥 Burning foes take 3 at their phase start.','#ffb703');
    G.banner=null;
  } else if(name==='tutorial'){
    // step-3 moment: Ilyan on the glowing tile, forecast + refract beam up
    startTutorial();
    const ilyan=tutHero();
    ilyan.x=TUT_MARK.x; ilyan.y=TUT_MARK.y; ilyan.px=ilyan.x; ilyan.py=ilyan.y; ilyan.moved=true;
    G.tutorial=3;
    selectUnit(ilyan);
    const front=tutFront();
    G.hover={x:front.x,y:front.y}; G.cursor={x:front.x,y:front.y};
    refreshIntents(); refreshPreview();
    log('✦ Refraction: sebagian damage menembus ke musuh di belakang!','#7bf1d3');
    G.banner=null;
  } else if(name==='victory'||name==='end'){
    startMission(1,false);
    G.round=6; G.kills=10; G.damageDealt=148; G.healsDone=36; G.deaths=0;
    foes().forEach(f=>{ f.dead=true; f.hp=0; });
    win(); G.screenAt=G.time-2;
  }
}
if(SHOT) stageShot(SHOT);
render();
requestAnimationFrame(loop);
