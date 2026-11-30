import Phaser from 'phaser';
import { CONFIG } from './config.js';

// All effects are plain shapes animated by tweens: no post-FX pipelines, so they
// work the same in WebGL, Canvas and headless tests. Tweens follow tweens.timeScale,
// which TimeController slows in slow-mo and stops during hit-stop, so every burst
// also freezes on impact frames.
//
// Cyber Arena additions (bottom of the class): hitStop, chronoShift, dash, deflect
// and sparkBurst. The spark bursts use one small particle emitter each, built on the
// 4x4 'spark' texture (made here when missing) with additive blending, and destroyed
// right after their burst. Glow and bloom (post-FX, WebGL only) live in src/vfx/glow.js.

const SLASH_COLORS = [0xffffff, 0x00ffff];
const PARRY_COLORS = [0xffdd00, 0xff6600];
const SLOWMO_TINT = 0x00ffff;
const SLOWMO_TINT_ALPHA = 0.1;
const SLOWMO_FADE_MS = 180;
const OVERLAY_BLEED = 32; // extra size so camera shake never reveals an edge

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const rand = (min, max) => min + Math.random() * (max - min);

export class VFXManager {
    constructor(scene) {
        this.scene = scene;
        this.slowmoTint = null;
        this.scanlines = null;
        ensureSparkTexture(scene);
    }

    createOverlay() {
        // Camera-fixed cyan wash for slow-mo. Starts invisible.
        this.slowmoTint = this.scene.add
            .rectangle(
                CONFIG.ARENA_WIDTH / 2,
                CONFIG.ARENA_HEIGHT / 2,
                CONFIG.ARENA_WIDTH + OVERLAY_BLEED * 2,
                CONFIG.ARENA_HEIGHT + OVERLAY_BLEED * 2,
                SLOWMO_TINT,
                1
            )
            .setScrollFactor(0)
            .setDepth(90)
            .setAlpha(0)
            .setVisible(false);

        this.scanlines = this.scene.add.graphics().setScrollFactor(0).setDepth(91);
        for (let y = -OVERLAY_BLEED; y < CONFIG.ARENA_HEIGHT + OVERLAY_BLEED; y += 4) {
            this.scanlines.lineStyle(1, 0x000000, 0.1);
            this.scanlines.lineBetween(-OVERLAY_BLEED, y, CONFIG.ARENA_WIDTH + OVERLAY_BLEED, y);
        }
        this.scanlines.setAlpha(0).setVisible(false);
    }

    /**
     * Called every gameplay frame. Fades the tint in on real time (so slow-mo
     * can't slow its own fade) and drops it instantly when slow-mo ends.
     */
    setSlowmoActive(active) {
        if (!this.slowmoTint || !this.slowmoTint.active) return;
        if (!active) {
            this.slowmoTint.setAlpha(0).setVisible(false);
            this.scanlines.setAlpha(0).setVisible(false);
            return;
        }
        const realDelta = this.scene.game.loop.delta;
        const alpha = Math.min(
            SLOWMO_TINT_ALPHA,
            this.slowmoTint.alpha + (SLOWMO_TINT_ALPHA * realDelta) / SLOWMO_FADE_MS
        );
        this.slowmoTint.setAlpha(alpha).setVisible(true);
        this.scanlines.setAlpha(alpha / SLOWMO_TINT_ALPHA).setVisible(true);
    }

    /** Clears the slow-mo overlay and any running camera shake/flash. */
    reset() {
        this.setSlowmoActive(false);
        const cam = this.scene.cameras && this.scene.cameras.main;
        if (cam) cam.resetFX();
    }

