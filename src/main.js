import Phaser from 'phaser';
import { CONFIG } from './config.js';
import { MenuScene } from './scenes/menu.js';
import { GameScene } from './scenes/game.js';
import { UIScene } from './scenes/ui.js';
import { LoadoutScene } from './scenes/LoadoutScene.js';
import { ChipLabScene } from './scenes/ChipLabScene.js';
import { migrateSave } from './save.js';
import { debugEnabled, installTestHooks } from './debug.js';
import { pads } from './gamepad.js';

// Save schema v1 -> v2 before anything reads the save (idempotent, never throws).
migrateSave();

window.__NEON = new Phaser.Game({
    type: Phaser.AUTO,
    width: CONFIG.ARENA_WIDTH,
    height: CONFIG.ARENA_HEIGHT,
    parent: 'game',
    backgroundColor: CONFIG.BG_COLOR,
    // pixelArt already implies these two; stated so the pixel-art contract is explicit.
    pixelArt: true,
    roundPixels: true,
    antialias: false,
    // Touch controls need several fingers at once (move + jump + slash).
    input: { activePointers: 4 },
    physics: {
        default: 'arcade',
        arcade: {
            gravity: { y: CONFIG.WORLD_GRAVITY_Y },
            debug: false,
        },
    },
    scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    // MenuScene runs first (it skips itself under Playwright).
    // Menu -> Loadout (Phase 2) -> Game + UI.
    scene: [MenuScene, LoadoutScene, ChipLabScene, GameScene, UIScene],
});

// Controllers: one snapshot per step, before any scene updates (gamepad.js).
window.__NEON.events.on('prestep', () => pads.poll());

// ?debug=1 only: window.__test__ hooks for tests (inert otherwise).
if (debugEnabled()) installTestHooks(window.__NEON);

// Dev only (compiled out of production): unlockHeroes() / ?unlock=heroes for playtesting.
if (import.meta.env.DEV) import('./devUnlock.js').then((m) => m.installDevUnlock(window.__NEON));
