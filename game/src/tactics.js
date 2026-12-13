// Prism Caravan v1.2 — pure tactics logic, no DOM, no canvas.
// Everything the player is *shown* before committing (damage forecast, enemy
// intent telegraphs) is computed here, and combat resolution calls the exact
// same functions, so a forecast can never lie about the damage that lands.
// This module is unit-tested headlessly in Node (tests/autotactics.mjs).

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

// ---------- damage forecast: the contract between UI and resolution ----------
// Modifiers (all shown to the player in the forecast):
//   flank   +50%  an ally of the attacker stands on the tile directly opposite
//                 the attacker across the defender (classic backstab geometry)
//   high    +25%  attacker on a high dune, defender not
//   cover   -25%  defender standing in cover terrain (cover >= 20)
//   boss    -2    Kharum's shard armour, flat, after multipliers
// Damage is deterministic: the forecast number IS the number that lands on a
// hit. Only the hit roll is random, and its percentage is shown too.

export function isFlanked(att, def, units) {
  if (manhattan(att, def) !== 1) return false;
  const ox = def.x + (def.x - att.x);
  const oy = def.y + (def.y - att.y);
  return units.some(u => !u.dead && u !== att && u.side === att.side && u.x === ox && u.y === oy);
}

export function hitChance(att, def, terrainAt) {
  let hit = 86;
  hit -= terrainAt(def.x, def.y).cover;
  if (terrainAt(att.x, att.y).high) hit += 10;
  if (manhattan(att, def) >= 3) hit -= 5;
  if (att.status && att.status.slow > 0) hit -= 10;
  return clamp(hit, 40, 98);
}

// Prism refraction, the signature mechanic: a ranged prism shot (mage/archer
// kinds, or any hero whose weapon is cut glass) that strikes a foe keeps
// travelling in the same dominant direction and bends through the crystal
// body into the next enemy in line within 2 tiles, for half damage.
// Forecast shows the second target before the player commits.
export function refractionTarget(att, def, units) {
  const prism = att.kind === 'mage' || att.kind === 'archer' || att.id === 'mage' || att.id === 'archer';
  if (!prism || manhattan(att, def) <= 1) return null;
  const dx = Math.sign(def.x - att.x), dy = Math.sign(def.y - att.y);
  // dominant axis only, so the bend reads clearly on the grid
  const step = Math.abs(def.x - att.x) >= Math.abs(def.y - att.y) ? { x: dx, y: 0 } : { x: 0, y: dy };
  if (step.x === 0 && step.y === 0) return null;
  for (let i = 1; i <= 2; i++) {
    const x = def.x + step.x * i, y = def.y + step.y * i;
    const hit = units.find(u => !u.dead && u.side !== att.side && u.x === x && u.y === y);
    if (hit) return hit;
    // a friendly body or a crystal stops the beam
    if (units.some(u => !u.dead && u.side === att.side && u.x === x && u.y === y)) return null;
  }
  return null;
}

export function forecast(att, def, ctx) {
  const { terrainAt, units } = ctx;
  const mods = [];
  let mult = 1;
  if (isFlanked(att, def, units)) { mult *= 1.5; mods.push({ label: 'FLANK +50%', good: true }); }
  const attHigh = !!terrainAt(att.x, att.y).high;
  const defHigh = !!terrainAt(def.x, def.y).high;
  if (attHigh && !defHigh) { mult *= 1.25; mods.push({ label: 'HIGH GROUND +25%', good: true }); }
  if (terrainAt(def.x, def.y).cover >= 20) { mult *= 0.75; mods.push({ label: 'COVER -25%', good: false }); }
  let dmg = Math.round(att.dmg * mult);
  if (def.boss) { dmg = Math.max(3, dmg - 2); mods.push({ label: 'SHARD ARMOUR -2', good: false }); }
  dmg = Math.max(2, dmg);
  const refractUnit = refractionTarget(att, def, units);
  const refract = refractUnit
    ? { target: refractUnit, dmg: Math.max(1, Math.floor(dmg / 2)), ko: refractUnit.hp - Math.floor(dmg / 2) <= 0 }
    : null;
  if (refract) mods.push({ label: `REFRACT → ${refractUnit.name} ${refract.dmg}`, good: true });
  return {
    hit: hitChance(att, def, terrainAt),
    dmg,
    mods,
    ko: def.hp - dmg <= 0,
    hpAfter: Math.max(0, def.hp - dmg),
    dist: manhattan(att, def),
    refract,
  };
}

// ---------- enemy intent planning (telegraph + utility AI) ----------
// One planner serves both masters: at the start of the player phase it
// produces the telegraph markers the player reads, and in the enemy phase
// the foe executes that same plan when it is still legal. What you see is
// literally what the AI decided to do; if the player spoils the plan (kills
// the target, blocks the tile), the foe replans with the same scorer.
//
// Utility score for (destination, target):
//   kill            +1000   finishing a hero beats everything
//   damage          +12/pt  expected damage from the shared forecast
//   wounded target  +60 max focus fire on the nearly-dead
//   healer target   +40     lancers and friends hunt Noor
//   flank/high      via forecast damage already
//   danger          -0.35 x damage heroes could deal back to the destination
//   cover/high tile +small  prefer defensible ground
//   ranged band     ranged foes are punished for ending adjacent to a hero
//                   and rewarded for retreating to a safe tile (kiting)

