# Integration Map: Protocol Chips into Neon Katana

Phase 0 (read-only inspection), 2026-12-04, branch `gameplay-30-waves` at `a1dd4b1`.
Sources: `chips.ts` (chip data module, "1.txt") and the system and milestone spec ("2.txt").
No game code has been changed. This file is the only addition.

## 1. Repo facts

| Area | What exists | Where |
|---|---|---|
| Stack | Phaser 3.90.0, Vite 8, **plain JavaScript (ES modules), no TypeScript**, PeerJS 1.5 | `package.json` |
| Scripts | `dev` (port 3000), `build` (`dist/`, Phaser in its own chunk), `test` (Playwright; `pretest` runs `tune-xp`) | `package.json`, `vite.config.js` |
| Test flag | `__TEST__` is true only when `NEON_TEST=1` (the Playwright server on port 3100) | `vite.config.js` |
| Scenes | `MenuScene` (skips itself under Playwright) -> `LoadoutScene` -> `GameScene` + `UIScene` (overlay) | `src/main.js` |
| Run loop | `GameScene` owns the waves (`spawnWave` / `spawnBiomeWave`), the wave clear (`-> offerPact -> offerPerks -> playWaveComms -> next wave`), level-ups, game over and victory | `src/scenes/game.js` (3,289 lines) |
| Shared state | `this.registry` (`coop`, `runConfig`, `dailyRun`, `requireRelease`), the `RunState` module (`mode`, `runSeed`), scene events from Game to UI (`skill-select`, `perk-select`, `synergy-activated`, ...) | `game.js`, `src/runState.js` |
| Event bus | **`HookBus` already exists**: named hooks on the scene emitter, unknown names throw, payload is one object, emission order is tested. Hooks: `onHit` (`result: 'hit' or 'kill'`), `onDash`, `onParry`, `onComboDecay`, `onDamaged`, `onAbilityActivate` | `src/systems/HookBus.js`, `src/data/hooks.js` |
| PRNG | **mulberry32 already exists**: `createRng`, `stringToSeed` (FNV-1a), one game stream (`rand`/`shuffle`) reseeded with the run seed in `GameScene.create` | `src/systems/Rng.js` |
| Save | **Versioned save v3 already exists**: v1 -> v2 -> v3 migration on boot, corrupt-save backup, `Storage` wrapper (blocked storage never throws), synchronous `save.flush()` on wave clear, game over, run end, restart and every 30 s. Test fixture `makeUnlockedSave()` | `src/save.js` (908 lines), `tests/fixtures/save.js`, `data/migrations/` |
| Economy | Shards are earned in a run through `awardShards()` (multiplier sources) and banked at run end. No Flux. The shard shop was removed in `a1dd4b1`; unlocks are bought in the Loadout | `src/economy.js`, `src/save.js` |
| In-run drafts | 4 draft systems already: level-up **skills** (3, `rollSkillOffers`), post-wave **perks** (5, `rollPerkOffers`, skipped under automation), **pacts** (W10/W20), Endless **tactical** picks. All pause physics and the scene clock and show cards in `UIScene` | `src/skills.js`, `src/perks.js`, `src/pacts.js`, `game.js`, `src/scenes/ui.js` |
| Synergies | 3 upgrade pairs, +10% damage each (a flat stat buff, see section 3), toast on activation | `src/synergies.js` |
| Combat | Dash is a 500 ms cooldown through `AbilitySystem`, not charges. **Every parry already resets the dash cooldown** (Order C perfect parry: dash reset, next slash +50%, 40 ms micro hit-stop). No parry timing tier: every parry counts as perfect | `src/player.js`, `game.js:~680`, `src/systems/AbilitySystem.js` |
| Juice | `TimeController` (real-time hit-stop that pauses physics and tweens; **no slow-mo, removed on purpose**), `cameras.main.shake` with CONFIG values, `VFXManager` (shape tweens plus one short-lived particle emitter per burst, no particle budget), glow post-FX | `src/timeController.js`, `src/vfx.js`, `src/vfx/glow.js` |
| Audio | Fully synthesized Web Audio (step scheduler, `MUSIC_BPM` 112), no audio files | `src/audio.js` |
| Assets | Sprites are generated or drawn in code (`sprites.js`, `art/`, `scripts/gen-*.mjs` -> `public/assets`); no loader manifest | `src/sprites.js`, `public/` |
| Elements | **No element system.** Biome hazards have kinds (laser, plasma floor, billboard surge, EMP, toxic, ...), enemies and hits have no element | `src/biomeHazards.js`, `src/hazards.js` |
| Co-op | Remote 2-phone only, **host-authoritative**: the Host simulates everything; the Guest sends input and renders snapshots. Level-up cards alternate (odd P1, even P2; P2 picks on their own phone and the Host waits). Revive: 10 s window, standing hero stays close 1.5 s, back at 50% HP. Two-player enemy HP x2.25, speed x1.4, damage taken x1.5. P2 tint `0xffb050` | `src/net/coopNet.js`, `game.js`, `src/config.js` |
| Meta | Heat 0-5 (harder runs, more Shards), Daily Run (day seed, local board), Hero Mastery, achievements, archive, bestiary, Run Summary card, unlocks via stage clears or Shards | `src/heat.js`, `src/retention.js`, `src/bestiary.js`, `src/runSummary.js`, `src/scenes/menu.js` |
| Tests | 47 Playwright spec files (about 310 tests), boot with `?debug=1` (`window.__test__` hooks in `src/debug.js`) | `tests/`, `playwright.config.js` |

