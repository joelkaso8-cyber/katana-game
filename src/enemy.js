import { rand } from './systems/Rng.js';
import Phaser from 'phaser';
import { CONFIG } from './config.js';
import { waveParams, attackCooldownMs, telegraphMs, ENEMY_HP_MULT } from './waves.js';
import { Bullet } from './bullet.js';
import { audio } from './audio.js';

function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export class RusherEnemy {
    constructor(scene, x, y) {
        this.scene = scene;
        this.type = 'rusher';
        this.color = CONFIG.RUSHER_COLOR;
        this.width = CONFIG.RUSHER_WIDTH;
        this.height = CONFIG.RUSHER_HEIGHT;
        this.hp = CONFIG.RUSHER_HP;
        this.dead = false;
        this.speedMult = 1; // elites move faster
        this.damageMult = 1; // Splitter clones hit for half

        this.state = 'patrol';
        this.stateTimer = 0;
        this.patrolDir = rand() < 0.5 ? -1 : 1;
        this.facing = this.patrolDir;
        this.flashUntil = 0;
        this.invincibleUntil = 0;
        this.telegraphIcon = null;

        this.sprite = scene.add.rectangle(x, y, this.width, this.height, this.color);
        this.sprite.setDepth(10);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setCollideWorldBounds(true);
        this.sprite.body.setMaxVelocity(2000, 2000);
        this.sprite.body.setDragX(600);
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const body = this.sprite.body;
        const now = performance.now();

        if (now > this.flashUntil && this.state !== 'telegraph') {
            this.sprite.setFillStyle(this.color);
        }

        if (this.state === 'telegraph') {
            this.sprite.setFillStyle(0xffaa22);
            if (this.telegraphIcon) {
                this.telegraphIcon.x = this.sprite.x;
                this.telegraphIcon.y = this.sprite.y - this.height * 0.75;
            }
        } else if (this.telegraphIcon) {
            this.telegraphIcon.destroy();
            this.telegraphIcon = null;
        }

        const dx = player.sprite.x - this.sprite.x;
        const dy = player.sprite.y - this.sprite.y;
        const dist = Math.hypot(dx, dy);

        this.stateTimer -= delta;

        switch (this.state) {
            case 'patrol': {
                // Out of sight in the wide arena: head the player's way instead of pacing.
                if (Math.abs(dx) > CONFIG.RUSHER_DETECT_RANGE) this.patrolDir = Math.sign(dx) || this.patrolDir;
                body.setVelocityX(this.patrolDir * CONFIG.RUSHER_SPEED * this.speedMult);
                this.facing = this.patrolDir;
                if (body.blocked.right || body.touching.right) this.patrolDir = -1;
                if (body.blocked.left  || body.touching.left)  this.patrolDir = 1;
                if (dist < CONFIG.RUSHER_DETECT_RANGE) {
                    this.state = 'chase';
                }
                break;
            }
            case 'chase': {
                const sign = Math.sign(dx) || 1;
                this.facing = sign;
                body.setVelocityX(sign * CONFIG.RUSHER_CHASE_SPEED * this.speedMult);

                if (Math.abs(dx) < CONFIG.RUSHER_ATTACK_RANGE && Math.abs(dy) < 60) {
                    this.state = 'telegraph';
                    this.stateTimer = CONFIG.RUSHER_TELEGRAPH_MS;
                    body.setVelocityX(0);
                    this.telegraphIcon = this.scene.add
                        .text(this.sprite.x, this.sprite.y - this.height * 0.75, '!', {
                            fontFamily: CONFIG.UI_FONT,
                            fontSize: '22px',
                            color: '#ffaa22',
                            fontStyle: 'bold',
                        })
                        .setOrigin(0.5)
                        .setDepth(15);
                } else if (dist > CONFIG.RUSHER_DETECT_RANGE * 1.5) {
                    this.state = 'patrol';
                }
                break;
            }
            case 'telegraph': {
                body.setVelocityX(0);
                if (this.stateTimer <= 0) {
                    this.state = 'lunge';
                    this.stateTimer = CONFIG.RUSHER_LUNGE_DURATION;
                    body.setVelocityX(this.facing * CONFIG.RUSHER_LUNGE_SPEED * this.speedMult);
                }
                break;
            }
            case 'lunge': {
                const er = {
                    x: this.sprite.x - this.width / 2,
                    y: this.sprite.y - this.height / 2,
                    w: this.width,
                    h: this.height,
                };
                const pr = {
                    x: player.sprite.x - CONFIG.PLAYER_WIDTH / 2,
                    y: player.sprite.y - CONFIG.PLAYER_HEIGHT / 2,
                    w: CONFIG.PLAYER_WIDTH,
                    h: CONFIG.PLAYER_HEIGHT,
                };
                if (rectsOverlap(er, pr)) {
                    player.takeDamage(CONFIG.RUSHER_DAMAGE * this.damageMult, this.sprite.x, 'melee', this);
                }
                if (this.stateTimer <= 0) {
                    this.state = 'recover';
                    this.stateTimer = attackCooldownMs(CONFIG.RUSHER_RECOVER_MS, this.cooldownMult);
                    body.setVelocityX(0);
                }
                break;
            }
            case 'recover': {
                if (this.stateTimer <= 0) this.state = 'chase';
                break;
            }
        }
    }

    takeHit(_fromX, direction, damage = 1) {
        if (this.dead) return null;
        const now = performance.now();
        if (now < this.invincibleUntil) return null;

        this.invincibleUntil = now + 100;
        this.flashUntil = now + 80;
        this.sprite.setFillStyle(0xffffff);
        this.sprite.body.setVelocityX(direction * CONFIG.SLASH_KNOCKBACK);
        this.hp -= damage;

        if (this.state === 'telegraph' || this.state === 'lunge') {
            this.state = 'recover';
            this.stateTimer = 250;
        }

        if (this.hp <= 0) {
            this.dead = true;
            return 'kill';
        }
        return 'hit';
    }

    cleanup() {
        if (this.sprite && !this.sprite.destroyed) this.sprite.destroy();
        if (this.telegraphIcon && !this.telegraphIcon.destroyed) this.telegraphIcon.destroy();
    }
}

