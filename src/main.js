import Phaser from 'phaser';
import { CONFIG } from './config.js';
import { GameScene } from './scenes/game.js';
import { UIScene } from './scenes/ui.js';

const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: CONFIG.ARENA_WIDTH,
    height: CONFIG.ARENA_HEIGHT,
    backgroundColor: CONFIG.BG_COLOR,
    physics: {
        default: 'arcade',
        arcade: { gravity: { y: CONFIG.WORLD_GRAVITY_Y }, debug: false },
    },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: [GameScene, UIScene],
});

// Handle for the Playwright tests in dev only.
if (import.meta.env.DEV) window.__GAME__ = game;
