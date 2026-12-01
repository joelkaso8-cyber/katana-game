// Enemy archetypes (Phase T). Five newer enemies that mix into normal waves from
// wave 11 (GameScene.mixArchetypes). Each one telegraphs (its hitbox turns the
// telegraph orange, which the skin pulses) and has a counter:
//   stalker  shimmer, then blinks 40 px behind the hero and stabs   -> dash/jump away, or kill it mid-shimmer
//   aegis    shield blocks the front 120 degrees                     -> hit it from above (aerial) or from behind
//   brute    wind-up, then a ground ring rolls out both ways         -> jump it (a dash alone still gets hit)
//   sniper   laser sight (needs line of sight), then a rail shot     -> break line of sight, or dash out of the line
//   swarm    circles above head height, then dives                    -> only airborne cuts reach it
// They share the enemy interface the GameScene uses: sprite, width, height, hp,
// type, state, dead, hovers, speedMult, update(time, delta, player), takeHit(),
// cleanup(), plus guard() for shields and ground-slash immunity.
import { rand } from './systems/Rng.js';
import Phaser from 'phaser';
import { CONFIG } from './config.js';
import { Bullet } from './bullet.js';
import { audio } from './audio.js';
import { attackCooldownMs } from './waves.js';

const TELEGRAPH = 0xffaa22; // the skin pulses this colour (sprites.js)
const FLASH = 0xffffff;
const A = CONFIG.ARCHETYPES;

function rectOf(o, w, h) {
    return { x: o.sprite.x - w / 2, y: o.sprite.y - h / 2, w, h };
}
function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// Telegraph cue (audio.playTelegraph) each archetype plays as it enters 'telegraph'.
const TELEGRAPH_CUES = { stalker: 'stalker', aegis: 'emp', brute: 'brute', sniper: 'sniper', swarm: 'stalker' };

class Archetype {
    constructor(scene, x, y, type) {
        const d = A[type];
        this.scene = scene;
        this.def = d;
        this.type = type;
        this.color = d.color;
        this.width = d.w;
        this.height = d.h;
        this.hp = d.hp;
        this.dead = false;
        this.speedMult = 1;
        this.state = 'move';
        this.stateTimer = d.intervalMs ?? 900;
        this.facing = 1;
        this.flashUntil = 0;
        this.invincibleUntil = 0;
        this.hovers = false;
        this.fx = [];

        this.sprite = scene.add.rectangle(x, y, this.width, this.height, this.color).setDepth(10);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setCollideWorldBounds(true);
        this.sprite.body.setMaxVelocity(2000, 2000);
        this.sprite.body.setDragX(600);
    }

    setState(state, ms) {
        if (state === 'telegraph' && this.state !== 'telegraph') audio.playTelegraph(TELEGRAPH_CUES[this.type]);
        this.state = state;
        this.stateTimer = state === 'recover' ? attackCooldownMs(ms, this.cooldownMult) : ms;
    }

    paint() {
        const fill = performance.now() < this.flashUntil ? FLASH : this.state === 'telegraph' ? TELEGRAPH : this.color;
        this.sprite.setFillStyle(fill);
    }

    touches(player) {
        return overlap(rectOf(this, this.width, this.height), rectOf(player, CONFIG.PLAYER_WIDTH, CONFIG.PLAYER_HEIGHT));
    }

    /** Every hero still standing (bosses and archetypes target the nearest; hazards hit all). */
    heroes(player) {
        return this.scene.livePlayers ? this.scene.livePlayers() : [player];
    }

    takeHit(_fromX, direction, damage = 1) {
        if (this.dead) return null;
        const now = performance.now();
        if (now < this.invincibleUntil) return null;
        this.invincibleUntil = now + 100;
        this.flashUntil = now + 80;
        this.sprite.setFillStyle(FLASH);
        if (!this.hovers) this.sprite.body.setVelocityX(direction * CONFIG.SLASH_KNOCKBACK * 0.6);
        this.hp -= damage;
        this.onHit();
        if (this.hp <= 0) {
            this.dead = true;
            return 'kill';
        }
        return 'hit';
    }

