// Neon Sovereign effect textures (bolts, shards, sparks, splatter, slash arc, shrine), drawn once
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

    // Projectile: a neon energy streak facing +x, bright head at x 38, tail fading toward x 0.
    // Drawn white and tinted per owner; ProjectileSystem sets origin (0.9, 0.5) and rotates it to its velocity.
    make(scene, 'sov_bolt', 42, 10, (g) => {
        for (let x = 0; x < 38; x++) {
            const t = Math.pow(x / 38, 1.6);
            g.fillStyle(0xffffff, 0.18 * t).fillRect(x, 1, 1, 8);
            g.fillStyle(0xffffff, 0.45 * t).fillRect(x, 3, 1, 4);
            g.fillStyle(0xffffff, t).fillRect(x, 4, 1, 2);
        }
        glowCircle(g, 38, 5, 5, 0xffffff, 3, 0.6);
        g.fillStyle(0xffffff, 1).fillCircle(38, 5, 2.5);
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

    // Slash crescent: a thick-middled moon blade ~150 degrees wide (the 140 degree hit cone plus
    // a little overdraw), outer edge at SLASH_RANGE, facing +x from the texture centre. White
    // layers (glow -> body -> hot edge); FxSystem.arc tints it and draws it additive.
    const R = SOV.SLASH_RANGE;
    make(scene, 'sov_arc', R * 2 + 8, R * 2 + 8, (g) => {
        const cx = R + 4;
        const half = (75 * Math.PI) / 180;
        const crescent = (outer, thick) => {
            const pts = [];
            const n = 40;
            for (let i = 0; i <= n; i++) {
                const a = -half + (2 * half * i) / n;
                pts.push({ x: cx + Math.cos(a) * outer, y: cx + Math.sin(a) * outer });
            }
            for (let i = n; i >= 0; i--) {
                const a = -half + (2 * half * i) / n;
                const r = outer - thick * Math.cos((a / half) * (Math.PI / 2));
                pts.push({ x: cx + Math.cos(a) * r, y: cx + Math.sin(a) * r });
            }
            return pts;
        };
        g.fillStyle(0xffffff, 0.16).fillPoints(crescent(R + 3, 40), true);
        g.fillStyle(0xffffff, 0.38).fillPoints(crescent(R, 30), true);
        g.fillStyle(0xffffff, 0.75).fillPoints(crescent(R - 1, 16), true);
        g.fillStyle(0xffffff, 1).fillPoints(crescent(R - 1, 6), true);
    });

    make(scene, 'sov_shrine', 72, 72, (g) => {
        glowCircle(g, 36, 36, 36, 0xd97bff, 6, 0.4);
        g.lineStyle(3, 0xd97bff, 1);
        g.strokePoints(poly(g, 36, 36, 24, 4, Math.PI / 4), true);
        g.lineStyle(2, 0xffffff, 0.9);
        g.strokeCircle(36, 36, 10);
    });
    // Ability icons (white, tinted by the HUD): 'sov:ability/<id>', 32 x 32.
    make(scene, 'sov:ability/phase_blink', 32, 32, (g) => {
        g.lineStyle(3, 0xffffff, 1);
        for (const x of [7, 15]) g.strokePoints([{ x, y: 8 }, { x: x + 8, y: 16 }, { x, y: 24 }], false);
        g.fillStyle(0xffffff, 0.6).fillRect(3, 15, 4, 2);
    });
    make(scene, 'sov:ability/shadow_decoy', 32, 32, (g) => {
        g.lineStyle(2, 0xffffff, 0.45).strokeCircle(12, 10, 4).strokeRect(8, 15, 8, 11);
        g.lineStyle(2, 0xffffff, 1).strokeCircle(20, 10, 4).strokeRect(16, 15, 8, 11);
    });
    make(scene, 'sov:ability/emp_shockwave', 32, 32, (g) => {
        g.lineStyle(2, 0xffffff, 0.5).strokeCircle(16, 16, 13);
        g.lineStyle(2, 0xffffff, 0.8).strokeCircle(16, 16, 8);
        g.fillStyle(0xffffff, 1).fillPoints([{ x: 18, y: 6 }, { x: 11, y: 17 }, { x: 16, y: 17 }, { x: 14, y: 26 }, { x: 21, y: 14 }, { x: 16, y: 14 }], true);
    });
    make(scene, 'sov:ability/gravity_well', 32, 32, (g) => {
        for (let i = 0; i < 3; i++) {
            g.lineStyle(2, 0xffffff, 0.4 + i * 0.3);
            g.beginPath();
            g.arc(16, 16, 13 - i * 4, i * 2, i * 2 + Math.PI * 1.4, false);
            g.strokePath();
        }
        g.fillStyle(0xffffff, 1).fillCircle(16, 16, 2.5);
    });
    make(scene, 'sov_scan', 4, 4, (g) => { g.fillStyle(0x000000, 0.45); g.fillRect(0, 0, 4, 2); });
}