function dangerAt(tile, heroes, terrainAt) {
  let danger = 0;
  for (const h of heroes) {
    const reach = h.move + h.range[1];
    if (manhattan(h, tile) <= reach) danger += h.dmg;
  }
  // cover and high ground make a tile safer to end on
  danger -= terrainAt(tile.x, tile.y).cover * 0.08;
  if (terrainAt(tile.x, tile.y).high) danger -= 2;
  return Math.max(0, danger);
}

export function planIntent(u, ctx) {
  const { heroes, foes, tiles, terrainAt, round, units } = ctx;
  if (u.dead || !heroes.length) return null;

  // Acolytes mend the most wounded ally instead of attacking.
  if (u.type === 'acolyte') {
    const wounded = foes
      .filter(f => f !== u && f.hp < f.maxHp * 0.65)
      .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (wounded && manhattan(u, wounded) <= 3) {
      return { unit: u, kind: 'heal', dest: { x: u.x, y: u.y }, target: wounded, label: '✚ heal' };
    }
  }
  // Kharum's slam is telegraphed a full round ahead: the 3x3 is marked.
  if (u.boss && round % 3 === 0) {
    const near = heroes.filter(h => manhattan(u, h) <= 2);
    if (near.length) {
      const tilesHit = [];
      for (let y = u.y - 1; y <= u.y + 1; y++)
        for (let x = u.x - 1; x <= u.x + 1; x++) tilesHit.push({ x, y });
      return { unit: u, kind: 'slam', dest: { x: u.x, y: u.y }, target: near[0], tiles: tilesHit, label: '💥 SLAM' };
    }
  }

  const [lo, hi] = [u.range[0], u.range[1] + (u.range[1] > 1 && terrainAt(u.x, u.y).high ? 1 : 0)];
  const occupied = new Set(units.filter(v => !v.dead && v !== u).map(v => v.x + ',' + v.y));
  const spots = [{ x: u.x, y: u.y, cost: 0 },
    ...tiles.filter(t => !occupied.has(t.x + ',' + t.y))];
  let best = null;
  for (const spot of spots) {
    const ghost = { ...u, x: spot.x, y: spot.y };
    const danger = dangerAt(spot, heroes, terrainAt);
    for (const target of heroes) {
      const d = manhattan(spot, target);
      if (d < lo || d > hi) continue;
      const fc = forecast(ghost, target, { terrainAt, units });
      let score = fc.dmg * 12 * (fc.hit / 100);
      if (fc.ko) score += 1000;
      score += (1 - target.hp / target.maxHp) * 60;
      if (target.id === 'healer') score += 40;
      score -= danger * 0.35 * 4;
      score -= (spot.cost || 0) * 0.6;
      if (u.range[1] > 1 && heroes.some(h => manhattan(spot, h) <= 1)) score -= 90; // kite!
      if (!best || score > best.score) {
        best = { unit: u, kind: 'attack', dest: { x: spot.x, y: spot.y }, target, dmg: fc.dmg, hit: fc.hit, ko: fc.ko, score, label: fc.ko ? '☠ KO!' : `⚔ ${fc.dmg}` };
      }
    }
  }
  if (best) return best;

  // No attack reachable: advance (or, for ranged foes in danger, retreat to
  // the safest tile that still closes distance next round).
  let bestMove = null;
  for (const spot of spots) {
    const nearest = Math.min(...heroes.map(h => manhattan(spot, h)));
    const danger = dangerAt(spot, heroes, terrainAt);
    let score = -nearest * 10 - danger * 1.4 + terrainAt(spot.x, spot.y).cover * 0.15;
    if (terrainAt(spot.x, spot.y).high) score += 4;
    if (u.range[1] > 1 && heroes.some(h => manhattan(spot, h) <= 1)) score -= 60;
    if (!bestMove || score > bestMove.score) {
      bestMove = { unit: u, kind: 'move', dest: { x: spot.x, y: spot.y }, target: null, score, label: '➜ move' };
    }
  }
  return bestMove;
}

// A plan stays legal while its target lives and its destination is free
// (or is the foe's own tile). Spoiled plans are replanned, never fudged.
export function planStillLegal(plan, units) {
  if (!plan || plan.unit.dead) return false;
  if (plan.target && plan.target.dead) return false;
  const occ = units.find(u => !u.dead && u.x === plan.dest.x && u.y === plan.dest.y);
  return !occ || occ === plan.unit;
}

// ---------- status effects ----------
// Burn: applied by prism fire (Ilyan's attacks/nova, hexer darts). Ticks for
// 3 at the start of the victim's side phase, two ticks, icon on the unit.
export function applyBurn(unit, rounds = 2) {
  unit.status = unit.status || {};
  unit.status.burn = Math.max(unit.status.burn || 0, rounds);
}
export function applySlow(unit, rounds = 1) {
  unit.status = unit.status || {};
  unit.status.slow = Math.max(unit.status.slow || 0, rounds);
}

// ---------- campaign upgrades (chosen between missions, persisted) ----------
export const UPGRADES = [
  { id: 'vitality', icon: '❤', name: 'Caravan Vitality', desc: 'Every hero +5 max HP, healed to full.' },
  { id: 'edge', icon: '⚔', name: 'Prism Edge', desc: 'Every hero +2 damage. Forecasts grow too.' },
  { id: 'stride', icon: '➜', name: 'Dune Stride', desc: 'Every hero +1 movement.' },
];
export function upgradeBonuses(owned) {
  return {
    hp: owned.includes('vitality') ? 5 : 0,
    dmg: owned.includes('edge') ? 2 : 0,
    move: owned.includes('stride') ? 1 : 0,
  };
}
