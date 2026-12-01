// Biome Wardens (Phase 3): the boss that closes every third biome wave. Its data
// is the biome's `biomeWarden` in src/data/maps.js, escalated per cycle by
// src/systems/BiomeWaves.js wardenFor(). base 'guardian' hovers like the stage
// bosses, base 'phantom' walks like the Chronos Phantom.
//
// A Warden cycles its attackPattern: a gap (WARDEN_RULES.stepGapMs), a telegraph
// (step.telegraphMs x telegraphMult, the Warden glows orange and the danger area
// is drawn), the move itself, and for steps with durationMs an active phase. Every
// timer runs on world time, so hit-stop freezes Wardens.
// Shots are ordinary boss Bullets: they can be parried like any other.
import { CONFIG } from './config.js';
import { BossEnemy, PhantomEnemy } from './enemy.js';
import { Bullet } from './bullet.js';
import { WARDEN_RULES } from './data/biomeWaves.js';
import { audio } from './audio.js';
import { telegraphMs } from './waves.js';
import { ENEMY_FRAMES_KEY } from './art/enemySprites.js';

const TELEGRAPH_COLOR = 0xffaa22;
// Telegraph cue per move (audio.playTelegraph): aimed fans sound like the sniper, the radial
// orbit burst like the EMP pulse, the wind crescent like the gust whoosh.
const MOVE_CUES = {
    aimedShot: 'sniper', shotSpread: 'sniper', laserSweep: 'laser', plasmaGeyser: 'geyser', dash: 'brute',
    billboardDrop: 'brute', teleportBehind: 'teleport', gustPush: 'stalker', windSlash: 'stalker',
    orbitShots: 'emp', singularityPull: 'emp',
};
const FLASH = 0xffffff;

const playerRect = (pl) => ({
    x: pl.sprite.x - CONFIG.PLAYER_WIDTH / 2, y: pl.sprite.y - CONFIG.PLAYER_HEIGHT / 2,
    w: CONFIG.PLAYER_WIDTH, h: CONFIG.PLAYER_HEIGHT,
});
const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const heroes = (scene) => (scene.livePlayers ? scene.livePlayers() : [scene.player]);
const clampX = (x, margin) => Math.max(margin, Math.min(CONFIG.WORLD_WIDTH - margin, x));

/** Moves a hero's body without losing its velocity (body.reset zeroes it). */
function shove(pl, x, y) {
    const body = pl.sprite.body;
    const vx = body.velocity.x;
    const vy = body.velocity.y;
    body.reset(clampX(x, CONFIG.PLAYER_WIDTH), y);
    body.setVelocity(vx, vy);
}

/** `count` columns `spacing` apart: the first on x (the target), then alternating right / left. */
const columnsAround = (x, count, spacing) =>
    Array.from({ length: count }, (_, k) => clampX(x + Math.ceil(k / 2) * (k % 2 ? 1 : -1) * spacing, spacing / 2));

function shoot(w, angle, speed, opts = {}) {
    const ox = w.sprite.x + Math.cos(angle) * (w.width / 2 + 8);
    const oy = w.sprite.y + Math.sin(angle) * (w.height / 2 + 8);
    const b = new Bullet(w.scene, ox, oy, Math.cos(angle) * speed, Math.sin(angle) * speed, {
        size: opts.size ?? CONFIG.BOSS_SHOT_SIZE, color: opts.color ?? w.color, fromBoss: true, damage: opts.damage, owner: w,
    });
    w.onShotFired?.(b);
    return b;
}

const aimAt = (w, target) => Math.atan2(target.sprite.y - w.sprite.y, target.sprite.x - w.sprite.x);

// ---------------------------------------------------------------- moves
// telegraph(w, step, target, fx) draws the warning; run(w, step, target, fx) acts;
// tick(w, step, dt, fx) runs each frame of an active step; end cleans up.

