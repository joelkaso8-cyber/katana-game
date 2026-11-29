// Every Neon Sovereign texture, drawn once at boot with Phaser Graphics (no image files).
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
    // Player: a neon samurai seen from above, facing +x (rotated to the aim).
    make(scene, 'sov_player', 48, 48, (g) => {
        glowCircle(g, 24, 24, 22, C.player, 4, 0.3);
        g.fillStyle(0x0b1830, 1);
        g.fillCircle(24, 24, 13);
        g.lineStyle(3, C.player, 1);
        g.strokeCircle(24, 24, 13);
        g.fillStyle(0xffffff, 1);
        g.fillTriangle(30, 18, 38, 24, 30, 30); // visor / facing
        g.lineStyle(2, C.slash, 1);
        g.lineBetween(20, 34, 44, 40);           // katana at the hip
    });

    // Rusher: a red arrowhead pointing at its target.
    make(scene, 'sov_rusher', 40, 40, (g) => {
        glowCircle(g, 20, 20, 19, SOV.ENEMY_TYPES.rusher.color, 4, 0.28);
        g.fillStyle(0x2a0710, 1);
        g.fillTriangle(34, 20, 8, 7, 8, 33);
        g.lineStyle(2.5, SOV.ENEMY_TYPES.rusher.color, 1);
        g.strokeTriangle(34, 20, 8, 7, 8, 33);
        g.fillStyle(0xffffff, 1);
        g.fillCircle(22, 20, 2.5);
    });

    // Shooter: a violet square with a single eye.
    make(scene, 'sov_shooter', 40, 40, (g) => {
        const col = SOV.ENEMY_TYPES.shooter.color;
        glowCircle(g, 20, 20, 19, col, 4, 0.28);
        g.fillStyle(0x1a0c2e, 1);
        g.fillRect(8, 8, 24, 24);
        g.lineStyle(2.5, col, 1);
        g.strokeRect(8, 8, 24, 24);
        g.fillStyle(col, 1);
        g.fillCircle(26, 20, 4);
        g.fillStyle(0xffffff, 1);
        g.fillCircle(27, 20, 1.6);
    });

    // Shielded Elite: a gold hexagon (the shield ring is drawn live while it holds).
    make(scene, 'sov_elite', 56, 56, (g) => {
        const col = SOV.ENEMY_TYPES.elite.color;
        glowCircle(g, 28, 28, 27, col, 4, 0.3);
        g.fillStyle(0x2b1d05, 1);
        g.fillPoints(poly(g, 28, 28, 20, 6), true);
        g.lineStyle(3, col, 1);
        g.strokePoints(poly(g, 28, 28, 20, 6), true);
        g.fillStyle(0xffffff, 1);
        g.fillTriangle(36, 24, 42, 28, 36, 32);
    });

    // Training dummy (feel test).
    make(scene, 'sov_dummy', 40, 40, (g) => {
        g.fillStyle(0x1a1f2a, 1);
        g.fillCircle(20, 20, 15);
        g.lineStyle(2, 0x8899aa, 1);
        g.strokeCircle(20, 20, 15);
        g.lineBetween(10, 20, 30, 20);
        g.lineBetween(20, 10, 20, 30);
    });

    // Bosses: 0 Chrono Enforcer (cyan clock), 1 Volt Behemoth (yellow octagon), 2 Crimson Samurai (red star).
    const bossCols = [0x5ef2ff, 0xfff04d, 0xff3355];
    bossCols.forEach((col, i) => {
        make(scene, `sov_boss_${i}`, 128, 128, (g) => {
            glowCircle(g, 64, 64, 62, col, 6, 0.32);
            g.fillStyle(0x0a0b14, 1);
            const sides = [12, 8, 5][i];
            const pts = i === 2
                ? Array.from({ length: 10 }, (_, k) => {
                    const a = -Math.PI / 2 + (k / 10) * Math.PI * 2;
                    const r = k % 2 ? 22 : 46;
                    return { x: 64 + Math.cos(a) * r, y: 64 + Math.sin(a) * r };
                })
                : poly(g, 64, 64, 44, sides, Math.PI / sides);
            g.fillPoints(pts, true);
            g.lineStyle(4, col, 1);
            g.strokePoints(pts, true);
            g.lineStyle(2, 0xffffff, 0.8);
            g.strokeCircle(64, 64, 16);
            if (i === 0) { g.lineBetween(64, 64, 64, 34); g.lineBetween(64, 64, 84, 64); }
            g.fillStyle(0xffffff, 1);
            g.fillCircle(64, 64, 5);
        });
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

    // Arena floor tile (one grid cell) and the shrine.
    make(scene, 'sov_grid', SOV.GRID, SOV.GRID, (g, w) => {
        g.fillStyle(C.bg, 1);
        g.fillRect(0, 0, w, w);
        g.lineStyle(1, C.grid, 1);
        g.strokeRect(0, 0, w, w);
        g.fillStyle(C.gridBright, 1);
        g.fillRect(0, 0, 2, 2);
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
