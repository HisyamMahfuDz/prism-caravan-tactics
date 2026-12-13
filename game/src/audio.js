// Tiny WebAudio synth: no files, no network. Created lazily on first user gesture.
let ctx = null, muted = false;
export function setMuted(v){ muted = v; }
export function isMuted(){ return muted; }
function ac(){
  if (muted) return null;
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}
function tone(freq, dur, type='sine', vol=0.12, slide=0, delay=0){
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}
export const sfx = {
  click(){ tone(660, .07, 'triangle', .08); },
  select(){ tone(520, .09, 'triangle', .09, 240); },
  move(){ tone(300, .12, 'sine', .06, 120); },
  swing(){ tone(900, .14, 'sawtooth', .05, -650); },
  shoot(){ tone(1200, .16, 'square', .04, -800); },
  magic(){ tone(440, .3, 'sine', .1, 660); tone(880, .3, 'triangle', .06, 440, .05); },
  hit(){ tone(160, .18, 'square', .12, -70); },
  heal(){ [523,659,784].forEach((f,i)=>tone(f,.22,'sine',.09,0,i*.08)); },
  die(){ tone(320, .45, 'sawtooth', .08, -240); },
  turn(){ tone(392,.16,'triangle',.1); tone(587,.2,'triangle',.1,0,.12); },
  enemy(){ tone(196,.25,'sawtooth',.07,-40); tone(147,.3,'sawtooth',.07,0,.14); },
  win(){ [523,659,784,1047].forEach((f,i)=>tone(f,.35,'triangle',.12,0,i*.13)); },
  lose(){ [392,330,262,196].forEach((f,i)=>tone(f,.4,'triangle',.11,0,i*.16)); },
  error(){ tone(180,.15,'square',.07,-40); },
};
