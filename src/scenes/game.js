import Phaser from 'phaser';
import { CONFIG, Storage } from '../config.js';
import { Player } from '../player.js';
import { RusherEnemy, GunnerEnemy, BossEnemy } from '../enemy.js';
import { TimeController } from '../timeController.js';
import { VFXManager } from '../vfx.js';
import { audio } from '../audio.js';
import { DialogueRunner, INTRO_DIALOGUE, WAVE_COMMS, OUTRO_TWIST } from '../dialogue.js';
import {
    preloadSprites, createAnimations, addBackdrop, skinPlatform, CharacterSkin,
} from '../sprites.js';

function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export class GameScene extends Phaser.Scene {
    constructor() {
        super({ key: 'Game' });
    }

    preload() {
        // Already-loaded keys are skipped, so restarts don't reload anything.
        preloadSprites(this);
    }

    create() {
        if (this.physics.world.isPaused) this.physics.world.resume();
        audio.stopSlowmoHum();
        this.skins = [];
        createAnimations(this); // skips keys that already exist, so R-restarts are safe
        addBackdrop(this);

        this.cameras.main.setBackgroundColor(CONFIG.BG_COLOR);
        this.physics.world.setBounds(0, 0, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT);
        this.input.mouse.disableContextMenu();

        this.input.once('pointerdown', () => audio.unlock());
        this.input.keyboard.once('keydown', () => audio.unlock());

        this.gameOver = false;
        this.victory = false;
        this.runTime = 0;
        this.kills = 0;
        this.combo = 0;
        this.maxCombo = 0;
        this.currentWave = 0;
        this.waveState = 'spawning';
        this.wasSlowmoActive = false;

        this.dialogueTone = 'cold';
        this.dialogueActive = false;
        this.dialogueRunner = new DialogueRunner(this);

        this.records = this.loadRecords();

        this.enemies = [];
        this.boss = null;
        this.bullets = [];

        this.solidPlatforms = this.physics.add.staticGroup();

        const ground = this.add.rectangle(
            CONFIG.ARENA_WIDTH / 2,
            CONFIG.ARENA_HEIGHT - 20,
            CONFIG.ARENA_WIDTH,
            40,
            CONFIG.PLATFORM_COLOR
        );
        this.physics.add.existing(ground, true);
        this.solidPlatforms.add(ground);
        skinPlatform(this, ground);

        const wallLeft = this.add.rectangle(
            12,
            CONFIG.ARENA_HEIGHT / 2,
            24,
            CONFIG.ARENA_HEIGHT,
            CONFIG.WALL_COLOR
        );
        this.physics.add.existing(wallLeft, true);
        this.solidPlatforms.add(wallLeft);

        const wallRight = this.add.rectangle(
            CONFIG.ARENA_WIDTH - 12,
            CONFIG.ARENA_HEIGHT / 2,
            24,
            CONFIG.ARENA_HEIGHT,
            CONFIG.WALL_COLOR
        );
        this.physics.add.existing(wallRight, true);
        this.solidPlatforms.add(wallRight);

        this.oneWayPlatforms = this.physics.add.staticGroup();

        const oneWayDefs = [
            { x: 320, y: 570, w: 220, h: 18 },
            { x: 960, y: 570, w: 220, h: 18 },
            { x: 640, y: 450, w: 240, h: 18 },
            { x: 240, y: 330, w: 180, h: 18 },
            { x: 1040, y: 330, w: 180, h: 18 },
        ];
        for (const p of oneWayDefs) {
            const rect = this.add.rectangle(p.x, p.y, p.w, p.h, CONFIG.ONEWAY_COLOR);
            this.physics.add.existing(rect, true);
            rect.body.checkCollision.down = false;
            this.oneWayPlatforms.add(rect);
            skinPlatform(this, rect);
        }

        this.timeController = new TimeController(this);
        this.vfx = new VFXManager(this);
        this.vfx.createOverlay();
        this.cameras.main.resetFX(); // no shake/flash carried over from a previous run

        this.player = new Player(
            this,
            200,
            CONFIG.ARENA_HEIGHT - 120,
            this.timeController,
            this.vfx
        );
        // The sprite shows facing itself, so the white facing pip is no longer needed.
        this.player.facingIndicator.setVisible(false);
        this.player.skin = new CharacterSkin(this, this.player, 'player');
        this.skins.push(this.player.skin);
        this.physics.add.collider(this.player.sprite, this.solidPlatforms);
        this.physics.add.collider(
            this.player.sprite,
            this.oneWayPlatforms,
            null,
            (playerSprite, platform) => {
                const downHeld =
                    this.player.keys.S.isDown || this.player.keys.DOWN.isDown;
                if (downHeld && playerSprite.body.bottom <= platform.body.top + 6) {
                    return false;
                }
                return true;
            }
        );

        this.spawnPoints = [
            { x: 640,  y: CONFIG.ARENA_HEIGHT - 90 },
            { x: 1120, y: CONFIG.ARENA_HEIGHT - 90 },
            { x: 320,  y: 520 },
            { x: 960,  y: 520 },
            { x: 640,  y: 400 },
            { x: 1040, y: 280 },
        ];

        if (this.scene.isActive('UI')) this.scene.stop('UI');
        this.scene.launch('UI', {
            player: this.player,
            timeController: this.timeController,
            gameScene: this,
        });

        this.time.delayedCall(0, () => {
            this.playIntro().then(() => this.spawnWave(0));
        });

        // Skins follow hitboxes after Arcade's own post-update, so they never lag a frame.
        this.events.on('postupdate', this.syncSkins, this);

        this.input.keyboard.on('keydown-R', this.handleRestart, this);
        this.events.once('shutdown', () => {
            this.input.keyboard.off('keydown-R', this.handleRestart, this);
            this.events.off('postupdate', this.syncSkins, this);
            this.vfx.reset();
            this.dialogueRunner.destroy();
        });
    }

    syncSkins(time) {
        for (const skin of this.skins) skin.sync(time);
    }

    handleRestart() {
        this.dialogueRunner.destroy();
        this.scene.stop('UI');
        this.scene.restart();
    }

    loadRecords() {
        return {
            bestTime: Storage.getNumber(CONFIG.STORAGE_KEYS.BEST_TIME),
            maxCombo: Storage.getNumber(CONFIG.STORAGE_KEYS.MAX_COMBO),
        };
    }

    // ----- Narrative -----

    // Resolves once the UI scene has run create() (it launches one step after Game).
    whenUIReady() {
        const ui = this.scene.get('UI');
        if (ui.dialogueReady) return Promise.resolve();
        return new Promise((resolve) => ui.events.once('create', resolve));
    }

    // Plays a script and resolves when it finishes or is skipped. A restart
    // destroys the runner without calling onComplete, so stale chains never run.
    playScript(script) {
        return new Promise((resolve) => {
            this.dialogueRunner.play(script, { onComplete: resolve });
        });
    }

    playIntro() {
        const key = CONFIG.STORAGE_KEYS.INTRO_SEEN;
        const seen = Storage.getNumber(key) === 1;
        Storage.setNumber(key, 1);
        const script = seen ? { ...INTRO_DIALOGUE, skippable: true } : INTRO_DIALOGUE;
        // Start synchronously when the UI is up: a promise hop would let one
        // update() tick add a frame to runTime before the intro pauses it.
        if (this.scene.get('UI').dialogueReady) return this.playScript(script);
        return this.whenUIReady().then(() => this.playScript(script));
    }

    // WAVE_COMMS is keyed by the 1-based wave number shown in the HUD.
    playWaveComms(nextWaveIndex) {
        const comms = WAVE_COMMS[nextWaveIndex + 1];
        if (!comms) return Promise.resolve();
        return this.playScript(comms);
    }

    playOutro() {
        return this.playScript(OUTRO_TWIST);
    }

    // ----- Loop -----

    update(time, delta) {
        this.timeController.update(
            this.dialogueActive ? false : this.player.keys.E.isDown,
            delta,
            this.dialogueActive || this.gameOver || this.victory
        );
        if (this.dialogueActive) return;
        if (this.gameOver || this.victory) return;

        this.runTime += delta;

        this.vfx.setSlowmoActive(this.timeController.slowmoActive);

        if (this.timeController.slowmoActive && !this.wasSlowmoActive) {
            audio.startSlowmoHum();
        } else if (!this.timeController.slowmoActive && this.wasSlowmoActive) {
            audio.stopSlowmoHum();
        }
        this.wasSlowmoActive = this.timeController.slowmoActive;

        this.player.update(time, delta);
        for (const e of this.enemies) e.update(time, delta, this.player);

        this.checkSlashHits();

        for (let i = this.bullets.length - 1; i >= 0; i--) {
            const b = this.bullets[i];
            if (b.isExpired()) {
                b.destroy();
                this.bullets.splice(i, 1);
                continue;
            }
            if (this.checkBulletHits(b)) {
                b.destroy();
                this.bullets.splice(i, 1);
            }
        }

        if (this.player.justDamaged) {
            this.player.justDamaged = false;
            this.combo = 0;
            this.cameras.main.shake(CONFIG.SHAKE_DURATION, CONFIG.SHAKE_INTENSITY);
            audio.playHurt();
            this.vfx.hitSpark(
                this.player.sprite.x,
                this.player.sprite.y,
                this.player.sprite.body.velocity.x >= 0 ? 1 : -1
            );
        }

        this.enemies = this.enemies.filter((e) => {
            if (e.dead) {
                e.cleanup();
                if (e.skin) {
                    e.skin.die(); // plays the death animation in place, then fades out
                    this.skins = this.skins.filter((s) => s !== e.skin);
                }
                return false;
            }
            return true;
        });

        this.updateWaves();
        if (this.player.hp <= 0) this.triggerGameOver();
    }

    checkSlashHits() {
        if (this.player.slashState !== 'active') return;
        const sr = this.player.getSlashRect();
        let hitSomething = false;

        for (const e of this.enemies) {
            if (e.dead || this.player.slashHits.has(e)) continue;
            const er = {
                x: e.sprite.x - e.width / 2,
                y: e.sprite.y - e.height / 2,
                w: e.width,
                h: e.height,
            };
            if (rectsOverlap(sr, er)) {
                this.player.slashHits.add(e);
                // Cutting a rusher during its wind-up or lunge interrupts it: a melee parry.
                const parried = e.state === 'telegraph' || e.state === 'lunge';
                const res = e.takeHit(this.player.sprite.x, this.player.facing);
                if (res === 'hit' || res === 'kill') {
                    hitSomething = true;
                    this.vfx.hitSpark(e.sprite.x, e.sprite.y, this.player.facing);
                    if (parried) this.vfx.parryImpact(e.sprite.x, e.sprite.y, this.player.facing);
                    audio.playHit();
                    if (res === 'kill') this.registerKill(e);
                }
            }
        }

        for (const b of this.bullets) {
            if (!b.sprite.active || b.deflected || this.player.slashHits.has(b)) continue;
            const br = {
                x: b.sprite.x - b.size,
                y: b.sprite.y - b.size,
                w: b.size * 2,
                h: b.size * 2,
            };
            if (rectsOverlap(sr, br)) {
                this.player.slashHits.add(b);
                const targetX = this.findNearestEnemyX();
                // Boss shots fly straight back at the boss (it hovers above the player),
                // leading it by its glide speed so a parry lands while it moves.
                let aim = null;
                if (b.fromBoss && this.boss && !this.boss.dead) {
                    const bs = this.boss.sprite;
                    const travel = Math.hypot(bs.x - b.sprite.x, bs.y - b.sprite.y) / CONFIG.BULLET_DEFLECT_SPEED;
                    aim = { x: bs.x + bs.body.velocity.x * travel, y: bs.y };
                }
                if (b.deflect(this.player.sprite.x, this.player.facing, targetX, aim)) {
                    // parryImpact brings its own flash + micro-shake.
                    this.vfx.parryImpact(b.sprite.x, b.sprite.y, this.player.facing);
                    audio.playDeflect();
                    this.timeController.triggerHitstop(CONFIG.DEFLECT_HITSTOP);
                }
            }
        }

        if (hitSomething) {
            this.timeController.triggerHitstop(CONFIG.HITSTOP);
            this.cameras.main.shake(CONFIG.SHAKE_DURATION, CONFIG.SHAKE_INTENSITY);
        }
    }

    checkBulletHits(b) {
        if (!b.sprite.active) return true; // cleared (e.g. by victory): drop it
        const br = {
            x: b.sprite.x - b.size / 2,
            y: b.sprite.y - b.size / 2,
            w: b.size,
            h: b.size,
        };

        if (b.deflected) {
            for (const e of this.enemies) {
                if (e.dead) continue;
                const er = {
                    x: e.sprite.x - e.width / 2,
                    y: e.sprite.y - e.height / 2,
                    w: e.width,
                    h: e.height,
                };
                if (rectsOverlap(br, er)) {
                    const dir = Math.sign(b.sprite.body.velocity.x) || 1;
                    const res = e.takeHit(b.sprite.x, dir);
                    if (res === 'hit' || res === 'kill') {
                        this.vfx.hitSpark(e.sprite.x, e.sprite.y, dir);
                        audio.playHit();
                        this.timeController.triggerHitstop(CONFIG.HITSTOP);
                        if (res === 'kill') this.registerKill(e);
                    }
                    return true;
                }
            }
        } else {
            const pr = {
                x: this.player.sprite.x - CONFIG.PLAYER_WIDTH / 2,
                y: this.player.sprite.y - CONFIG.PLAYER_HEIGHT / 2,
                w: CONFIG.PLAYER_WIDTH,
                h: CONFIG.PLAYER_HEIGHT,
            };
            if (rectsOverlap(br, pr)) {
                this.player.takeDamage(CONFIG.BULLET_DAMAGE, b.sprite.x);
                return true;
            }
        }
        return false;
    }

    findNearestEnemyX() {
        let bestX;
        let bestDist = Infinity;
        for (const e of this.enemies) {
            if (e.dead) continue;
            const d = Math.hypot(
                e.sprite.x - this.player.sprite.x,
                e.sprite.y - this.player.sprite.y
            );
            if (d < bestDist) {
                bestDist = d;
                bestX = e.sprite.x;
            }
        }
        return bestX;
    }

    registerKill(enemy) {
        this.vfx.defeatBurst(enemy.sprite.x, enemy.sprite.y, enemy.color);
        audio.playDefeat();
        this.kills++;
        this.combo++;
        this.maxCombo = Math.max(this.maxCombo, this.combo);

        // The boss ends the run the moment it dies.
        if (enemy.type === 'boss') {
            this.events.emit('boss-defeated');
            this.triggerVictory();
        }
    }

    spawnBoss() {
        const x = CONFIG.ARENA_WIDTH / 2;
        const y = CONFIG.BOSS_HOVER_Y;

        const marker = this.add
            .rectangle(x, y, CONFIG.BOSS_WIDTH, CONFIG.BOSS_HEIGHT, CONFIG.BOSS_TINT, 0.35)
            .setDepth(9);
        this.tweens.add({ targets: marker, alpha: 0.08, yoyo: true, repeat: -1, duration: 90 });
        audio.playSpawn();

        this.time.delayedCall(CONFIG.WAVE_SPAWN_TELEGRAPH_MS * 2, () => {
            marker.destroy();
            if (this.gameOver || this.victory) return;

            const boss = new BossEnemy(this, x, y, (shot) => this.bullets.push(shot));
            boss.skin = new CharacterSkin(this, boss, 'enemy', {
                baseTint: CONFIG.BOSS_TINT,
                scale: CONFIG.BOSS_SPRITE_SCALE,
            });
            this.skins.push(boss.skin);
            this.enemies.push(boss);
            this.boss = boss;
            this.events.emit('boss-spawn', { name: boss.name, hp: boss.hp, maxHp: boss.maxHp });
            this.waveState = 'active';
        });
    }

    spawnWave(waveIndex) {
        this.waveState = 'spawning';
        const wave = CONFIG.WAVES[waveIndex];
        if (wave.boss) {
            this.spawnBoss();
            return;
        }
        const queue = [];
        for (let i = 0; i < wave.rushers; i++) queue.push('rusher');
        for (let i = 0; i < wave.gunners; i++) queue.push('gunner');
        Phaser.Utils.Array.Shuffle(queue);

        let pending = queue.length;
        queue.forEach((type, i) => {
            const pos = this.spawnPoints[i % this.spawnPoints.length];
            const color = type === 'rusher' ? CONFIG.RUSHER_COLOR : CONFIG.GUNNER_COLOR;

            const marker = this.add.rectangle(pos.x, pos.y, 28, 44, color, 0.35).setDepth(9);
            this.tweens.add({
                targets: marker,
                alpha: 0.08,
                yoyo: true,
                repeat: -1,
                duration: 90,
            });
            audio.playSpawn();

            this.time.delayedCall(CONFIG.WAVE_SPAWN_TELEGRAPH_MS, () => {
                marker.destroy();
                if (this.gameOver || this.victory) return;

                const enemy =
                    type === 'rusher'
                        ? new RusherEnemy(this, pos.x, pos.y)
                        : new GunnerEnemy(this, pos.x, pos.y, (b) => this.bullets.push(b));

                this.physics.add.collider(enemy.sprite, this.solidPlatforms);
                this.physics.add.collider(enemy.sprite, this.oneWayPlatforms);
                // One trooper sprite for both types; gunners get a violet tint to tell them apart.
                enemy.skin = new CharacterSkin(this, enemy, 'enemy', {
                    baseTint: type === 'gunner' ? 0xc9a0ff : null,
                });
                this.skins.push(enemy.skin);
                this.enemies.push(enemy);

                pending--;
                if (pending === 0) this.waveState = 'active';
            });
        });
    }

    updateWaves() {
        if (this.waveState !== 'active') return;
        if (this.enemies.length > 0) return;

        this.waveState = 'intermission';
        if (this.currentWave >= CONFIG.WAVES.length - 1) {
            this.triggerVictory();
        } else {
            this.time.delayedCall(CONFIG.WAVE_INTERMISSION_MS, () => {
                if (this.gameOver || this.victory) return;
                const nextWaveIndex = this.currentWave + 1;
                this.playWaveComms(nextWaveIndex).then(() => {
                    if (this.gameOver || this.victory) return;
                    this.currentWave = nextWaveIndex;
                    this.spawnWave(nextWaveIndex);
                });
            });
        }
    }

    triggerGameOver() {
        if (this.gameOver) return;
        this.gameOver = true;
        audio.stopSlowmoHum();
        audio.playGameOver();
        this.vfx.setSlowmoActive(false);

        this.physics.world.timeScale = 40;
        this.player.sprite.body.setVelocity(0, 0);
        for (const e of this.enemies) {
            if (!e.dead && e.sprite.body) e.sprite.body.setVelocity(0, 0);
        }
        for (const b of this.bullets) {
            if (b.sprite.body) b.sprite.body.setVelocity(0, 0);
        }

        const rec = this.records;
        let isNewMaxCombo = false;
        if (this.maxCombo > 0 && (rec.maxCombo === null || this.maxCombo > rec.maxCombo)) {
            isNewMaxCombo = true;
            rec.maxCombo = this.maxCombo;
            Storage.setNumber(CONFIG.STORAGE_KEYS.MAX_COMBO, this.maxCombo);
        }

        this.scene.get('UI').showGameOver({
            time: this.runTime,
            kills: this.kills,
            runMaxCombo: this.maxCombo,
            bestTime: rec.bestTime,
            maxCombo: rec.maxCombo,
            isNewBestTime: false,
            isNewMaxCombo,
        });
    }

    triggerVictory() {
        if (this.victory) return;
        // Set first: runTime stops and the world stays frozen through the outro.
        this.victory = true;
        audio.stopSlowmoHum();
        this.vfx.setSlowmoActive(false);

        // Clear shots still in the air so the outro plays over a clean arena. Only the
        // sprites go: victory can fire mid bullet-loop in update(), which then drops
        // the entries itself (isExpired() is true once a sprite is destroyed).
        for (const b of this.bullets) b.destroy();

        this.playOutro().then(() => {
            audio.playVictory();

            const rec = this.records;
            let isNewBestTime = false;
            let isNewMaxCombo = false;

            if (rec.bestTime === null || this.runTime < rec.bestTime) {
                isNewBestTime = true;
                rec.bestTime = this.runTime;
                Storage.setNumber(CONFIG.STORAGE_KEYS.BEST_TIME, this.runTime);
            }

            if (this.maxCombo > 0 && (rec.maxCombo === null || this.maxCombo > rec.maxCombo)) {
                isNewMaxCombo = true;
                rec.maxCombo = this.maxCombo;
                Storage.setNumber(CONFIG.STORAGE_KEYS.MAX_COMBO, this.maxCombo);
            }

            this.scene.get('UI').showVictory({
                time: this.runTime,
                kills: this.kills,
                runMaxCombo: this.maxCombo,
                bestTime: rec.bestTime,
                maxCombo: rec.maxCombo,
                isNewBestTime,
                isNewMaxCombo,
            });
        });
    }
}
