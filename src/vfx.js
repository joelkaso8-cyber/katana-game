import { CONFIG } from './config.js';

export class VFXManager {
    constructor(scene) {
        this.scene = scene;
        this.vignette = null;
        this.scanlines = null;
    }

    createOverlay() {
        this.vignette = this.scene.add.rectangle(
            CONFIG.ARENA_WIDTH / 2,
            CONFIG.ARENA_HEIGHT / 2,
            CONFIG.ARENA_WIDTH,
            CONFIG.ARENA_HEIGHT,
            0x001c3d,
            0.2
        );
        this.vignette.setDepth(90);
        this.vignette.setVisible(false);

        this.scanlines = this.scene.add.graphics();
        this.scanlines.setDepth(91);
        for (let y = 0; y < CONFIG.ARENA_HEIGHT; y += 4) {
            this.scanlines.lineStyle(1, 0x000000, 0.1);
            this.scanlines.lineBetween(0, y, CONFIG.ARENA_WIDTH, y);
        }
        this.scanlines.setVisible(false);
    }

    setSlowmoActive(active) {
        if (this.vignette) this.vignette.setVisible(active);
        if (this.scanlines) this.scanlines.setVisible(active);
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

    bulletSpark(x, y) {
        for (let i = 0; i < 10; i++) {
            const angle = (Math.PI * 2 * i) / 10 + Math.random() * 0.3;
            const dist = 30 + Math.random() * 40;
            const p = this.scene.add.rectangle(x, y, 4, 4, CONFIG.BULLET_DEFLECT_COLOR);
            p.setDepth(16);
            this.scene.tweens.add({
                targets: p,
                x: x + Math.cos(angle) * dist,
                y: y + Math.sin(angle) * dist,
                alpha: 0,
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