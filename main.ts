// Prism Caravan: Shardfall Tactics — entry program (Node 22, standard library only).
// The game is the static site under game/ (index.html + ES modules, no library, no network):
// a complete original turn-based tactics game on a 12x9 crystal-desert grid. Five caravan
// heroes (captain, archer, prism mage, oasis mender, shard scout) each move and act once per
// round against nine foe types plus the boss Kharum, across three campaign missions with
// terrain cover / high ground / hiding brush / healing shrines, cooldown abilities (cleave,
// volley, 3x3 nova, area heal, teleport), a speed-sorted turn-order bar, damage previews,
// combat log, enemy AI that paths around terrain, stars, and win/lose screens.
// This program hands the entry in: it copies game/ and screenshots/ beside this file to
// /output (MAKEFUN_OUTPUT_DIR outside the grader) and writes /output/dossier.json with the
// vendored make.fun library, refusing with a full report if any dossier cap is exceeded.
// Play locally: `node serve.ts` then open http://localhost:8080

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('dossier.json written to', out);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(refusalReport(out, caps, err));
  process.exitCode = 1;
}

function refusalReport(dir: string, caps: DossierCaps, err: Error): string {
  const found: string[] = [];
  const n = (v: number): string => v.toLocaleString('en-US');
  const listing = (path: string, shown: string) => {
    try { return readdirSync(path, { withFileTypes: true }); }
    catch { found.push(`dossier: ${shown} cannot be read`); return []; }
  };
  const treeDir = join(dir, 'game');
  const maxEntries = caps.game_max_files ?? Infinity;
  const maxTreeBytes = caps.game_max_bytes ?? Infinity;
  const maxPathBytes = caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES;
  let isDir = false;
  try { isDir = lstatSync(treeDir).isDirectory(); } catch { isDir = false; }
  if (!isDir) {
    found.push('dossier: game/ is missing or not a directory');
  } else {
    const files: { path: string; bytes: number }[] = [];
    const directories: string[] = [];
    let entries = 0;
    const stack = [''];
    while (stack.length > 0) {
      const rel = stack.pop()!;
      for (const e of listing(rel === '' ? treeDir : join(treeDir, rel), rel === '' ? 'game/' : `game/${rel}/`)) {
        const path = rel === '' ? e.name : `${rel}/${e.name}`;
        if (Buffer.byteLength(path) > maxPathBytes) found.push(`dossier cap: game/${path} path too long`);
        entries++;
        const st = lstatSync(join(treeDir, path));
        if (st.isDirectory()) { directories.push(path); stack.push(path); }
        else if (st.isFile()) files.push({ path, bytes: st.size });
        else found.push(`dossier: game/${path} is a link or special file`);
      }
    }
    if (entries > maxEntries) found.push(`dossier cap: game/ has ${n(entries)} entries (max ${n(maxEntries)})`);
    const total = files.reduce((s, f) => s + f.bytes, 0);
    if (total > maxTreeBytes) found.push(`dossier cap: game/ is ${n(total)} bytes (max ${n(maxTreeBytes)})`);
    const index = files.find((f) => f.path === 'index.html');
    if (directories.includes('index.html')) found.push('dossier: game/index.html is a directory');
    else if (!index) found.push('dossier: game/index.html is missing');
    else if (index.bytes > INDEX_HTML_MAX_BYTES) found.push(`dossier cap: game/index.html is ${n(index.bytes)} bytes`);
  }
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  let shotsIsDir = false;
  try { shotsIsDir = lstatSync(shotsDir).isDirectory(); } catch { shotsIsDir = false; }
  if (!shotsIsDir) {
    found.push('dossier: screenshots/ is missing or not a directory');
  } else {
    const shots = listing(shotsDir, 'screenshots/')
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name).sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image');
    if (shots.length > maxShots) found.push(`dossier cap: screenshots/ has ${n(shots.length)} files (max ${n(maxShots)})`);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      const path = join(shotsDir, name);
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) found.push(`dossier cap: screenshots/${name} is ${n(bytes)} bytes (max ${n(maxShotBytes)})`);
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try { readSync(fd, head, 0, 8, 0); } finally { closeSync(fd); }
      if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
        found.push(`dossier: screenshots/${name} is neither PNG nor JPEG`);
      }
    }
  }
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length} reason${found.length === 1 ? '' : 's'}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
