# Changelog

## 2026-11-29 — Neon Sovereign expansion (Phase 1 + Phase 2), branch `sov-expansion-p1-p2`

- **Heroes:** every Dash-Slash frame flares the hero's visor pure white in the same cell, so each hero's brightest pixel is identical across the animation.
- **Abilities:** casts validate first. A denied cast (cooldown, no target, out of range) changes nothing, sets `lastFailReason`, flashes the HUD icon red for 200 ms and plays a soft deny blip. EMP stuns mini-bosses for 1 s; bosses are immune.
- **Loadout:** `MetaSave.saveLoadout`; unknown or unowned picks fall back to KAIRO / Neon Katana / Phase Blink on load and on save.
- **Enemies:** Stalker, Sniper, Swarm packs, and the Brute and Splitter mini-bosses (3 pool slots each; the Splitter dies into 2 clones that never split again). Elite modifiers (swift, armored, shielded) from wave 5 at 10% + 3% per wave, capped at 30%.
- **Waves:** seeded composition (`runSeed + wave * 7919`, mulberry32 in `src/systems/Rng.js`): swarm from wave 3, Splitter at 60% of wave 4, Stalker + Brute on 6, Sniper + Splitter on 7, full mix from 8. A wave ends only when its mini-boss and clones are dead, and every transition leaves no enemies, slots, shots or slam rings behind.
- **Determinism:** gameplay rolls (spawns, elites, crits, perks, shrines, XP scatter) use the seeded run RNG; `Math.random` is left only for cosmetic effects.
- Tests: 261 -> 280 (`tests/sovereign-enemies.spec.js`, helpers in `tests/helpers/sovereignTestUtils.js`).

## 2026-11-29 — Neon Sovereign pixel art

- `PixelArtFactory` draws all Sovereign characters and backgrounds at runtime (no image files): 3 Katana-style player sets, 3 enemy archetypes, 3 bosses, 4 seamless parallax layers, rain streaks. Old placeholder shapes removed.
- `src/anim/Animations.js` registers 33 animations under `sov:` keys (the campaign already owns `player-idle`, `player-run`, `player-hit`, `player-death`).
- Sprites face their target (flipX) instead of rotating; animations follow actions (slash, Dash-Slash, parry, hit, death, rusher lunge, shooter muzzle flash, elite shield break, boss attacks).
- Mobile Adaptive Guardrail (`PerfGuard`): under 45 FPS, rain 200 -> 100 -> 40 and splatter 40 -> 20 -> 10 draws per frame.
- Tests: 227 -> 240 (smoke.spec.js pixel-art checks, `tests/sovereign-pixelart.spec.js`).

## 2026-11-29 — Neon Sovereign mode

A new top-down action-roguelite mode, reached from the main menu (N). The campaign, Co-op, the Loadout screen and the audio unlock gate are unchanged.

- **Phase 1 (feel):** BootScene with procedural textures, Sovereign menu, run scene with a 9-state machine, 120 ms input buffer, Dash-Slash, Parry Riposte, hitstop with a burst cap, camera kicks, slow-mo energy, splatter render texture, VHS instant restart, Game Over summary.
- **Phase 2 (density):** object pools with hard caps, wave director with hordes and bursts, three bosses every 5th wave with telegraphed attacks and minion summons, XP shards with magnet and chime, perk drafts with rerolls.
- **Phase 3 (build-craft):** 24 stacking perks in four archetypes, 7 Mythic evolutions, shrines with blessings and curses.
- **Phase 4 (meta):** `neon_sovereign_v1_meta` save with safe fallbacks, Cyber Cores with first-clear x2, Armory (8 upgrades x 5 levels) and 3 Katana styles.
- **Phase 5 (polish):** procedural synthwave scheduler (combo-driven layers, boss overdrive, slow-mo low-pass and heartbeat), touch thumbstick and buttons with safe-area padding, settings, HUD layout check, restart leak and frame-time check.
- Tests: 193 -> 227 (`tests/sovereign-phase1..5.spec.js`). Dev-only hooks are compiled out of production builds.
