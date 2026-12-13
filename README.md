[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/HisyamMahfuDz/prism-caravan-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/HisyamMahfuDz/prism-caravan-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

# Prism Caravan: Shardfall Tactics

A complete, original turn-based tactics game in the browser — no build step, no network,
no libraries. Lead five caravan heroes (captain, dune archer, prism mage, oasis mender,
shard scout) across a crystal desert grid against nine kinds of shard-born foes and their
king, Kharum, over three campaign missions.

## Play

Serve the `game/` folder with any static server, or from the repo root:

```sh
node serve.ts
# open http://localhost:8080
```

Opening `game/index.html` in desktop Chrome also works. On a phone, landscape is best;
portrait shows a rotate prompt with a "Play anyway" option.

## How it plays (v1.2)

- **Forecast + enemy intent:** hovering a foe shows the *exact* damage that will land,
  HP after, hit %, ☠ KO, and every modifier (flank +50%, high ground +25%, cover −25%).
  ⚠ chips telegraph every enemy's plan — destination, victim, exact damage — and the AI
  executes that same plan unless you spoil it. Kharum's 3×3 slam is marked a round ahead.
- **Prism refraction:** Yara's and Ilyan's ranged shots bend through the first foe into
  the next enemy in line for half damage, shown in the forecast (with the beam path
  drawn) before you commit. The tutorial battle stages two shardlings in a perfect
  line so step 3 *is* the refraction shot — you cannot finish the tutorial without
  seeing the signature mechanic. Ilyan and hexers leave 🔥 Burn (3/round); Yara can ❄ Slow.
  On touch, first tap shows the forecast, second tap confirms the attack.
- **Grid & terrain (12×9):** cover −20/30% enemy hit and −25% damage, high dunes +1 range
  and +25% damage, sun shrines heal, water and crystals block. Pathfound movement.
- **Heroes:** move once + act once per round, in any order; Undo (button or U) until they
  act. Cooldown abilities: Crescent Cleave, Rain of Quills, Prism Nova (burns), Sunwell,
  Mirage Step. Tutorial battle (3v2) teaches forecast/intent in one fight.
- **Enemy AI (utility-scored):** takes kills, focuses the wounded, hunts the healer,
  kites to safe tiles when ranged, heals kin, and weighs how much damage heroes can deal
  back to its destination.
- **Campaign:** three mission nodes on a caravan path, stars, unlocks, and a permanent
  upgrade choice after each win (Vitality / Prism Edge / Dune Stride), saved locally.
- **Controls:** mouse/touch plus keyboard — arrows/WASD, Enter, Tab, 1 ability, U undo,
  X enemy-phase speed (1×/2×/4×), P pause, Space/E end turn, M mute (remembered),
  F fullscreen. WebAudio synth; all art drawn in code on one canvas.
- **Tests:** `node tests/autotactics.mjs` — forecast exactness, refraction, AI intent
  (kill/kiting/heal/slam telegraph), status, upgrades, full-battle sim.

## Entry layout

- `main.ts` — hands the entry in: copies `game/` + `screenshots/` to `/output`
  (`MAKEFUN_OUTPUT_DIR` locally) and writes `dossier.json` via `vendor/makefun-game.ts`.
- `game/` — the playable static game (`index.html`, `src/main.js`, `src/data.js`, `src/audio.js`).
- `screenshots/` — four real renders of the game (title/campaign, mid-battle ranges,
  ability vs. boss, victory).
- `shots.json` — the `?shot=` presets used to stage those screenshots through real game state.
- `progress.md` — build notes, play instructions and verification results.

Built for the make.fun best-turn-based-tactics-game competition. Referral code: 0a6j83jv