    /**
     * Katana cut at the live slash hitbox: a bright cut line across the blade's
     * reach plus white/cyan shards thrown in the facing direction.
     */
    slashBurst(x, y, facing, width, tint = null) {
        const dir = facing < 0 ? -1 : 1;
        const colors = tint === null || tint === undefined ? SLASH_COLORS : [0xffffff, tint];

        const cut = this.scene.add
            .rectangle(x, y, width + 32, 5, 0xffffff, 1)
            .setDepth(17)
            .setRotation(dir * -0.12);
        this.scene.tweens.add({
            targets: cut,
            scaleX: 1.35,
            scaleY: 0.2,
            alpha: 0,
            duration: 180,
            ease: 'Quad.easeOut',
            onComplete: () => cut.destroy(),
        });

        for (let i = 0; i < 16; i++) {
            const angle = (dir > 0 ? 0 : Math.PI) + rand(-0.55, 0.55);
            const len = rand(12, 24);
            const startX = x - dir * width * 0.35 + rand(-6, 6);
            const startY = y + rand(-10, 10);
            const dist = rand(50, 110);
            const shard = this.scene.add
                .rectangle(startX, startY, len, 3, pick(colors))
                .setRotation(angle)
                .setDepth(16);
            this.scene.tweens.add({
                targets: shard,
                x: startX + Math.cos(angle) * dist,
                y: startY + Math.sin(angle) * dist,
                scaleX: 0.25,
                alpha: 0,
                duration: rand(200, 300),
                ease: 'Cubic.easeOut',
                onComplete: () => shard.destroy(),
            });
        }
    }

    /**
     * Successful parry (bullet deflect or interrupting a melee wind-up): a burst
     * of yellow/orange sparks, an expanding ring, a warm camera flash and a
     * micro-shake.
     */
    parryImpact(x, y, direction) {
        const dir = direction < 0 ? -1 : 1;

        for (let i = 0; i < 16; i++) {
            // Mostly thrown forward, some all around for energy.
            const angle = i < 10
                ? (dir > 0 ? 0 : Math.PI) + rand(-1.1, 1.1)
                : rand(0, Math.PI * 2);
            const dist = rand(35, 95);
            const spark = this.scene.add
                .rectangle(x, y, rand(6, 12), 2, pick(PARRY_COLORS))
                .setRotation(angle)
                .setDepth(17);
            this.scene.tweens.add({
                targets: spark,
                x: x + Math.cos(angle) * dist,
                y: y + Math.sin(angle) * dist,
                scaleX: 0.2,
                alpha: 0,
                duration: rand(200, 320),
                ease: 'Quad.easeOut',
                onComplete: () => spark.destroy(),
            });
        }

        const ring = this.scene.add
            .circle(x, y, 8)
            .setStrokeStyle(2, 0xffdd00, 1)
            .setDepth(17);
        this.scene.tweens.add({
            targets: ring,
            scale: 4,
            alpha: 0,
            duration: 220,
            ease: 'Quad.easeOut',
            onComplete: () => ring.destroy(),
        });

        const cam = this.scene.cameras && this.scene.cameras.main;
        if (cam) {
            cam.flash(120, 255, 220, 120);
            cam.shake(100, 0.005);
        }
    }

    slashArc(x, y, facing, tint = null) {
        const g = this.scene.add.graphics();
        g.setDepth(15);
        g.x = x;
        g.y = y;

        const start = facing > 0 ? -Math.PI * 0.65 : Math.PI * 0.35;
        const end   = facing > 0 ?  Math.PI * 0.65 : Math.PI * 1.65;

        g.lineStyle(6, 0xffffff, 0.95);
        g.beginPath();
        g.arc(0, 0, 38, start, end, false);
        g.strokePath();

        g.lineStyle(2, tint ?? 0x66e0ff, 0.9);
        g.beginPath();
        g.arc(facing * 4, 0, 32, start, end, false);
        g.strokePath();

        this.scene.tweens.add({
            targets: g,
            alpha: 0,
            scaleX: 1.25,
            scaleY: 1.25,
            duration: CONFIG.VFX_SLASH_LIFETIME,
            ease: 'Quad.easeOut',
            onComplete: () => g.destroy(),
        });
    }

    hitSpark(x, y, direction) {
        for (let i = 0; i < 8; i++) {
            const baseAngle = direction > 0 ? 0 : Math.PI;
            const angle = baseAngle + (Math.random() - 0.5) * Math.PI * 0.9;
            const dist = 35 + Math.random() * 55;
            const size = 3 + Math.random() * 3;
            const color = Math.random() < 0.5 ? 0xffffff : 0xffdd66;

            const p = this.scene.add.rectangle(x, y, size, size, color);
            p.setDepth(16);
            this.scene.tweens.add({
                targets: p,
                x: x + Math.cos(angle) * dist,
                y: y + Math.sin(angle) * dist,
                alpha: 0,
                scaleX: 0.2,
                scaleY: 0.2,
                duration: CONFIG.VFX_SPARK_LIFETIME,
                ease: 'Quad.easeOut',
                onComplete: () => p.destroy(),
            });
        }
    }