    onHit() {}

    /** Shields / immunity: 'blocked', 'miss' or null (the hit lands). */
    guard() {
        return null;
    }

    cleanup() {
        for (const o of this.fx) if (o && o.active) o.destroy();
        this.fx = [];
        if (this.sprite && this.sprite.active) this.sprite.destroy();
    }
}

// ---------------------------------------------------------------- BLINK STALKER

export class BlinkStalker extends Archetype {
    constructor(scene, x, y) {
        super(scene, x, y, 'stalker');
        this.shimmer = null;
        this.struck = false;
        this.blinkTo = null;
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const d = this.def;
        const body = this.sprite.body;
        const dx = player.sprite.x - this.sprite.x;
        this.stateTimer -= delta;
        if (this.shimmer) this.shimmer.setPosition(this.sprite.x, this.sprite.y);
        switch (this.state) {
            case 'move':
                this.facing = Math.sign(dx) || this.facing;
                body.setVelocityX(this.facing * d.speed * this.speedMult);
                if (this.stateTimer <= 0 && Math.abs(dx) < 700) this.startShimmer();
                break;
            case 'telegraph':
                body.setVelocityX(0);
                if (this.stateTimer <= 0) this.blink(player);
                break;
            case 'strike':
                body.setVelocityX(this.facing * d.strikeSpeed);
                if (!this.struck && this.touches(player)) {
                    this.struck = true;
                    player.takeDamage(d.damage, this.sprite.x, 'melee', this);
                }
                if (this.stateTimer <= 0) this.setState('recover', d.recoverMs);
                break;
            default: // recover
                body.setVelocityX(0);
                if (this.stateTimer <= 0) this.setState('move', d.intervalMs);
        }
        this.paint();
    }

    startShimmer() {
        this.setState('telegraph', this.def.shimmerMs);
        this.shimmer = this.scene.add.ellipse(this.sprite.x, this.sprite.y, this.width * 2, this.height * 1.4, 0xb46aff, 0.35).setDepth(9);
        this.scene.tweens.add({ targets: this.shimmer, alpha: 0.05, yoyo: true, repeat: -1, duration: 90 });
        this.fx.push(this.shimmer);
    }

    endShimmer() {
        if (this.shimmer) {
            this.scene.tweens.killTweensOf(this.shimmer);
            this.shimmer.destroy();
            this.shimmer = null;
        }
    }

    /** 40 px behind the hero (the side they are not facing), kept inside the arena. */
    blinkTarget(player) {
        const x = player.sprite.x - (player.facing || 1) * this.def.behind;
        return Phaser.Math.Clamp(x, 100, CONFIG.WORLD_WIDTH - 100);
    }

    blink(player) {
        this.endShimmer();
        const x = this.blinkTarget(player);
        const y = player.sprite.y + CONFIG.PLAYER_HEIGHT / 2 - this.height / 2;
        this.sprite.body.reset(x, y);
        this.blinkTo = { x, y };
        this.facing = Math.sign(player.sprite.x - x) || 1;
        this.struck = false;
        audio.playSpawn();
        this.setState('strike', this.def.strikeMs);
    }

    // Cut mid-shimmer: the blink fizzles.
    onHit() {
        if (this.state === 'telegraph' || this.state === 'strike') {
            this.endShimmer();
            this.setState('recover', this.def.recoverMs);
        }
    }
}

// ---------------------------------------------------------------- AEGIS GUARD