export const MOVES = {
    aimedShot: {
        run(w, s, target) {
            for (let k = 0; k < s.shots; k++) shoot(w, aimAt(w, target), s.speed);
        },
    },
    shotSpread: {
        run(w, s, target) {
            const base = aimAt(w, target);
            for (let k = 0; k < s.shots; k++) shoot(w, base + (k - (s.shots - 1) / 2) * s.spread, s.speed);
        },
    },
    orbitShots: {
        run(w, s) {
            for (let k = 0; k < s.shots; k++) shoot(w, (Math.PI * 2 * k) / s.shots, s.speed);
        },
    },
    // A wide, slow crescent along the target's height; parryable like any shot.
    windSlash: {
        run(w, s, target) {
            const dir = Math.sign(target.sprite.x - w.sprite.x) || w.facing || 1;
            shoot(w, dir > 0 ? 0 : Math.PI, s.speed, { size: s.width, damage: s.damage });
        },
    },
    dash: {
        run(w, s, target) {
            if (w.startWardenDash) w.startWardenDash(target, s.speed, s.damage);
            else MOVES.aimedShot.run(w, { shots: 1, speed: CONFIG.BOSS_SHOT_SPEED }, target);
        },
    },
    teleportBehind: {
        run(w, s, target) {
            if (w.teleportBehind && !w.hovers) {
                w.teleportBehind(target, s.offset);
            } else {
                const behind = target.facing < 0 ? 1 : -1;
                w.sprite.body.reset(clampX(target.sprite.x + behind * s.offset, CONFIG.BOSS_MIN_X), w.sprite.y);
            }
        },
    },
    // A vertical beam from the Warden sweeping toward (and past) the target.
    laserSweep: {
        telegraph(w, s, target, fx) {
            fx.add(w.scene.add.rectangle(w.sprite.x, CONFIG.WORLD_HEIGHT / 2, 2, CONFIG.WORLD_HEIGHT, TELEGRAPH_COLOR, 0.6).setDepth(13));
            fx.dir = Math.sign(target.sprite.x - w.sprite.x) || 1;
        },
        run(w, s, _target, fx) {
            fx.clear();
            fx.beamX = w.sprite.x;
            fx.beam = fx.add(w.scene.add.rectangle(fx.beamX, CONFIG.WORLD_HEIGHT / 2, s.width, CONFIG.WORLD_HEIGHT, w.color, 0.75).setDepth(13));
        },
        tick(w, s, dt, fx) {
            fx.beamX = clampX(fx.beamX + fx.dir * s.speed * (dt / 1000), 0);
            fx.beam.x = fx.beamX;
            const r = { x: fx.beamX - s.width / 2, y: 0, w: s.width, h: CONFIG.WORLD_HEIGHT };
            for (const pl of heroes(w.scene)) if (overlaps(r, playerRect(pl))) pl.takeDamage(s.damage, fx.beamX, 'hazard', w);
        },
    },
    // Shadows mark where billboards land; on impact the whole column is struck.
    billboardDrop: {
        telegraph(w, s, target, fx) {
            fx.xs = columnsAround(target.sprite.x, s.count, s.spacing);
            for (const x of fx.xs) fx.add(w.scene.add.rectangle(x, CONFIG.GROUND_TOP - 4, s.width, 8, TELEGRAPH_COLOR, 0.6).setDepth(13));
        },
        run(w, s, _target, fx) {
            fx.clear();
            for (const x of fx.xs) {
                const block = w.scene.add.rectangle(x, CONFIG.GROUND_TOP / 2, s.width, CONFIG.GROUND_TOP, w.color, 0.5).setDepth(13);
                w.scene.tweens.add({ targets: block, alpha: 0, duration: 250, onComplete: () => block.destroy() });
                const r = { x: x - s.width / 2, y: 0, w: s.width, h: CONFIG.GROUND_TOP };
                for (const pl of heroes(w.scene)) if (overlaps(r, playerRect(pl))) pl.takeDamage(s.damage, x, 'hazard', w);
            }
        },
    },
    // Floor vents erupt into tall columns for durationMs.
    plasmaGeyser: {
        telegraph(w, s, target, fx) {
            fx.xs = columnsAround(target.sprite.x, s.count, s.spacing);
            for (const x of fx.xs) fx.add(w.scene.add.rectangle(x, CONFIG.GROUND_TOP - 3, s.width, 6, TELEGRAPH_COLOR, 0.7).setDepth(13));
        },
        run(w, s, _target, fx) {
            fx.clear();
            for (const x of fx.xs) fx.add(w.scene.add.rectangle(x, CONFIG.GROUND_TOP - s.height / 2, s.width, s.height, w.color, 0.55).setDepth(13));
        },
        tick(w, s, _dt, fx) {
            for (const x of fx.xs) {
                const r = { x: x - s.width / 2, y: CONFIG.GROUND_TOP - s.height, w: s.width, h: s.height };
                for (const pl of heroes(w.scene)) if (overlaps(r, playerRect(pl))) pl.takeDamage(s.damage, x, 'hazard', w);
            }
        },
    },
    // Wind shoves every hero away from the Warden.
    gustPush: {
        tick(w, s, dt) {
            for (const pl of heroes(w.scene)) {
                const dir = Math.sign(pl.sprite.x - w.sprite.x) || 1;
                shove(pl, pl.sprite.x + dir * s.force * (dt / 1000), pl.sprite.y);
            }
        },
    },
    // Heroes inside the radius are dragged toward the Warden.
    singularityPull: {
        telegraph(w, s, _target, fx) {
            fx.add(w.scene.add.circle(w.sprite.x, w.sprite.y, s.radius).setStrokeStyle(2, TELEGRAPH_COLOR, 0.6).setDepth(13));
        },
        run(w, s, _target, fx) {
            fx.clear();
            fx.ring = fx.add(w.scene.add.circle(w.sprite.x, w.sprite.y, s.radius).setStrokeStyle(3, w.color, 0.8).setDepth(13));
        },
        tick(w, s, dt, fx) {
            fx.ring.setPosition(w.sprite.x, w.sprite.y);
            for (const pl of heroes(w.scene)) {
                const dx = w.sprite.x - pl.sprite.x;
                const dy = w.sprite.y - pl.sprite.y;
                const d = Math.hypot(dx, dy);
                if (d > s.radius || d < 1) continue;
                const step = Math.min(d, s.pullSpeed * (dt / 1000));
                shove(pl, pl.sprite.x + (dx / d) * step, pl.sprite.y + (dy / d) * step);
            }
        },
    },
};

