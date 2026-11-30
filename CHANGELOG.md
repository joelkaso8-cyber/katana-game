# Changelog

## 2026-11-30 — Neon Sovereign Part 2 completion: snapshot contracts, deterministic denied-cast test

- **Hazard contract:** `__sov.snapshot().hazards` lists each spot as `{ id, mapId, kind, phase, phaseRemainingMs, activeZone, temp }`. `activeZone` is `{ x, y, radius }` while active and `null` otherwise.
- **Boss contract:** `snapshot().boss` adds `mapId`, `hp`, `maxHp`, `invulnerable` and `phaseTransitionRemainingMs`. Fix: `hp` and `maxHp` had been left out of the boss snapshot by mistake.
- **Hazard cycles per wave:** the wave snapshot reports `hazardCycles` per wave, counting each telegraph and active cycle that finishes. The full-run tests check that wave 1 completes at least one.
- **Denied casts:** `snapshot().abilityDenied` is `{ count, reason, flashing }`. The denied-cast test reads it in the same tick and polls the end of the flash, with no fixed sleeps.
- **Fix, sim clock:** `simNow` is kept on a 1/1024 ms grid, so `simNow + ms` is exact. Before this, the EMP test could read a 2000 ms stun as 1999.9999999999998 ms when the suite ran under heavy load.
- **Fix, remaining times:** `phaseRemainingMs` and `phaseTransitionRemainingMs` round up, so a phase that is still running never reports 0.

## 2026-11-30 — Neon Sovereign Part 2: hazards, waves 1-5, mini-bosses, two-phase bosses, map clears

- **Hazard timings:** each map hazard runs idle, then telegraph (drawn and heard, no damage), then active, then cooldown.
  - Steam Vents: 1.1 / 1.4 / 5.5 s; 15 damage that ignores half the player's armor, plus knockback.
  - Lantern Flares: 1.3 / 1.0 / 6.5 s; 25 damage, then burn for 5 per second over 2 s.
  - Root Eruptions: 1.2 / 1.8 / 6.0 s; 10 damage and a 40% slow for 2 s.
- **Hazards and enemies:** non-boss enemies take half damage plus a shove and a stagger. This can be switched off per map (`map.enemyHazards`); bosses take none.
- **Boss hazard sync:** bosses re-sync the map's hazards, and they also spawn one-shot hazards.
- **Map bosses:** Obsidian Courtyard's boss is now Volt Behemoth and Shrine Ruins' is Crimson Samurai, as briefed.
- **Waves 1-5 per map:**
  1. Onboarding.
  2. Flankers that spawn from behind landmarks.
  3. A named mini-boss mid-wave, with escorts.
  4. Elite synergy: Shielded Elite units plus ranged pressure.
  5. The map's boss.
- **Named mini-bosses:** Overclocked Enforcer (dash slashes that leave electric trails, also to vents), Lantern Warden (channels a lantern flare, can be interrupted), Rootbound Tengu (dives that spawn root eruptions). Each drops a recovery pickup worth 30% HP and half the slow-mo meter.
- **Two-phase bosses:** damage stops at 50% HP, then a 1.2 s invulnerable roar with a shockwave starts phase 2.
  - Chrono Enforcer: Chrono Blink with a 2-hit slash, a Temporal Bubble that slows projectiles, Echo Clones, and vent bursts.
  - Volt Behemoth: Seismic Slam, an Arc Conduit that snaps when a landmark breaks line of sight, a Magnetized Charge that stuns it 1.5 s on a landmark, and lantern waves.
  - Crimson Samurai: Iaijutsu Draw (dodge or parry; a parry staggers it), a parriable Petal Volley, Triple Phantom Cut with a recovery window, and a Crimson Domain root ring.
- **Map clears:** clearing wave 5 records the map as cleared (`isMapCleared`), and the MAP picker shows it. No new save field.
- **Debug hook:** `__sov.snapshot()` adds player hazard statuses, wave state with a per-wave mini-boss and boss log, the boss fight state, pickups and `mapCleared`. `__bosstest` now kills through both phases.
- **Fix:** the ability icon turns red the moment a cast is denied, which removes a flaky HUD test.
- Tests: 296 -> 311 (`tests/waves-bosses.spec.js`).

## 2026-11-30 — Neon Sovereign Part 1: characters and maps, branch `sov-part1-chars-maps`

- **Characters:** each hero now has a kit (`HERO_KITS` in `src/data/sovereignHeroes.js`, merged by `getCharacter`): role, dash cooldown, armor, starting weapon, signature ability, passive, palette and silhouette traits. Every pair of heroes differs by at least 15% in at least 3 of HP, speed, dash cooldown, dash charges and armor. NYX gains +1 dash charge.
- **Character art:** each hero's weapon edge is painted in its own glow colour inside its own sheets, and dash afterimages use the hero's trail colours.
- **Character menu:** the menu shows role, stats, signature ability, starting weapon, passive and look. PLAY passes `characterId` to SovGame. An explicit `characterId` equips that hero's kit for the run (its weapon only if owned).
- **Maps:** Neon Rooftops (the original arena), Obsidian Courtyard and Shrine Ruins are defined in `src/data/sovereignMaps.js`. Each has its own floor texture, at least 3 landmarks that block the player and enemies, props, a telegraphed hazard (steam vents, lantern flares, root eruptions), particles and rain level, wave table and enemy pool, mini-bosses, and wave 5 boss.
- **Map select:** the menu has a MAP picker (key 4) with a preview of theme, hazard, boss and clear status. The save gains `selectedMap` and `mapBest`; both are additive and written only once used.
- **Debug hook:** `__sov.snapshot()` returns character id, resolved stats, texture key and trail, ability state, map id and map state (textures, landmarks, props, hazards, particles).
- Tests: 280 -> 296 (`tests/characters.spec.js`, `tests/maps.spec.js`).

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
