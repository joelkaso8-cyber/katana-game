import Phaser from 'phaser';
import { CONFIG, Storage, eliteChanceFor } from '../config.js';
import { Player } from '../player.js';
import {
    RusherEnemy, GunnerEnemy, BossEnemy, PhantomEnemy, VanceBoss, DroneEnemy, TurretEnemy, applyElite,
} from '../enemy.js';
import { TimeController } from '../timeController.js';
import { VFXManager } from '../vfx.js';
import { audio } from '../audio.js';
import { DialogueRunner, INTRO_DIALOGUE, WAVE_COMMS, OUTRO_TWIST, VANCE_DEFEAT, TRUE_ENDING } from '../dialogue.js';
import { rollSkillOffers } from '../skills.js';
import { createPerkState, rollPerkOffers } from '../perks.js';
import {
    ACHIEVEMENTS, recordParry, recordShards, unlockChain, getHeatState, recordHeatClear, finishRun,
    getFlags, setVanceHitless,
} from '../save.js';
import { heatModifiers } from '../heat.js';
import { touchControlsEnabled } from '../touch.js';
import { Arena } from '../arena.js';
import { Props } from '../props.js';
import {
    loadUpgrades, effectiveStats, addShards, getShards, isAutomatedBrowser, getEquippedWeapon,
} from '../upgrades.js';
import {
    preloadSprites, createAnimations, CharacterSkin, SPRITE_SCALE,
} from '../sprites.js';

// Spawn data per wave key: marker colour/size, skin tint/scale and constructor.
const ENEMY_TYPES = {
    rusher: {
        color: CONFIG.RUSHER_COLOR, markerW: 28, markerH: 44, tint: null, scale: undefined,
        create: (scene, x, y) => new RusherEnemy(scene, x, y),
    },
    gunner: {
        color: CONFIG.GUNNER_COLOR, markerW: 28, markerH: 44, tint: 0xc9a0ff, scale: undefined,
        create: (scene, x, y, onShot) => new GunnerEnemy(scene, x, y, onShot),
    },
    drone: {
        color: CONFIG.DRONE_TINT, markerW: CONFIG.DRONE_WIDTH, markerH: CONFIG.DRONE_HEIGHT,
        tint: CONFIG.DRONE_TINT, scale: undefined,
        create: (scene, x, y) => new DroneEnemy(scene, x, y),
    },
    turret: {
        color: CONFIG.TURRET_TINT, markerW: CONFIG.TURRET_WIDTH, markerH: CONFIG.TURRET_HEIGHT,
        tint: CONFIG.TURRET_TINT, scale: CONFIG.TURRET_SPRITE_SCALE,
        create: (scene, x, y, onShot) => new TurretEnemy(scene, x, y, onShot),
    },
};

function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