## 2. How the spec maps onto what exists

| Spec item | Use the existing system | New work |
|---|---|---|
| `GameEvents` bus (M1) | `HookBus` | Add hooks `onKill`, `onWaveStart`, `onSheathe` to `src/data/hooks.js`. Map `onDamageTaken` to the existing `onDamaged` |
| Seeded PRNG (M1) | `Rng.js` (already mulberry32) | A separate draft stream (`createRng(runSeed ^ salt)`), so chip drafts don't shift wave rolls and the Daily stays reproducible |
| `SaveManager` (M1) | `save.js` v3 | A thin `load/save/export/import` facade over `save.js` (no second save format). Debounce: `flush()` is already batched; add nothing until a backend exists |
| Chip data (M2) | | `src/data/chips.js` = `chips.ts` as JS with JSDoc types, zero Phaser imports |
| ChipManager (M2) | Subscribes through `HookBus.on` | `src/systems/ChipManager.js`, one per player |
| Draft UI (M2) | Perk card UI in `UIScene` (`showPerkSelect`) | A `chip-select` event that reuses the card layout |
| Death to restart (M3) | R / Hold-R restart, game over card | Measure first; change only if it is over 3 s |
| Autopsy (M3) | `runSummary.js` + `runStats` | Extra panels |
| Corruption dial (2C) | **Heat 0-5** | Extend Heat instead of adding a second dial |
| Daily challenge (1C) | Daily Run (day seed) | Add the chip draft pool to the seed |
| Collection (2D) | Bestiary tab, achievements | Chips tab |
| JuiceBus (M5) | `TimeController`, camera shake, `VFXManager` | `src/systems/JuiceBus.js` that reads a chip's `juice` profile and calls those three |
| Co-op chips (M6) | Host-authoritative netcode | The Host runs every chip; the Guest only needs `{id, stacks}` for its HUD and draft cards |

## 3. Discrepancies to decide before M1

1. **TypeScript.** The spec and `chips.ts` say TypeScript; the repo is plain JS. Recommended: port `chips.ts` to `src/data/chips.js` with JSDoc types (same data, same exports). Adding TS means a `tsconfig`, a typecheck step and mixed sources for one file.
2. **Synergy count.** `chips.ts` has 3 synergies (Storm Echo, Aegis Drain, Skyfall Verdict); M5 says "wire the 4 starter synergies". A 4th must be designed, or M5 says 3.
3. **Existing synergies break Pillar 1.** `src/synergies.js` grants +10% damage per pair, a flat stat buff. Decide: keep them (they belong to perks, not chips), or rework them into behavior.
4. **Slow-mo.** `timescalePulse` (Skykiller 0.35, Phantom 0.25, Glass Ronin 0.15, Skyfall 0.3) needs time scaling. Slow-mo was removed from this game on purpose ("time dilation" = hit-stop only). Recommended: read `timescalePulse` as a hit-stop length, or bring slow-mo back for chips only.
5. **Hit-stop values.** Skykiller: the spec says "0.25 s hitstop pulse"; `chips.ts` has `hitstopMs: 80` plus `hitstopPulseMs: 250` plus a 0.35 slow-mo, three numbers for one pulse. Synergy sting `hitstopMs: 66` matches "4 frames at 60 fps". Phantom Sheathe 120 ms and Ion Siphon 100 ms are well above the game's current 40-45 ms, so they will feel like freezes.
6. **Perfect parry.** The game has no perfect-parry tier: every parry is "perfect" and already resets the dash. So Riposte Cascade's dash refund does nothing, and Ion Siphon's "perfect only" is every parry. Options: add a timing tier (a tight window inside the parry), or change both chips' second effect.
7. **Dash refund.** Skykiller and Skyfall Verdict "refund the dash", but the dash is a 500 ms cooldown, not charges. A refund = cooldown reset, which is small at 500 ms.
8. **Elements.** Hazard Siphon, Overvolt Conduit and Ion Siphon need elemental hits, hazards and attackers. None exist. Smallest version: tag biome hazard kinds and the 2-3 shooting enemy types with an element (`volt`, `plasma`, `toxic`), with no element reactions.
9. **Flux.** A second in-run currency, next to Shards, which are already earned in the run and banked at the end. Recommended: Ion Siphon (and the Glitch Market) use run Shards; no Flux.
10. **Too many drafts.** After every wave there would be a chip draft and a perk draft, plus level-up skills and pacts. Recommended: chips replace post-wave perks (perks retire, or become chips). Note that `offerPerks` is skipped under Playwright, so the M2 test needs a `__test__` hook that forces the draft.
11. **Co-op rules differ from the live build.** Revive: spec 3 s Ghost Window, slash the marker; game 10 s, stand close. HP scaling: spec x1.6 / x2.2; game x2.25 (plus speed x1.4, damage x1.5). Drafts: spec simultaneous per-player; game alternating cards. Friends are testing the current rules on the preview link right now.
12. **"Remote peer simulates identical behavior."** The netcode is host-authoritative; the Guest doesn't simulate. Chip determinism matters for the Daily and share codes, not for co-op. Nothing to build for peer simulation.
13. **"Local and remote co-op."** Local co-op was replaced by remote 2-phone co-op in `a1dd4b1`.
14. **Boss cadence.** The spec puts bosses at 10/20/30 and mini-bosses at 5/15/25. The game has its own cadence (`waves.js` `bossCadence`, a Warden at W10, post-boss heal at 5/15/20/25). Recommended: keep the game's cadence and attach Overclock Cores to its boss waves.
15. **Glass Ronin "doubles every other chip's effect".** That works for numbers (radius, damage, duration), not for booleans (`refundDash`) or counts that would jump (1 -> 2 afterimages). Its numeric fields need a whitelist.
16. **Phantom Sheathe.** "Sheathe" doesn't exist. Smallest version: `onSheathe` fires once the player hasn't attacked for `sheatheIdleMs`.
17. **VFX budget (400 particles per player).** Nothing counts particles today; emitters are short-lived. A counter in `JuiceBus` is enough; no pooling until it's measured as a problem.