export class GunnerEnemy {
    constructor(scene, x, y, onBulletFired) {
        this.scene = scene;
        this.onBulletFired = onBulletFired;
        this.type = 'gunner';
        this.color = CONFIG.GUNNER_COLOR;
        this.width = CONFIG.GUNNER_WIDTH;
        this.height = CONFIG.GUNNER_HEIGHT;
        this.hp = CONFIG.GUNNER_HP;
        this.dead = false;
        this.speedMult = 1; // elites move faster
        this.projSpeedMult = 1; // wave scaling (scaleForWave) speeds its shots up

        this.state = 'idle';
        this.stateTimer = 0;
        this.facing = 1;
        this.aimDir = { x: 1, y: 0 };
        this.flashUntil = 0;
        this.invincibleUntil = 0;
        this.laserLine = null;

        this.sprite = scene.add.rectangle(x, y, this.width, this.height, this.color);
        this.sprite.setDepth(10);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setCollideWorldBounds(true);
        this.sprite.body.setMaxVelocity(2000, 2000);
        this.sprite.body.setDragX(600);
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const body = this.sprite.body;
        const now = performance.now();

        if (now > this.flashUntil) {
            this.sprite.setFillStyle(this.color);
        }

        const dx = player.sprite.x - this.sprite.x;
        const dy = player.sprite.y - this.sprite.y;
        const dist = Math.hypot(dx, dy);

        this.stateTimer -= delta;

        switch (this.state) {
            case 'idle': {
                body.setVelocityX(0);
                // Out of range in the wide arena it walks over instead of idling.
                if (dist >= CONFIG.GUNNER_DETECT_RANGE || Math.abs(dist - CONFIG.GUNNER_PREFERRED_DIST) > 90) {
                    this.state = 'reposition';
                } else {
                    this.beginAim(player);
                }
                break;
            }
            case 'reposition': {
                const sign = Math.sign(dx) || 1;
                this.facing = sign;
                if (dist > CONFIG.GUNNER_PREFERRED_DIST) {
                    body.setVelocityX(sign * CONFIG.GUNNER_SPEED * this.speedMult);
                } else {
                    body.setVelocityX(-sign * CONFIG.GUNNER_SPEED * this.speedMult);
                }
                if (Math.abs(dist - CONFIG.GUNNER_PREFERRED_DIST) <= 70) {
                    this.beginAim(player);
                }
                break;
            }
            case 'aim': {
                body.setVelocityX(0);
                this.drawLaser();
                if (this.stateTimer <= 0) {
                    this.fire();
                    this.destroyLaser();
                    this.state = 'recover';
                    this.stateTimer = attackCooldownMs(CONFIG.GUNNER_RECOVER_MS, this.cooldownMult);
                }
                break;
            }
            case 'recover': {
                if (this.stateTimer <= 0) this.state = 'idle';
                break;
            }
        }
    }

    beginAim(player) {
        this.state = 'aim';
        this.stateTimer = CONFIG.GUNNER_TELEGRAPH_MS;
        const dx = player.sprite.x - this.sprite.x;
        const dy = player.sprite.y - this.sprite.y;
        const len = Math.hypot(dx, dy) || 1;
        this.aimDir = { x: dx / len, y: dy / len };
        this.facing = Math.sign(dx) || 1;
        this.laserLine = this.scene.add.graphics().setDepth(8);
    }

    drawLaser() {
        if (!this.laserLine) return;
        this.laserLine.clear();
        this.laserLine.lineStyle(1.5, 0xff3344, 0.65);
        this.laserLine.beginPath();
        this.laserLine.moveTo(this.sprite.x, this.sprite.y);
        this.laserLine.lineTo(
            this.sprite.x + this.aimDir.x * 900,
            this.sprite.y + this.aimDir.y * 900
        );
        this.laserLine.strokePath();
    }

    destroyLaser() {
        if (this.laserLine) {
            this.laserLine.destroy();
            this.laserLine = null;
        }
    }

    fire() {
        const bullet = new Bullet(
            this.scene,
            this.sprite.x + this.aimDir.x * 20,
            this.sprite.y + this.aimDir.y * 20,
            this.aimDir.x * CONFIG.BULLET_SPEED * this.projSpeedMult,
            this.aimDir.y * CONFIG.BULLET_SPEED * this.projSpeedMult,
            { owner: this }
        );
        this.onBulletFired?.(bullet);
    }

    takeHit(_fromX, direction, damage = 1) {
        if (this.dead) return null;
        const now = performance.now();
        if (now < this.invincibleUntil) return null;

        this.invincibleUntil = now + 100;
        this.flashUntil = now + 80;
        this.sprite.setFillStyle(0xffffff);
        this.sprite.body.setVelocityX(direction * CONFIG.SLASH_KNOCKBACK);
        this.hp -= damage;
        this.destroyLaser();

        if (this.hp <= 0) {
            this.dead = true;
            return 'kill';
        }
        return 'hit';
    }

    cleanup() {
        this.destroyLaser();
        if (this.sprite && !this.sprite.destroyed) this.sprite.destroy();
    }
}
/**
 * Final-wave boss. Hovers (no gravity) along the top-platform level between
 * BOSS_MIN_X and BOSS_MAX_X, and every BOSS_FIRE_INTERVAL_MS winds up for
 * BOSS_CHARGE_MS (orange) and fires a large shot at the player's current spot.
 * Its timers use world time, so hit-stop freezes it.
 * Health changes are announced on the scene's event emitter ('boss-hp').
 */
export class BossEnemy {
    // opts (from the wave entry): { name, hp, fireMs, tint }
    constructor(scene, x, y, onShotFired, opts = {}) {
        this.scene = scene;
        this.onShotFired = onShotFired;
        this.type = 'boss';
        this.kind = 'guardian'; // hovering stage boss; PhantomEnemy sets 'phantom'
        this.name = opts.name ?? CONFIG.BOSS_NAME;
        this.color = opts.tint ?? CONFIG.BOSS_TINT;
        this.width = CONFIG.BOSS_WIDTH;
        this.height = CONFIG.BOSS_HEIGHT;
        this.hp = opts.hp ?? CONFIG.BOSS_HP;
        this.maxHp = this.hp;
        this.fireInterval = opts.fireMs ?? CONFIG.BOSS_FIRE_INTERVAL_MS;
        this.dead = false;
        this.speedMult = 1; // elites move faster
        this.hovers = true;
        this.canPhase2 = false; // the GameScene turns it on for campaign bosses
        this.phase2 = false;
        this.fireChain = 0;

        this.state = 'patrol'; // 'patrol' | 'charge'
        this.dir = rand() < 0.5 ? -1 : 1;
        this.facing = -this.dir;
        this.fireTimer = this.fireInterval;
        this.bobTime = 0;
        this.flashUntil = 0;
        this.invincibleUntil = 0;

        this.sprite = scene.add.rectangle(x, y, this.width, this.height, this.color);
        this.sprite.setDepth(10);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setAllowGravity(false);
        this.sprite.body.setCollideWorldBounds(true);
    }

    worldDelta(delta) {
        const world = this.scene.physics.world;
        return world.isPaused ? 0 : delta / world.timeScale;
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const body = this.sprite.body;
        const dt = this.worldDelta(delta);
        const now = performance.now();

        // Fill colour drives the skin: white = hit flash, orange = wind-up.
        if (now < this.flashUntil) this.sprite.setFillStyle(0xffffff);
        else if (this.state === 'charge') this.sprite.setFillStyle(0xffaa22);
        else this.sprite.setFillStyle(this.color);

        this.hoverMove(player, dt);

        this.fireTimer -= dt;
        this.state = this.fireTimer <= CONFIG.BOSS_CHARGE_MS ? 'charge' : 'patrol';
        if (this.fireTimer <= 0) {
            this.fire(player);
            this.fireTimer += this.fireInterval;
            this.state = 'patrol';
        }
    }