export class AegisGuard extends Archetype {
    constructor(scene, x, y) {
        super(scene, x, y, 'aegis');
        this.shieldHp = this.def.shieldHp;
        this.shield = scene.add.rectangle(x, y, 6, this.height + 8, 0x66e0ff, 0.85).setDepth(11);
        this.fx.push(this.shield);
        this.struck = false;
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const d = this.def;
        const body = this.sprite.body;
        const dx = player.sprite.x - this.sprite.x;
        const dy = player.sprite.y - this.sprite.y;
        this.stateTimer -= delta;
        if (this.state !== 'bash') this.facing = Math.sign(dx) || this.facing;
        switch (this.state) {
            case 'move':
                body.setVelocityX(this.facing * d.speed * this.speedMult);
                if (Math.abs(dx) < d.reach && Math.abs(dy) < 60 && this.stateTimer <= 0) this.setState('telegraph', d.telegraphMs);
                break;
            case 'telegraph':
                body.setVelocityX(0);
                if (this.stateTimer <= 0) {
                    this.struck = false;
                    this.setState('bash', d.bashMs);
                }
                break;
            case 'bash':
                body.setVelocityX(this.facing * d.bashSpeed);
                if (!this.struck && this.touches(player)) {
                    this.struck = true;
                    player.takeDamage(d.damage, this.sprite.x, 'melee', this);
                }
                if (this.stateTimer <= 0) this.setState('recover', d.recoverMs);
                break;
            default:
                body.setVelocityX(0);
                if (this.stateTimer <= 0) this.setState('move', 300);
        }
        this.shield
            .setPosition(this.sprite.x + this.facing * (this.width / 2 + 5), this.sprite.y)
            .setVisible(this.shieldHp > 0)
            .setAlpha(0.35 + 0.5 * (this.shieldHp / d.shieldHp));
        this.paint();
    }

    /**
     * Blocks attacks from the front arc (arcDeg wide, centred on its facing). A hit
     * from steeply above (an aerial slash) or from behind lands. The shield takes the
     * damage instead and breaks at 0.
     */
    guard(fromX, fromY, _airborne, damage = 1) {
        if (this.shieldHp <= 0 || this.dead) return null;
        const vx = fromX - this.sprite.x;
        const vy = fromY - this.sprite.y;
        const len = Math.hypot(vx, vy);
        if (len === 0) return null;
        const half = Phaser.Math.DegToRad(this.def.arcDeg / 2);
        if ((vx * this.facing) / len < Math.cos(half)) return null;
        this.shieldHp = Math.max(0, this.shieldHp - damage);
        this.scene.tweens.add({ targets: this.shield, scaleX: 2, yoyo: true, duration: 60 });
        audio.playParry();
        return 'blocked';
    }
}

// ---------------------------------------------------------------- SHOCKWAVE BRUTE

export class ShockwaveBrute extends Archetype {
    constructor(scene, x, y) {
        super(scene, x, y, 'brute');
        this.rings = [];
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const d = this.def;
        const body = this.sprite.body;
        const dx = player.sprite.x - this.sprite.x;
        this.stateTimer -= delta;
        switch (this.state) {
            case 'move':
                this.facing = Math.sign(dx) || this.facing;
                body.setVelocityX(this.facing * d.speed * this.speedMult);
                if (Math.abs(dx) < d.range && this.stateTimer <= 0) this.setState('telegraph', d.windupMs);
                break;
            case 'telegraph':
                body.setVelocityX(0);
                if (this.stateTimer <= 0) {
                    this.slam();
                    this.setState('recover', d.recoverMs);
                }
                break;
            default:
                body.setVelocityX(0);
                if (this.stateTimer <= 0) this.setState('move', 400);
        }
        this.updateRings(delta, player);
        this.paint();
    }

    /** Starts a ground ring rolling out both ways from the brute's feet. */
    slam() {
        const y = this.sprite.y + this.height / 2;
        const parts = [-1, 1].map(() => this.scene.add.rectangle(this.sprite.x, y - 10, this.def.ringThickness, 20, 0xff8a3a, 0.85).setDepth(16));
        this.fx.push(...parts);
        this.rings.push({ x0: this.sprite.x, y, r: 0, hit: new Set(), parts });
        this.scene.cameras.main.shake(80, 0.004);
        audio.playExplosion();
    }