## 4. File-by-file plan (M1 + M2 only; M3-M8 are planned after M2 is approved)

M1: foundations
- `[MODIFY: src/data/hooks.js]` Add `onKill`, `onWaveStart`, `onSheathe` (payloads per `chips.ts`), status `exists` once emitted. Rationale: chips subscribe by hook; HookBus throws on unknown names.
- `[MODIFY: src/scenes/game.js]` Emit `onKill` next to `onHit { result: 'kill' }` (adds `airborne`), `onWaveStart` in `beginWave`. Additive lines only.
- `[MODIFY: src/player.js]` Idle timer that emits `onSheathe` once per idle stretch. Rationale: Phantom Sheathe.
- `[MODIFY: src/systems/Rng.js]` Export a named-stream helper (`streamFor(seed, name)`), so the chip draft has its own stream.
- `[NEW FILE: src/saveManager.js]` `load/save/export/import` facade over `save.js` (export = base64 JSON, import validates through `migrateSave`'s normalizer). Only if you want the interface now; otherwise skip until a backend exists.
- `[NEW FILE: tests/m1-foundations.spec.js]` PRNG reproducibility, save export/import round-trip, new hooks fire.
- `[NEW FILE: docs/INTEGRATION_MAP.md]` This file.

M2: chip core
- `[NEW FILE: src/data/chips.js]` `chips.ts` as JS with JSDoc, zero Phaser imports, plus any data fixes from section 3.
- `[NEW FILE: src/systems/ChipManager.js]` Per player: `add(id)` (stacking up to 3, cap 6), `serialize()` to `[{id, stacks}]`, subscribes each chip's hooks on HookBus, unsubscribes on shutdown.
- `[NEW FILE: src/chipEffects.js]` One behavior function per chip (afterimage, shockwave, chain, mark and detonate), calling scene services; logic stays out of the data file.
- `[MODIFY: src/scenes/game.js]` Create a ChipManager per player; `offerChips()` in the wave-clear chain in place of (or next to) `offerPerks`; Guest pick goes through `coopNet` like skill cards.
- `[MODIFY: src/scenes/ui.js]` `chip-select` cards (reuse the perk card layout), rarity colour, stack pips, 6-slot HUD row.
- `[MODIFY: src/net/coopNet.js]` `chipCard` / `chipPick` messages (same pattern as `card` / `pick`).
- `[MODIFY: src/debug.js]` `__test__.grantChip(id)`, `__test__.forceChipDraft()`, so tests don't depend on random drafts.
- `[NEW FILE: tests/chips.spec.js]` Afterimage spawns on dash; wave 1 clear -> draft -> pick -> effect on next dash; stacking and the 6 cap; `serialize()` round-trip.
- `[TOUCH-ONLY-IF-NEEDED: src/perks.js]` Only if chips replace perks (decision 10).
- `[TOUCH-ONLY-IF-NEEDED: src/synergies.js]` Only if decision 3 says rework.
- `[TOUCH-ONLY-IF-NEEDED: src/vfx.js]` Afterimage and shockwave visuals, if no existing effect fits.
- `[TOUCH-ONLY-IF-NEEDED: tests/nk-polish.spec.js]` Its shop tests already fail since the shop was removed in `a1dd4b1`; fix only once you say so.

## 5. Baseline to confirm before M1

The suite was not run in Phase 0. Last known: 310 tests passing on `37d93be`, plus the shop tests in `tests/nk-polish.spec.js` failing since `a1dd4b1`. M1 starts with `npm run build` and `npm test` to record the real baseline.

## M1 addendum (2026-12-04): verified facts and approved decisions

**Wave cadence (read from `src/waves.js`).** `BOSS_WAVES = [5, 15, 20, 25, 30]`; wave 10 is the stage Warden (`W10_WARDEN_WAVE`). Boss minion caps `{5: 0, 15: 4, 20: 0, 25: 6, 30: 8}`. So the spec's "mini-bosses 5/15/25, bosses 10/20/30" maps to: 10 = Warden, 20/30 = campaign bosses, 5/15/25 = campaign bosses with smaller minion budgets. Key later milestones off `waveKind()` / `BOSS_WAVES`, not new lists.

**Slow-mo.** `tests/slowmo-removed.spec.js` asserts no slow-mo ability/input/FOCUS element, no `/slow-?mo/` text in the DOM, and `world`/`tweens`/`anims` `timeScale` stay 1. Chip `timescalePulse` is dropped: it is a real-time `hitstopMs` / `hitstopPulseMs` through `TimeController.triggerHitstop`; the JuiceBus (M5) clamps one frame's freeze to `MAX_HITSTOP_MS` (400). Chip text must never say "slow-mo".

**Hook sites.** `onHit`: `GameScene.reportHit`. `onParry` then `onDamaged {blocked:true}`: `GameScene.reportParry`. `onDash`: bridge of `player-dash`. `onDamaged {blocked:false}`: `player.js takeDamage`. New and registered in M1 (status `phase2`, emitters land in M2): `onKill` -> `registerKill` (killer and `airborne` must be threaded from `reportHit`), `onWaveStart` -> `beginWave` (wave = `currentWave + 1`), `onSheathe` -> new idle timer in `player.js` (no sheathe mechanic exists).

**Decisions.** Perks, skills, upgrades and `synergies.js` stay as the baseline layer; chip exports are `CHIPS`, `CHIP_SYNERGIES`, `activeChipSynergies`. Co-op stays host-authoritative; snapshots carry `serializeBuild(runSeed, chips)` = `{ v: 1, runSeed, chips: [{ id, stacks }] }`. Chips are plain JS + JSDoc (`src/data/chips.js`).

**Chips and synergies.** 8 chips (incl. `hazard-siphon`), 4 synergies; the 4th is **Prism Wake** (`hazard-siphon` + `afterimage-dash`: afterimages inherit the absorbed element). Synergy hit-stop 66 ms. Skykiller pulse 250/275/300 ms by stack.

**Save v4.** Adds `chips { unlocked, seen, mastery }` and `corruption { unlocked, level 0-10, best }`. Chip mastery sits under `chips` because top-level `mastery` is per-weapon mastery. v3 -> v4 only fills defaults (no refund); v1/v2 still chain through v3. Specs that pinned version 3 now expect 4 (`save-v3`, `phase-j`, `phase-k`, `phase-l`, `main-expansion`).

**Baseline note.** 7 specs fail on the unmodified branch too (verified by stash): `nk-polish` x4 (shard shop, pause menu), `order-c:438` (RAZOR CRAFT via shop EDGE), `phase-o` x2 (co-op lobby). They predate the newest co-op commit (shard shop removed, remote-only co-op) and are unrelated to M1.

## M2 done (2026-12-04): chip core

- `src/systems/ChipManager.js` (pure): one per player (`pl.chips`), stacks to `maxStacks`, cap 6, `synergies()`, `behavior(id)` with Glass Ronin's amplifier (whitelisted magnitudes x mult, counts +1, booleans untouched), seeded `rollOffers` on `chipDraftRng(runSeed, slot)` (its own stream; wave tiers shift rarity weights), `serialize` / `ChipManager.from`.
- `src/chipEffects.js`: one per run on the Host (`GameScene.chipFx`), listens on HookBus. Chip damage = blade damage x value / 10. Elements are a tag only: hazards (laser/surge/beam = volt, plasma/steam = plasma, toxic), shots and shooters; volt stuns 450 ms, plasma and toxic burn.
- Draft: a level-up with no skill left offers 3 chips through the skill card flow (offer ids `chip:<id>`, so keys, clicks and co-op card/pick messages work unchanged). Under automation drafts stay off unless `window.__NK_CHIPS__`; `__test__.grantChip(id, slot)` and `__test__.forceChipDraft(slot)` drive tests.
- Hooks emitted: `onKill { player, enemy, airborne, element }` from `registerKill` (killer from `reportHit`), `onWaveStart { wave }` from `beginWave`, `onSheathe { player, idleMs }` from `player.js` (no slash or dash for 1 s, once per stretch).
- Perfect parry = within 50 ms of the blade going live or a Deflect opening (`GameScene.parryIsPerfect`, stored on `pl.lastParryPerfect`; the `onParry` payload is unchanged). Every parry keeps its old rewards.
- Data changes: Ion Siphon pays run Shards (no Flux); Overvolt's risk is 2 HP per arc (10% of blade damage was ~0.1 HP); Riposte's perfect bonus is +50% radius (every parry already resets the dash); Skykiller's long pulse at most every 1.5 s.
- Save v4: `chips.seen` (offered), `chips.unlocked` + `chips.mastery` (picked) through the `flush()` queue.
- Tests: `tests/chips.spec.js` (14). One pin updated: `phase2-gameplay` kill-parry log now ends with `onKill`.
- Not in M2: Guest-side chip VFX and P2's chip HUD (M6), JuiceBus / sfx layers (M5), campaign district hazards (pads/vents) as siphon sources.

## M2 follow-up (2026-12-04): starter pool and best-combo source

- **Draft pool = `chips.unlocked`.** A fresh save opens the four commons (`STARTER_CHIP_IDS`: Afterimage Dash, Riposte Cascade, Skykiller Protocol, Hazard Siphon). Starters are always in the pool; prototypes and legendaries join only through a Shard purchase (M4). A pick no longer adds to `unlocked`, it only counts in `chips.mastery`. `ChipManager.rollOffers(rng, count, wave, unlocked)` filters by it; `GameScene.chipOffers` passes `loadSave().chips.unlocked`.
- **Where best combo lives (checked for M3/M4).** Best combo and best time are NOT in the `save.js` record: they are the legacy v1 keys `neon_katana_max_combo` / `neon_katana_best_time` (`CONFIG.STORAGE_KEYS`), read at `game.js` (`rec`, ~1228) and written when a run ends (~3266 defeat, ~3363 victory). The Game Over card gets them through that `rec`. For the hub header, add one `getRecords()` in `save.js` that reads those same two keys and use it from both the card and `LoadoutScene`, so there is a single source.

## M3 done (2026-12-04): pacing, death flow, per-wave chip draft, Glitch Market, Autopsy

- **Per-wave chip draft** (`GameScene.offerChips(wave)`): after a cleared wave, perks first, then 3 seeded chip cards for Player 1 through the existing card flow (event `skill-select` with `wave`, title `WAVE n CLEARED · PROTOCOL CHIP`; pick resolves via `chooseSkill`). Both wave-clear chains call it (campaign and biome). Level-up chip drafts stay. Skipped under automation unless `window.__NK_CHIPS__`, on a Guest, or when a card is open. Co-op Player 2's own per-wave draft is M6.
- **Glitch Market** (`src/market.js`, `GameScene.offerMarket` / `chooseMarket`, UI `showMarketSelect`): waves 5/10/15/20/25 (`isMarketWave`), after the chip draft. Spends this run's Shards (`runShards`; banked balance never touched). Offers up to 2 deals (an unlocked rare chip, a 35% repair, selling the cheapest sellable chip) plus a free "walk away". Glass Ronin can't be sold (its HP penalty was applied on install). Skipped under automation unless `window.__NK_MARKET__`. `ChipManager.remove` added.
- **Wave length budget** (`waveLengthBudget` in `src/waves.js`): fights 45-90 s, every 5th 60-90 s, every 10th 120-240 s. Telemetry only: `GameScene.waveLog` records each wave's combat time (draft, market and pauses excluded) against it. It does not change spawn counts (that needs live playtests).
- **Death flow**: the end card already restarted on R / Space / Enter / click (to the menu). New: holding J (or a controller's slash) for 350 ms, after the card has shown 600 ms, reruns at once (`updateQuickRerun`), skipping the menu. Not in remote co-op. Measured under 3 s from death.
- **Autopsy** (`GameScene.autopsyCard`, UI `drawAutopsy`): right-hand end-card panel with damage taken by source, parry rate and the chip build with synergies, next to the Run Summary.
- Tests: `tests/m3-pacing.spec.js` (7). `phase3-wardens:136` updated: a real-browser run now also gets the chip draft after the perks.
- Not in M3: skippable death card auto-advance (the card waits for the player, so the recap stays readable), Flux (Shards are the only run currency), spawn scaling from the budget.

## M3 tuning pass (2026-12-04)

Measured with a scripted run (a bot kills one enemy per ~1.1 s through waves 1-10 on the real wave flow, auto-picks card 1; kills only, no chests or caches, combo rank stays D). It is a lower bound for Shards, not a human run.

- **Cadence.** Levels cost 1-2 XP early (`XP_BASE_COST` 0.34) and there are only 3 skills and 5 perks, so after level 4 every level-up is a chip draft: waves 2-5 produced 2-3 level-up chip drafts each. With the post-wave draft on top, the 4 starter chips (12 stack slots) were fully drafted by **wave 5**, and waves 6-10 had no chip draft at all. Fix: at most one chip draft per wave and player (`chipDraftWave`); a level-up draft during the wave replaces the post-wave one. The starter pool now lasts about 12 waves. Perks (5 total) are exhausted after wave 5, so "perk + chip back-to-back" only happens on waves 1-5.
- **Market economy.** Run Shards at the market: about 52 at wave 5, about 290 at wave 10. The rare-chip deal could never appear (nothing non-common is unlocked yet), so both markets offered only sell / leave. Now: a common chip is for sale when no rare is affordable (25 Shards), repair costs `20 + 4 x wave` (40 at W5, 60 at W10, 120 at W25), prototype 70, legendary 130, sell values unchanged (10 / 20 / 35). Wave 5 is a knife-edge (repair or a common, not a prototype); wave 10 is flush.
- **Rerun.** The hold now needs a fresh press: the key must be up at some point while the end card shows, so an attack held through the death never reruns, and mashing never reaches the 350 ms continuous hold. An intentional hold (also one that starts inside the 600 ms grace) reruns about 1 s after the card.
- **End card.** The run's chip list is hidden while the end card shows (it bled under the Run Summary panel). The Autopsy panel is clean: sources sorted by damage, parry rate, build and synergy, no overlap with the centre card at 1280x720.

## M4 done (2026-12-05): Shard unlocks, Chip Lab, Salvage

- **Prices** (`CHIP_UNLOCK_PRICE`, `chipUnlockPrice(id)` in `src/data/chips.js`): prototype 250, legendary 450 banked Shards, once and for good; starters are free (null). All four: 1,400. Scale: heroes cost 300-1,200 and a run to wave 10 banks about 290, so the first prototype is about one decent run.
- **Purchase** (`buyChipUnlock(id)` in `src/save.js`): 'owned' / 'bought' / 'poor' / 'unknown'; one write that spends `currency.shards` and adds the id to `chips.unlocked` (registry order). No refund, no gate beyond the price.
- **Chip Lab** (`src/scenes/ChipLabScene.js`, scene key `ChipLab`): opened from Loadout with C, controller Y or the CHIP LAB button (picks are saved first); BACK / ESC returns to Loadout. 8 cards (4 starters, 4 locked), each with rarity, description, synergy partners, picks (`chips.mastery`) and status/price. U / ENTER / SPACE / A or a second click buys the focused card.
- **Draft once the pool runs dry**: `rollOffers` already filters by `chips.unlocked`, so bought chips join the draft by rarity weight. When fewer chips than `SKILL_CHOICES` are left (every unlocked chip maxed, or the 6-chip cap reached with the rest maxed), `GameScene.chipOffers` fills the gap with **Salvage** cards (`salvage:shards`: run Shards `10 + 3 x wave`, through `shardSink`; `salvage:patch`: 20% max HP). A draft is never empty, still once per wave. When only Salvage is left the card says so and points to the Chip Lab.
- **Glitch Market**: unchanged logic; it already sells only `chips.unlocked` chips (a rare first when affordable), so a bought chip shows up there too. With the starter pool maxed and nothing bought, it offers repair / sell / leave.
- Debug: `__test__.addShards(n)`, `__test__.buyChipUnlock(id)`, `__test__.chipSave()`.
- Tests: `tests/m4-unlocks.spec.js` (6). Full suite 378 passed, the same 7 pre-M1 failures.
- Not in M4: unlock gates other than Shards (milestones, mastery), a Chip Lab entry on the main menu, co-op P2 chip HUD and drafts (M6).

## M5 done (2026-12-05): JuiceBus, chip sounds, synergy stings

- **`src/systems/JuiceBus.js`** (one per run, `GameScene.chipFx.juice`): `play(profile, { owner, x, y, pulse, color, hitstop })` turns a chip or synergy `juice` profile into hit-stop (`TimeController.triggerHitstop`, clamped to `MAX_HITSTOP_MS`), camera shake (the existing shake setting gates it), a sound (`audio.playChipSfx(sfxLayer)`) and a spark trail (`vfx.sparkBurst`). Trails count against `CHIP_VFX_BUDGET` (400) per player and release on a real-time timer, so hit-stop can't stall the budget; past it a burst is dropped, never queued. `sting(syn, owner)`: sound, hit-stop pulse and flash once per synergy per run (breaking and completing a pair again doesn't replay it).
- **Sounds** (`CHIP_SFX` in `src/audio.js`): one short synth recipe per `sfxLayer` key (parry shock, skykiller, siphon, overvolt, glass, phantom, ion, aegis) and one shared `sting.*` arpeggio. Audio files: none.
- **Wiring** (`src/chipEffects.js`): every chip's moment calls the bus: ghost spawn (trail, Prism Wake tints it), ghost hit (30 ms), shockwave, Aegis heal, Ion Siphon, Hazard Siphon absorb (element-tinted), Overvolt arc, Storm Echo arc, Skykiller (its stacked pulse overrides the profile's), Phantom detonation, Glass Ronin install, synergy activation.
- Hit-stop values are unchanged from M2 (Phantom 240 ms, Skykiller up to 380 ms on the pulse); tune after a playtest.
- Tests: `tests/m5-juice.spec.js` (4). Full suite 382 passed, the same 7 pre-M1 failures; slow-mo spec green.
- Not in M5: per-synergy sting melodies (one shared arpeggio), Guest-side juice (M6), screen-reader/reduced-motion variants beyond the existing shake toggle.

