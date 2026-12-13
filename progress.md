# Progress — Prism Caravan: Shardfall Tactics

Original prompt: build a complete original turn-based tactics game for the make.fun
best-turn-based-tactics-game-20261213-1600 bounty (grid, units with move/range, turn
order, enemy force to defeat on a map that ends), static files, keyboard+mouse, 3-4
screenshots, dossier via vendor/makefun-game.ts. BUILD-ONLY: no submit, no repo push.

## Status: build complete, tested, ready for runner (record --finish + repo + submit)

## How to play
`node serve.ts` → http://localhost:8080 (or open game/index.html in Chrome).
Click a hero → blue tile moves, red foe attacks (hover previews hit%/damage),
gold ability button arms the special, END TURN hands over to the enemy AI.
Keys: arrows/WASD cursor, Enter select, Tab next hero, 1 ability, Space/E end turn,
Esc cancel, F fullscreen, M mute. Three missions, stars, unlocks saved locally.

## Screenshot density assertions (real renders, ?shot= presets in shots.json)
- 1-title-campaign.jpg (178,007 B): 5 hero cards, 4 foe portraits incl. boss, 3 mission
  cards with mini-maps/stars/objectives, v1.0 marker. Plain-ground pixels ≈0.9%.
- 2-battle-ranges.jpg (228,246 B): 15 units visible (5 heroes + 10 foes), blue move
  tiles + red attack range, turn-order bar (15 portraits), objective HUD, damage
  preview "91% hit · ~12 damage · range 4", -12 floater, combat log. Plain sand ≈6.9%.
- 3-ability-boss.jpg (225,656 B): 15 units, Prism Nova 3x3 AoE footprint on boss
  Kharum + wardens, unit detail panel (stats/ability/terrain), combat log. Plain ≈6.8%.
- 4-victory.jpg (124,970 B): 3 stars, rounds/kills/damage/healing/score table,
  Next Mission unlock. All four ≤ 262,144 B dossier cap, 1280x800, readable at 768x480.

## Verification (Playwright + headless Chrome 157, local serve)
- Flow: title → PLAY click → battle (5 heroes/8 foes) → tutorial dismissed → Tam
  moved by board click to (4,4) → Tab/arrows cursor → Noor Sunwell via key 1
  (acted, cooldown 3) → END TURN → enemy phase (foe hit Tam for 9) → round 2.
- Player attack by real click: Yara on high dune hit Glass Lancer 15→2 HP, log line.
- Undo Move returns Tam to (2,4). Enemy phase duration ≈5.6 s for 8 foes.
- Victory preset: result screen, 3 stars, score 4860. Console errors: none (final run).
- Viewport matrix (stage rect centred exactly in every case):
  390x844 portrait → rotate overlay + Play anyway shown, scale 0.305, centre (195,422);
  844x390 scale 0.488 centre (422,195); 820x1180 scale 0.641 centre (410,590);
  1024x640 scale 0.8; 2560x1080 scale 1.35 centre (1280,540); 1280x800 scale 1.
- Anti-flicker frame capture: 14 consecutive frames across a click, mean brightness
  331→332, min/max ratio 0.997 (no fade-to-zero frame). Single persistent canvas,
  entrance fade only on screen change, shake/particles reduced on touch.
- Dossier: `MAKEFUN_OUTPUT_DIR=/tmp/tactics-out node main.ts` → dossier.json written,
  no cap refusals.

## Skills read before coding and what they changed
- awesome-gamedev router → routed to game-ai, game-ui-ux, game-feel discipline skills.
- game-ai: perceive→decide→path→act layering; utility-flavoured targeting (fragile/
  healer preference), BFS pathing with terrain costs, ranged foes keep range band.
- game-ui-ux: one scaling policy (1280x800 reference, letterbox centre), safe margins,
  colour+icon+label signals (not colour alone), size-sweep verification.
- game-feel: trauma-squared screen shake, brief hit-stop, back-out number pops,
  tiered particles per event, effects never block input.
- develop-web-game: window.render_game_to_text + window.advanceTime hooks, scripted
  Playwright input bursts, screenshot inspection, console-error review, progress.md.
- gsap-core: hand-written eased tweens (power-out settle, back-out overshoot, stagger
  entrances) with no CDN, per static/no-network rule.
- taste-skill: one visual system, equal edges, hover/press feedback, no empty ground,
  real content on every screen (adapted from page rules to the game screens).

## v1.1 revision (Claude critique round, 13 Dec 2026 night)
- Exact damage forecast (shared tactics.js forecast for UI + resolution):
  hit%, exact dmg, HP after, KO, flank +50% / high +25% / cover -25% mods,
  floating bubble over hovered foe + side-panel line.
- Enemy intent telegraphs: utility-scored plans (kill > wounded > healer,
  danger-aware, ranged kiting, acolyte heal, boss slam 3x3 marked a round
  ahead), destinations reserved sequentially, AI executes the shown plan
  unless spoiled (then replans with same scorer).
- Prism refraction signature: Yara/Ilyan ranged shots bend to next foe in
  line for half damage, forecast before commit. Burn (Ilyan/hexer/nova),
  Slow (Yara), status icons on units.
- Tutorial battle 3v2 from title (first action <20s), campaign path nodes,
  permanent upgrade choice after wins (localStorage), enemy speed 1/2/4x,
  pause, restart, mute persisted, hit-stop 60ms, crystal shard debris.
- Tests: node tests/autotactics.mjs 24/0 (forecast exactness, refraction,
  AI kill/kite/heal/slam, status, upgrades, sim battle terminates).
  CDP headless Chrome 24/0: staged shots, real-click smoke title->tutorial
  ->move->forecast->attack->undo->enemy phase round 2, anti-flicker 90
  frames min luminance ~111 (no dark frames), viewport matrix 8 sizes
  centred + portrait rotate overlay, zero console errors.
- Screenshots refreshed via ?shot=forecast / ?shot=prism presets.

- v1.2 (13 Dec, Claude round-2 last fix): tutorial redesigned so refraction
  MUST happen — Ilyan starts west of two shardlings in line (4,5)->(6,5),
  step 2 moves to the glowing tile (2,5), step 3 is the refraction shot
  with explicit hint + REFRACT forecast line + drawn beam path + split-fan
  beam on hit. Guided lock until refraction lands (only Ilyan acts, END
  TURN/abilities wait, Undo always recovers a wrong move); tutorial shot is
  a labelled 100% sure shot so a miss can never eat the lesson. Touch:
  tap = forecast, tap again = attack (pointerType-keyed). Campaign enemy
  phase defaults 2x (tutorial 1x); measured enemy phase: tutorial 2.7s,
  campaign 1.3-2.1s. Fixed stale tweens surviving mission restart and a
  double finishEnemy round-skip. Tests: autotactics 33/0 (incl. tutorial
  alignment, 20/20 forecast==landed, telegraph spoil/replan), CDP browser
  28/0 (guided tutorial clicks incl. wrong hero/move + undo, touch
  tap-forecast, viewport matrix, anti-flicker, localStorage blocked).