    /** Rings grow at ringSpeed; each hits a grounded hero once as its front passes. */
    updateRings(delta, player) {
        const d = this.def;
        for (let i = this.rings.length - 1; i >= 0; i--) {
            const ring = this.rings[i];
            ring.r += (d.ringSpeed * delta) / 1000;
            ring.parts[0].setPosition(ring.x0 - ring.r, ring.y - 10);
            ring.parts[1].setPosition(ring.x0 + ring.r, ring.y - 10);
            const fade = 1 - ring.r / d.ringRange;
            for (const p of ring.parts) p.setAlpha(Math.max(0, fade));
            for (const hero of this.heroes(player)) {
                if (ring.hit.has(hero)) continue;
                const feet = hero.sprite.y + CONFIG.PLAYER_HEIGHT / 2;
                if (Math.abs(feet - ring.y) > 30) continue;
                const off = Math.abs(Math.abs(hero.sprite.x - ring.x0) - ring.r);
                if (off > d.ringThickness / 2 + CONFIG.PLAYER_WIDTH / 2) continue;
                ring.hit.add(hero);
                if (this.scene.hitWithGroundHazard) this.scene.hitWithGroundHazard(hero, d.damage, ring.x0, { pierceDash: true, attacker: this });
            }
            if (ring.r >= d.ringRange) {
                for (const p of ring.parts) p.destroy();
                this.rings.splice(i, 1);
            }
        }
    }
}

// ---------------------------------------------------------------- VOLT SNIPER

export class VoltSniper extends Archetype {
    constructor(scene, x, y, onShot) {
        super(scene, x, y, 'sniper');
        this.onShot = onShot;
        this.laser = scene.add.graphics().setDepth(14);
        this.fx.push(this.laser);
        this.aim = null;
    }

    muzzle() {
        return { x: this.sprite.x + this.facing * (this.width / 2), y: this.sprite.y - 8 };
    }

    /** True when no platform blocks the straight line to (x, y). */
    hasLOS(x, y) {
        const m = this.muzzle();
        const line = new Phaser.Geom.Line(m.x, m.y, x, y);
        const plats = (this.scene.arena && this.scene.arena.platforms) || [];
        for (const p of plats) {
            const rect = new Phaser.Geom.Rectangle(p.left, p.top, p.right - p.left, CONFIG.PLATFORM_HEIGHT);
            if (Phaser.Geom.Intersects.LineToRectangle(line, rect)) return false;
        }
        return true;
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const d = this.def;
        const body = this.sprite.body;
        const dx = player.sprite.x - this.sprite.x;
        this.stateTimer -= delta;
        this.laser.clear();
        switch (this.state) {
            case 'move': {
                this.facing = Math.sign(dx) || this.facing;
                const dist = Math.abs(dx);
                const dir = dist < d.near ? -this.facing : dist > d.far ? this.facing : 0;
                body.setVelocityX(dir * d.speed * this.speedMult);
                if (this.stateTimer <= 0 && dist < 900 && this.hasLOS(player.sprite.x, player.sprite.y)) {
                    this.aim = { x: player.sprite.x, y: player.sprite.y };
                    this.setState('telegraph', d.sightMs);
                }
                break;
            }
            case 'telegraph': {
                body.setVelocityX(0);
                this.facing = Math.sign(dx) || this.facing;
                if (this.stateTimer > d.lockMs) this.aim = { x: player.sprite.x, y: player.sprite.y }; // tracks, then locks
                if (!this.hasLOS(this.aim.x, this.aim.y)) { // line broken: no shot
                    this.setState('move', d.intervalMs / 2);
                    break;
                }
                const m = this.muzzle();
                const pulse = this.stateTimer <= d.lockMs ? 1 : 0.45;
                this.laser.lineStyle(2, 0xff3355, pulse).lineBetween(m.x, m.y, this.aim.x, this.aim.y);
                if (this.stateTimer <= 0) this.fire();
                break;
            }
            default:
                body.setVelocityX(0);
                if (this.stateTimer <= 0) this.setState('move', d.intervalMs);
        }
        this.paint();
    }