    /** Hover patrol at top-ledge height near the player (shared with the hovering Wardens). */
    hoverMove(player, dt) {
        const body = this.sprite.body;
        // Patrol left/right along the top level, within BOSS_BAND of the player
        // (the arena is wider than the screen); glide faster to catch up.
        const lo = Phaser.Math.Clamp(player.sprite.x - CONFIG.BOSS_BAND, CONFIG.BOSS_MIN_X, CONFIG.BOSS_MAX_X);
        const hi = Phaser.Math.Clamp(player.sprite.x + CONFIG.BOSS_BAND, CONFIG.BOSS_MIN_X, CONFIG.BOSS_MAX_X);
        let speed = CONFIG.BOSS_SPEED;
        if (this.sprite.x < lo) {
            this.dir = 1;
            speed = CONFIG.BOSS_CATCHUP_SPEED;
        } else if (this.sprite.x > hi) {
            this.dir = -1;
            speed = CONFIG.BOSS_CATCHUP_SPEED;
        } else {
            if (this.sprite.x <= lo + 4 && this.dir < 0) this.dir = 1;
            if (this.sprite.x >= hi - 4 && this.dir > 0) this.dir = -1;
        }
        body.setVelocityX(this.dir * speed);

        // Gentle hover bob, steered with velocity so physics time still applies.
        this.bobTime += dt / 1000;
        const targetY = CONFIG.BOSS_HOVER_Y + Math.sin(this.bobTime * 2.2) * 4;
        body.setVelocityY((targetY - this.sprite.y) * 6);

        this.facing = Math.sign(player.sprite.x - this.sprite.x) || 1;
    }

    fire(player) {
        const aim = Math.atan2(player.sprite.y - this.sprite.y, player.sprite.x - this.sprite.x);
        // Phase 2: every second shot is a 3-shot fan (all parryable).
        const fan = this.phase3 || (this.phase2 && this.fireChain++ % 2 === 1); // phase 3: every shot
        for (const k of fan ? [-1, 0, 1] : [0]) {
            const nx = Math.cos(aim + k * CONFIG.BOSS_P2_FAN_ANGLE);
            const ny = Math.sin(aim + k * CONFIG.BOSS_P2_FAN_ANGLE);
            const shot = new Bullet(
                this.scene,
                this.sprite.x + nx * 34,
                this.sprite.y + ny * 34,
                nx * CONFIG.BOSS_SHOT_SPEED,
                ny * CONFIG.BOSS_SHOT_SPEED,
                { size: CONFIG.BOSS_SHOT_SIZE, color: CONFIG.BOSS_SHOT_COLOR, fromBoss: true, damage: CONFIG.BOSS_SHOT_DAMAGE, owner: this }
            );
            this.onShotFired?.(shot);
        }
    }

    /** HP fraction at or under which phase 2 starts (Dr. Vance overrides it). */
    get phasePct() { return CONFIG.BOSS_PHASE2_PCT; }

    /** Starts phase 2 once, the first time a surviving hit leaves the boss at or under phasePct. */
    checkPhase2() {
        if (this.canPhase2 && !this.phase2 && this.hp > 0 && this.hp <= this.maxHp * this.phasePct) this.enterPhase2();
        if (this.canPhase2) this.checkPhase3();
    }

    /** Phase 3 (hover bosses only, at BOSS_P3_PCT): fire 20% sooner again and every shot is a fan. */
    checkPhase3() {
        if (this.kind !== 'guardian' || !this.phase2 || this.phase3 || this.hp <= 0 || this.hp > this.maxHp * CONFIG.BOSS_P3_PCT) return;
        this.phase3 = true;
        this.fireInterval = attackCooldownMs(this.fireInterval, CONFIG.BOSS_P3_COOLDOWN_MULT);
        this.fireTimer = Math.min(this.fireTimer, this.fireInterval);
        this.phase2Cue(CONFIG.BOSS_P3_TINT, 220, 0.007);
    }

    /** Hover bosses: attacks come 22% sooner (never under the cooldown floor). */
    enterPhase2() {
        this.phase2 = true;
        this.fireInterval = attackCooldownMs(this.fireInterval, CONFIG.BOSS_P2_COOLDOWN_MULT);
        this.fireTimer = Math.min(this.fireTimer, this.fireInterval);
        this.phase2Cue(CONFIG.BOSS_P2_TINT);
    }

    /** The shared phase-2 cue: tint, glow, shockwave, shake, roar and the boss-bar colour. */
    phase2Cue(color, shakeMs = 160, shakeIntensity = 0.005) {
        const scene = this.scene;
        this.color = color;
        if (this.skin && !this.skin.phase2) this.skin.baseTint = color; // a _p2 sheet replaces the tint
        this.skin?.sprite?.preFX?.addGlow(color, 4); // WebGL only; the guard skips it on canvas
        scene.vfx?.shockwave(this.sprite.x, this.sprite.y);
        scene.cameras?.main?.shake(shakeMs, shakeIntensity);
        audio.playBossEnrage();
        scene.events.emit('boss-enrage', { name: this.name, color });
    }

    takeHit(_fromX, _direction, damage = 1) {
        if (this.dead) return null;
        const now = performance.now();
        if (now < this.invincibleUntil) return null;

        this.invincibleUntil = now + 100;
        this.flashUntil = now + 80;
        this.sprite.setFillStyle(0xffffff);
        this.hp = Math.max(0, this.hp - damage);
        this.scene.events.emit('boss-hp', this.hp, this.maxHp);

        if (this.hp <= 0) {
            this.dead = true;
            return 'kill';
        }
        this.checkPhase2();
        return 'hit';
    }

    cleanup() {
        if (this.sprite && this.sprite.active) this.sprite.destroy();
    }
}

const PHANTOM_ACTIONS = ['dash', 'spread', 'teleport'];
// Phase 2: a five-step chain (two dashes, two spreads, one blink).
const PHANTOM_ACTIONS_P2 = ['dash', 'spread', 'dash', 'teleport', 'spread'];

/**
 * Chronos Phantom (wave 20). Extends BossEnemy so it shares the boss health
 * events, hit handling and kill path, but it walks the ground with gravity and
 * platform colliders instead of hovering. Loop:
 *   stalk -> telegraph (orange) -> one action -> recover -> stalk ...
 * Actions cycle in order: dash (fast leap with cyan afterimages, contact
 * damage), spread (three parryable shots, fromBoss: true), teleport (behind the
 * player, x clamped to the arena, feet snapped to a surface top).
 * All timers use world time, so hit-stop freezes it.
 */
