// Neon Sovereign effect textures (orbs, shards, sparks, splatter, slash arc, shrine), drawn once
// at boot with Phaser Graphics. Characters and backgrounds come from PixelArtFactory.
// generateSovereignTextures(scene) is idempotent: keys already in the texture manager are skipped.
import { SOV } from '../data/sovereign.js';

const C = SOV.COLORS;

function make(scene, key, w, h, draw) {
    if (scene.textures.exists(key)) return;
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    draw(g, w, h);
    g.generateTexture(key, w, h);
    g.destroy();
}

/** Soft neon glow: stacked circles with falling alpha. */
function glowCircle(g, cx, cy, r, color, steps = 5, peak = 0.35) {
    for (let i = steps; i >= 1; i--) {
        g.fillStyle(color, (peak * (steps - i + 1)) / steps / 2);
        g.fillCircle(cx, cy, r * (0.45 + (0.55 * i) / steps));
    }
}

function poly(g, cx, cy, r, sides, rot = 0) {
    const pts = [];
    for (let i = 0; i < sides; i++) {
        const a = rot + (i / sides) * Math.PI * 2;
        pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    return pts;
}

export function generateSovereignTextures(scene) {
    // Training dummy (feel test).
    make(scene, 'sov_dummy', 40, 40, (g) => {
        g.fillStyle(0x1a1f2a, 1);
        g.fillCircle(20, 20, 15);
        g.lineStyle(2, 0x8899aa, 1);
        g.strokeCircle(20, 20, 15);
        g.lineBetween(10, 20, 30, 20);
        g.lineBetween(20, 10, 20, 30);
    });

    // Projectiles.
    make(scene, 'sov_orb', 20, 20, (g) => {
        glowCircle(g, 10, 10, 10, 0xffffff, 3, 0.5);
        g.fillStyle(0xffffff, 1);
        g.fillCircle(10, 10, 4.5);
    });

    // XP shard and Cyber Core.
    make(scene, 'sov_shard', 16, 16, (g) => {
        g.fillStyle(C.shard, 0.35);
        g.fillCircle(8, 8, 7);
        g.fillStyle(C.shard, 1);
        g.fillPoints([{ x: 8, y: 1 }, { x: 13, y: 8 }, { x: 8, y: 15 }, { x: 3, y: 8 }], true);
        g.fillStyle(0xffffff, 0.9);
        g.fillRect(7, 4, 2, 4);
    });
    make(scene, 'sov_core', 22, 22, (g) => {
        glowCircle(g, 11, 11, 11, C.core, 3, 0.45);
        g.fillStyle(C.core, 1);
        g.fillPoints(poly(g, 11, 11, 7, 6), true);
        g.fillStyle(0xffffff, 1);
        g.fillCircle(11, 11, 2.5);
    });

    // Particles.
    make(scene, 'sov_dot', 6, 6, (g) => { g.fillStyle(0xffffff, 1); g.fillRect(0, 0, 6, 6); });
    make(scene, 'sov_spark', 12, 3, (g) => { g.fillStyle(0xffffff, 1); g.fillRect(0, 0, 12, 3); });
    make(scene, 'sov_glow', 64, 64, (g) => glowCircle(g, 32, 32, 32, 0xffffff, 8, 0.5));

    // Splatter stamps (white, tinted when drawn).
    for (let i = 0; i < 3; i++) {
        make(scene, `sov_splat${i}`, 32, 32, (g) => {
            g.fillStyle(0xffffff, 1);
            g.fillCircle(16, 16, 7 + i);
            for (let k = 0; k < 7; k++) {
                const a = (k / 7) * Math.PI * 2 + i;
                const d = 6 + ((k * 7 + i * 3) % 8);
                g.fillCircle(16 + Math.cos(a) * d, 16 + Math.sin(a) * d, 2 + ((k + i) % 3));
            }
        });
    }

    // Slash arc: 140 degrees, radius SLASH_RANGE, facing +x from the texture centre.
    const R = SOV.SLASH_RANGE;
    make(scene, 'sov_arc', R * 2 + 8, R * 2 + 8, (g) => {
        const cx = R + 4;
        const half = (SOV.SLASH_ARC_DEG / 2) * (Math.PI / 180);
        for (let i = 0; i < 4; i++) {
            g.lineStyle(10 - i * 2, i === 3 ? 0xffffff : C.slash, 0.25 + i * 0.25);
            g.beginPath();
            g.arc(cx, cx, R - 6 - i, -half, half, false);
            g.strokePath();
        }
    });

    make(scene, 'sov_shrine', 72, 72, (g) => {
        glowCircle(g, 36, 36, 36, 0xd97bff, 6, 0.4);
        g.lineStyle(3, 0xd97bff, 1);
        g.strokePoints(poly(g, 36, 36, 24, 4, Math.PI / 4), true);
        g.lineStyle(2, 0xffffff, 0.9);
        g.strokeCircle(36, 36, 10);
    });
    make(scene, 'sov_scan', 4, 4, (g) => { g.fillStyle(0x000000, 0.45); g.fillRect(0, 0, 4, 2); });
}