## M6 done (2026-12-05): co-op chips

- **Builds over the wire**: each snapshot's player entry carries `ch: [[id, stacks], ...]`; the Guest rebuilds `pl.chips` with `ChipManager.from` only when it changes (untrusted input: unknown ids dropped, stacks clamped, cap kept). The Guest's HUD lists its own build (Player 2); the Host's lists Player 1's.
- **Chip visuals and sounds on the Guest**: new mirrored `VFXManager` calls `chipGhost` (Afterimage boxes; returns the box the Host hits with), `chipLine` (Overvolt / Storm Echo arcs, Phantom detonation) and `chipCue` (sound, shake, flash). `chipEffects` and `JuiceBus` draw through them, so `mirrorVfx` forwards them with the rest; spark trails and float texts were already mirrored. Phantom marks travel as `mk: [[x, y], ...]` and both sides draw them with `drawChipMarks`. Hit-stop stays on the Host (it runs the clock).
- **Player 2's post-wave draft**: `offerChips(wave)` offers Player 1, then Player 2 (`offerChipsTo`): on their phone through `coopNet.sendCard({ level, wave, offers })`, the Host waits with the existing 12 s auto-pick; locally (controller co-op) on the shared screen with `owner: 2`. Player 1's card still opens synchronously. Level-up chip drafts already alternated with the cards.
- Both players draft from the **Host's** `chips.unlocked` (the Guest's own save isn't read in a run).
- Tests: `tests/m6-coop-chips.spec.js` (3): two-player draft order, snapshot → Guest rebuild + replay + HUD, a hostile build cleaned. Two phones can't link inside Playwright, so the Guest renderer is fed the Host's snapshot on one page. Full suite 385 passed, the same 7 pre-M1 failures.
- Not in M6: the Guest's own unlocks in the draft pool, hit-stop on the Guest, a live two-phone test.