/** The telegraph / effect objects of the current step. */
class StepFx {
    constructor() { this.objs = []; }
    add(o) { this.objs.push(o); return o; }
    clear() { for (const o of this.objs) if (o && o.active) o.destroy(); this.objs = []; }
}

/** Drives one Warden through its attackPattern (see the header). */
export class WardenPattern {
    constructor(warden, def) {
        this.w = warden;
        this.steps = def.attackPattern;
        this.telegraphMult = def.telegraphMult ?? 1;
        this.index = 0;
        this.phase = 'gap';
        this.timer = WARDEN_RULES.stepGapMs;
        this.step = null;
        this.fx = new StepFx();
        this.log = [];   // moves performed, in order (tests)
    }

    get telegraphing() {
        return this.phase === 'telegraph';
    }

    update(dt, target) {
        this.timer -= dt;
        const move = this.step ? MOVES[this.step.move] : null;
        if (this.phase === 'active' && move && move.tick) move.tick(this.w, this.step, dt, this.fx);
        if (this.timer > 0) return;
        if (this.phase === 'gap') {
            this.step = this.steps[this.index % this.steps.length];
            this.index++;
            this.phase = 'telegraph';
            audio.playTelegraph(MOVE_CUES[this.step.move]);
            this.timer = this.step.telegraphMs ? telegraphMs(this.step.telegraphMs * this.telegraphMult) : 0;
            const m = MOVES[this.step.move];
            if (m.telegraph) m.telegraph(this.w, this.step, target, this.fx);
        } else if (this.phase === 'telegraph') {
            move.run?.(this.w, this.step, target, this.fx);
            this.log.push(this.step.move);
            if (this.step.durationMs) {
                this.phase = 'active';
                this.timer = this.step.durationMs;
            } else {
                this.endStep();
            }
        } else if (this.phase === 'active') {
            this.endStep();
        }
    }