export class PhantomEnemy extends BossEnemy {
    constructor(scene, x, y, onShotFired, opts = {}) {
        super(scene, x, y, onShotFired, {
            ...opts,
            name: opts.name ?? CONFIG.PHANTOM_NAME,
            tint: opts.tint ?? CONFIG.PHANTOM_TINT,
            hp: opts.hp ?? CONFIG.PHANTOM_BASE_HP,
        });
        this.kind = 'phantom';
        this.hovers = false;

        this.width = Math.round(CONFIG.BOSS_WIDTH * CONFIG.PHANTOM_SCALE);
        this.height = Math.round(CONFIG.BOSS_HEIGHT * CONFIG.PHANTOM_SCALE);
        const s = this.sprite;
        s.setSize(this.width, this.height);
        s.body.setSize(this.width, this.height, true);
        s.body.setAllowGravity(true);
        s.body.setMaxVelocity(2000, 2000);

        this.state = 'stalk';
        this.stateTimer = CONFIG.PHANTOM_STALK_MS;
        // Per instance so a Warden can dash with its own numbers (wardens.js).
        this.dashSpeed = CONFIG.PHANTOM_DASH_SPEED;
        this.dashDamage = CONFIG.PHANTOM_DASH_DAMAGE;
        this.actionIndex = 0;
        this.actionLog = [];
        this.dashDir = 1;
        this.ghostTimer = 0;
        this.ghosts = [];
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const body = this.sprite.body;
        const dt = this.worldDelta(delta);
        const now = performance.now();

        if (now < this.flashUntil) this.sprite.setFillStyle(0xffffff);
        else if (this.state === 'telegraph') this.sprite.setFillStyle(0xffaa22);
        else this.sprite.setFillStyle(this.color);

        const dx = player.sprite.x - this.sprite.x;
        this.stateTimer -= dt;

        switch (this.state) {
            case 'stalk': {
                this.facing = Math.sign(dx) || this.facing;
                body.setVelocityX(Math.abs(dx) > 90 ? this.facing * CONFIG.PHANTOM_STALK_SPEED : 0);
                if (this.stateTimer <= 0) {
                    this.state = 'telegraph';
                    this.stateTimer = CONFIG.PHANTOM_TELEGRAPH_MS;
                }
                break;
            }
            case 'telegraph': {
                body.setVelocityX(0);
                this.facing = Math.sign(dx) || this.facing;
                if (this.stateTimer <= 0) this.performAction(player);
                break;
            }
            case 'dash': {
                body.setVelocityX(this.dashDir * this.dashSpeed);
                this.ghostTimer -= dt;
                if (this.ghostTimer <= 0) {
                    this.spawnGhost();
                    this.ghostTimer = CONFIG.PHANTOM_GHOST_INTERVAL_MS;
                }
                if (rectsOverlap(this.getRect(), playerRect(player))) {
                    player.takeDamage(this.dashDamage, this.sprite.x, 'melee', this);
                }
                const hitWall = (this.dashDir < 0 && body.blocked.left) || (this.dashDir > 0 && body.blocked.right);
                if (this.stateTimer <= 0 || hitWall) this.startRecover();
                break;
            }
            case 'recover': {
                body.setVelocityX(0);
                if (this.stateTimer <= 0) {
                    this.state = 'stalk';
                    this.stateTimer = CONFIG.PHANTOM_STALK_MS * (this.phase2 ? CONFIG.BOSS_P2_COOLDOWN_MULT : 1);
                }
                break;
            }
        }
    }

    /** Phase 2: the chain restarts from the dash; stalk 1100 -> 858 ms, recover 600 -> 450 ms. */
    enterPhase2() {
        this.phase2 = true;
        this.actionIndex = 0;
        this.phase2Cue(CONFIG.BOSS_P2_TINT);
    }

    performAction(player) {
        const list = this.phase2 ? PHANTOM_ACTIONS_P2 : PHANTOM_ACTIONS;
        const action = list[this.actionIndex % list.length];
        this.actionIndex++;
        this.actionLog.push(action);
        if (action === 'dash') {
            this.state = 'dash';
            this.stateTimer = CONFIG.PHANTOM_DASH_MS;
            this.dashDir = Math.sign(player.sprite.x - this.sprite.x) || this.facing;
            this.facing = this.dashDir;
            this.ghostTimer = 0;
            return;
        }
        if (action === 'spread') this.fireSpread(player);
        else this.teleportBehind(player);
        this.startRecover();
    }

    startRecover() {
        this.state = 'recover';
        this.stateTimer = attackCooldownMs(CONFIG.PHANTOM_RECOVER_MS, this.phase2 ? CONFIG.BOSS_P2_RECOVER_MULT : 1);
        this.sprite.body.setVelocityX(0);
    }

    getRect() {
        return {
            x: this.sprite.x - this.width / 2,
            y: this.sprite.y - this.height / 2,
            w: this.width,
            h: this.height,
        };
    }

    /** Three shots (five in phase 2) fanned around the player's position; parries send them back. */
    fireSpread(player) {
        const ox = this.sprite.x;
        const oy = this.sprite.y - this.height * 0.15;
        const base = Math.atan2(player.sprite.y - oy, player.sprite.x - ox);
        for (const k of this.phase2 ? [-2, -1, 0, 1, 2] : [-1, 0, 1]) {
            const a = base + k * CONFIG.PHANTOM_SPREAD_ANGLE;
            const shot = new Bullet(
                this.scene,
                ox + Math.cos(a) * 40,
                oy + Math.sin(a) * 40,
                Math.cos(a) * CONFIG.PHANTOM_SHOT_SPEED,
                Math.sin(a) * CONFIG.PHANTOM_SHOT_SPEED,
                { size: CONFIG.BOSS_SHOT_SIZE, color: CONFIG.PHANTOM_SHOT_COLOR, fromBoss: true, damage: CONFIG.BOSS_SHOT_DAMAGE, owner: this }
            );
            this.onShotFired?.(shot);
        }
    }

    /**
     * Blinks to PHANTOM_TELEPORT_OFFSET behind the player (opposite their facing).
     * x is clamped to [margin, WORLD_WIDTH - margin]; the feet land on the highest
     * surface at or below the player's feet, so it never ends up inside the floor
     * or a platform. Returns the new { x, y } (centre).
     */
    teleportBehind(player, offset = CONFIG.PHANTOM_TELEPORT_OFFSET) {
        const behind = player.facing < 0 ? 1 : -1;
        const targetX = player.sprite.x + behind * offset;
        const m = CONFIG.PHANTOM_TELEPORT_MARGIN;
        const safeX = Math.max(m, Math.min(targetX, CONFIG.WORLD_WIDTH - m));
        const feetY = player.sprite.y + CONFIG.PLAYER_HEIGHT / 2;
        const arena = this.scene.arena;
        const top = arena ? arena.surfaceTopAt(safeX, feetY) : CONFIG.GROUND_TOP;
        const y = top - this.height / 2 - 1;

        const vfx = this.scene.vfx;
        if (vfx) vfx.shardBurst(this.sprite.x, this.sprite.y, this.color, 10);
        this.sprite.body.reset(safeX, y);
        if (vfx) vfx.shardBurst(safeX, y, CONFIG.PHANTOM_GHOST_TINT, 10);
        this.facing = Math.sign(player.sprite.x - safeX) || -behind;
        audio.playTeleport();
        return { x: safeX, y };
    }