    defeatBurst(x, y, color) {
        for (let i = 0; i < 16; i++) {
            const angle = Math.random() * Math.PI * 2;
            const dist = 40 + Math.random() * 90;
            const size = 4 + Math.random() * 5;
            const c = Math.random() < 0.3 ? 0xffffff : color;

            const p = this.scene.add.rectangle(x, y, size, size, c);
            p.setDepth(16);
            this.scene.tweens.add({
                targets: p,
                x: x + Math.cos(angle) * dist,
                y: y + Math.sin(angle) * dist - 15,
                alpha: 0,
                angle: (Math.random() - 0.5) * 360,
                duration: CONFIG.VFX_BURST_LIFETIME,
                ease: 'Cubic.easeOut',
                onComplete: () => p.destroy(),
            });
        }
    }

    /**
     * Damage dealt to an enemy, as a rising number: gold for a crit, grey BLOCKED for a
     * shielded hit. A landed hit never reads 0 (damage is fractional blade hits).
     */
    damageNumber(x, y, dmg, { crit = false, blocked = false } = {}) {
        if (blocked) return this.floatText(x, y, 'BLOCKED', '#8899aa');
        return this.floatText(x, y, String(Math.max(1, Math.round(dmg))), crit ? '#ffdd66' : '#ffffff');
    }

    /** Rising label in the world, e.g. "+3" over a pickup or "OVERDRIVE!". */
    floatText(x, y, text, color = '#66e0ff', size = 16) {
        const t = this.scene.add
            .text(x, y, text, {
                fontFamily: CONFIG.UI_FONT,
                fontSize: `${size}px`,
                fontStyle: 'bold',
                color,
                stroke: '#05070b',
                strokeThickness: 4,
            })
            .setOrigin(0.5)
            .setDepth(40);
        this.scene.tweens.add({
            targets: t,
            y: y - 46,
            alpha: 0,
            duration: 900,
            ease: 'Cubic.easeOut',
            onComplete: () => t.destroy(),
        });
    }

    /** Small burst for a collected shard (or many, for a chest). */
    shardBurst(x, y, color = CONFIG.SHARD_COLOR, count = 8) {
        for (let i = 0; i < count; i++) {
            const angle = rand(0, Math.PI * 2);
            const dist = rand(16, 40 + count * 2);
            const p = this.scene.add.rectangle(x, y, 4, 4, Math.random() < 0.3 ? 0xffffff : color).setDepth(16);
            this.scene.tweens.add({
                targets: p,
                x: x + Math.cos(angle) * dist,
                y: y + Math.sin(angle) * dist,
                alpha: 0,
                duration: rand(220, 360),
                ease: 'Quad.easeOut',
                onComplete: () => p.destroy(),
            });
        }
        const ring = this.scene.add.circle(x, y, 6).setStrokeStyle(2, color, 1).setDepth(16);
        this.scene.tweens.add({
            targets: ring,
            scale: 3,
            alpha: 0,
            duration: 240,
            onComplete: () => ring.destroy(),
        });
    }

    /** Barrel blast: fireball, shock ring, embers and a strong shake. */
    explosion(x, y, radius) {
        const ball = this.scene.add.circle(x, y, radius * 0.35, 0xffb347, 0.9).setDepth(18);
        this.scene.tweens.add({
            targets: ball,
            scale: 2.6,
            alpha: 0,
            duration: 320,
            ease: 'Cubic.easeOut',
            onComplete: () => ball.destroy(),
        });
        const ring = this.scene.add.circle(x, y, radius * 0.25).setStrokeStyle(4, 0xff5a2a, 1).setDepth(18);
        this.scene.tweens.add({
            targets: ring,
            scale: 4,
            alpha: 0,
            duration: 360,
            ease: 'Quad.easeOut',
            onComplete: () => ring.destroy(),
        });
        for (let i = 0; i < 22; i++) {
            const angle = rand(0, Math.PI * 2);
            const dist = rand(radius * 0.4, radius * 1.1);
            const ember = this.scene.add
                .rectangle(x, y, rand(4, 9), rand(3, 6), pick([0xffe14a, 0xff6a1a, 0xff3a1a, 0xffffff]))
                .setDepth(18);
            this.scene.tweens.add({
                targets: ember,
                x: x + Math.cos(angle) * dist,
                y: y + Math.sin(angle) * dist - 20,
                angle: rand(-180, 180),
                alpha: 0,
                duration: rand(300, 520),
                ease: 'Cubic.easeOut',
                onComplete: () => ember.destroy(),
            });
        }
        const cam = this.scene.cameras && this.scene.cameras.main;
        if (cam) {
            cam.flash(90, 255, 160, 80);
            cam.shake(160, 0.009);
        }
    }

