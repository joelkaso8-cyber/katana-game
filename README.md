# Neon Katana

> **New: Neon Sovereign mode.** Press **N** (or the NEON SOVEREIGN button) on the main menu for an endless top-down bullet-heaven roguelite. See [Neon Sovereign](#neon-sovereign-top-down-mode) below.

A fast 2D action arena game built with Phaser 3.90 and Vite. Fight through 30 waves across a scrolling 2400 px arena with a katana, slow-mo and parries: six stages, six boss fights ending with Dr. Vance, loot, roguelite perks, a style rank, Heat 0-5 difficulty, weapon Mastery, a Run Archive, eight achievements, an in-menu Guide, touch controls for phones, controller support, two-player local co-op, four playable characters, double jump, five late-game enemy types, district hazards and a True Ending.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

## Project structure

```
index.html              Entry page, loads src/style.css and src/main.js
vite.config.js          Dev server on port 3000 (strict), build to dist/ (es2020)
pre-phase-j-check.sh    Gate script before Phase J (see Verify)
playwright.config.js    Test runner: starts `npm run dev`, Chromium project
public/                 player.png, enemy.png, platform.png (served at the site root)
  sheets/               32x32 animation strips (player/enemy idle, run, jump, attack, death...) and 2 backdrop layers
src/
  main.js               Phaser.Game config (1280x720, Arcade physics, FIT scaling)
  style.css             Page and canvas layout
  config.js             All tuning values (waves, themes, layouts, loot, ranks), storage keys, Storage helper
  data/                 Pure-data registries (no imports, no functions): characters, weapons, abilities, maps (biomes + loadout biome options), hooks (passive/trait events)
  arena.js              Scrolling world: TileSprite backdrop, floor, walls, per-stage platform layouts and tints
  props.js              Per-wave Chronos Shard pickups, treasure chests and explosive barrels
  perks.js              Run-only perk cards offered after each cleared wave
  skills.js             Level-up skills
  upgrades.js           Permanent upgrades and Armory weapons bought with Chronos Shards in the menu
  save.js               Save schema v2: v1 -> v2 migration, achievements, True Ending, Heat state, Run Archive, Mastery
  heat.js               Heat 0-5: clampHeat() and the stacked heatModifiers()
  debug.js              ?debug=1 only: window.__test__ hooks for tests (inert otherwise)
  touch.js              On-screen touch buttons for phones (multi-touch), touch detection, fullscreen landscape
  gamepad.js            Controllers: one navigator.getGamepads() snapshot per step, press edges, menu repeat, rumble, pad -> player mapping
  keyonce.js            Ignores Phaser's replayed key events (a keydown dispatched twice in one frame)
  characters.js         KAZE / VEX / TITAN-X / NYX: stat multipliers, passives, unlock rules, menu text from data
  archetypes.js         Wave 11+ enemies: Blink Stalker, Aegis Guard, Shockwave Brute, Volt Sniper, Swarm Drone
  hazards.js            District hazards: jump pads, shifting barriers, plasma vents (hazardKindFor)
  timeController.js     Slow-mo, energy, player boost blending, hit-stop
  player.js             Movement, jump, wall-jump, dash, slash, damage
  enemy.js              Rusher, Gunner, Drone, Turret, the hovering bosses, the Chronos Phantom, Dr. Vance (VanceBoss), applyElite()
  bullet.js             Gunner bullets and parry deflection
  audio.js              SoundFX: Web Audio effects (synthesised, no files), M-key mute saved in localStorage
  vfx.js                Slash arcs, sparks, bursts, dust, slow-mo overlay
  sprites.js            Animated pixel-art skins over the physics hitboxes (2x scale, nearest filtering), backdrop
  story.js              Speakers and all dialogue scripts (intro, radio comms, Vance defeat, outro, True Ending)
  dialogue.js           DialogueRunner: plays scripts, pauses the world, handles choices
  scenes/
    menu.js             Main menu, shard shop, Heat / Armory / Records / Guide panels in one modal state machine (skipped under Playwright)
    game.js             Waves, camera, hit detection, combo rank, loot, perks, records, win/lose
    ui.js               HUD (pinned), rank meter, cards, stage banner, dialogue box, achievement toasts and end cards
tests/
  smoke.spec.js         Boot, canvas size, empty records on first run
  records.spec.js       Saved, corrupted and blocked localStorage
  dialogue.spec.js      Intro pause, advancing, both choices, TAB skip, restart
  gameplay.spec.js      Slow-mo drain, game-over freeze, wave 1 count, victory chime, outro freeze
  phase-f.spec.js       SoundFX in headless Chromium, mute persistence, edge radar, bounties
  phase-g.spec.js       Armory unlock/equip persistence, Claymore damage, Phantom spawn, teleport bounds, AI cycle
  phase-hotfix-armory.spec.js  Armory outside-click and held clicks never slash; attack lockout
  phase-h.spec.js       30-wave config, escalation, elite chance, milestone bosses, late stages in game
  phase-i.spec.js       Dr. Vance: spawn, move cycle, enrage, parry stagger, arena bounds, wave 30 defeat event
  phase-j.spec.js       Save v1 -> v2 migration and idempotency, each achievement, toast, True Ending
  phase-k.spec.js       Heat save fields, stacked modifiers, Heat unlock and shard bonus, Heat panel guard
  phase-l.spec.js       Run Archive, career, Mastery, INFERNO / BLADE MASTER, Records panel guard
  phase-m.spec.js       PHANTOM BLADE, the NEON LEGEND cascade, Guide panel and modal switching (uses ?debug=1)
  phase-n.spec.js       Touch controls: desktop stays keyboard-only, two-finger move + jump, SLOW hold, SLASH / DASH taps, SKIP, CONTINUE
  phase-o.spec.js       Controllers (scripted pads) and local co-op: inputs per hero, leash, down / revive, the CO-OP lobby
  gamepad-standard.spec.js  Non-standard controllers are ignored
  input-foundation.spec.js  Controller menu focus and repeat, close lock, rumble, touch idle fade
  phase-r.spec.js       Double jump, aerial slash, landing shockwave, ground hazards vs airborne
  phase-s.spec.js       Characters: stats, passives, unlocks, save fields, the Characters panel
  phase-t.spec.js       Hazards by district, archetype mixing, each archetype's telegraph and counter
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
| Mute / unmute | M |
| Menu: Heat / Armory / Records / Guide / Co-op | H / A / T / I or ? / C (each toggles; ESC or a click outside closes) |
| Controller (fight) | Left stick or D-pad move (down drops), A jump (again in the air: double jump), X slash, B or RB dash, LT / RT / LB hold slow-mo |
| Controller (screens) | D-pad / stick move the focus ring (repeats when held), A press it, B close, Start play, Y co-op, Back characters; in dialogue A advance, Y skip |
| Menu: Characters | K (or the HERO button) |
| Active ability | Q (Chrono Shift, Deflect and the others picked in the Loadout) |
| Neon glow on / off | G in a run (saved; auto = on with a GPU, off on software WebGL) |

## Core mechanics

- **Time control (`timeController.js`).** Holding E slows the world to 0.35x while the player still moves at 0.85x. The player's speed boost blends in over 60 ms instead of snapping, and the blend pauses during hit-stop. Slow-mo drains focus energy and recharges when released. Hit-stop briefly pauses physics on every hit, timed in real time so it always ends.
- **Enemies (`enemy.js`).** Rushers patrol, chase, flash orange with a `!` before lunging, then recover. Gunners keep their distance, show a red aim laser, then fire. Both flash white and get knocked back when hit.
- **Bullets and parries (`bullet.js`).** Slashing a bullet deflects it toward the nearest enemy at higher speed, where it deals damage.
- **Waves and stages.** 30 waves in six stages: Neon Slums (1-5), Cyber Foundry (6-10, amber), Orbital Spire (11-15, violet), Data Vault (16-20, teal), Chronos Core (21-25, magenta) and Control Room (26-30, cyan). Each stage swaps the platform layout (stages 4-6 reuse the first three). Wave 1 spawns on the first screen; later waves spawn anywhere in x 100-2300. Waves 16-29 grow from 8 to 18 enemies, and their Elite chance rises from 22% to 35% (`eliteChanceFor`, capped at 50%).
- **Edge radar.** While a wave is being fought, every enemy outside the camera gets a red triangle and every unopened chest a gold diamond on the nearest screen edge, at the target's height. Markers are destroyed when the wave ends, on game over and on restart.
- **Bounties (wave 2+).** Each wave from 2 on picks one side goal: UNTOUCHED (no damage), DEFLECTOR (2 parries), CHRONO MASTER (3 kills in slow-mo) or COMBO KING (reach rank B). It shows top-centre; completing it pays +25 shards into the run total and shows BOUNTY COMPLETE! for 1.2 s. Progress resets every wave. HP reaching 0 loses.
- **Bosses (waves 5, 10, 15, 20, 25, 30).** Slum Enforcer (20 HP), Vault Guardian (40 HP) and Warden Prime (wave 25, 60 HP, faster trigger) hover at top-ledge height near the player and fire aimed shots that parry straight back at them. The Chronos Phantom returns on wave 20 with 70 HP. Only Dr. Vance on wave 30 ends the run.
- **Dr. Vance (wave 30).** A grounded cyan boss, 1.2x the size, 80 HP. He stalks, flashes orange, then alternates a lunge (contact damage; cut him mid-lunge to parry it and stagger him) and a 5-shot parryable volley. At half HP he enrages once: a 0.9 s invulnerable roar, red tint and boss bar, 30% faster, shorter wind-ups, a 7-shot volley, and a teleport behind you added to the cycle. He stays inside x 100-2300 and never sinks below the floor. His defeat emits `boss:defeated` (`{ boss: 'vance', wave: 30, heat: <the run's Heat> }`) on the Game scene and on `window`.
- **Achievements (save schema v2).** TRUE ENDING (beat Dr. Vance on wave 30), PARRY MASTER (25 parries across all runs; melee interrupts and deflected shots both count), CHRONOS GOD (beat Dr. Vance at Heat 3+, or at any Heat without taking damage in that fight), SHARD HOARDER (a peak of 500 shards, banked plus picked up this run), INFERNO (clear wave 30 at Heat 5), BLADE MASTER (Mastery III with any weapon), and two optional ones (see Phase M). Each unlock shows a toast top-right once: `ACHIEVEMENT UNLOCKED: TITLE`, 200 ms slide in, 2.6 s hold, 200 ms slide out, queued 1.6 s apart.
- **Save schema v2 (`save.js`).** On boot, `migrateSave()` leaves every v1 `neon_katana_*` key untouched and adds `neon_katana_schema_version = 2` plus one JSON record, `neon_katana_save_v2` (`trueEndingUnlocked`, `achievements`, `lifetime.totalParries`, `lifetime.peakShards`). It is idempotent and repairs a damaged record without dropping valid fields. Later fields are sparse (absent until first written, so older v2 records stay valid): `selectedHeat`, `heat { unlocked, bestCleared }`, `archive`, `career`, `mastery`, and the INFERNO / BLADE MASTER entries.
- **Heat 0-5 (menu, H key).** Each level adds one modifier on top of the ones below it: 1 ARMORED (+25% enemy and boss HP), 2 LETHAL (enemy hits +25%), 3 SWARM (+10% Elite chance from wave 4, still capped at 50%), 4 OVERCLOCK (normal enemies +15% speed), 5 FRAGILE (your max HP -25%). Every level pays +15% shards (Heat 5: +75%). Heat 0 is unlocked; clearing wave 30 at Heat N unlocks N+1. The HUD shows `HEAT N` next to the wave, and the end card shows the bonus and any unlock.
- **Run Archive, career and Mastery (menu, T key).** Every finished run (victory or defeat) is archived once: date, result, wave, Heat, time, kills, combo, shards and weapon; the newest 10 are kept, plus career totals. Kills also count toward the equipped weapon's Mastery (ranks I-V at 25 / 100 / 250 / 500 / 1000), shown on the Armory cards and the end card. A mid-run restart banks its Mastery kills but is not archived. The Records panel has two tabs (1 / 2 or TAB): Achievements with progress bars, and the Run Archive with career and Mastery.
- **Menu panels.** Heat, Armory, Records and Guide share one input guard: the dim and every control stop the click, closing locks menu clicks and slash input for 150 ms, and a mouse button held into a run must be released before it can slash.
- **Chronos Phantom (wave 10).** A grounded violet boss, 1.3x the size, with 35 × (wave / 10) HP. It stalks, flashes orange, then cycles three moves: a fast dash with cyan afterimages (contact damage), a 3-shot spread (parryable boss shots) and a teleport 180 px behind you (x kept in 100-2300, feet snapped to the surface under your feet). Its timers follow world time, so slow-mo slows it and hit-stop freezes it.
- **Armory (menu, A key).** A click outside the panel closes it and stops there; for 150 ms after closing, menu clicks and slash input are ignored, and a mouse button held into a run must be released before it can slash. KATANA (free, balanced), HEAVY CLAYMORE (150 shards: 1.5x damage, 1.4x reach, 1.3x cooldown, 1.4x knockback) and TWIN DAGGERS (150 shards: 0.65x damage, 0.85x reach, 0.5x cooldown, 2x combo gain, +15% run speed). Weapon damage applies to cuts (slash and Arcane Slash), not to deflected bullets or barrels. Unlocks and the equipped weapon are saved; a fresh save uses the KATANA.
- **Arena.** The world is 2400 px wide; the camera follows the player and the HUD stays pinned.
- **Loot and hazards (every wave, cleared at wave start).** 6-10 bobbing Chronos Shards (+1, +2 from wave 6), a 60% chance of 1-2 treasure chests (always on boss waves: 5-15 shards plus +20 HP or 10 s of OVERDRIVE +50% damage) and 2-3 explosive barrels. Cut a barrel or hit it with a deflected bullet: it blasts enemies in a 150 px radius, throws you back if you're within 110 px, and sets off nearby barrels.
- **Perk cards.** After each cleared wave, pick 1 of 3 run-only boons with 1/2/3 or a click: Arcane Slash, Vampiric Parry, Chronos Siphon, Overclocked Servos, Heavy Blade, Shard Magnet. Under Playwright (`navigator.webdriver`) the cards are skipped.
- **Combo rank D/C/B/A/S.** Kills and parries add to the combo; 4 s without one, or taking damage, resets it. Higher ranks give up to 1.5x kill shards and up to 15% faster slashes.
- **Elites (wave 4+).** 18% of normal enemies spawn gold with a purple aura: 1.25x size, 2x HP, +25% speed, 3x shards and a shockwave on death.
- **Records (localStorage).** Best clear time (`neon_katana_best_time`) and highest combo (`neon_katana_max_combo`) are saved and shown on the HUD and end cards, with a `★ NEW BEST!` highlight. Storage access is wrapped in `try/catch`, so corrupted values or blocked storage never stop the game.
- **Audio and effects (`audio.js`, `vfx.js`).** All sounds are generated with Web Audio after the first key or click anywhere on the page (browser autoplay rules); every `play*` call is wrapped in try/catch. M mutes (saved as `neon_katana_sound_muted`); the speaker icon top-right shows the state. Effects use Phaser shapes and tweens, plus a tint and scanlines while slow-mo is active.

## Phase M: Phantom Blade, Neon Legend and the Guide

- **PHANTOM BLADE (optional).** Defeat Dr. Vance on Wave 30 without taking damage during his fight. The fight starts when the wave-30 Vance spawns (save flag `flags.vanceHitless = true`); any hit while he is alive clears it, including a hit earlier in the frame he dies (the Player reports hits synchronously). Damage on waves 1-29 never counts. Saves from before Phase M read the missing flag as false.
- **NEON LEGEND (optional).** Unlocks itself the moment every other achievement is unlocked, and its toast queues right after the one that completed the set. Unlocking is idempotent, and once earned it is never taken back, even if a later phase adds achievements. Records shows it as a live `N / 7`, PHANTOM BLADE as `0 / 1`; the menu's `RECORDS · N / 6` count leaves the two optional ones out. Every end card lists both, with the exact achievement text.
- **Guide (I / ? or the GUIDE button).** Controls, menu keys and the core loop (30 waves, perk cards, shards, Heat 0-5 at +15% shards per level, Mastery I-V, the True Ending). `?` is read from `event.key`, so it works on any keyboard layout.
- **One modal state machine.** `activeModal` (`null | 'guide' | 'armory' | 'heat' | 'records'`) and `modalTransitioning`. The same hotkey toggles a panel shut; another one closes the open panel and opens the new one in the same frame; new requests are ignored during the 140 ms fade-in. Two panels are never visible together and a switch never leaves none. ESC closes any panel. The Guide uses the same three input guards, and a mouse button held since a panel opened must be released before it can slash in the run.
- **Test hooks.** `?debug=1` installs `window.__test__ = { setWave, damagePlayer, spawnVance, forceUnlock, resetSave }`; without the parameter nothing is installed.
- **Polish.** Shard pickups no longer spawn within 120 px of the player (one under your feet was collected before it was ever seen).

## Phase N: playing on a phone

- **Touch controls (`touch.js`).** On a touch-first device (coarse pointer), or anywhere with `?touch=1` (`?touch=0` turns them off), the run shows on-screen buttons drawn with Phaser shapes: ◀ ▶ and ▼ (drop through) on the left, JUMP, SLASH, DASH and SLOW (hold for slow-mo) on the right. Up to four fingers at once (`input.activePointers: 4`), so you can run, jump and slash together; a finger can slide from one button to the next, and taps shorter than a frame are still caught. The buttons hide during dialogue, cards and end cards. In touch mode the Player ignores mouse-style pointer input, so pressing a button never also slashes or turns the hero. The desktop game is unchanged.
- **Taps for the keyboard-only bits.** SKIP ▸▸ above the dialogue box (TAB on a keyboard) and TAP TO CONTINUE on the end card (R on a keyboard; it ignores taps for the first 0.5 s). Dialogue lines, choices, skill and perk cards and every menu panel already took taps.
- **Phone menu.** A touch hint replaces the keyboard one, a "turn your phone sideways" banner shows while the screen is upright, and the first tap asks the browser for fullscreen + landscape (silently skipped where that isn't supported).
- **Play over Wi-Fi.** `npm run dev -- --host`, then open `http://<PC's LAN IP>:3000/` on a phone on the same Wi-Fi (not mobile data). If it times out, set the Wi-Fi network to Private in Windows or allow Node.js through the firewall.

## Phase O: controllers and local co-op

- **Controllers (`gamepad.js`).** Any standard controller (Xbox / PlayStation layout) plays the whole game: the fight (see Controls), dialogue (A advances, Y skips, D-pad + A answers), level-up and perk cards (D-pad + A), the end card (A or Start) and the menu (A / Start starts, Y opens CO-OP, B closes a panel). The pads are read once per game step (`navigator.getGamepads()` on Phaser's `prestep`), the left stick counts as the D-pad, and a button already held when a run starts or a screen closes must be released first. Keyboard, mouse and touch keep working next to it.
- **Local co-op (menu CO-OP, key C or Y on a pad).** Press A on a controller in the lobby: that controller is Player 2 (amber, "P2" tag, its own HP and dash bars). Player 1 keeps the keyboard and mouse plus every other controller, so two controllers or keyboard + one controller both work. Start, Space or the START CO-OP button begins.
  - One shared camera follows the midpoint of the heroes; they can't drift more than 1080 px apart.
  - Enemies chase the nearest hero. Enemy shots, chests, barrels and pickups work for both.
  - Level, skills, perks, slow-mo energy (either player can hold it), combo, bounties and shards are shared.
  - A hero at 0 HP is down until the next wave, then comes back beside the other with half HP and 1.5 s of safety. The run ends when both are down.
  - A solo start (START MISSION, Space, or A on a pad) clears the co-op setup. R during a run restarts it as co-op; after a run ends you are back in the menu, so open CO-OP again for another two-player run.
- Solo play is unchanged; `this.player` is still Player 1 and every older test runs as before.

## Input foundation and Phases R, S, T

- **Controller menus.** Every menu screen and panel is controller-navigable: a white focus ring moves with the D-pad or stick (one step, then repeats after 350 ms, then every 80 ms), A presses, B closes. A respects the 150 ms close lock. Damage rumbles the hurt hero's controller and buzzes a phone (both off when muted). Touch buttons fade to 35% after 4 s without a touch. Controllers without the standard layout are ignored.
- **Double jump and aerial slash (R).** One extra jump in mid-air (a wall-jump or walking off a ledge leaves it; an air dash never spends it). A slash in the air reaches 25% further and hits 1.2x harder; landing after one pushes nearby enemies away (0.6 s cooldown). Ground hazards never hit a hero in the air.
- **Characters (S, K / HERO / controller Back).** KAZE (default, the original hero), VEX (+25% speed, -15% HP, extra air dash, shadow trail on dashes), TITAN-X (-10% speed, +40% HP, +30% reach, quake stun when landing a double jump), NYX (-35% dash cooldown, every 4th slash chains lightning to up to 3 enemies at 60/40/25%). Unlocks: VEX at 150 lifetime kills, TITAN-X after clearing wave 15, NYX after wave 30, or buy each with shards (300 / 500 / 800).
- **Late-game enemies and hazards (T).** From wave 11 a quarter of each normal wave's spawns are newer enemies (wave sizes never change): Blink Stalker (shimmers, blinks behind you; dash, jump or kill it mid-shimmer), Swarm Drone (circles overhead; only airborne cuts reach it), Aegis Guard (shield blocks the front 120 degrees; hit it from above or behind), Volt Sniper (laser sight needs line of sight; break it or dash out of the line), Shockwave Brute (ground ring; jump it, a dash alone still gets hit). Districts add hazards on normal waves: jump pads (Orbital Spire), shifting barriers (Data Vault), plasma vents (Chronos Core, Control Room). Boss waves stay clean.
- **Input fix.** Phaser 3.90 can dispatch one keydown twice when its keyup lands in the same frame; restart, mute, menu and dialogue keys now ignore the replay (`keyonce.js`).

## Loadout expansion, Phase 1: data registries

`src/data/` holds the content for the loadout screen as plain data, so new content is one new entry. Nothing in the game reads it yet; Phase 2 wires it in.

- **characters.js:** Kairo (save ID `KAZE`), Vex, Titan-09 (`TITAN_X`), Nyx. Stats are multipliers over the base hero; passives Flow State, Afterimage, Kinetic Armor, Overclock. Save IDs and unlocks are unchanged.
- **weapons.js:** Cyber-Katana (`KATANA`), Heavy Nodachi (`HEAVY_CLAYMORE`), Twin Kunai (`TWIN_DAGGERS`), new Plasma Rail-Spear (`RAIL_SPEAR`, 150 shards). Each has a combo chain (hitbox, damage, knockback, parry window per swing) plus the flat multipliers the game reads today.
- **abilities.js:** Shadow Decoy (8 s), EMP Shockwave (10 s), Phase Blink (7 s), Gravity Well (12 s). The future `src/systems/AbilitySystem.js` maps each `effectType` to its code.
- **maps.js:** Neon Rooftops, Subterranean Reactor, Sky Temple, Orbital Spire (palette, background layers, ledges, hazards, atmosphere, Biome Warden), plus the loadout Biome options: Campaign (the story run), the four biomes, Endless Rotation.
- **hooks.js:** the events passives and weapon traits listen to. `onDash` and `onDamaged` exist; `onHit`, `onParry` and `onComboDecay` get emitters in Phase 2.
- `tests/data-registries.spec.js` checks purity, cross-references, save-ID compatibility, spec stat ordering and that every ledge can be reached.

## Loadout expansion, Phase 2: Loadout screen, abilities, hooks, passives, weapons

- **Loadout screen** (`src/scenes/LoadoutScene.js`). START MISSION opens it; co-op START and Playwright runs skip it and use the saved loadout. Four columns (Character, Weapon, Ability, Biome) with previews built from `src/data`. Keys: ← → change, ↑ ↓ / TAB / 1-4 column, R randomize, ENTER / SPACE deploy, ESC back (the picks are kept). Controller: D-pad, A deploy, X randomize, B back. Locked characters and weapons can be looked at but not deployed.
- **Persistence** (`src/loadout.js`). Character → `selectedCharacter`, weapon → `neon_katana_equipped_weapon`, ability → `selectedAbility`, biome → `selectedBiome` (the last two are new optional fields in the v2 save). With no ability saved yet, the character's starting ability is used. `resolveRunConfig()` turns the picks into the RunConfig the Game runs on; R-restarts keep it.
- **AbilitySystem** (`src/systems/AbilitySystem.js`). Cooldowns advance only through `tick(delta)` (no clock), with charges, `reduce` and `refund`. Each player has two slots, `dash` and `ability`. The four ability effects (decoy, shockwave, blink, gravityWell) live in `EFFECTS`. Ability key: **Q**, controller **Y**, touch **ABILITY**. HUD: cooldown ring next to the bars.
- **Hooks** (`src/systems/HookBus.js`, `src/data/hooks.js`). `hook:onHit`, `onDash`, `onParry`, `onComboDecay`, `onDamaged` (hits taken *and* blocked, `{ amount, blocked, source }`) and `onAbilityActivate`. The old `player-dash` and `player-damaged` events are unchanged.
- **Passives:** Flow State (Kairo: combo window ÷ 0.6, +20% damage at S rank), Afterimage (Vex: a dash through an enemy leaves a trail and refunds 50% of the dash), Kinetic Armor (Titan-09: every 3rd hit taken or parried fires a slam), Overclock (Nyx: a parry cuts the ability cooldown by 1.5 s and refunds 15% focus). They replace Shadow Trail, Quake and Arc.
- **Weapons:** combo chains (hitbox, damage, knockback and parry window per swing) and traits: Cyber-Katana dash strike, Heavy Nodachi shield break and 2x reflected shots, Twin Kunai thrown kunai every 3rd hit, Plasma Rail-Spear goes through shields with extra knockback on armoured enemies. The Rail-Spear costs 150 shards in the Armory.
- **Biomes:** a biome run loads that map's colours, ledges and gravity. Its hazards, Wardens, portals and the Endless rotation itself come in Phase 3. Until then a biome run uses the campaign wave list.

## Cyber Arena expansion

Two free heroes (SWORDSMAN, CYBER NINJA), three free weapons (NEON KATANA, CHRONO BLADE, GRAVITY DAGGER), two Q abilities (CHRONO SHIFT slows only enemies and their shots to 25% for 2.5 s; DEFLECT turns shots back and stuns melee attackers), dash speed lines for every hero, and three biome maps (CYBER CITY, NEON DOJO, BIO-ELECTRIC LAB). The Loadout screen is laid out as four neon quadrants. Code: `src/systems/ChronoField.js`, `src/systems/CombatResolver.js`, `src/vfx/glow.js`, `src/vfx/ArenaAtmosphere.js`, the new methods at the bottom of `src/vfx.js`; art from `scripts/gen-nk-assets.mjs`. Tests: `tests/cyber-arena.spec.js`. Details in CHANGELOG.md.

## Verify

```bash
npm run build      # production build to dist/
npm test           # 95 Playwright tests (starts the dev server itself; stop any old dev server first)
npm run preview    # serve the built dist/ folder
```

First time on a new machine: `npx playwright install chromium`.

`./pre-phase-j-check.sh` was the gate before Phase J: environment, clean tree, `neon_katana_*` storage keys, 30 waves, `VanceBoss`, the `boss:defeated` hook, save schema still v1, no "Phase J" commit in git history, then build and tests. Flags: `--fix`, `--quick`, `--json`, `--summary` (`--json` wins over `--summary`). Exit 0 OK, 1 STOP, 2 STOP for environment failures only. Now that Phase J is in, it reports STOP by design.

## Narrative: CHRONOS PROTOCOL — The Forty-Second Loop

Subject Zero, an assassin dosed on the time-slowing drug Chronos, is sent by handler Dr. Vance to clear thirty floors of a facility and bring back what's in the vault, unopened. The vault on floor 15 is empty; the climb continues through the Data Vault, the Chronos Core and Vance's Control Room, where Vance doses himself and fights Zero on floor 30.

- **Intro.** Vance briefs Zero and asks about their condition. The answer sets the tone for the whole run: **[1]** "Just give me the target." (cold) or **[2]** "The Chronos withdrawal is worse." (unstable). Vance's reply, and the ending, change with it.
- **Radio comms.** Before waves 2 and 3, intercepted guard radio shows the facility falling apart as Zero deflects bullets and bends time.
- **The twist.** The vault is a child's bedroom with a crayon drawing that says "for Dad." Vance is Zero's father. Zero has cleared this facility forty-two times: every year, on the anniversary, Vance doses himself with Chronos and replays the tape until Zero reaches the vault and says "Dad". Then he rewinds. **R doesn't just restart the run, it's Vance rewinding the tape.** Death reads "PREDICTION FAILED". Beating Vance plays his defeat lines, the twist, then the **True Ending**: Zero asks him to stop the tape, and the card reads "TRUE ENDING · The tape stops. Forty-two was the last."

**Pause guarantees.** While dialogue is on screen, physics is paused, `runTime` does not advance, slow-mo energy does not drain or recharge, and enemies and bullets freeze. The final timer covers only the fight, so best times stay fair. The outro plays before the Stage Clear card and the record save.

**Controls in dialogue.** SPACE, Enter or click finishes the line, then continues. 1 / 2 (or clicking a button) picks an answer.

**TAB skip on replays.** The first intro can't be skipped. After that (`neon_katana_intro_seen` in localStorage), TAB skips the intro on every restart. The radio comms can always be skipped with TAB; the outro can't.

## Credits

Character and tile art from the "Neon Sovereign" free sidescroller kit, assets by SiriusForge. Licensed for use in games, including commercial ones; the raw image files may not be redistributed on their own.

## Loadout expansion, Phase 3: biome runs, Wardens, portals, hazards

- **Biome waves** (`src/data/biomeWaves.js`, `src/systems/BiomeWaves.js`). A specific biome is a 9-wave list: two fights then a Warden, three times. **Endless Rotation** generates its waves: the biome changes every 3 waves along the rotation, enemy counts and the elite chance grow per cycle, archetypes join from cycle 3, and a wave holds at most 16 enemies. Biome runs have no intro, radio or outro, and the campaign keeps `CONFIG.WAVES` unchanged.
- **Wardens** (`src/wardens.js`). Each biome's `biomeWarden` in `maps.js` cycles its `attackPattern`: a gap, a telegraph (orange glow and a warning shape), the move, and an active phase for moves that last. Eleven moves: aimed shot, spread, orbit shots, wind slash (all parryable), dash, teleport behind, laser sweep, billboard drop, plasma geyser, gust push, singularity pull. Each Warden in a run is tougher (more HP, telegraphs ×0.92 per cycle down to ×0.6). A Warden that isn't the last gives a bonus perk draft.
- **Portals** (`src/portal.js`). The last Warden of a specific biome opens an EXIT portal where it fell; stepping in clears the biome (BIOME CLEAR card). In Endless, every Warden opens a portal to the next biome.
- **Hazards and elevators** (`src/biomeHazards.js`, `Arena.update`). Laser grid (Rooftops), plasma floor and steam vents (Reactor), wind gusts (Sky Temple), zero-G zones and teleporter pads (Orbital Spire). They're active on fight waves and off during Warden fights. The Reactor elevators are moving one-way ledges.
- **Records.** Biome runs bank Mastery kills and career totals, but not the Run Archive, best wave (which unlocks characters) or campaign best time.
- **Hook sources.** `ON_HIT_SOURCES` in `hooks.js` is the full list; Kinetic Armor's slam reports `kinetic_armor`. Barrels never fire `onHit`, and their kills still count through `registerKill` as before.

## Neon Sovereign (top-down mode)

An endless top-down action-roguelite in a 2400 x 2400 neon arena, added next to the campaign (nothing in the campaign changed). One life; every run banks Cyber Cores for permanent upgrades. All art and audio is procedural.

**Controls.** WASD / arrows move · Space or left click slash · Shift or right click Dash-Slash · E parry · Q slow-mo (tap toggles, hold = while held) · Tab reroll a draft · Esc pause · R instant restart · M mute. Controllers: stick move, X/A slash, B dash, RB/Y parry, LT/RT/LB slow-mo, Start pause. Phones: thumbstick on the left half, SLASH / DASH / PARRY / SLOW on the right (Settings > Touch Controls: Auto / On / Off).

**Layers.**
1. **Feel**: Dash-Slash (swept capsule `player.w x 0.8`, 50 damage, i-frames + 60 ms, refund 50% on 1 kill / 100% on 3), Parry Riposte (200 ms, reflects orbs at 2x, stuns melee 0.8 s, next attack crits), hitstop capped at 30 frames per second, directional camera kicks, slow-mo energy, splatter, 200 ms VHS restart.
2. **Density**: pooled hordes (60% rushers, 30% shooters, 10% Shielded Elites), bursts of 60-100, a boss every 5th wave (Chrono Enforcer, Volt Behemoth, Crimson Samurai, 3 telegraphed attacks each), XP shards with a magnet and a rising chime, perk drafts with rerolls.
3. **Build-craft**: 24 stacking perks in VOLT / CRIMSON / CHRONO / VOID, 7 Mythic evolutions from perk pairs, shrines (bless, or a 20 s curse for a reward).
4. **Meta**: Cyber Cores (elite 3, boss 25, wave clear 2, x2 on a first clear), the Armory (8 upgrades x 5 levels at 15/30/60/110/180) and 3 Katana styles (Neon Katana, Twin Cyber-Daggers 75, Heavy Odachi 120). Save: `neon_sovereign_v1_meta`.
5. **Pixel art**: every character and backdrop is drawn at boot by `src/systems/PixelArtFactory.js` (one `PALETTE`, CanvasTexture strips, nearest sampling): the samurai in all 3 Katana styles (idle, run, slash, Dash-Slash smear, parry, hit, death), rusher / shooter / Shielded Elite with a hex shield, the 3 bosses, and a 4-layer neon city seen through the glass arena floor (parallax 0.1 / 0.3 / 0.6 / 1.0) under camera rain. Animations: `src/anim/Animations.js` (keys `sov:<texture>`, so they never collide with the campaign's `player-idle` etc.). A guardrail thins rain and splatter if a device drops below 45 FPS; hitboxes never change.
6. **Polish**: procedural synthwave that follows your combo rank and muffles into a heartbeat in slow-mo, touch controls, settings (`neon_sovereign_v1_settings`: shake, hitstop, flashing, slow-mo intensity, touch).

**Code.** Scenes `src/scenes/BootScene.js`, `MainMenuScene.js`, `SovereignGameScene.js` + `SovereignHudScene.js`, `GameOverScene.js`, `ArmoryScene.js`; one system per file in `src/systems/`; tuning in `src/data/sovereign.js`, `perks.js`, `armory.js`, `katanaStyles.js`. Plan and inventory: `TASKS.md`. Tests: `tests/sovereign-phase1..5.spec.js` (run the dev-only `__feeltest`, `__bosstest`, `__perftest`).