## M7 done (2026-12-05): share codes, Daily chips, chip mastery

- **Share code** (`encodeBuildCode` / `decodeBuildCode` in `src/data/chips.js`): `NK1-<seed base36>-<letter per chip (A = first in CHIP_ORDER) + stacks>`, e.g. `NK1-1Z141Z3-A3H1`. Decoding is untrusted input (bad format null; stacks clamped, repeats and unknown letters dropped). The Autopsy panel shows the run's code; **C** on the end card copies `<page>?run=<code>` (falls back to a message when the clipboard is blocked; C never restarts). `?run=<code>` seeds the page's first new run once (`src/runState.js`), so waves and chip drafts replay; the build itself is not handed over.
- **Daily Run**: `GameScene.chipPool()` is every chip in a Daily (same offers for everyone that day, whatever their unlocks) and the save's `chips.unlocked` otherwise; drafts and the Glitch Market both read it. Every hero starts with `dailyChip(day)` installed free (not a pick, no mastery).
- **Chip mastery**: lifetime picks (`chips.mastery`, already counted since M2) give ranks I / II / III at 3 / 10 / 25 picks (`chipMasteryRank`). The pick that reaches a rank pays a one-time run-Shard bounty (15 / 40 / 90, through `shardSink`, banked at run end) with a float text and a `chip-mastery` event. The Chip Lab shows picks and rank. No stat bonus.
- Tests: `tests/m7-retention.spec.js` (8). Full suite 393 passed, the same 7 pre-M1 failures.
- Not in M7 (M8): collection screen, sigils, the save-migration test, the golden-path E2E. Also not here: the Daily board doesn't store builds; a code entry box (codes travel as links).

