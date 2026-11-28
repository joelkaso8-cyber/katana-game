# Neon Katana

A fast 2D action arena game built with Phaser 3.90 and Vite. Fight through 15 waves across a scrolling 2400 px arena with a katana, slow-mo and parries: three stages, three bosses, loot, roguelite perks and a style rank.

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
public/                 player.png, enemy.png, platform.png (served at the site root)
  sheets/               32x32 animation strips (player/enemy idle, run, jump, attack, death...) and 2 backdrop layers
src/
  main.js               Phaser.Game config (1280x720, Arcade physics, FIT scaling)
  style.css             Page and canvas layout
  config.js             All tuning values (waves, themes, layouts, loot, ranks), storage keys, Storage helper
  arena.js              Scrolling world: TileSprite backdrop, floor, walls, per-stage platform layouts and tints
  props.js              Per-wave Chronos Shard pickups, treasure chests and explosive barrels
  perks.js              Run-only perk cards offered after each cleared wave
  skills.js             Level-up skills
  upgrades.js           Permanent upgrades and Armory weapons bought with Chronos Shards in the menu
  timeController.js     Slow-mo, energy, player boost blending, hit-stop
  player.js             Movement, jump, wall-jump, dash, slash, damage
  enemy.js              Rusher, Gunner, Drone, Turret, the hovering bosses, the Chronos Phantom, and applyElite()
  bullet.js             Gunner bullets and parry deflection
  audio.js              SoundFX: Web Audio effects (synthesised, no files), M-key mute saved in localStorage
  vfx.js                Slash arcs, sparks, bursts, dust, slow-mo overlay
  sprites.js            Animated pixel-art skins over the physics hitboxes (2x scale, nearest filtering), backdrop
  story.js              Speakers and all dialogue scripts (intro, radio comms, outro)
  dialogue.js           DialogueRunner: plays scripts, pauses the world, handles choices
  scenes/
    menu.js             Main menu, shard shop and Armory (skipped under Playwright)
    game.js             Waves, camera, hit detection, combo rank, loot, perks, records, win/lose
    ui.js               HUD (pinned), rank meter, cards, stage banner, dialogue box and end cards
tests/
  smoke.spec.js         Boot, canvas size, empty records on first run
  records.spec.js       Saved, corrupted and blocked localStorage
  dialogue.spec.js      Intro pause, advancing, both choices, TAB skip, restart
  gameplay.spec.js      Slow-mo drain, game-over freeze, wave 1 count, victory chime, outro freeze
  phase-f.spec.js       SoundFX in headless Chromium, mute persistence, edge radar, bounties
  phase-g.spec.js       Armory unlock/equip persistence, Claymore damage, Phantom spawn, teleport bounds, AI cycle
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

## Core mechanics