    /** Purple/gold ring when an Elite dies. */
    shockwave(x, y) {
        for (const [color, delay] of [[CONFIG.ELITE_AURA, 0], [CONFIG.ELITE_TINT, 70]]) {
            const ring = this.scene.add.circle(x, y, 14).setStrokeStyle(3, color, 1).setDepth(17);
            this.scene.tweens.add({
                targets: ring,
                scale: 6,
                alpha: 0,
                delay,
                duration: 380,
                ease: 'Quad.easeOut',
                onComplete: () => ring.destroy(),
            });
        }
    }

    /** Neon ring under the feet for a double jump. */
    jumpRing(x, y, color = 0x66e0ff) {
        const ring = this.scene.add.ellipse(x, y, 26, 8).setStrokeStyle(2, color, 1).setDepth(9);
        this.scene.tweens.add({
            targets: ring, scaleX: 3, scaleY: 2.2, alpha: 0, duration: 260, ease: 'Quad.easeOut',
            onComplete: () => ring.destroy(),
        });
    }

    /** Small ground ring for the aerial-slash landing shockwave. */
    landShock(x, y, radius, color = 0x66e0ff) {
        const ring = this.scene.add.ellipse(x, y, 20, 8).setStrokeStyle(3, color, 1).setDepth(17);
        this.scene.tweens.add({
            targets: ring, scaleX: (radius * 2) / 20, scaleY: 3, alpha: 0, duration: 250, ease: 'Quad.easeOut',
            onComplete: () => ring.destroy(),
        });
    }

    dustPuff(x, y) {
        for (let i = 0; i < 5; i++) {
            const dx = (Math.random() - 0.5) * 36;
            const dy = -Math.random() * 18;
            const size = 4 + Math.random() * 4;
            const p = this.scene.add.rectangle(x, y, size, size, 0x8899aa, 0.7);
            p.setDepth(8);
            this.scene.tweens.add({
                targets: p,
                x: x + dx,
                y: y + dy,
                alpha: 0,
                scaleX: 1.5,
                scaleY: 1.5,
                duration: CONFIG.VFX_DUST_LIFETIME,
                ease: 'Quad.easeOut',
                onComplete: () => p.destroy(),
            });
        }
    }
    // ---------------------------------------------------------------- Cyber Arena

    /** Freeze frames: the run's TimeController owns hit-stop (physics + tweens pause). */
    hitStop(durationMs) {
        const tc = this.scene.timeController;
        if (tc) tc.triggerHitstop(durationMs);
    }

    /**
     * Chrono Shift: a cyan wash over the view that fades out over durationMs, and a
     * trail of additive echoes of `target` (the hero's visible sprite) every 50 ms.
     * Returns { stop() } to end the echoes early (the ability ending or a restart).
     */
    chronoShift(target, durationMs, color = 0x00f0ff) {
        const s = this.scene;
        const tint = s.add
            .rectangle(-OVERLAY_BLEED, -OVERLAY_BLEED, CONFIG.ARENA_WIDTH + OVERLAY_BLEED * 2, CONFIG.ARENA_HEIGHT + OVERLAY_BLEED * 2, color, 0.2)
            .setOrigin(0).setScrollFactor(0).setDepth(89);
        s.tweens.add({ targets: tint, alpha: 0, duration: durationMs, onComplete: () => tint.destroy() });
        const ghosts = [];
        const spawn = s.time.addEvent({
            delay: 50,
            loop: true,
            callback: () => {
                if (!target || !target.active || !target.texture) return;
                const ghost = s.add
                    .sprite(target.x, target.y, target.texture.key, target.frame.name)
                    .setOrigin(target.originX, target.originY)
                    .setFlipX(target.flipX)
                    .setScale(target.scaleX, target.scaleY)
                    .setRotation(target.rotation)
                    .setTint(color)
                    .setAlpha(0.6)
                    .setDepth((target.depth || 5) - 0.5)
                    .setBlendMode(Phaser.BlendModes.ADD);
                ghosts.push(ghost);
                s.tweens.add({ targets: ghost, alpha: 0, duration: 300, onComplete: () => ghost.destroy() });
            },
        });
        const stop = () => {
            spawn.remove(false);
            if (tint.active) {
                s.tweens.killTweensOf(tint);
                tint.destroy();
            }
        };
        const timer = s.time.delayedCall(durationMs, () => spawn.remove(false));
        return { stop: () => { timer.remove(false); stop(); }, tint, ghosts };
    }