## M8 done (2026-12-05): sigils, collection, migration matrix, golden path

- **Sigils**: one per chip synergy, earned the first time that pair is completed in any run (`GameScene.grantChip` -> `recordSigil`, flushed with the rest of the save queue into `chips.sigils`). A float text `NEW SIGIL · <name>` and a `sigil-earned` event; never again after that (re-pairing, later runs). The spec only named sigils; this is the smallest meaning that fits the chip loop. No stat bonus.
- **Save**: `chips.sigils` is a new v4 key with no version bump: `normalizeV4` fills `[]` and keeps known synergy ids only. Older pins (`m1-foundations` x2, `phase-j`) now expect `sigils: []`.
- **Collection** (Chip Lab): cards are 18 px shorter, and a sigil row sits under them (lit name, or `???` with the pair as the hint). Header: `COLLECTION n/12` = chips seen (offered or picked) + sigils earned.
- **Migration matrix** (`tests/m8-collection.spec.js`): v1 loose keys, v2, v3, v4 from M2-M7 without `sigils`, and v4 with junk chip data all read as v4 with every chip key, the starters open, known data kept, junk dropped, and a second boot is a no-op.
- **Golden path** (same file): a non-automated browser plays menu -> Loadout -> Chip Lab purchase -> deploy -> wave 1 with dialogue, perk card and chip draft taken by key -> death -> the share code decodes to the run's seed and build -> hold J reruns.
- Full suite 401 passed, the same 7 pre-M1 failures. Protocol Chips M1-M8 are complete.