    // Cyan copy of the current pose that fades over PHANTOM_GHOST_MS (tweens follow
    // tweens.timeScale, so the trail freezes in hit-stop).
    spawnGhost() {
        const scene = this.scene;
        const src = this.skin && this.skin.sprite && this.skin.sprite.active ? this.skin.sprite : null;
        const ghost = src && src.texture.key !== '__MISSING'
            ? scene.add.image(src.x, src.y, src.texture.key, src.frame.name)
                .setOrigin(src.originX, src.originY)
                .setScale(src.scaleX, src.scaleY)
                .setFlipX(src.flipX)
                .setTintFill(CONFIG.PHANTOM_GHOST_TINT)
            : scene.add.rectangle(this.sprite.x, this.sprite.y, this.width, this.height, CONFIG.PHANTOM_GHOST_TINT);
        ghost.setDepth(9).setAlpha(0.5);
        this.ghosts.push(ghost);
        scene.tweens.add({
            targets: ghost,
            alpha: 0,
            duration: CONFIG.PHANTOM_GHOST_MS,
            onComplete: () => {
                ghost.destroy();
                this.ghosts = this.ghosts.filter((g) => g !== ghost);
            },
        });
    }

    cleanup() {
        for (const g of this.ghosts) {
            this.scene.tweens.killTweensOf(g);
            if (g.active) g.destroy();
        }
        this.ghosts = [];
        super.cleanup();
    }
}

const VANCE_ACTIONS = ['lunge', 'volley', 'teleport'];
// Enraged: a five-step chain, the lunge and the volley each twice.
const VANCE_ACTIONS_P2 = ['lunge', 'volley', 'teleport', 'lunge', 'volley'];

/**
 * Dr. Vance (wave 30, the final boss). Extends BossEnemy like the Phantom, so it
 * shares the boss health events, hit handling and kill path, but it is grounded
 * (gravity + platform colliders). Loop: stalk -> telegraph (orange) -> action ->
 * recover -> stalk. Phase 1 cycles lunge -> volley. At VANCE_ENRAGE_PCT HP he
 * enrages once (invulnerable roar, red tint, faster timers), then cycles
 * lunge -> volley -> teleport:
 *   lunge    fast horizontal dash with contact damage; a cut mid-lunge parries it
 *            (the lunge stops and he staggers).
 *   volley   a fan of parryable boss shots (fromBoss: true), wider when enraged.
 *   teleport blinks behind the player, feet snapped to a surface.
 * x always stays in [VANCE_MARGIN, WORLD_WIDTH - VANCE_MARGIN] and his feet never
 * sink below GROUND_TOP. Timers use world time (hit-stop freezes them).
 */
export class VanceBoss extends BossEnemy {
    constructor(scene, x, y, onShotFired, opts = {}) {
        super(scene, x, y, onShotFired, {
            ...opts,
            name: opts.name ?? CONFIG.VANCE_NAME,
            tint: opts.tint ?? CONFIG.VANCE_TINT,
            hp: opts.hp ?? CONFIG.VANCE_HP,
        });
        this.kind = 'vance';
        this.hovers = false;

        this.width = Math.round(CONFIG.BOSS_WIDTH * CONFIG.VANCE_SCALE);
        this.height = Math.round(CONFIG.BOSS_HEIGHT * CONFIG.VANCE_SCALE);
        const s = this.sprite;
        s.setSize(this.width, this.height);
        s.body.setSize(this.width, this.height, true);
        s.body.setAllowGravity(true);
        s.body.setMaxVelocity(2000, 2000);

        this.enraged = false;
        this.canPhase2 = true;
        this.state = 'stalk';
        this.stateTimer = CONFIG.VANCE_STALK_MS;
        this.actionIndex = 0;
        this.actionLog = [];
        this.lungeDir = 1;
        this.ghostTimer = 0;
        this.ghosts = [];
        this.clampToArena();
    }

    /** Phase 1: lunge, volley. Enraged: lunge, volley, teleport. */
    actions() {
        return this.enraged ? VANCE_ACTIONS_P2 : VANCE_ACTIONS.slice(0, 2);
    }

    timeMult() {
        return this.enraged ? CONFIG.VANCE_ENRAGE_TIME_MULT : 1;
    }

    moveMult() {
        return this.enraged ? CONFIG.VANCE_ENRAGE_SPEED_MULT : 1;
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const body = this.sprite.body;
        const dt = this.worldDelta(delta);
        const now = performance.now();

        if (now < this.flashUntil) this.sprite.setFillStyle(0xffffff);
        else if (this.state === 'telegraph' || this.state === 'enrage') this.sprite.setFillStyle(0xffaa22);
        else this.sprite.setFillStyle(this.color);

        const dx = player.sprite.x - this.sprite.x;
        this.stateTimer -= dt;

        switch (this.state) {
            case 'stalk': {
                this.facing = Math.sign(dx) || this.facing;
                body.setVelocityX(Math.abs(dx) > 110 ? this.facing * CONFIG.VANCE_STALK_SPEED * this.moveMult() : 0);
                if (this.stateTimer <= 0) {
                    this.state = 'telegraph';
                    this.stateTimer = telegraphMs(CONFIG.VANCE_TELEGRAPH_MS * this.timeMult());
                }
                break;
            }
            case 'telegraph': {
                body.setVelocityX(0);
                this.facing = Math.sign(dx) || this.facing;
                if (this.stateTimer <= 0) this.performAction(player);
                break;
            }
            case 'lunge': {
                body.setVelocityX(this.lungeDir * CONFIG.VANCE_LUNGE_SPEED * this.moveMult());
                this.ghostTimer -= dt;
                if (this.ghostTimer <= 0) {
                    this.spawnGhost();
                    this.ghostTimer = CONFIG.PHANTOM_GHOST_INTERVAL_MS;
                }
                if (rectsOverlap(this.getRect(), playerRect(player))) {
                    player.takeDamage(CONFIG.VANCE_LUNGE_DAMAGE, this.sprite.x, 'melee', this);
                }
                const m = CONFIG.VANCE_MARGIN;
                const atEdge = (this.lungeDir < 0 && this.sprite.x <= m)
                    || (this.lungeDir > 0 && this.sprite.x >= CONFIG.WORLD_WIDTH - m);
                const hitWall = (this.lungeDir < 0 && body.blocked.left) || (this.lungeDir > 0 && body.blocked.right);
                if (this.stateTimer <= 0 || atEdge || hitWall) this.startRecover();
                break;
            }
            case 'enrage': {
                body.setVelocityX(0);
                if (this.stateTimer <= 0) this.startRecover();
                break;
            }
            case 'recover':
            case 'stagger': {
                body.setVelocityX(0);
                if (this.stateTimer <= 0) {
                    this.state = 'stalk';
                    this.stateTimer = CONFIG.VANCE_STALK_MS * this.timeMult();
                }
                break;
            }
        }
        this.clampToArena();
    }

    performAction(player) {
        const list = this.actions();
        const action = list[this.actionIndex % list.length];
        this.actionIndex++;
        this.actionLog.push(action);
        if (action === 'lunge') {
            this.state = 'lunge';
            this.stateTimer = CONFIG.VANCE_LUNGE_MS;
            this.lungeDir = Math.sign(player.sprite.x - this.sprite.x) || this.facing;
            this.facing = this.lungeDir;
            this.ghostTimer = 0;
            return;
        }
        if (action === 'volley') this.fireVolley(player);
        else this.teleportBehind(player);
        this.startRecover();
    }

