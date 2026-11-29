# TASKS — Neon Sovereign upgrade (MASTER_PROMPT.md)

Resume protocol: read this file first, resume at the first unchecked phase, never redo a checked one.

## Final feature summary (all 5 phases done, 2026-11-29)

**Neon Sovereign** is a top-down action-roguelite mode next to the untouched campaign (main menu: N).
- Flow: `MenuScene` -N-> `SovBoot` (procedural textures, settings, save) -> `SovMenu` (Play, Armory, Settings, High Score,
  Back) -> `SovGame` + `SovHud` -> `SovGameOver` (summary, cores, Retry / Armory / Menu) and `SovArmory`.
- Feel: 9-state machine, 120 ms input buffer, Dash-Slash with kill refunds, Parry Riposte, hitstop burst cap,
  camera kicks, slow-mo energy, splatter RT, VHS instant restart.
- Density: pools (150 / 300 / 500 / 400), hordes with 60-100 bursts, 3 bosses with 3 telegraphed attacks each,
  XP magnet + chime, perk drafts with rerolls.
- Build-craft: 24 stacking perks (6 per archetype), 7 Mythic evolutions, shrines (bless / 20 s curse).
- Meta: `neon_sovereign_v1_meta` (single console.warn fallback), Cyber Cores with first-clear x2, Armory 8 x 5 levels,
  3 Katana styles via `PlayerStats.applyMeta()`.
- Polish: look-ahead synthwave (rank layers, boss overdrive, slow-mo low-pass + 0.6 s heartbeat), touch thumbstick +
  4 buttons with safe-area padding, settings (`neon_sovereign_v1_settings`), HUD overlap test.
- Verification: `__feeltest` PASS, `__bosstest` PASS, `__perftest` PASS (10 restarts: 0 leaked children / tweens /
  timers / listeners; 100-enemy burst: 0.29 ms logic per frame, 5.7 ms average frame in headless Chromium).
  `npm test` 227 passed, `npm run build` clean, no dev hooks or `console.log` in `dist/`, `base: './'` kept.

## Existing Systems Inventory (recorded 2026-11-29, before any code change)

Baseline: commit `9624fa2`, `npm test` = **193 passed** (32 files, 1.1 min), `npm run build` clean.

### Project and tooling
- Phaser `3.90.0`, Vite `^8.4.0` (Rolldown), Playwright `^1.65.1`, `"type": "module"`.
- `vite.config.js`: `defineConfig({...})` (returns the plain object), `base: './'`, dev port 3000 strict,
  `define.__TEST__` = `NEON_TEST === '1'` (only the Playwright server), `build.outDir: dist`, target es2020,
  Phaser split into its own vendor chunk (`codeSplitting.groups`), `chunkSizeWarningLimit: 1300`.
- `playwright.config.js`: its own server `npx vite --port 3100` with `NEON_TEST=1`, Chromium, fullyParallel.
  The dev server means `import.meta.env.DEV === true` under tests; production builds compile it to `false`.
- `index.html`: mobile viewport (`viewport-fit=cover`, no zoom), `#game` container. `style.css`: `touch-action: none`,
  no selection, `overscroll-behavior: none`, `image-rendering: pixelated`.
- Deploy: `DEPLOY.md` (Netlify Drop / itch.io zip of `dist/`), `.netlify/` link ignored. `deploy.spec.js` imports
  `vite.config.js` and expects `base === './'`; it also asserts `audio.ctx` does not exist before the first gesture.

### Game (the "Neon Katana" / Chronos Protocol campaign)
- Genre: **2D side-scrolling platformer** arena, gravity `WORLD_GRAVITY_Y 1400`, world `2400 x 720`, view `1280 x 720`,
  `Phaser.Scale.FIT` + `CENTER_BOTH`, `pixelArt: true`, `input.activePointers: 4`.
- Scenes (keys): `MenuScene` (main menu + audio unlock gate, Heat / Armory / Records / Guide / Co-op / Characters panels;
  skipped under Playwright -> starts `Game`), `Loadout`, `Game` (`src/scenes/game.js`, 2107 lines), `UI` (HUD, cards, end cards).
- Player (`config.js`): `MOVE_SPEED 260`, `ACCEL 2600`, `DECEL_GROUND 3200`, `PLAYER_WIDTH 28` x `PLAYER_HEIGHT 44`,
  `PLAYER_MAX_HP 100`, `PLAYER_HIT_INVULN 900 ms`, jump / double jump / wall-jump.
- Dash: `DASH_SPEED 520`, `DASH_DURATION 140 ms`, `DASH_COOLDOWN 500 ms`, `IFRAMES_DURATION 180 ms`, afterimages every 25 ms.
- Slash: windup 40 ms, active 80 ms, `SLASH_RANGE 48`, `SLASH_COOLDOWN 220 ms`, knockback 280.
- Hit-stop: `HITSTOP 45 ms` (hit, deflect, explosion); shake 60 ms @ 0.005.
- Slow-mo (`timeController.js`): world 0.35x, player 0.85x, energy 0..100, drain 40/s, recharge 22/s, min 10; hold E.
- Combo: D/C/B/A/S by chain length, 4 s decay. Enemies: Rusher, Gunner, Drone, Turret, 5 late archetypes, bosses every
  5 waves, Dr. Vance (wave 30). Bullets deflect on slash.