## Rebalance (roguelike difficulty)

- `src/waves.js`: `ENEMY_HP_MULT` 1.75 (in `waveHpMult`, enemy.js), `ENEMY_DAMAGE_MULT` 1.25 (in `waveDamageMult`), `BOSS_HP_MULT` 1.75 (every boss and Warden, `spawnBoss`). Onboarding `hpScale` 1, `POST_BOSS_HEAL_FRACTION` 0.15.
- Hover bosses (`kind === 'guardian'`) get phase 3 at `BOSS_P3_PCT` 0.25: fire x0.8 and every shot a fan (`checkPhase3`, enemy.js). Phantom and Vance keep their own phases.
- Chip drafts: a level-up past the 3 skills earns `owner.chipCredits` (`earnChipCredit`), and the post-wave draft (`offerChipsTo`) spends one. No mid-fight chip cards; still once per wave.
- Stages: `unlockPrice('stages')` is null, so a stage only opens by clearing the one before it. Heroes x1.5 and weapons about x1.33-1.5 in Shards.
- XP: `XP_LEVEL_GROWTH` 1.2, `XP_BASE_COST` 5, tune-xp window [0.30, 0.40] (level 14 by W20). XP was already paid on kill; the ground gems are Shards.
- Heals: market 25%, Salvage patch 15%.
- Test: `tests/rebalance.spec.js`.