    startRecover(ms = CONFIG.VANCE_RECOVER_MS * this.timeMult(), state = 'recover') {
        this.state = state;
        this.stateTimer = ms;
        this.sprite.body.setVelocityX(0);
    }

    get phasePct() { return CONFIG.VANCE_ENRAGE_PCT; }

    enterPhase2() { this.startEnrage(); }

    /** Once, at VANCE_ENRAGE_PCT HP: a short invulnerable roar, then phase 2. */
    startEnrage() {
        if (this.enraged) return;
        this.enraged = true;
        this.phase2 = true;
        this.actionIndex = 0; // phase 2 starts its cycle from the lunge
        this.actionLog.push('enrage');
        this.startRecover(CONFIG.VANCE_ENRAGE_MS, 'enrage');
        this.phase2Cue(CONFIG.VANCE_ENRAGE_TINT, 220, 0.006);
    }

    takeHit(fromX, direction, damage = 1) {
        if (this.dead || this.state === 'enrage') return null;
        const wasLunging = this.state === 'lunge';
        const res = super.takeHit(fromX, direction, damage); // may start the enrage (BossEnemy.checkPhase2)
        if (res !== 'hit') return res;
        if (wasLunging && this.state !== 'enrage') this.startRecover(CONFIG.VANCE_STAGGER_MS, 'stagger'); // parried
        return res;
    }

    getRect() {
        return {
            x: this.sprite.x - this.width / 2,
            y: this.sprite.y - this.height / 2,
            w: this.width,
            h: this.height,
        };
    }

    /** A fan of parryable shots centred on the player; parries send them back at him. */
    fireVolley(player) {
        const n = this.enraged ? CONFIG.VANCE_VOLLEY_SHOTS_ENRAGED : CONFIG.VANCE_VOLLEY_SHOTS;
        const ox = this.sprite.x;
        const oy = this.sprite.y - this.height * 0.15;
        const base = Math.atan2(player.sprite.y - oy, player.sprite.x - ox);
        for (let i = 0; i < n; i++) {
            const a = base + (i - (n - 1) / 2) * CONFIG.VANCE_VOLLEY_SPREAD;
            const shot = new Bullet(
                this.scene,
                ox + Math.cos(a) * 44,
                oy + Math.sin(a) * 44,
                Math.cos(a) * CONFIG.VANCE_SHOT_SPEED,
                Math.sin(a) * CONFIG.VANCE_SHOT_SPEED,
                { size: CONFIG.BOSS_SHOT_SIZE, color: CONFIG.VANCE_SHOT_COLOR, fromBoss: true, damage: CONFIG.BOSS_SHOT_DAMAGE, owner: this }
            );
            this.onShotFired?.(shot);
        }
    }

    /**
     * Blinks VANCE_TELEPORT_OFFSET behind the player, x clamped to the arena margin,
     * feet on the highest surface at or below the player's feet. Returns { x, y }.
     */
    teleportBehind(player) {
        const behind = player.facing < 0 ? 1 : -1;
        const m = CONFIG.VANCE_MARGIN;
        const x = Math.max(m, Math.min(player.sprite.x + behind * CONFIG.VANCE_TELEPORT_OFFSET, CONFIG.WORLD_WIDTH - m));
        const feetY = player.sprite.y + CONFIG.PLAYER_HEIGHT / 2;
        const arena = this.scene.arena;
        const top = arena ? arena.surfaceTopAt(x, feetY) : CONFIG.GROUND_TOP;
        const y = top - this.height / 2 - 1;
        const vfx = this.scene.vfx;
        if (vfx) vfx.shardBurst(this.sprite.x, this.sprite.y, this.color, 12);
        this.sprite.body.reset(x, y);
        if (vfx) vfx.shardBurst(x, y, CONFIG.PHANTOM_GHOST_TINT, 12);
        this.facing = Math.sign(player.sprite.x - x) || -behind;
        audio.playTeleport();
        return { x, y };
    }

    /** Keeps him inside the arena margin and never below the floor. */
    clampToArena() {
        const s = this.sprite;
        const m = CONFIG.VANCE_MARGIN;
        const maxX = CONFIG.WORLD_WIDTH - m;
        const groundY = CONFIG.GROUND_TOP - this.height / 2;
        if (s.x < m || s.x > maxX || s.y > groundY + 0.5) {
            s.body.reset(Math.max(m, Math.min(s.x, maxX)), Math.min(s.y, groundY));
        }
    }

    cleanup() {
        for (const g of this.ghosts) {
            this.scene.tweens.killTweensOf(g);
            if (g.active) g.destroy();
        }
        this.ghosts = [];
        BossEnemy.prototype.cleanup.call(this);
    }
}
// Same cyan afterimage trail as the Phantom's dash.
VanceBoss.prototype.spawnGhost = PhantomEnemy.prototype.spawnGhost;

// Converts a frame delta to world time: frozen in hit-stop.
function worldDeltaOf(scene, delta) {
    const world = scene.physics.world;
    return world.isPaused ? 0 : delta / world.timeScale;
}

function playerRect(player) {
    return {
        x: player.sprite.x - CONFIG.PLAYER_WIDTH / 2,
        y: player.sprite.y - CONFIG.PLAYER_HEIGHT / 2,
        w: CONFIG.PLAYER_WIDTH,
        h: CONFIG.PLAYER_HEIGHT,
    };
}

function randomDiveCooldown() {
    const min = CONFIG.DRONE_DIVE_COOLDOWN_MIN;
    return min + rand() * (CONFIG.DRONE_DIVE_COOLDOWN_MAX - min);
}

/**
 * Flying drone. No gravity and no platform colliders, so it can never get stuck.
 *   hover     -> sways on a sine wave around the player's X at DRONE_HOVER_Y
 *   telegraph -> stops and flashes orange (DRONE_TELEGRAPH_MS)
 *   dive      -> flies straight at where the player was, deals contact damage
 *   recover   -> climbs back to DRONE_HOVER_Y, then hovers again
 * Its centre is clamped to DRONE_FLOOR_Y, so a dive never goes through the floor.
 */
