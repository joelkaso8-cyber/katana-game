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
public/                 player.png, enemy.png, platform.png (served at the site root)
  sheets/               32x32 animation strips (player/enemy idle, run, jump, attack, death...) and 2 backdrop layers
src/
  main.js               Phaser.Game config (1280x720, Arcade physics, FIT scaling)
  style.css             Page and canvas layout
  config.js             All tuning values, storage keys and the safe Storage helper
  timeController.js     Slow-mo, energy, player boost blending, hit-stop
  player.js             Movement, jump, wall-jump, dash, slash, damage
  enemy.js              RusherEnemy (melee), GunnerEnemy (ranged) and BossEnemy (final wave)
  bullet.js             Gunner bullets and parry deflection
  audio.js              Web Audio sound effects (synthesised, no files)
  vfx.js                Slash arcs, sparks, bursts, dust, slow-mo overlay
  sprites.js            Animated pixel-art skins over the physics hitboxes (2x scale, nearest filtering), backdrop
  story.js              Speakers and all dialogue scripts (intro, radio comms, outro)
  dialogue.js           DialogueRunner: plays scripts, pauses the world, handles choices
  scenes/
    game.js             Arena, waves, hit detection, combo, records, win/lose
    ui.js               HUD, dialogue box (typewriter, choices, skip) and end cards
tests/
  smoke.spec.js         Boot, canvas size, empty records on first run
  records.spec.js       Saved, corrupted and blocked localStorage
  dialogue.spec.js      Intro pause, advancing, both choices, TAB skip, restart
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
- **Waves.** Waves 1 and 2 are troopers (2 rushers, then 2 rushers + 1 gunner); spawn points blink before enemies appear. HP reaching 0 loses.
- **Boss: the Vault Guardian (wave 3).** One large red trooper (20 HP, 10x a rusher) hovers along the top-platform level, gliding between the two top ledges. Every 2 seconds it winds up (flashes orange) and fires a big shot at your position (15 damage). Slash a shot to parry it and it flies straight back at the boss, leading its movement; you can also jump-slash it from the middle platform as it passes overhead. Its health bar sits under the wave counter, and its death triggers the victory outro immediately.
- **Records (localStorage).** Best clear time (`neon_katana_best_time`) and highest combo (`neon_katana_max_combo`) are saved and shown on the HUD and end cards, with a `★ NEW BEST!` highlight. Storage access is wrapped in `try/catch`, so corrupted values or blocked storage never stop the game.
- **Audio and effects (`audio.js`, `vfx.js`).** All sounds are generated with Web Audio after the first key or click (browser autoplay rules). Effects use Phaser shapes and tweens, plus a tint and scanlines while slow-mo is active.

## Verify

```bash
npm run build      # production build to dist/
npm test           # 12 Playwright tests (starts the dev server itself)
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