- **Time control (`timeController.js`).** Holding E slows the world to 0.35x while the player still moves at 0.85x. The player's speed boost blends in over 60 ms instead of snapping, and the blend pauses during hit-stop. Slow-mo drains focus energy and recharges when released. Hit-stop briefly pauses physics on every hit, timed in real time so it always ends.
- **Enemies (`enemy.js`).** Rushers patrol, chase, flash orange with a `!` before lunging, then recover. Gunners keep their distance, show a red aim laser, then fire. Both flash white and get knocked back when hit.
- **Bullets and parries (`bullet.js`).** Slashing a bullet deflects it toward the nearest enemy at higher speed, where it deals damage.
- **Waves and stages.** 15 waves in three stages: Neon Slums (1-5), Cyber Foundry (6-10, amber tint) and Orbital Spire (11-15, violet tint). Each stage swaps the platform layout. Wave 1 spawns on the first screen; later waves spawn anywhere in x 100-2300.
- **Edge radar.** While a wave is being fought, every enemy outside the camera gets a red triangle and every unopened chest a gold diamond on the nearest screen edge, at the target's height. Markers are destroyed when the wave ends, on game over and on restart.
- **Bounties (wave 2+).** Each wave from 2 on picks one side goal: UNTOUCHED (no damage), DEFLECTOR (2 parries), CHRONO MASTER (3 kills in slow-mo) or COMBO KING (reach rank B). It shows top-centre; completing it pays +25 shards into the run total and shows BOUNTY COMPLETE! for 1.2 s. Progress resets every wave. HP reaching 0 loses.
- **Bosses (waves 5, 10, 15).** Slum Enforcer (20 HP) and Vault Guardian (40 HP) hover at top-ledge height near the player and fire aimed shots that parry straight back at them. Only the Vault Guardian ends the run.
- **Chronos Phantom (wave 10).** A grounded violet boss, 1.3x the size, with 35 × (wave / 10) HP. It stalks, flashes orange, then cycles three moves: a fast dash with cyan afterimages (contact damage), a 3-shot spread (parryable boss shots) and a teleport 180 px behind you (x kept in 100-2300, feet snapped to the surface under your feet). Its timers follow world time, so slow-mo slows it and hit-stop freezes it.
- **Armory (menu, A key).** KATANA (free, balanced), HEAVY CLAYMORE (150 shards: 1.5x damage, 1.4x reach, 1.3x cooldown, 1.4x knockback) and TWIN DAGGERS (150 shards: 0.65x damage, 0.85x reach, 0.5x cooldown, 2x combo gain, +15% run speed). Weapon damage applies to cuts (slash and Arcane Slash), not to deflected bullets or barrels. Unlocks and the equipped weapon are saved; a fresh save uses the KATANA.
- **Arena.** The world is 2400 px wide; the camera follows the player and the HUD stays pinned.
- **Loot and hazards (every wave, cleared at wave start).** 6-10 bobbing Chronos Shards (+1, +2 from wave 6), a 60% chance of 1-2 treasure chests (always on boss waves: 5-15 shards plus +20 HP or 10 s of OVERDRIVE +50% damage) and 2-3 explosive barrels. Cut a barrel or hit it with a deflected bullet: it blasts enemies in a 150 px radius, throws you back if you're within 110 px, and sets off nearby barrels.
- **Perk cards.** After each cleared wave, pick 1 of 3 run-only boons with 1/2/3 or a click: Arcane Slash, Vampiric Parry, Chronos Siphon, Overclocked Servos, Heavy Blade, Shard Magnet. Under Playwright (`navigator.webdriver`) the cards are skipped.
- **Combo rank D/C/B/A/S.** Kills and parries add to the combo; 4 s without one, or taking damage, resets it. Higher ranks give up to 1.5x kill shards and up to 15% faster slashes.
- **Elites (wave 4+).** 18% of normal enemies spawn gold with a purple aura: 1.25x size, 2x HP, +25% speed, 3x shards and a shockwave on death.
- **Records (localStorage).** Best clear time (`neon_katana_best_time`) and highest combo (`neon_katana_max_combo`) are saved and shown on the HUD and end cards, with a `★ NEW BEST!` highlight. Storage access is wrapped in `try/catch`, so corrupted values or blocked storage never stop the game.
- **Audio and effects (`audio.js`, `vfx.js`).** All sounds are generated with Web Audio after the first key or click anywhere on the page (browser autoplay rules); every `play*` call is wrapped in try/catch. M mutes (saved as `neon_katana_sound_muted`); the speaker icon top-right shows the state. Effects use Phaser shapes and tweens, plus a tint and scanlines while slow-mo is active.

## Verify

```bash
npm run build      # production build to dist/
npm test           # 28 Playwright tests (starts the dev server itself; stop any old dev server first)
npm run preview    # serve the built dist/ folder
```

First time on a new machine: `npx playwright install chromium`.

## Narrative: CHRONOS PROTOCOL — The Forty-Second Loop

Subject Zero, an assassin dosed on the time-slowing drug Chronos, is sent by handler Dr. Vance to clear three floors of a facility and bring back what's in the vault, unopened.

- **Intro.** Vance briefs Zero and asks about their condition. The answer sets the tone for the whole run: **[1]** "Just give me the target." (cold) or **[2]** "The Chronos withdrawal is worse." (unstable). Vance's reply, and the ending, change with it.
- **Radio comms.** Before waves 2 and 3, intercepted guard radio shows the facility falling apart as Zero deflects bullets and bends time.
- **The twist.** The vault is a child's bedroom with a crayon drawing that says "for Dad." Vance is Zero's father. Zero has cleared this facility forty-two times: every year, on the anniversary, Vance doses himself with Chronos and replays the tape until Zero reaches the vault and says "Dad". Then he rewinds. **R doesn't just restart the run, it's Vance rewinding the tape.** Death reads "PREDICTION FAILED"; a clear reads "Vance will run it again tomorrow."

**Pause guarantees.** While dialogue is on screen, physics is paused, `runTime` does not advance, slow-mo energy does not drain or recharge, and enemies and bullets freeze. The final timer covers only the fight, so best times stay fair. The outro plays before the Stage Clear card and the record save.

**Controls in dialogue.** SPACE, Enter or click finishes the line, then continues. 1 / 2 (or clicking a button) picks an answer.

**TAB skip on replays.** The first intro can't be skipped. After that (`neon_katana_intro_seen` in localStorage), TAB skips the intro on every restart. The radio comms can always be skipped with TAB; the outro can't.

## Credits

Character and tile art from the "Neon Sovereign" free sidescroller kit, assets by SiriusForge. Licensed for use in games, including commercial ones; the raw image files may not be redistributed on their own.