export class DroneEnemy {
    constructor(scene, x, y) {
        this.scene = scene;
        this.type = 'drone';
        this.color = CONFIG.DRONE_TINT;
        this.width = CONFIG.DRONE_WIDTH;
        this.height = CONFIG.DRONE_HEIGHT;
        this.hp = CONFIG.DRONE_HP;
        this.dead = false;
        this.speedMult = 1; // elites move faster
        this.hovers = true;

        this.state = 'hover';
        this.stateTimer = 0;
        this.diveTimer = randomDiveCooldown();
        this.swayTime = rand() * Math.PI * 2; // drones in one wave sway out of step
        this.facing = 1;
        this.diveDist = 0;
        this.diveStart = null;
        this.flashUntil = 0;
        this.invincibleUntil = 0;

        this.sprite = scene.add.rectangle(x, y, this.width, this.height, this.color);
        this.sprite.setDepth(10);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setAllowGravity(false);
        this.sprite.body.setCollideWorldBounds(true);
        this.sprite.body.setMaxVelocity(2000, 2000);
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const body = this.sprite.body;
        const dt = worldDeltaOf(this.scene, delta);
        const now = performance.now();

        if (now < this.flashUntil) this.sprite.setFillStyle(0xffffff);
        else if (this.state === 'telegraph') this.sprite.setFillStyle(0xffaa22);
        else this.sprite.setFillStyle(this.color);

        // Floor guard: whatever happened (knockback, a long frame), stay above the ground.
        if (this.sprite.y > CONFIG.DRONE_FLOOR_Y) {
            body.reset(this.sprite.x, CONFIG.DRONE_FLOOR_Y);
            if (this.state === 'dive') this.startRecover();
        }

        this.stateTimer -= dt;

        switch (this.state) {
            case 'hover': {
                this.swayTime += (dt / 1000) * CONFIG.DRONE_SWAY_RATE;
                const targetX = Phaser.Math.Clamp(
                    player.sprite.x + Math.sin(this.swayTime) * CONFIG.DRONE_SWAY_X,
                    CONFIG.DRONE_MIN_X,
                    CONFIG.DRONE_MAX_X
                );
                const vx = Phaser.Math.Clamp(
                    (targetX - this.sprite.x) * 3,
                    -CONFIG.DRONE_SPEED * this.speedMult,
                    CONFIG.DRONE_SPEED * this.speedMult
                );
                const targetY = CONFIG.DRONE_HOVER_Y + Math.sin(this.swayTime * 2) * 6;
                body.setVelocity(vx, (targetY - this.sprite.y) * 6);
                this.facing = Math.sign(player.sprite.x - this.sprite.x) || this.facing;

                this.diveTimer -= dt;
                if (this.diveTimer <= 0 && player.sprite.y > this.sprite.y) {
                    this.state = 'telegraph';
                    this.stateTimer = CONFIG.DRONE_TELEGRAPH_MS;
                    body.setVelocity(0, 0);
                }
                break;
            }
            case 'telegraph': {
                body.setVelocity(0, 0);
                if (this.stateTimer <= 0) this.startDive(player);
                break;
            }
            case 'dive': {
                if (rectsOverlap(this.getRect(), playerRect(player))) {
                    player.takeDamage(CONFIG.DRONE_DAMAGE, this.sprite.x, 'melee', this);
                }
                const travelled = Math.hypot(
                    this.sprite.x - this.diveStart.x,
                    this.sprite.y - this.diveStart.y
                );
                const hitFloor = this.sprite.y >= CONFIG.DRONE_FLOOR_Y - 2;
                if (travelled >= this.diveDist || hitFloor || this.stateTimer <= 0) {
                    this.startRecover();
                }
                break;
            }
            case 'recover': {
                // Climb straight up at a steady speed and bleed off sideways motion.
                body.setVelocity(body.velocity.x * 0.9, -CONFIG.DRONE_RISE_SPEED * this.speedMult);
                if (this.sprite.y <= CONFIG.DRONE_HOVER_Y + 8) {
                    this.state = 'hover';
                    this.diveTimer = attackCooldownMs(randomDiveCooldown(), this.cooldownMult);
                }
                break;
            }
        }
    }

    startDive(player) {
        const tx = Phaser.Math.Clamp(player.sprite.x, CONFIG.DRONE_MIN_X, CONFIG.DRONE_MAX_X);
        const ty = Math.min(player.sprite.y, CONFIG.DRONE_FLOOR_Y);
        const dx = tx - this.sprite.x;
        const dy = ty - this.sprite.y;
        const len = Math.hypot(dx, dy) || 1;
        this.state = 'dive';
        this.stateTimer = CONFIG.DRONE_DIVE_MAX_MS;
        this.diveStart = { x: this.sprite.x, y: this.sprite.y };
        this.diveDist = len;
        this.facing = Math.sign(dx) || this.facing;
        this.sprite.body.setVelocity(
            (dx / len) * CONFIG.DRONE_DIVE_SPEED * this.speedMult,
            (dy / len) * CONFIG.DRONE_DIVE_SPEED * this.speedMult
        );
    }

    startRecover() {
        this.state = 'recover';
        this.stateTimer = 0;
    }

    getRect() {
        return {
            x: this.sprite.x - this.width / 2,
            y: this.sprite.y - this.height / 2,
            w: this.width,
            h: this.height,
        };
    }

    takeHit(_fromX, direction, damage = 1) {
        if (this.dead) return null;
        const now = performance.now();
        if (now < this.invincibleUntil) return null;

        this.invincibleUntil = now + 100;
        this.flashUntil = now + 80;
        this.sprite.setFillStyle(0xffffff);
        this.hp -= damage;

        // A cut mid-attack knocks it off course and sends it back up.
        if (this.state === 'telegraph' || this.state === 'dive') this.startRecover();
        this.sprite.body.setVelocityX(direction * CONFIG.SLASH_KNOCKBACK);

        if (this.hp <= 0) {
            this.dead = true;
            return 'kill';
        }
        return 'hit';
    }

    cleanup() {
        if (this.sprite && this.sprite.active) this.sprite.destroy();
    }
}

/**
 * Armoured ground turret. Creeps toward the player at TURRET_SPEED (holding at
 * TURRET_KEEP_DIST) and every TURRET_FIRE_INTERVAL_MS winds up for
 * TURRET_CHARGE_MS (orange) and fires a 2x, half-speed bullet at the player.
 * The shot is a normal Bullet, so the player's slash deflects it like any other.
 * Cuts don't interrupt the wind-up and barely push it back.
 */
export class TurretEnemy {
    constructor(scene, x, y, onBulletFired) {
        this.scene = scene;
        this.onBulletFired = onBulletFired;
        this.type = 'turret';
        this.color = CONFIG.TURRET_TINT;
        this.width = CONFIG.TURRET_WIDTH;
        this.height = CONFIG.TURRET_HEIGHT;
        this.hp = CONFIG.TURRET_HP;
        this.dead = false;
        this.speedMult = 1; // elites move faster
        this.projSpeedMult = 1;

        this.state = 'advance'; // 'advance' | 'charge'
        this.fireTimer = CONFIG.TURRET_FIRE_INTERVAL_MS;
        this.facing = 1;
        this.flashUntil = 0;
        this.invincibleUntil = 0;

        this.sprite = scene.add.rectangle(x, y, this.width, this.height, this.color);
        this.sprite.setDepth(10);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setCollideWorldBounds(true);
        this.sprite.body.setMaxVelocity(2000, 2000);
        this.sprite.body.setDragX(900);
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const body = this.sprite.body;
        const dt = worldDeltaOf(this.scene, delta);
        const now = performance.now();

        if (now < this.flashUntil) this.sprite.setFillStyle(0xffffff);
        else if (this.state === 'charge') this.sprite.setFillStyle(0xffaa22);
        else this.sprite.setFillStyle(this.color);

        const dx = player.sprite.x - this.sprite.x;
        this.facing = Math.sign(dx) || this.facing;

        this.fireTimer -= dt;
        this.state = this.fireTimer <= CONFIG.TURRET_CHARGE_MS ? 'charge' : 'advance';

        // Creep forward between shots; plant its feet while charging.
        // Far away in the wide arena it rolls up three times faster.
        const creep = CONFIG.TURRET_SPEED * this.speedMult * (Math.abs(dx) > 800 ? 3 : 1);
        if (this.state === 'advance' && Math.abs(dx) > CONFIG.TURRET_KEEP_DIST) {
            body.setVelocityX(this.facing * creep);
        } else if (Math.abs(body.velocity.x) <= creep) {
            body.setVelocityX(0); // leave knockback to the drag
        }

        if (this.fireTimer <= 0) {
            this.fire(player);
            this.fireTimer += attackCooldownMs(CONFIG.TURRET_FIRE_INTERVAL_MS, this.cooldownMult);
            this.state = 'advance';
        }
    }