    fire() {
        const d = this.def;
        const m = this.muzzle();
        const vx = this.aim.x - m.x;
        const vy = this.aim.y - m.y;
        const len = Math.hypot(vx, vy) || 1;
        const shot = new Bullet(this.scene, m.x, m.y, (vx / len) * d.railSpeed, (vy / len) * d.railSpeed, {
            size: 7, color: 0x9ff0ff, damage: d.damage, owner: this,
        });
        this.lastShot = shot;
        if (this.onShot) this.onShot(shot);
        audio.playParry();
        this.setState('recover', d.recoverMs);
    }

    onHit() {
        if (this.state === 'telegraph') this.setState('recover', this.def.recoverMs); // flinch: no shot
    }
}

// ---------------------------------------------------------------- SWARM DRONE

export class SwarmDrone extends Archetype {
    constructor(scene, x, y) {
        super(scene, x, y, 'swarm');
        this.hovers = true;
        this.sprite.body.setAllowGravity(false);
        this.sprite.body.setDragX(0);
        this.angle = rand() * Math.PI * 2;
        this.stateTimer = this.nextDive();
        this.struck = false;
    }

    nextDive() {
        const d = this.def;
        return d.diveEveryMinMs + rand() * (d.diveEveryMaxMs - d.diveEveryMinMs);
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const d = this.def;
        const body = this.sprite.body;
        this.stateTimer -= delta;
        const ps = player.sprite;
        switch (this.state) {
            case 'move':
            case 'rise': {
                this.angle += delta * 0.0025;
                const tx = Phaser.Math.Clamp(ps.x + Math.cos(this.angle) * d.orbit, 60, CONFIG.WORLD_WIDTH - 60);
                const ty = Math.max(80, ps.y - d.above + Math.sin(this.angle * 2) * 12);
                const vx = Phaser.Math.Clamp((tx - this.sprite.x) * 4, -d.speed, d.speed);
                const vy = Phaser.Math.Clamp((ty - this.sprite.y) * 4, -d.speed, d.speed);
                body.setVelocity(vx * this.speedMult, vy * this.speedMult);
                this.facing = Math.sign(ps.x - this.sprite.x) || this.facing;
                if (this.state === 'move' && this.stateTimer <= 0) this.setState('telegraph', d.telegraphMs);
                if (this.state === 'rise' && this.stateTimer <= 0) this.setState('move', this.nextDive());
                break;
            }
            case 'telegraph':
                body.setVelocity(0, 0);
                if (this.stateTimer <= 0) {
                    const vx = ps.x - this.sprite.x;
                    const vy = ps.y - this.sprite.y;
                    const len = Math.hypot(vx, vy) || 1;
                    body.setVelocity((vx / len) * d.diveSpeed, (vy / len) * d.diveSpeed);
                    this.struck = false;
                    this.setState('dive', d.diveMs);
                }
                break;
            default: // dive
                if (!this.struck && this.touches(player)) {
                    this.struck = true;
                    player.takeDamage(d.damage, this.sprite.x, 'melee', this);
                }
                if (this.stateTimer <= 0 || this.sprite.y > CONFIG.GROUND_TOP - this.height) this.setState('rise', 600);
        }
        this.paint();
    }

    /** Ground slashes never reach it: only an airborne hero's cut (or a deflected shot) lands. */
    guard(_fromX, _fromY, airborne) {
        return airborne ? null : 'miss';
    }
}

export const ARCHETYPE_CLASSES = { stalker: BlinkStalker, aegis: AegisGuard, brute: ShockwaveBrute, sniper: VoltSniper, swarm: SwarmDrone };