    /**
     * Dash: a light shake, five additive speed lines trailing behind (x, y) along
     * `angle` (radians, the dash direction) and a cone of sparks thrown forward.
     */
    dash(x, y, angle, color = 0xff007f, sparkColor = 0xffe600) {
        const s = this.scene;
        s.cameras.main.shake(100, 0.005);
        const gfx = s.add.graphics().setBlendMode(Phaser.BlendModes.ADD).setDepth(20);
        gfx.lineStyle(4, color, 1);
        for (let i = 0; i < 5; i++) {
            const offsetY = Phaser.Math.Between(-20, 20);
            gfx.beginPath();
            gfx.moveTo(x, y + offsetY);
            gfx.lineTo(x - Math.cos(angle) * 60, y - Math.sin(angle) * 60 + offsetY);
            gfx.strokePath();
        }
        s.tweens.add({ targets: gfx, alpha: 0, duration: 150, onComplete: () => gfx.destroy() });
        const deg = Phaser.Math.RadToDeg(angle);
        this.sparkBurst(x, y, sparkColor, 10, { angle: { min: deg - 30, max: deg + 30 }, lifespan: 300, life: 350 });
        this.lastDash = { x, y, angle, color };
    }

    /** Deflect: a short freeze, then a ring and eight rays bursting out from the contact point. */
    deflect(x, y, color = 0xffe600, rayColor = 0x00f0ff) {
        this.hitStop(50);
        const s = this.scene;
        const gfx = s.add.graphics({ x, y }).setBlendMode(Phaser.BlendModes.ADD).setDepth(20);
        gfx.lineStyle(3, color, 1);
        gfx.strokeCircle(0, 0, 10);
        gfx.lineStyle(2, rayColor, 0.8);
        for (let i = 0; i < 8; i++) {
            const a = ((Math.PI * 2) / 8) * i;
            gfx.beginPath();
            gfx.moveTo(Math.cos(a) * 15, Math.sin(a) * 15);
            gfx.lineTo(Math.cos(a) * 60, Math.sin(a) * 60);
            gfx.strokePath();
        }
        s.tweens.add({
            targets: gfx, scaleX: 2.5, scaleY: 2.5, alpha: 0, duration: 180, ease: 'Cubic.easeOut',
            onComplete: () => gfx.destroy(),
        });
        this.sparkBurst(x, y, color, 8);
    }

    /**
     * Additive spark burst from the 'spark' texture. The emitter destroys itself
     * after `life` ms (250 by default), so none are left behind.
     */
    sparkBurst(x, y, color = 0xffe600, count = 8, { angle = { min: 0, max: 360 }, speed = { min: 50, max: 200 }, lifespan = 220, life = 250 } = {}) {
        const s = this.scene;
        if (!s.textures.exists(SPARK_KEY) || !s.add.particles) return null;
        const emitter = s.add.particles(x, y, SPARK_KEY, {
            speed, angle, lifespan,
            scale: { start: 1, end: 0 },
            blendMode: 'ADD',
            tint: color,
            emitting: false,
        }).setDepth(19);
        emitter.explode(count);
        s.time.delayedCall(life, () => { if (emitter.active) emitter.destroy(); });
        return emitter;
    }
}

const SPARK_KEY = 'spark';

/** The 4x4 white spark texture the bursts use (made once per game, if missing). */
export function ensureSparkTexture(scene) {
    if (!scene || !scene.textures || scene.textures.exists(SPARK_KEY)) return;
    // Palette index '2' is white in Phaser's default palette, so tints come out true.
    scene.textures.generate(SPARK_KEY, { data: ['2'], pixelWidth: 4, pixelHeight: 4 });
}