    fire(player) {
        // Fires from chest height so on flat ground the shot arrives at slash height.
        const ox = this.sprite.x + this.facing * (this.width / 2 + 6);
        const oy = this.sprite.y - this.height * 0.1;
        const dx = player.sprite.x - ox;
        const dy = player.sprite.y - oy;
        const len = Math.hypot(dx, dy) || 1;
        const speed = CONFIG.BULLET_SPEED * CONFIG.TURRET_SHOT_SPEED_MULT * this.projSpeedMult;
        const shot = new Bullet(this.scene, ox, oy, (dx / len) * speed, (dy / len) * speed, {
            size: CONFIG.BULLET_SIZE * CONFIG.TURRET_SHOT_SIZE_MULT,
            color: CONFIG.TURRET_SHOT_COLOR,
            damage: CONFIG.TURRET_SHOT_DAMAGE,
            owner: this,
        });
        this.onBulletFired?.(shot);
    }

    takeHit(_fromX, direction, damage = 1) {
        if (this.dead) return null;
        const now = performance.now();
        if (now < this.invincibleUntil) return null;

        this.invincibleUntil = now + 100;
        this.flashUntil = now + 80;
        this.sprite.setFillStyle(0xffffff);
        this.sprite.body.setVelocityX(direction * CONFIG.TURRET_KNOCKBACK);
        this.hp -= damage;

        if (this.hp <= 0) {
            this.dead = true;
            return 'kill';
        }
        return 'hit';
    }

    cleanup() {
        if (this.sprite && this.sprite.active) this.sprite.destroy();
    }
}

/**
 * Turns a freshly spawned non-boss enemy into an Elite: ELITE_SCALE bigger
 * hitbox, ELITE_HP_MULT health and ELITE_SPEED_MULT speed. The skin tint, aura
 * and the 3x shard drop are handled by the GameScene (it reads `elite`).
 */
export function applyElite(enemy) {
    if (enemy.type === 'boss' || enemy.elite) return enemy;
    enemy.elite = true;
    enemy.hp *= CONFIG.ELITE_HP_MULT;
    enemy.speedMult *= CONFIG.ELITE_SPEED_MULT;
    return resizeEnemy(enemy, CONFIG.ELITE_SCALE);
}

/** Scales an enemy's hitbox by `f`, feet kept where they were. */
export function resizeEnemy(enemy, f) {
    const oldH = enemy.height;
    enemy.width = Math.round(enemy.width * f);
    enemy.height = Math.round(enemy.height * f);
    const s = enemy.sprite;
    s.y -= (enemy.height - oldH) / 2;
    s.setSize(enemy.width, enemy.height);
    s.body.setSize(enemy.width, enemy.height, true);
    return enemy;
}

/**
 * An Elite's modifier (CONFIG.ELITE_MODIFIERS), on top of applyElite. A shielded
 * Elite's shieldHp soaks damage first; EMP sets it to 0 (AbilitySystem), and
 * tickEliteShield refills it after ELITE_SHIELD_REGEN_MS without a hit. An Aegis
 * already carries a shield, so it turns armored instead.
 */
export function applyEliteModifier(enemy, mod) {
    if (mod === 'shielded' && typeof enemy.shieldHp === 'number') mod = 'armored';
    enemy.eliteMod = mod;
    if (mod === 'swift') enemy.speedMult *= 1.3;
    if (mod === 'armored') {
        enemy.hp = Math.round(enemy.hp * 1.5);
        if (typeof enemy.maxHp === 'number') enemy.maxHp = Math.round(enemy.maxHp * 1.5);
        enemy.speedMult *= 0.8;
    }
    if (mod === 'shielded') {
        enemy.shieldMax = Math.max(1, Math.round(enemy.hp * CONFIG.ELITE_SHIELD_FRAC));
        enemy.shieldHp = enemy.shieldMax;
        enemy.shieldIdleMs = 0;
        const takeHit = enemy.takeHit.bind(enemy);
        enemy.takeHit = (fromX, dir, damage = 1) => {
            if (enemy.dead) return null;
            enemy.shieldIdleMs = 0;
            const soaked = Math.min(enemy.shieldHp, damage);
            enemy.shieldHp -= soaked;
            return takeHit(fromX, dir, damage - soaked);
        };
    }
    return enemy;
}

/** Refills a shielded Elite's shield once it has gone ELITE_SHIELD_REGEN_MS without a hit. */
export function tickEliteShield(enemy, deltaMs) {
    if (!enemy.shieldMax || enemy.shieldHp >= enemy.shieldMax) return;
    enemy.shieldIdleMs += deltaMs;
    if (enemy.shieldIdleMs >= CONFIG.ELITE_SHIELD_REGEN_MS) enemy.shieldHp = enemy.shieldMax;
}

/** HP multiplier for a regular enemy on waveIndex n: waveDifficulty x the onboarding hpScale x ENEMY_HP_MULT. */
export function waveHpMult(n) {
    const p = waveParams(n + 1);
    return p.difficulty * p.hpScale * ENEMY_HP_MULT;
}

/** Scaled HP: rounded up (never below 1), so onboarding never takes a hit off a 2-HP enemy. */
const scaleHp = (hp, mult) => Math.max(1, Math.ceil(hp * mult - 1e-9));

/**
 * Wave scaling for a regular enemy, n = waveIndex (src/waves.js tiers): HP by
 * waveHpMult (x0.6 on waves 1-4), speed by waveSpeedMult and attack cooldowns by the
 * band's cooldownMult (attackCooldownMs keeps the floor) and shot speed by
 * projectileMult. Returns the damage multiplier (waveDamageMult).
 */
export function scaleForWave(enemy, n) {
    const p = waveParams(n + 1);
    const mult = waveHpMult(n);
    enemy.hp = scaleHp(enemy.hp, mult);
    if (typeof enemy.maxHp === 'number') enemy.maxHp = scaleHp(enemy.maxHp, mult);
    if (typeof enemy.speedMult === 'number') enemy.speedMult *= p.speedMult;
    enemy.cooldownMult = p.cooldownMult;
    enemy.projSpeedMult = p.projectileMult;
    return p.damageMult;
}
