# Neon Katana

A fast 2D action arena game built with Phaser 3.90 and Vite. Clear three waves of enemies with a katana, slow-mo and parries, and chase your best time and combo.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

## Project structure

```
index.html              Entry page, loads src/style.css and src/main.js
vite.config.js          Dev server on port 3000 (strict), build to dist/ (es2020)
playwright.config.js    Test runner: starts `npm run dev`, Chromium project
src/
  main.js               Phaser.Game config (1280x720, Arcade physics, FIT scaling)
  style.css             Page and canvas layout
  config.js             All tuning values, storage keys and the safe Storage helper
  timeController.js     Slow-mo, energy, player boost blending, hit-stop
  player.js             Movement, jump, wall-jump, dash, slash, damage
  enemy.js              RusherEnemy (melee) and GunnerEnemy (ranged)
  bullet.js             Gunner bullets and parry deflection
  audio.js              Web Audio sound effects (synthesised, no files)
  vfx.js                Slash arcs, sparks, bursts, dust, slow-mo overlay
  scenes/
    game.js             Arena, waves, hit detection, combo, records, win/lose
    ui.js               HUD (HP, dash, focus, wave, timer, combo, records) and end cards
tests/
  smoke.spec.js         Boot, canvas size, empty records on first run
  records.spec.js       Saved, corrupted and blocked localStorage
```

## Controls

| Action | Keys |
|---|---|
| Move | A / D or Left / Right |
| Jump, wall-jump | Space or W |
| Drop through a platform | S or Down |
| Dash | Shift or right mouse button |
| Slash, parry bullets | J or left mouse button |
| Slow-mo (hold) | E |
| Restart | R |

## Core mechanics

- **Time control (`timeController.js`).** Holding E slows the world to 0.35x while the player still moves at 0.85x. The player's speed boost blends in over 60 ms instead of snapping, and the blend pauses during hit-stop. Slow-mo drains focus energy and recharges when released. Hit-stop briefly pauses physics on every hit, timed in real time so it always ends.
- **Enemies (`enemy.js`).** Rushers patrol, chase, flash orange with a `!` before lunging, then recover. Gunners keep their distance, show a red aim laser, then fire. Both flash white and get knocked back when hit.
- **Bullets and parries (`bullet.js`).** Slashing a bullet deflects it toward the nearest enemy at higher speed, where it deals damage.
- **Waves.** Three waves (2 rushers, then 2 + 1 gunner, then 3 + 2). Spawn points blink before enemies appear. Clearing wave 3 wins; HP reaching 0 loses.
- **Records (localStorage).** Best clear time (`neon_katana_best_time`) and highest combo (`neon_katana_max_combo`) are saved and shown on the HUD and end cards, with a `★ NEW BEST!` highlight. Storage access is wrapped in `try/catch`, so corrupted values or blocked storage never stop the game.
- **Audio and effects (`audio.js`, `vfx.js`).** All sounds are generated with Web Audio after the first key or click (browser autoplay rules). Effects use Phaser shapes and tweens, plus a tint and scanlines while slow-mo is active.

## Verify

```bash
npm run build      # production build to dist/
npm test           # 6 Playwright tests (starts the dev server itself)
npm run preview    # serve the built dist/ folder
```

First time on a new machine: `npx playwright install chromium`.
