import { CONFIG } from './config.js';

// All effects are plain shapes animated by tweens: no particle textures, emitters
// or post-FX pipelines, so they work the same in WebGL, Canvas and headless tests.
// Tweens follow tweens.timeScale, which TimeController slows in slow-mo and stops
// during hit-stop, so every burst also freezes on impact frames.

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
    slashBurst(x, y, facing, width) {
        const dir = facing < 0 ? -1 : 1;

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
                .rectangle(startX, startY, len, 3, pick(SLASH_COLORS))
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

    slashArc(x, y, facing) {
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

        g.lineStyle(2, 0x66e0ff, 0.9);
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
}