    endStep() {
        this.fx.clear();
        this.phase = 'gap';
        this.timer = WARDEN_RULES.stepGapMs;
    }

    destroy() {
        this.fx.clear();
    }
}

/** Hovering Warden: patrols like the stage bosses, attacks from its pattern. */
class GuardianWarden extends BossEnemy {
    constructor(scene, x, y, onShot, def) {
        super(scene, x, y, onShot, { name: def.name, hp: def.hp, tint: def.tint });
        this.pattern = new WardenPattern(this, def);
    }

    update(_time, delta, target) {
        if (this.dead) return;
        const dt = this.worldDelta(delta);
        const now = performance.now();
        this.sprite.setFillStyle(now < this.flashUntil ? FLASH : this.pattern.telegraphing ? TELEGRAPH_COLOR : this.color);
        this.hoverMove(target, dt);
        this.pattern.update(dt, target);
    }

    cleanup() {
        this.pattern.destroy();
        super.cleanup();
    }
}

// The Walking Warden wears the cyber_samurai sheet at scale 1 (GameScene WARDEN_ART):
// its hitbox is the sheet's native height (64 px), not the Phantom's 1.3x boss box.
export const WALKING_WARDEN_ART = 'cyber_samurai';
const WALKING_WARDEN_FALLBACK_H = 64;

/** The Walking Warden's hitbox height: its sheet's native frame height. */
export function walkingWardenHeight(scene) {
    const art = scene && scene.cache && scene.cache.json.get(ENEMY_FRAMES_KEY);
    return (art && art[WALKING_WARDEN_ART] && art[WALKING_WARDEN_ART].h) || WALKING_WARDEN_FALLBACK_H;
}

/** Walking Warden: stalks like the Chronos Phantom; dashes reuse the Phantom's dash. */
class PhantomWarden extends PhantomEnemy {
    constructor(scene, x, y, onShot, def) {
        super(scene, x, y, onShot, { name: def.name, hp: def.hp, tint: def.tint });
        this.height = walkingWardenHeight(scene);
        this.sprite.setSize(this.width, this.height);
        this.sprite.body.setSize(this.width, this.height, true);
        this.pattern = new WardenPattern(this, def);
        this.state = 'stalk';
    }

    startWardenDash(target, speed, damage) {
        this.dashSpeed = speed;
        this.dashDamage = damage;
        this.state = 'dash';
        this.stateTimer = CONFIG.PHANTOM_DASH_MS;
        this.dashDir = Math.sign(target.sprite.x - this.sprite.x) || this.facing;
        this.facing = this.dashDir;
        this.ghostTimer = 0;
    }

    update(time, delta, target) {
        if (this.dead) return;
        // A dash and its recovery run on the Phantom's own state machine...
        if (this.state === 'dash' || this.state === 'recover') {
            super.update(time, delta, target);
            if (this.state !== 'dash' && this.state !== 'recover') this.state = 'stalk';
            return;
        }
        // ...everything else follows the Warden's pattern.
        const dt = this.worldDelta(delta);
        const now = performance.now();
        this.sprite.setFillStyle(now < this.flashUntil ? FLASH : this.pattern.telegraphing ? TELEGRAPH_COLOR : this.color);
        const dx = target.sprite.x - this.sprite.x;
        this.facing = Math.sign(dx) || this.facing;
        const busy = this.pattern.phase !== 'gap';
        this.sprite.body.setVelocityX(!busy && Math.abs(dx) > 90 ? this.facing * CONFIG.PHANTOM_STALK_SPEED : 0);
        this.pattern.update(dt, target);
    }

    cleanup() {
        this.pattern.destroy();
        super.cleanup();
    }
}

/** Builds the Warden for opts.warden (a wardenFor() result). */
export function createWarden(scene, x, y, onShot, opts) {
    const def = opts.warden;
    const w = def.base === 'phantom' ? new PhantomWarden(scene, x, y, onShot, def) : new GuardianWarden(scene, x, y, onShot, def);
    w.isWarden = true;
    w.wardenId = def.id;
    w.cycle = def.cycle;
    return w;
}