- Audio (`src/audio.js`): one shared `SoundFX` (`audio`), Web Audio only, context created lazily on the first gesture,
  `isLocked()`, `canPlay()`, `tone/noise/sweep` building blocks, `bus` gain into `masterGain`, M mute (`neon_katana_sound_muted`).
- Touch (`src/touch.js`): side-scroller buttons (◀ ▶ ▼ JUMP SLASH DASH SLOW ABILITY), `touchControlsEnabled()` (`?touch=1/0`
  or coarse pointer). Controllers: `src/gamepad.js` `pads` hub polled on `prestep`. Co-op: 2 heroes, P2 on a controller.
- Saves: `neon_katana_*` keys + schema v2 record (`save.js`). Test hooks: `?debug=1` -> `window.__test__`.
- Systems folder already used: `src/systems/HookBus.js`, `AbilitySystem.js`, `BiomeWaves.js`; data in `src/data/`.

### What does NOT exist yet
No top-down mode, no `BootScene` / `MainMenuScene` / `GameOverScene` / `ArmoryScene` scenes, no state machine with
`HITSTOP / PERK_DRAFT / SHRINE / BOSS_INTRO`, no Dash-Slash sweep, no splatter render texture, no pools, no XP shards
with magnet, no Cyber Cores, no `neon_sovereign_*` saves, no procedural music.

## Integration decision
The master prompt describes a **top-down** 2400 x 2400 arena with WASD 8-way movement and Space = slash, while the
existing game is a gravity platformer where Space = jump and E = slow-mo. Rewriting `Game` would break the 193 tests,
Co-op and the Loadout. So **Neon Sovereign is added as a new mode** next to the campaign, reached from the existing
main menu (button `NEON SOVEREIGN` / key `N`). Everything old stays untouched.

| Prompt name | Scene key / file |
|---|---|
| BootScene | `SovBoot` — `src/scenes/BootScene.js` (procedural textures once; audio uses the existing unlock gate) |
| MainMenuScene | `SovMenu` — `src/scenes/MainMenuScene.js` (Play, Armory, Settings, High Score, Back) |
| GameScene (+ HUD) | `SovGame` — `src/scenes/SovereignGameScene.js`, HUD overlay `SovHud` — `src/scenes/SovereignHudScene.js` |
| GameOverScene | `SovGameOver` — `src/scenes/GameOverScene.js` |
| ArmoryScene | `SovArmory` — `src/scenes/ArmoryScene.js` |

Values taken from the inventory: move speed 260, accel 2600 / decel 3200, dash duration 140 ms, dash cooldown 500 ms,
slash cooldown 220 ms, player width 28 (so `player.w * 0.8 = 22.4 px` capsule), slow-mo world scale 0.35 and player
0.85x, max HP 100. Top-down needs a longer dash: Sovereign dash speed = 2.5 x inventory 520 = 1300 px/s (182 px per dash).
Settings and saves live under new keys (`neon_sovereign_v1_*`), so the campaign's saves and tests never see them.

## Phases

- [x] **Phase 1 — FEEL**: scenes, state machine, 120 ms input buffer, Dash-Slash, Parry Riposte, JuiceSystem,
      SplatterManager, RestartSystem, AudioSystem, `__feeltest` PASS
- [x] **Phase 2 — DENSITY**: PoolManager, WaveDirector, BossDirector (3 bosses), XpSystem + PERK_DRAFT, `__bosstest` PASS
- [x] **Phase 3 — BUILD-CRAFT**: `src/data/perks.js` (20+ perks, 4 archetypes, 6+ mythics), PerkSystem, ShrineSystem
- [x] **Phase 4 — META**: MetaSave, Armory + ArmoryScene, 3 Katana styles, PlayerStats.applyMeta
- [x] **Phase 5 — POLISH**: synthwave AudioSystem, TouchControls, SettingsSystem, HUD clarity, perf + leak audit, final docs

## Log
- 2026-11-29: inventory written, baseline 193/193 green.
- 2026-11-29: Phase 1 done. `__feeltest` PASS, `tests/sovereign-phase1.spec.js` (6 tests). PoolManager, FxSystem, EnemySystem,
  ProjectileSystem, PlayerStats and SettingsSystem landed early as the foundation (Phase 2/4/5 build on them).
  `phase-r` double-jump test flaked once under full parallel load; passes 15/15 alone (timing test, campaign untouched).
- 2026-11-29: Phase 2 done. `__bosstest` PASS (8/8 repeats), `tests/sovereign-phase2.spec.js` (5 tests), full suite 204/204.
  PerkSystem ships stat perks here; Phase 3 adds hook perks, mythics and shrines on top.
- 2026-11-29: Phase 3 done. 24 perks (6 per archetype), 7 mythics, shrines; `tests/sovereign-phase3.spec.js` (7 tests), suite 211/211.
- 2026-11-29: Phase 4 done. MetaSave (one console.warn call site), Armory + ArmoryScene, styles via applyMeta;
  `tests/sovereign-phase4.spec.js` (8 tests), suite 219/219.
- 2026-11-29: Phase 5 done. `tests/sovereign-phase5.spec.js` (8 tests). Final audit in the summary at the top.
- 2026-11-29: Pixel art (PIXEL_ART_PROMPT.md) done: PixelArtFactory + Animations.js wired into Sovereign; anim keys prefixed `sov:`
  after finding the campaign's global `player-idle` etc. anims were hijacking the Sovereign player. Suite 240/240.
