# Handoff: 30-wave orders (branch `gameplay-30-waves`)

Written 2026-12-01 for the next session. Nothing has been pushed or merged to `main`.
The stash `wip-save-v3` holds another session's old save-v3 data edits; its prices are
already in Commit 1a, so it can be dropped once you've looked at it.

## 1. Order B (save v3, hooks, XP): done

| Commit | What |
|---|---|
| `e999c57` | test(nk-roster): fire the scrap-cover shot after the wave clear (race from the wave-clear shot wipe) |
| `1066f57` | feat(save): v3 schema, migration, and refunds |
| `33c5fac` | feat(save): progress, bestiary, and unlock hooks |
| `37d93be` | feat(economy): kill-only xp and wave 21-24 upgrade curve |

Gates on `37d93be`:
- `npm run tune-xp` exit 0 (ratio 0.887; base 0.2 gave 1.506, base 0.34 is in [0.85, 0.90])
- `npm run build` exit 0
- `npm test` exit 0, 310 passed
- `npx playwright test --workers=1` exit 1: 309 passed, 1 failed. The failure is
  `tests/phase-t.spec.js:77` "plasma vents", the known pre-existing flake (also fails on
  `main`) that Order B defers to Order C, Commit 6.

Key decisions (already approved):
- Unlocks: item i of `BIOME_OPTIONS` / `CHARACTER_ORDER` / `WEAPON_ORDER` is free once
  stage i-1 reaches wave 30, or bought with Shards. Starters: `CAMPAIGN`, `KAZE`, `KATANA`.
  Stages cost 500 Shards. In the Loadout, U or a click on the lock line buys.
- Settings were migrated to v3 volumes; the legacy `neon_katana_settings` key is left for Order G.
- The Shard balance now lives in `currency.shards`. `neon_katana_shards` is read only by
  the v1/v2 migration.
- `save.flush()` is synchronous (`src/save.js`). It runs on wave clear, before the Game Over
  card, at run end, on restart/quit and every 30 s.
- Test fixture: `tests/fixtures/save.js` `makeUnlockedSave(overrides)`.

## 2. Order C Step 0: already checked, start directly

- `git status`: clean after this file's commit.
- `RunState.runSeed`: `src/runState.js` (`import { RunState } from './runState.js'`).
- 13 upgrade IDs for the synergy pairs (Order C needs 3 pairs):
  - `src/upgrades.js`: `maxHp`, `damage`
  - `src/data/shop.js`: `vitality`, `quickstep`, `edge`
  - `src/perks.js`: `arcaneSlash`, `vampiricParry`, `overclockedServos`, `heavyBlade`, `shardMagnet`
  - `src/skills.js`: `sharpenedSteel`, `vampiricEdge`, `dashMaster`
- Enemy IDs: `sniper` (an archetype, `src/archetypes.js`), `drone` (`src/enemy.js`), and boss
  shots (Bullets with `fromBoss: true`, `src/enemy.js` and `src/wardens.js`) all exist.
- Shard grants: every in-run grant already goes through `GameScene.addRunShards(n)`
  (`src/scenes/game.js`): bounty, kill drops (× combo rank `shardMult`), pickups, chests,
  cache reveal, and the Endless tactical +40. Commit 0 can route `addRunShards` through
  `awardShards` in a new `src/economy.js`. Banking at run end (`save.addShards`) is a
  transfer, not a grant.
- Boss music: it's synthesized live with Web Audio in `src/audio.js` (`MUSIC_BPM = 112`, a
  step scheduler), so there's no `playbackRate`. The Phase 2 alternative is to run the
  scheduler 1.08× faster (about 121 BPM) at ≤ 50% boss HP and reset it on defeat, stage
  change, restart and pause-to-menu.
- Platforms: there is no `spawnAtPlatform()`. The equivalents are `arena.surfaces()` and
  `arena.randomSurfacePoint()` (`src/arena.js`); both already exclude moving platforms, so
  `getSpawnPlatforms()` can wrap `surfaces()`.
- Flakes for Commit 6: `phase-t.spec.js:77` (plasma vents) fails under `--workers=1`.
  `pause-menu` has not been reproduced yet.

## 3. Design notes from Commit 2 (XP)

- **Levels 4-20 give nothing.** There are only 3 in-run skills, each with a single level
  (`src/skills.js`). After level 4, `levelUp()` finds no offers and returns
  (`src/scenes/game.js`), so the approved level cap of 20 is mostly empty levels.
  Possible fixes: more skills or skill levels, a stat bump on empty levels, or a lower cap.
- **The first 3 kills each open a skill card.** With grunt XP 1 and base 0.34, levels 1-5
  cost 1 XP each (the formula rounds to 0, floored at 1). Each of the first three kills
  pauses the run for a card. Six specs that kill enemies now dismiss the cards. Possible
  fixes: start the curve at a higher level, raise the floor, or give the first picks
  before wave 1.
