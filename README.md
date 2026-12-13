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

## How it plays

- **Grid & terrain (12×9):** palm groves, ruins and tents give cover (−20% enemy hit),
  salt brush hides you (−30%), high dunes grant +1 range and +2 damage, sun shrines heal,
  oasis water and prism crystals block movement. Movement is pathfound with terrain costs.
- **Heroes:** each moves once and acts once per round. Blue tiles = move range, red tiles =
  attack range; hovering a foe previews hit % and damage. Every hero has a cooldown ability:
  Crescent Cleave, Rain of Quills (cross volley), Prism Nova (3×3 blast), Sunwell (area
  heal) and Mirage Step (teleport, then still act). Undo Move works until a hero acts.
- **Turn order:** a speed-sorted bar across the top shows every living unit; player and
  enemy phases alternate with banners, and the objective, round/par/limit and combat log
  stay on screen.
- **Enemy AI:** foes perceive the most tempting hero, path around terrain, keep their range
  band if ranged, heal wounded kin (acolytes), hunt fragile targets (lancers), and the boss
  Kharum slams a 3×3 shockwave every third round.
- **Campaign:** three missions with unlocks, mini-map previews and 1–3 stars (win, no
  losses, beat par). Win and defeat screens show rounds, kills, damage, healing and score.
- **Controls:** mouse/touch plus keyboard — arrows/WASD move the cursor, Enter selects,
  Tab cycles heroes, 1 arms the ability, Space/E ends the turn, Esc cancels, F fullscreen,
  M mutes. Sound is synthesized with WebAudio; all art is drawn in code on one canvas.

## Entry layout

- `main.ts` — hands the entry in: copies `game/` + `screenshots/` to `/output`
  (`MAKEFUN_OUTPUT_DIR` locally) and writes `dossier.json` via `vendor/makefun-game.ts`.
- `game/` — the playable static game (`index.html`, `src/main.js`, `src/data.js`, `src/audio.js`).
- `screenshots/` — four real renders of the game (title/campaign, mid-battle ranges,
  ability vs. boss, victory).
- `shots.json` — the `?shot=` presets used to stage those screenshots through real game state.
- `progress.md` — build notes, play instructions and verification results.

Built for the make.fun best-turn-based-tactics-game competition. Referral code: 0a6j83jv