function enemyRect(e) {
    return { x: e.sprite.x - e.width / 2, y: e.sprite.y - e.height / 2, w: e.width, h: e.height };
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
        this.time.paused = false; // the clock keeps its paused flag across restarts
        audio.stopSlowmoHum();
        this.skins = [];
        createAnimations(this); // skips keys that already exist, so R-restarts are safe
        // Bumped every run: async chains (perk cards, comms) from an older run stop.
        this.runId = (this.runId || 0) + 1;

        this.cameras.main.setBackgroundColor(CONFIG.BG_COLOR);
        this.physics.world.setBounds(0, 0, CONFIG.WORLD_WIDTH, CONFIG.WORLD_HEIGHT);
        this.input.mouse.disableContextMenu();

        this.input.once('pointerdown', () => audio.unlock());
        this.input.keyboard.once('keydown', () => audio.unlock());

        this.gameOver = false;
        this.victory = false;
        this.vanceDefeated = false;  // set by onVanceDefeated (wave 30 final boss)
        this.lastBossDefeat = null;
        this.vanceDamageTaken = false; // any hit taken while Dr. Vance is up (chronosGod)
        this.trueEnding = false;       // Vance fell on wave 30: True Ending plays after the outro
        this.vanceHitlessTracked = false; // PHANTOM BLADE: only the wave-30 Vance fight counts
        this.runTime = 0;
        this.kills = 0;
        this.combo = 0;
        this.maxCombo = 0;
        this.currentWave = 0;
        this.waveState = 'spawning';
        this.wasSlowmoActive = false;

        // XP and level-ups. Skills live on the (new) Player, so they start off every run.
        this.xp = 0;
        this.level = 1;
        this.pendingLevelUps = 0;
        this.skillSelectActive = false;
        this.skillOffers = null;

        this.dialogueTone = 'cold';
        this.dialogueActive = false;
        this.dialogueRunner = new DialogueRunner(this);

        this.records = this.loadRecords();

        // Permanent upgrades -> this run's stats. Computed locally; CONFIG is never changed.
        this.upgrades = loadUpgrades();
        this.stats = effectiveStats(this.upgrades);
        // Heat (Phase K): fixed for the whole run, read once from the save.
        this.heat = getHeatState().selected;
        this.heatMods = heatModifiers(this.heat);
        this.heatUnlocked = null;    // set on a full clear that unlocks the next Heat
        this.runFinalized = false;   // finalizeRun banks the run once (archive, Mastery)
        this.runSummary = null;
        // Armory weapon. A fresh save has KATANA (all multipliers 1).
        this.weapon = CONFIG.WEAPONS[getEquippedWeapon()];
        this.shards = getShards();
        this.shardsEarned = 0;
        this.shardsAwarded = false;
        this.runShards = 0;          // shards picked up / dropped this run, banked at the end
        this.shardFraction = 0;      // remainder from multiplied kill drops

        // Combo rank, run-only perks, chest buff, Arcane Slash waves.
        this.comboTimer = 0;
        this.perks = createPerkState();
        this.perkSelectActive = false;
        this.perkOffers = null;
        this.perkResolve = null;
        this.overdriveUntil = 0;
        this.arcaneWaves = [];
        this.bounty = null;          // this wave's side goal (wave 2+), see startBounty()

        this.enemies = [];
        this.boss = null;
        this.bullets = [];

        // Floor, walls, backdrop and the first stage's platforms (arena.js).
        this.arena = new Arena(this);
        this.arena.buildStatic();
        this.arena.applyTheme(0);
        this.solidPlatforms = this.arena.solid;
        this.oneWayPlatforms = this.arena.oneWay;
        this.props = new Props(this);

        this.timeController = new TimeController(this, { maxEnergy: this.stats.slowmoMax });
        this.vfx = new VFXManager(this);
        this.vfx.createOverlay();
        this.cameras.main.resetFX(); // no shake/flash carried over from a previous run

        this.player = new Player(
            this,
            200,
            CONFIG.ARENA_HEIGHT - 120,
            this.timeController,
            this.vfx,
            { maxHp: Math.round(this.stats.maxHp * this.heatMods.playerHpMult) }
        );
        this.player.damageTakenMult = this.heatMods.enemyDamageMult;
        // Phones and tablets (or ?touch=1): the UI scene draws on-screen buttons.
        this.touchMode = touchControlsEnabled();
        this.player.touchMode = this.touchMode;
        // The sprite shows facing itself, so the white facing pip is no longer needed.
        this.player.facingIndicator.setVisible(false);
        this.player.setWeapon(this.weapon);
        // Armory closed moments ago (menu.js): keep its click from turning into a slash.
        // A button held since a menu panel opened must be released before it slashes.
        if (this.registry.get('requireRelease')) this.player.prevLeftClick = true;
        this.registry.remove('requireRelease');
        const lockUntil = this.registry.get('attackLockUntil');
        if (typeof lockUntil === 'number' && lockUntil > performance.now()) this.player.lockAttack(lockUntil);
        this.registry.remove('attackLockUntil');
        this.player.skin = new CharacterSkin(this, this.player, 'player');
        this.skins.push(this.player.skin);
        this.physics.add.collider(this.player.sprite, this.solidPlatforms);

        // The camera follows the player across the wide arena (it never scrolls vertically).
        const cam = this.cameras.main;
        cam.setBounds(0, 0, CONFIG.WORLD_WIDTH, CONFIG.WORLD_HEIGHT);
        cam.startFollow(this.player.sprite, true, CONFIG.CAMERA_LERP, CONFIG.CAMERA_LERP);
        this.physics.add.collider(
            this.player.sprite,
            this.oneWayPlatforms,
            null,
            (playerSprite, platform) => {
                const downHeld =
                    this.player.keys.S.isDown || this.player.keys.DOWN.isDown || this.player.touch.down;
                if (downHeld && playerSprite.body.bottom <= platform.body.top + 6) {
                    return false;
                }
                return true;
            }
        );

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
        this.input.keyboard.on('keydown-M', this.toggleMute, this);
        this.events.on('skill-chosen', this.chooseSkill, this);
        this.events.on('perk-chosen', this.choosePerk, this);
        this.events.on('player-slash', this.onPlayerSlash, this);
        this.events.on('player-damaged', this.onPlayerDamaged, this);
        this.events.once('shutdown', () => {
            this.input.keyboard.off('keydown-R', this.handleRestart, this);
            this.input.keyboard.off('keydown-M', this.toggleMute, this);
            this.bounty = null;
            this.events.off('skill-chosen', this.chooseSkill, this);
            this.events.off('perk-chosen', this.choosePerk, this);
            this.events.off('player-slash', this.onPlayerSlash, this);
            this.events.off('player-damaged', this.onPlayerDamaged, this);
            this.perkSelectActive = false;
            this.perkOffers = null;
            this.perkResolve = null; // a restart never resolves the old run's card promise
            this.skillSelectActive = false;
            this.skillOffers = null;
            this.pendingLevelUps = 0;
            this.time.paused = false;
            this.events.off('postupdate', this.syncSkins, this);
            this.vfx.reset();
            this.dialogueRunner.destroy();
        });
    }

    syncSkins(time) {
        // Arena clamps run after the physics step, so a fast lunge can't overshoot for a frame.
        for (const e of this.enemies) {
            if (!e.dead && e.clampToArena && e.sprite.active) e.clampToArena();
        }
        for (const skin of this.skins) skin.sync(time);
        for (const e of this.enemies) {
            if (e.aura && e.sprite.active) e.aura.setPosition(e.sprite.x, e.sprite.y);
        }
    }

    // R mid-run restarts at once. On the end screens it goes to the menu to spend
    // shards, except under Playwright, where tests expect a direct restart.
    handleRestart() {
        const runOver = this.gameOver || this.victory;
        // A run quit midway still banks its kills toward weapon Mastery (not archived).
        if (!runOver && this.kills > 0) this.finalizeRun('abandoned');
        this.dialogueRunner.destroy();
        this.scene.stop('UI');
        if (runOver && !isAutomatedBrowser()) {
            this.scene.start('MenuScene');
            return;
        }
        this.scene.restart();
    }

    toggleMute(event) {
        if (event && event.repeat) return;
        audio.toggleMute();
        this.events.emit('mute-changed', audio.muted);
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

    // After Dr. Vance falls, his defeat lines play before the vault twist.
    playOutro() {
        if (!this.vanceDefeated) return this.playScript(OUTRO_TWIST);
        const runId = this.runId;
        return this.playScript(VANCE_DEFEAT).then(() => (runId === this.runId ? this.playScript(OUTRO_TWIST) : null));
    }

    /**
     * Dr. Vance is down. Fires once per run: emits 'boss:defeated' on this scene's
     * emitter and on window (detail carries the run's Heat), marks the True Ending,
     * unlocks its achievements and, on wave 30, the next Heat level.
     */
    onVanceDefeated() {
        if (this.vanceDefeated) return;
        this.vanceDefeated = true;
        const detail = { boss: 'vance', wave: this.currentWave + 1, heat: this.heat };
        this.lastBossDefeat = detail;
        this.events.emit('boss:defeated', detail);
        if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('boss:defeated', { detail }));
        }
        if (detail.wave !== CONFIG.WAVES.length) return;
        Storage.setTrueEnding?.(true);
        this.trueEnding = true;
        this.unlock('trueEnding');
        // chronosGod: the win came at Heat 3+, or without a hit taken in the Vance fight.
        if (this.heat >= 3 || !this.vanceDamageTaken) this.unlock('chronosGod');
        // PHANTOM BLADE: no hit at all in the wave-30 fight (a hit earlier in the death frame counts).
        if (this.vanceHitlessTracked && getFlags().vanceHitless) this.unlock('phantomBlade');
        // A full clear unlocks the next Heat level.
        this.heatUnlocked = recordHeatClear(this.heat);
    }

    // ----- Loop -----

    // Dialogue, the skill screen and the perk cards freeze the run the same way.
    isRunPaused() {
        return this.dialogueActive || this.skillSelectActive || this.perkSelectActive;
    }

    update(time, delta) {
        const paused = this.isRunPaused();
        this.timeController.update(
            paused ? false : this.player.keys.E.isDown || this.player.touch.slowmo,
            delta,
            paused || this.gameOver || this.victory
        );
        if (paused) return;
        if (this.gameOver || this.victory) return;

        this.runTime += delta;

        this.vfx.setSlowmoActive(this.timeController.slowmoActive);

        if (this.timeController.slowmoActive && !this.wasSlowmoActive) {
            audio.playSlowMo(true);
            audio.startSlowmoHum();
        } else if (!this.timeController.slowmoActive && this.wasSlowmoActive) {
            audio.playSlowMo(false);
            audio.stopSlowmoHum();
        }
        this.wasSlowmoActive = this.timeController.slowmoActive;

        this.updateCombo(delta);
        this.player.update(time, delta);
        for (const e of this.enemies) e.update(time, delta, this.player);

        this.checkSlashHits();
        this.updateArcaneWaves(delta);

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

        this.props.update(this.player.sprite, this.pickupRadius());

        if (this.player.justDamaged) {
            this.player.justDamaged = false;
            if (this.boss && this.boss.kind === 'vance' && !this.boss.dead) this.vanceDamageTaken = true;
            this.bountyEvent('damage');
            this.combo = 0;
            this.comboTimer = 0;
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
                if (e.aura) {
                    this.tweens.killTweensOf(e.aura);
                    e.aura.destroy();
                    e.aura = null;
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
                // Cutting a rusher or drone mid wind-up or attack interrupts it: a melee parry.
                const parried = e.state === 'telegraph' || e.state === 'lunge' || e.state === 'dive';
                const res = e.takeHit(this.player.sprite.x, this.player.facing, this.bladeDamage());
                if (res === 'hit' || res === 'kill') {
                    hitSomething = true;
                    this.heavyKnockback(e);
                    this.weaponKnockback(e);
                    this.vfx.hitSpark(e.sprite.x, e.sprite.y, this.player.facing);
                    if (parried) {
                        this.vfx.parryImpact(e.sprite.x, e.sprite.y, this.player.facing);
                        this.bumpCombo();
                        this.bountyEvent('parry');
                        this.onParry();
                    }
                    audio.playHit();
                    if (res === 'kill') this.registerKill(e);
                }
            }
        }

        // Chests burst open and barrels go off when cut.
        this.props.hitRect(sr, this.player.slashHits);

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
                    audio.playParry();
                    this.timeController.triggerHitstop(CONFIG.DEFLECT_HITSTOP);
                    this.onProjectileParried();
                    this.onParry();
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
                    const res = e.takeHit(b.sprite.x, dir, this.playerDamage());
                    if (res === 'hit' || res === 'kill') {
                        this.vfx.hitSpark(e.sprite.x, e.sprite.y, dir);
                        audio.playHit();
                        this.timeController.triggerHitstop(CONFIG.HITSTOP);
                        if (res === 'kill') this.registerKill(e);
                    }
                    return true;
                }
            }
            if (this.props.hitByBullet(br)) return true;
        } else {
            const pr = {
                x: this.player.sprite.x - CONFIG.PLAYER_WIDTH / 2,
                y: this.player.sprite.y - CONFIG.PLAYER_HEIGHT / 2,
                w: CONFIG.PLAYER_WIDTH,
                h: CONFIG.PLAYER_HEIGHT,
            };
            if (rectsOverlap(br, pr)) {
                this.player.takeDamage(b.damage, b.sprite.x);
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
        if (enemy.elite) this.vfx.shockwave(enemy.sprite.x, enemy.sprite.y);
        audio.playDefeat();
        this.kills++;
        this.bountyEvent('kill');
        this.bumpCombo();
        this.dropKillShards(enemy);

        if (this.player.skills.vampiricEdge && this.player.hp > 0) {
            const heal = this.player.maxHp * CONFIG.VAMPIRIC_EDGE_HEAL_PCT;
            this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
        }
        if (this.perks.chronosSiphon) this.refundFocus(CONFIG.CHRONOS_SIPHON_FOCUS_PCT);

        // Stage bosses fall like any enemy; the last one ends the run on the spot.
        if (enemy.type === 'boss') {
            this.events.emit('boss-defeated');
            if (enemy === this.boss) this.boss = null;
            if (enemy.kind === 'vance') this.onVanceDefeated();
            if (this.currentWave >= CONFIG.WAVES.length - 1) this.triggerVictory();
        }

        const xp = (CONFIG.XP_REWARDS[enemy.type] ?? 0) * (enemy.elite ? CONFIG.ELITE_XP_MULT : 1);
        this.gainXp(xp);
    }

    // ----- Combo rank -----

    bumpCombo() {
        this.combo += this.weapon ? this.weapon.comboGain : 1; // Twin Daggers count double
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        this.comboTimer = CONFIG.COMBO_DECAY_MS;
        this.bountyEvent('combo');
    }

    // ----- In-wave bounties (wave 2+) -----

    /** Picks this wave's side goal. Wave 1 never has one. */
    startBounty(waveIndex) {
        this.bounty = null;
        if (waveIndex < CONFIG.BOUNTY_FROM_WAVE_INDEX) return;
        const def = Phaser.Utils.Array.GetRandom(CONFIG.BOUNTIES);
        this.bounty = { ...def, wave: waveIndex, progress: 0, done: false, failed: false };
        this.events.emit('bounty-start', this.bounty);
    }

    bountyEvent(kind) {
        const b = this.bounty;
        if (!b || b.done || b.failed || this.gameOver || this.victory) return;
        if (kind === 'damage' && b.id === 'untouched') {
            b.failed = true;
            this.events.emit('bounty-progress', b);
            return;
        }
        let advanced = false;
        if (kind === 'parry' && b.id === 'deflector') advanced = true;
        if (kind === 'kill' && b.id === 'chronoMaster' && this.timeController.slowmoActive) advanced = true;
        if (kind === 'combo' && b.id === 'comboKing') {
            const need = CONFIG.COMBO_RANKS.find((r) => r.rank === CONFIG.BOUNTY_COMBO_RANK).min;
            if (this.combo >= need) advanced = true;
        }
        if (!advanced) return;
        b.progress++;
        if (b.progress >= b.goal) this.completeBounty();
        else this.events.emit('bounty-progress', b);
    }

    completeBounty() {
        const b = this.bounty;
        if (!b || b.done) return;
        b.done = true;
        b.progress = b.goal;
        this.addRunShards(CONFIG.BOUNTY_REWARD);
        audio.playShard();
        const ps = this.player.sprite;
        this.vfx.floatText(ps.x, ps.y - 56, `+${CONFIG.BOUNTY_REWARD} BOUNTY`, '#66ffaa', 16);
        this.events.emit('bounty-complete', b);
    }

    /** Wave over: UNTOUCHED pays out if it held; an unfinished bounty just disappears. */
    endBounty() {
        const b = this.bounty;
        if (!b) return;
        if (!b.done && b.id === 'untouched' && !b.failed) this.completeBounty();
        else if (!b.done) this.events.emit('bounty-clear');
        this.bounty = null;
    }

    clearBounty() {
        if (this.bounty) this.events.emit('bounty-clear');
        this.bounty = null;
    }

    /** The current style rank entry from CONFIG.COMBO_RANKS, or null at combo 0. */
    comboRank() {
        let best = null;
        for (const r of CONFIG.COMBO_RANKS) if (this.combo >= r.min) best = r;
        return best;
    }

    updateCombo(delta) {
        if (this.combo > 0) {
            this.comboTimer -= delta;
            if (this.comboTimer <= 0) {
                this.combo = 0;
                this.comboTimer = 0;
            }
        }
        const rank = this.comboRank();
        this.player.slashCooldownMult = rank ? rank.slashCooldownMult : 1;
    }

    // ----- Shards, chests, barrels -----

    pickupRadius() {
        return CONFIG.SHARD_PICKUP_RADIUS * (this.perks.shardMagnet ? CONFIG.MAGNET_RADIUS_MULT : 1);
    }

    addRunShards(n) {
        this.runShards += n;
        // shardHoarder tracks the peak balance: banked shards plus this run's haul.
        this.announceAchievements(recordShards(this.shards + this.runShards));
    }

    // ----- Achievements (save.js) -----

    /** Every successful parry (a melee interrupt or a deflected shot) counts toward parryMaster. */
    onParry() {
        this.announceAchievements(recordParry());
    }

    /** Ids from save.js come back only on a first unlock, so each toast fires once. */
    announceAchievements(ids) {
        for (const id of ids) {
            if (ACHIEVEMENTS[id]) this.events.emit('achievement-unlocked', ACHIEVEMENTS[id]);
        }
    }

    /** Unlocks one achievement; a completed set also unlocks NEON LEGEND, toasted right after it. */
    unlock(id) {
        const ids = unlockChain(id);
        this.announceAchievements(ids);
        return ids;
    }

    /**
     * Player.takeDamage reports every hit synchronously, so a hit earlier in the
     * frame Dr. Vance dies still counts against his fight.
     */
    onPlayerDamaged() {
        if (!this.boss || this.boss.kind !== 'vance' || this.boss.dead) return;
        this.vanceDamageTaken = true;
        if (this.vanceHitlessTracked) setVanceHitless(false);
    }

    // Kill drops scale with Elite, combo rank and Shard Magnet. Fractions carry over.
    dropKillShards(enemy) {
        const base = enemy.type === 'boss' ? CONFIG.SHARDS_BOSS_KILL : CONFIG.SHARDS_PER_KILL;
        const rank = this.comboRank();
        const amount = base
            * (enemy.elite ? CONFIG.ELITE_SHARD_MULT : 1)
            * (rank ? rank.shardMult : 1)
            * (this.perks.shardMagnet ? CONFIG.MAGNET_SHARD_MULT : 1)
            + this.shardFraction;
        const whole = Math.floor(amount + 1e-9);
        this.shardFraction = Math.max(0, amount - whole);
        if (whole <= 0) return;
        this.addRunShards(whole);
        this.vfx.floatText(enemy.sprite.x, enemy.sprite.y - enemy.height / 2 - 8, `+${whole}`, '#66e0ff', 15);
    }

    // Called by Props when the player touches a shard pickup.
    collectShard(x, y, value) {
        this.addRunShards(value);
        this.vfx.shardBurst(x, y);
        this.vfx.floatText(x, y - 12, `+${value}`, '#66e0ff', 14);
        audio.playShard();
    }

    // Called by Props when a chest is cut or touched: shards plus a heal or Overdrive.
    openChest(x, y) {
        const shards = randInt(CONFIG.CHEST_SHARDS_MIN, CONFIG.CHEST_SHARDS_MAX);
        this.addRunShards(shards);
        this.vfx.shardBurst(x, y, 0xffd966, 18);
        this.vfx.floatText(x, y - 16, `+${shards} SHARDS`, '#ffd966', 16);
        audio.playChest();

        const p = this.player;
        if (p.hp < p.maxHp && Math.random() < 0.5) {
            p.hp = Math.min(p.maxHp, p.hp + CONFIG.CHEST_HEAL);
            this.vfx.floatText(p.sprite.x, p.sprite.y - 48, `+${CONFIG.CHEST_HEAL} HP`, '#66ff88', 18);
        } else {
            this.overdriveUntil = this.runTime + CONFIG.OVERDRIVE_MS;
            this.vfx.floatText(p.sprite.x, p.sprite.y - 48, 'OVERDRIVE! +50% DMG', '#ffaa22', 18);
        }
    }

    // Called by Props when a barrel goes off: heavy AoE damage and knockback.
    explodeBarrel(x, y) {
        const R = CONFIG.BARREL_RADIUS;
        this.vfx.explosion(x, y, R);
        audio.playExplosion();
        this.timeController.triggerHitstop(CONFIG.EXPLOSION_HITSTOP);

        for (const e of this.enemies) {
            if (e.dead || !e.sprite.active) continue;
            const d = Math.hypot(e.sprite.x - x, e.sprite.y - y);
            if (d > R + Math.max(e.width, e.height) / 2) continue;
            const dir = Math.sign(e.sprite.x - x) || 1;
            e.invincibleUntil = 0; // a blast always lands, even right after a cut
            const res = e.takeHit(x, dir, CONFIG.EXPLOSION_DAMAGE);
            if (!res) continue;
            if (!e.hovers && e.sprite.body) {
                const push = e.type === 'turret' ? 0.3 : 1;
                e.sprite.body.setVelocity(dir * CONFIG.EXPLOSION_KNOCKBACK * push, CONFIG.EXPLOSION_LIFT * push);
            }
            this.vfx.hitSpark(e.sprite.x, e.sprite.y, dir);
            if (res === 'kill') this.registerKill(e);
        }

        // Too close: the blast throws the player clear (knockback only, no damage).
        const ps = this.player.sprite;
        if (Math.hypot(ps.x - x, ps.y - y) <= CONFIG.BARREL_PLAYER_RADIUS) {
            const dir = Math.sign(ps.x - x) || 1;
            const boost = this.timeController.getPlayerVelocityBoost();
            ps.body.setVelocity(dir * CONFIG.EXPLOSION_KNOCKBACK * boost, CONFIG.EXPLOSION_LIFT * boost);
        }
    }

    // ----- Damage and perks -----

    overdriveActive() {
        return this.runTime < this.overdriveUntil;
    }

    playerDamage() {
        return this.stats.damage
            * (this.perks.heavyBlade ? CONFIG.HEAVY_BLADE_DAMAGE_MULT : 1)
            * (this.overdriveActive() ? CONFIG.OVERDRIVE_DAMAGE_MULT : 1);
    }

    /** Damage of a cut (slash or Arcane Slash crescent): base damage x the weapon's multiplier. */
    bladeDamage() {
        return this.playerDamage() * this.weapon.damage;
    }

    weaponKnockback(e) {
        if (this.weapon.knockback === 1 || e.dead || e.hovers || !e.sprite.body) return;
        e.sprite.body.velocity.x *= this.weapon.knockback;
    }

    heavyKnockback(e) {
        if (!this.perks.heavyBlade || e.hovers || !e.sprite.body) return;
        e.sprite.body.velocity.x *= CONFIG.HEAVY_BLADE_KNOCKBACK_MULT;
    }

    refundFocus(pct) {
        const tc = this.timeController;
        tc.slowmoEnergy = Math.min(tc.maxEnergy, tc.slowmoEnergy + tc.maxEnergy * pct);
    }

    onProjectileParried() {
        this.bumpCombo();
        if (this.perks.vampiricParry && this.player.hp > 0) {
            this.player.hp = Math.min(this.player.maxHp, this.player.hp + CONFIG.VAMPIRIC_PARRY_HEAL);
            this.refundFocus(CONFIG.VAMPIRIC_PARRY_FOCUS_PCT);
        }
    }

    // Arcane Slash: each live slash launches a piercing crescent from the blade's tip.
    onPlayerSlash(rect, facing) {
        if (!this.perks.arcaneSlash) return;
        const dir = facing < 0 ? -1 : 1;
        const x = dir > 0 ? rect.x + rect.w : rect.x;
        const y = rect.y + rect.h / 2;
        const g = this.add.graphics().setDepth(15);
        const a0 = dir > 0 ? -0.95 : Math.PI - 0.95;
        const a1 = dir > 0 ? 0.95 : Math.PI + 0.95;
        g.lineStyle(5, 0x66e0ff, 0.85);
        g.beginPath();
        g.arc(-dir * 18, 0, 30, a0, a1, false);
        g.strokePath();
        g.lineStyle(2, 0xffffff, 0.95);
        g.beginPath();
        g.arc(-dir * 20, 0, 27, a0, a1, false);
        g.strokePath();
        g.setPosition(x, y);
        this.arcaneWaves.push({ g, dir, travelled: 0, hits: new Set() });
    }

    // Waves move on world time: slowed in slow-mo, frozen in hit-stop.
    updateArcaneWaves(delta) {
        if (this.arcaneWaves.length === 0) return;
        const world = this.physics.world;
        const dt = world.isPaused ? 0 : delta / world.timeScale;
        const step = (CONFIG.ARCANE_WAVE_SPEED * dt) / 1000;
        for (let i = this.arcaneWaves.length - 1; i >= 0; i--) {
            const w = this.arcaneWaves[i];
            w.g.x += w.dir * step;
            w.travelled += step;
            w.g.alpha = Math.max(0, 1 - w.travelled / CONFIG.ARCANE_WAVE_RANGE);
            const r = { x: w.g.x - 16, y: w.g.y - 30, w: 32, h: 60 };
            for (const e of this.enemies) {
                if (e.dead || w.hits.has(e) || !rectsOverlap(r, enemyRect(e))) continue;
                w.hits.add(e);
                const res = e.takeHit(w.g.x, w.dir, this.bladeDamage() * CONFIG.ARCANE_WAVE_DAMAGE_MULT);
                if (res === 'hit' || res === 'kill') {
                    this.vfx.hitSpark(e.sprite.x, e.sprite.y, w.dir);
                    audio.playHit();
                    if (res === 'kill') this.registerKill(e);
                }
            }
            this.props.hitRect(r, w.hits);
            if (w.travelled >= CONFIG.ARCANE_WAVE_RANGE || w.g.x < 0 || w.g.x > CONFIG.WORLD_WIDTH) {
                w.g.destroy();
                this.arcaneWaves.splice(i, 1);
            }
        }
    }

    // ----- XP and skills -----

    xpForNextLevel() {
        return CONFIG.XP_PER_LEVEL * this.level;
    }

    gainXp(amount) {
        this.xp += amount;
        // No level-ups once the run is decided (the boss kill gives XP but ends the run).
        if (!this.gameOver && !this.victory) {
            while (this.xp >= this.xpForNextLevel()) {
                this.level++;
                this.pendingLevelUps++;
            }
        }
        this.events.emit('xp-changed', { xp: this.xp, level: this.level, next: this.xpForNextLevel() });
        if (this.pendingLevelUps > 0 && !this.skillSelectActive) this.levelUp();
    }

    /**
     * Pauses the run like dialogue does (physics, runTime, slow-mo energy, and the
     * scene clock so spawns and wave comms wait) and asks the UI for a pick.
     * Without a ready UI scene it picks the first offer at once and never pauses.
     */
    levelUp() {
        while (this.pendingLevelUps > 0) {
            this.pendingLevelUps--;
            const offers = rollSkillOffers(this.player.skills, CONFIG.SKILL_CHOICES);
            if (offers.length === 0) {
                this.pendingLevelUps = 0; // every skill taken: nothing to offer
                return;
            }

            const ui = this.scene.get('UI');
            const uiReady = ui && ui.skillUIReady && this.scene.isActive('UI');
            if (!uiReady) {
                this.applySkill(offers[0].id);
                continue;
            }

            this.skillSelectActive = true;
            this.skillOffers = offers;
            if (!this.physics.world.isPaused) this.physics.world.pause();
            this.time.paused = true;
            audio.playLevelUp();
            this.events.emit('skill-select', { level: this.level, offers });
            return;
        }
    }

    chooseSkill(id) {
        if (!this.skillSelectActive || !this.skillOffers) return;
        if (!this.skillOffers.some((o) => o.id === id)) return;
        this.applySkill(id);

        this.skillSelectActive = false;
        this.skillOffers = null;
        this.time.paused = false;
        // The pick key/click must not also jump, dash or slash on the first frame back.
        const p = this.player;
        p.prevJ = p.prevLeftClick = p.prevSpace = p.prevW = p.prevShift = p.prevRightClick = true;
        if (!this.gameOver && !this.victory && this.physics.world.isPaused) {
            this.physics.world.resume();
        }
        if (this.pendingLevelUps > 0) this.levelUp();
    }

    applySkill(id) {
        if (!(id in this.player.skills)) return;
        this.player.skills[id] = true;
        if (id === 'chronosOverflow') {
            this.timeController.drainMultiplier = CONFIG.CHRONOS_OVERFLOW_DRAIN_MULT;
        }
        this.events.emit('skill-applied', id);
    }

    // ----- Post-wave perk cards -----

    /**
     * Resolves once a perk is picked. Pauses the run like the skill screen does.
     * Skipped (resolves at once) under Playwright, without a ready UI, or when
     * every perk is already owned.
     */
    offerPerks() {
        if (isAutomatedBrowser()) return Promise.resolve();
        const offers = rollPerkOffers(this.perks, CONFIG.SKILL_CHOICES);
        const ui = this.scene.get('UI');
        const uiReady = ui && ui.skillUIReady && this.scene.isActive('UI');
        if (offers.length === 0 || !uiReady) return Promise.resolve();

        return new Promise((resolve) => {
            this.perkSelectActive = true;
            this.perkOffers = offers;
            this.perkResolve = resolve;
            if (!this.physics.world.isPaused) this.physics.world.pause();
            this.time.paused = true;
            audio.playLevelUp();
            this.events.emit('perk-select', { wave: this.currentWave + 1, offers });
        });
    }

    choosePerk(id) {
        if (!this.perkSelectActive || !this.perkOffers) return;
        if (!this.perkOffers.some((o) => o.id === id)) return;
        this.applyPerk(id);

        this.perkSelectActive = false;
        this.perkOffers = null;
        this.time.paused = false;
        // The pick key/click must not also jump, dash or slash on the first frame back.
        const p = this.player;
        p.prevJ = p.prevLeftClick = p.prevSpace = p.prevW = p.prevShift = p.prevRightClick = true;
        if (!this.gameOver && !this.victory && this.physics.world.isPaused) {
            this.physics.world.resume();
        }
        const resolve = this.perkResolve;
        this.perkResolve = null;
        if (resolve) resolve();
    }

    applyPerk(id) {
        if (!(id in this.perks)) return;
        this.perks[id] = true;
        if (id === 'overclockedServos') {
            this.player.moveSpeedMult = CONFIG.SERVOS_SPEED_MULT;
            this.player.dashCooldownMult = CONFIG.SERVOS_DASH_COOLDOWN_MULT;
        }
        this.events.emit('perk-applied', id);
    }

    // ----- Spawning -----

    spawnBoss(opts = {}, waveIndex = this.currentWave) {
        // Appears on screen, on the roomier side of the player.
        const px = this.player.sprite.x;
        const x = Phaser.Math.Clamp(
            px + (px < CONFIG.WORLD_WIDTH / 2 ? 1 : -1) * 320,
            CONFIG.BOSS_MIN_X,
            CONFIG.BOSS_MAX_X
        );
        const phantom = opts.kind === 'phantom';
        const vance = opts.kind === 'vance';
        const grounded = phantom || vance;
        const scale = phantom ? CONFIG.PHANTOM_SCALE : vance ? CONFIG.VANCE_SCALE : 1;
        const w = Math.round(CONFIG.BOSS_WIDTH * scale);
        const h = Math.round(CONFIG.BOSS_HEIGHT * scale);
        // The Phantom and Dr. Vance stand on the floor; the other bosses hover at top-ledge height.
        const y = grounded ? CONFIG.GROUND_TOP - h / 2 - 1 : CONFIG.BOSS_HOVER_Y;
        const tint = opts.tint ?? (phantom ? CONFIG.PHANTOM_TINT : vance ? CONFIG.VANCE_TINT : CONFIG.BOSS_TINT);

        const marker = this.add
            .rectangle(x, y, w, h, tint, 0.35)
            .setDepth(9);
        this.tweens.add({ targets: marker, alpha: 0.08, yoyo: true, repeat: -1, duration: 90 });
        audio.playSpawn();

        this.time.delayedCall(CONFIG.WAVE_SPAWN_TELEGRAPH_MS * 2, () => {
            marker.destroy();
            if (this.gameOver || this.victory) return;

            const onShot = (shot) => this.bullets.push(shot);
            let boss;
            if (phantom) {
                const hp = CONFIG.PHANTOM_BASE_HP * ((waveIndex + 1) / 10);
                boss = new PhantomEnemy(this, x, y, onShot, { ...opts, hp });
            } else if (vance) {
                boss = new VanceBoss(this, x, y, onShot, opts);
            } else {
                boss = new BossEnemy(this, x, y, onShot, opts);
            }
            if (grounded) {
                this.physics.add.collider(boss.sprite, this.solidPlatforms);
                this.physics.add.collider(boss.sprite, this.oneWayPlatforms);
            }
            boss.skin = new CharacterSkin(this, boss, 'enemy', {
                baseTint: tint,
                scale: CONFIG.BOSS_SPRITE_SCALE * scale,
            });
            this.skins.push(boss.skin);
            this.enemies.push(boss);
            this.boss = boss;
            this.applyHeat(boss);
            if (vance) {
                this.vanceDamageTaken = false; // the no-damage rules start with the fight
                // PHANTOM BLADE tracks the wave-30 fight only.
                this.vanceHitlessTracked = waveIndex === CONFIG.WAVES.length - 1;
                if (this.vanceHitlessTracked) setVanceHitless(true);
            }
            this.events.emit('boss-spawn', {
                name: boss.name, hp: boss.hp, maxHp: boss.maxHp, color: grounded ? tint : null,
            });
            this.waveState = 'active';
        });
    }

    spawnWave(waveIndex) {
        this.waveState = 'spawning';
        const wave = CONFIG.WAVES[waveIndex];

        // A new stage every WAVES_PER_THEME waves: new tints and platform layout.
        const themeIndex = Arena.themeForWave(waveIndex);
        this.arena.applyTheme(themeIndex);
        if (waveIndex % CONFIG.WAVES_PER_THEME === 0) {
            this.events.emit('stage-start', { index: themeIndex, name: this.arena.theme.name });
        }
        // Fresh loot and barrels every wave (last wave's leftovers are cleared).
        this.props.spawnForWave(waveIndex, !!wave.boss, this.arena, this.player.sprite.x);
        this.startBounty(waveIndex);

        if (wave.boss) {
            this.spawnBoss(wave.boss === true ? {} : wave.boss, waveIndex);
            return;
        }
        const queue = [];
        for (let i = 0; i < (wave.rushers ?? 0); i++) queue.push('rusher');
        for (let i = 0; i < (wave.gunners ?? 0); i++) queue.push('gunner');
        for (let i = 0; i < (wave.drones ?? 0); i++) queue.push('drone');
        for (let i = 0; i < (wave.turrets ?? 0); i++) queue.push('turret');
        Phaser.Utils.Array.Shuffle(queue);

        const taken = [];
        let pending = queue.length;
        queue.forEach((type, i) => {
            const pos = this.spawnPosFor(type, i, waveIndex, taken);
            const def = ENEMY_TYPES[type];

            const marker = this.add
                .rectangle(pos.x, pos.y, def.markerW, def.markerH, def.color, 0.35)
                .setDepth(9);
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

                const onShot = (b) => this.bullets.push(b);
                const enemy = def.create(this, pos.x, pos.y, onShot);
                const elite = Math.random() < this.eliteChance(waveIndex); // 0 before wave 4, rising from wave 16
                if (elite) applyElite(enemy);
                this.applyHeat(enemy);

                // Drones fly through platforms; everything else stands on them.
                if (!enemy.hovers) {
                    this.physics.add.collider(enemy.sprite, this.solidPlatforms);
                    this.physics.add.collider(enemy.sprite, this.oneWayPlatforms);
                }
                // One trooper sprite for every type; tints and scale tell them apart.
                const scale = def.scale ?? SPRITE_SCALE;
                enemy.skin = new CharacterSkin(this, enemy, 'enemy', {
                    baseTint: elite ? CONFIG.ELITE_TINT : def.tint,
                    scale: elite ? scale * CONFIG.ELITE_SCALE : scale,
                });
                this.skins.push(enemy.skin);
                if (elite) this.addEliteAura(enemy);
                this.enemies.push(enemy);

                pending--;
                if (pending === 0) this.waveState = 'active';
            });
        });
    }

    /** Elite chance for a wave: the wave's own chance plus Heat SWARM, still capped. */
    eliteChance(waveIndex) {
        const base = eliteChanceFor(waveIndex);
        if (base <= 0) return 0;
        return Math.min(CONFIG.ELITE_CHANCE_MAX, base + this.heatMods.eliteBonus);
    }

    /** Heat ARMORED and OVERCLOCK on a freshly spawned enemy or boss (Heat 0 changes nothing). */
    applyHeat(enemy) {
        const m = this.heatMods;
        if (m.enemyHpMult !== 1) {
            enemy.hp *= m.enemyHpMult;
            if (typeof enemy.maxHp === 'number') {
                enemy.maxHp = Math.round(enemy.maxHp * m.enemyHpMult);
                enemy.hp = enemy.maxHp;
            }
        }
        if (m.enemySpeedMult !== 1 && enemy.type !== 'boss' && typeof enemy.speedMult === 'number') {
            enemy.speedMult *= m.enemySpeedMult;
        }
    }

    // Pulsing purple glow behind an Elite; syncSkins keeps it on the hitbox.
    addEliteAura(enemy) {
        enemy.aura = this.add
            .ellipse(enemy.sprite.x, enemy.sprite.y, enemy.width * 2.1, enemy.height * 1.5, CONFIG.ELITE_AURA, 0.32)
            .setDepth(9);
        this.tweens.add({ targets: enemy.aura, alpha: 0.12, scale: 1.12, yoyo: true, repeat: -1, duration: 380 });
    }

    /**
     * Wave 1 uses fixed spots on the first screen (the camera starts at x 0).
     * Later waves pick random spots across [SPAWN_MIN_X, WORLD_WIDTH - SPAWN_MIN_X],
     * away from the player. Drones spawn at hover height, turrets on the floor.
     */
    spawnPosFor(type, i, waveIndex, taken) {
        const groundY = (h) => CONFIG.GROUND_TOP - h / 2;
        if (waveIndex === 0) {
            const p = CONFIG.WAVE1_SPAWNS[i % CONFIG.WAVE1_SPAWNS.length];
            if (type === 'drone') return { x: p.x, y: CONFIG.DRONE_HOVER_Y };
            if (type === 'turret') return { x: p.x, y: groundY(CONFIG.TURRET_HEIGHT) };
            return { x: p.x, y: p.y };
        }

        const min = CONFIG.SPAWN_MIN_X;
        const max = CONFIG.WORLD_WIDTH - CONFIG.SPAWN_MIN_X;
        const px = this.player.sprite.x;

        if (type === 'drone' || type === 'turret') {
            let x = min + Math.random() * (max - min);
            for (let t = 0; t < 20 && Math.abs(x - px) < CONFIG.SPAWN_MIN_PLAYER_DIST; t++) {
                x = min + Math.random() * (max - min);
            }
            return type === 'drone'
                ? { x, y: CONFIG.DRONE_HOVER_Y }
                : { x, y: groundY(CONFIG.TURRET_HEIGHT) };
        }

        // Rushers and gunners: the floor or any ledge.
        const spot = this.arena.randomSurfacePoint({
            avoidX: px, avoidDist: CONFIG.SPAWN_MIN_PLAYER_DIST, taken, spacing: 80,
        });
        return { x: Phaser.Math.Clamp(spot.x, min, max), y: spot.top - 30 };
    }

    updateWaves() {
        if (this.waveState !== 'active') return;
        if (this.enemies.length > 0) return;

        this.waveState = 'intermission';
        this.endBounty();
        if (this.currentWave >= CONFIG.WAVES.length - 1) {
            this.triggerVictory();
            return;
        }
        // Cleared: a beat, then perk cards, then the radio comms, then the next wave.
        const runId = this.runId;
        const live = () => runId === this.runId && !this.gameOver && !this.victory;
        this.time.delayedCall(CONFIG.WAVE_INTERMISSION_MS, () => {
            if (!live()) return;
            const nextWaveIndex = this.currentWave + 1;
            this.offerPerks()
                .then(() => (live() ? this.playWaveComms(nextWaveIndex) : null))
                .then(() => {
                    if (!live()) return;
                    this.currentWave = nextWaveIndex;
                    this.spawnWave(nextWaveIndex);
                });
        });
    }

    /**
     * Banks the run once (save.js finishRun): a Run Archive entry and career totals
     * for a victory or defeat, Mastery kills for the equipped weapon, and the
     * INFERNO / BLADE MASTER achievements. Call after awardShards.
     */
    finalizeRun(result) {
        if (this.runFinalized) return this.runSummary;
        this.runFinalized = true;
        this.runSummary = finishRun({
            result,
            wave: this.currentWave + 1,
            heat: this.heat,
            timeMs: Math.round(this.runTime),
            kills: this.kills,
            maxCombo: this.maxCombo,
            shards: this.shardsEarned,
            weapon: this.weapon.id,
            trueEnding: this.trueEnding,
            cleared: result === 'victory' && this.vanceDefeated,
        });
        this.announceAchievements(this.runSummary.achievements);
        return this.runSummary;
    }

    // Chronos Shards: everything collected this run (kills, pickups, chests), plus a
    // bonus for a win. Saved once per run.
    awardShards(won) {
        if (this.shardsAwarded) return;
        this.shardsAwarded = true;
        // Heat pays HEAT_SHARD_BONUS more per level (x1 at Heat 0).
        this.shardsEarned = Math.round((this.runShards + (won ? CONFIG.SHARDS_VICTORY_BONUS : 0)) * this.heatMods.shardMult);
        this.shards = addShards(this.shardsEarned);
        this.announceAchievements(recordShards(this.shards));
    }

    triggerGameOver() {
        if (this.gameOver) return;
        this.gameOver = true;
        this.clearBounty();
        this.awardShards(false);
        this.finalizeRun('defeat');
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
            shardsEarned: this.shardsEarned,
            shardsTotal: this.shards,
            heat: this.heat,
            weapon: this.weapon.name,
            rankUp: this.runSummary ? this.runSummary.rankUp : null,
        });
    }

    triggerVictory() {
        if (this.victory) return;
        // Set first: runTime stops and the world stays frozen through the outro.
        this.endBounty(); // an UNTOUCHED final wave still pays before shards are banked
        this.victory = true;
        this.awardShards(true);
        this.finalizeRun('victory');
        audio.stopSlowmoHum();
        this.vfx.setSlowmoActive(false);

        // Clear shots still in the air so the outro plays over a clean arena. Only the
        // sprites go: victory can fire mid bullet-loop in update(), which then drops
        // the entries itself (isExpired() is true once a sprite is destroyed).
        for (const b of this.bullets) b.destroy();

        const runId = this.runId;
        this.playOutro()
            .then(() => (this.trueEnding && runId === this.runId ? this.playScript(TRUE_ENDING) : null))
            .then(() => {
                if (runId !== this.runId) return;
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
                    shardsEarned: this.shardsEarned,
                    shardsTotal: this.shards,
                    trueEnding: this.trueEnding,
                    heat: this.heat,
                    heatUnlocked: this.heatUnlocked,
                    weapon: this.weapon.name,
                    rankUp: this.runSummary ? this.runSummary.rankUp : null,
                });
            });
    }
}