## M9 done (2026-12-05): milestone chip unlocks

- `CHIP_MILESTONE_WAVE` / `chipMilestoneWave(id)` (chips.js): Overvolt Conduit 10, Glass Ronin 15, Phantom Sheathe 20, Ion Siphon 30. Best wave on any stage counts. The M4 Shard price stays as the other way in.
- `checkUnlocks` (save.js) adds the chips to `chips.unlocked` in registry order, free, and returns `{ kind: 'chips', id }`. It runs on every flush, so older saves with progress get theirs on the next boot write.
- `GameScene.recordClear`: on a milestone wave it flushes right away and toasts `CHIP UNLOCKED · NAME` plus a `chip-unlocked` event. `chipPool()` reads the save, so the chip can show up in that run's next draft.
- Chip Lab: locked cards read `LOCKED · ◆ 250 / WAVE 10`, and the "too poor" message names the wave.
- Tests: `tests/m9-milestones.spec.js` (4); `save-v3` "added" now includes the 4 chips at CAMPAIGN wave 30. Full suite 408 passed, the same 7 pre-M1 failures.
- Not in M9: mastery-based gates, milestones for heroes and weapons beyond the existing stage clears, a Guest-side toast in co-op.

## M10 done (2026-12-05): Chip Lab from the menu, paste a share code

- Main menu: a `CHIP LAB  L` button under ASSIST, plus the L key. `ChipLabScene.create(data)` keeps `data.from` (default `Loadout`), and BACK returns there.
- V on the menu: `navigator.clipboard.readText()` -> `queueSharedCode(text)` (runState.js; takes a bare `NK1-...` or any text or link containing one) -> `startMission()`. A blocked clipboard or no code only shows a message.
- Bug fix (M7): a solo menu start no longer calls `startNewRun()`. The Loadout deploy does it, so a shared seed (from `?run=` or V) isn't spent before the run. Co-op still starts the run on the menu, because it skips the Loadout.
- Tests: `tests/m10-reach.spec.js` (3; the menu runs as a real player). Full suite 411 passed, the same 7 pre-M1 failures.
- Not in M10: a controller button for the Chip Lab on the menu, a typed code box (phones without clipboard access use the link).
