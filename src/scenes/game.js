import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import { Player } from '../player.js';
import { Enemy } from '../enemy.js';
import { TimeController } from '../timeController.js';

export class GameScene extends Phaser.Scene {
    constructor() {
        super({ key: 'Game' });
    }

    create() {
        // Defensive: if we restarted mid-hit-stop, physics may still be paused.
        if (this.physics.world.isPaused) this.physics.world.resume();

        this.cameras.main.setBackgroundColor(CONFIG.BG_COLOR);
        this.physics.world.setBounds(0, 0, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT);
        this.input.mouse.disableContextMenu();

        // ----- Platforms -----
        this.platforms = this.physics.add.staticGroup();

        const ground = this.add.rectangle(
            CONFIG.ARENA_WIDTH / 2,
            CONFIG.ARENA_HEIGHT - 20,
            CONFIG.ARENA_WIDTH,
            40,
            CONFIG.PLATFORM_COLOR
        );
        this.physics.add.existing(ground, true);
        this.platforms.add(ground);

        const platformDefs = [
            { x: 350, y: 580, w: 200, h: 24 },
            { x: 640, y: 460, w: 200, h: 24 },
            { x: 930, y: 580, w: 200, h: 24 },
        ];
        for (const p of platformDefs) {
            const rect = this.add.rectangle(p.x, p.y, p.w, p.h, CONFIG.PLATFORM_COLOR);
            this.physics.add.existing(rect, true);
            this.platforms.add(rect);
        }

        // ----- Time controller first -----
        this.timeController = new TimeController(this);

        // ----- Player -----
        this.player = new Player(this, 200, CONFIG.ARENA_HEIGHT - 120, this.timeController);
        this.physics.add.collider(this.player.sprite, this.platforms);

        // ----- Enemy -----
        this.enemy = new Enemy(this, 640, 420);
        this.physics.add.collider(this.enemy.sprite, this.platforms);

        // ----- HUD -----
        if (this.scene.isActive('UI')) this.scene.stop('UI');
        this.scene.launch('UI', {
            player: this.player,
            timeController: this.timeController,
        });

        // ----- Restart hotkey -----
        // Use `once` — create() runs again after restart, so the listener is
        // re-registered on the new scene and cannot accumulate across restarts.
        this.input.keyboard.once('keydown-R', () => {
            this.scene.stop('UI');
            this.scene.restart();
        });
    }

    update(_time, delta) {
        const slowmoHeld = this.player.keys.E.isDown;
        this.timeController.update(slowmoHeld, delta);

        this.player.update(_time, delta);
        this.enemy.update(delta);

        // ----- Slash hit detection -----
        if (this.player.slashState === 'active' && !this.player.slashHasHit) {
            const sr = this.player.getSlashRect();
            const er = {
                x: this.enemy.sprite.x - CONFIG.ENEMY_WIDTH / 2,
                y: this.enemy.sprite.y - CONFIG.ENEMY_HEIGHT / 2,
                w: CONFIG.ENEMY_WIDTH,
                h: CONFIG.ENEMY_HEIGHT,
            };
            const overlaps =
                sr.x < er.x + er.w &&
                sr.x + sr.w > er.x &&
                sr.y < er.y + er.h &&
                sr.y + sr.h > er.y;

            if (overlaps) {
                this.player.slashHasHit = true;
                if (this.enemy.takeHit(this.player.sprite.x)) {
                    this.timeController.triggerHitstop(CONFIG.HITSTOP);
                    this.cameras.main.shake(
                        CONFIG.SHAKE_DURATION,
                        CONFIG.SHAKE_INTENSITY
                    );
                }
            }
        }
    }
}