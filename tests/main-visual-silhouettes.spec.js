// Regular enemies' pixel art (src/art/enemySprites.js): every sheet validates and
// registers its four animations, generation stays inside the boot budget, and no
// two enemies share a silhouette (16x16 alpha-mask IoU < 0.75 on idle frame 0).
import { test, expect } from '@playwright/test';

const TYPES = ['rusher', 'gunner', 'drone', 'turret', 'stalker', 'aegis', 'brute', 'sniper', 'swarm'];
const STATES = ['idle', 'move', 'attack', 'death'];

async function boot(page) {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.addInitScript(() => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
    });
    await page.goto('/');
    await page.waitForFunction(() => {
        const g = window.__NEON?.scene?.getScene('Game');
        return !!(g && g.player && g.enemies); // sheets are built in GameScene.create
    }, null, { timeout: 15_000 });
    return errors;
}

test('every regular enemy has a valid sheet, 13 frames and idle / move / attack / death; no validator errors', async ({ page }) => {
    const errors = await boot(page);
    const r = await page.evaluate(({ types, states }) => {
        const game = window.__NEON;
        return types.map((t) => {
            const key = `nk-enemy-${t}`;
            const tex = game.textures.exists(key) ? game.textures.get(key) : null;
            return {
                t,
                frames: tex ? tex.getFrameNames().length : 0,
                anims: states.filter((s) => game.anims.exists(`${key}-${s}`)).length,
            };
        });
    }, { types: TYPES, states: STATES });
    for (const e of r) expect(e, e.t).toEqual({ t: e.t, frames: 13, anims: 4 });
    expect(errors.filter((e) => e.includes('Invalid sprite frame'))).toEqual([]);
    expect(errors).toEqual([]);
});

test('sprite generation fits the 150 ms boot budget', async ({ page }) => {
    await boot(page);
    const stats = await page.evaluate(async () => (await import('/src/art/enemySprites.js')).ENEMY_ART_STATS);
    expect(stats.sheets).toBe(9);
    expect(stats.invalid).toBe(0);
    expect(stats.ms).toBeLessThanOrEqual(150);
});

test('no two regular enemies share a silhouette: 16x16 alpha-mask IoU < 0.75 for every pair', async ({ page }) => {
    await boot(page);
    const { masks, pairs } = await page.evaluate((types) => {
        const game = window.__NEON;
        const mask16 = (key) => {
            const tex = game.textures.get(key);
            const f = tex.get(0); // idle frame 0
            const c = document.createElement('canvas');
            c.width = f.width;
            c.height = f.height;
            const ctx = c.getContext('2d');
            ctx.drawImage(tex.getSourceImage(), f.cutX, f.cutY, f.width, f.height, 0, 0, f.width, f.height);
            const data = ctx.getImageData(0, 0, f.width, f.height).data;
            const on = (x, y) => data[(y * f.width + x) * 4 + 3] > 128;
            let x0 = f.width, y0 = f.height, x1 = -1, y1 = -1;
            for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
                if (on(x, y)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
            }
            const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
            const s = 16 / Math.max(bw, bh);                      // aspect-preserving fit
            const ox = (16 - bw * s) / 2, oy = (16 - bh * s) / 2;  // letterbox, centred
            const m = [];
            for (let v = 0; v < 16; v++) for (let u = 0; u < 16; u++) {
                const sx = Math.floor((u + 0.5 - ox) / s), sy = Math.floor((v + 0.5 - oy) / s);
                m.push(sx >= 0 && sy >= 0 && sx < bw && sy < bh && on(x0 + sx, y0 + sy) ? 1 : 0);
            }
            return m;
        };
        const masks = Object.fromEntries(types.map((t) => [t, mask16(`nk-enemy-${t}`)]));
        const pairs = [];
        for (let i = 0; i < types.length; i++) for (let j = i + 1; j < types.length; j++) {
            const a = masks[types[i]], b = masks[types[j]];
            let inter = 0, union = 0;
            for (let k = 0; k < 256; k++) { inter += a[k] & b[k]; union += a[k] | b[k]; }
            pairs.push([types[i], types[j], inter / union]);
        }
        return { masks, pairs };
    }, TYPES);
    for (const t of TYPES) expect(masks[t].reduce((s, v) => s + v, 0), t).toBeGreaterThan(20);
    expect(pairs).toHaveLength(36);
    for (const [a, b, iou] of pairs) expect(iou, `${a} vs ${b}`).toBeLessThan(0.75);
});

test('spawned enemies wear their own sheet at scale 1 (elites keep their tint and scale)', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate((types) => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        return types.map((t) => {
            const e = g.spawnEnemy(t, { x: p.sprite.x + 400, y: p.sprite.y - 40 }, 0, { eliteMod: null });
            const s = e.skin.sprite;
            return { t, tex: s.texture.key, scale: s.scaleX, tint: e.skin.baseTint, anim: s.anims.currentAnim && s.anims.currentAnim.key };
        });
    }, TYPES);
    for (const e of r) expect(e).toEqual({ t: e.t, tex: `nk-enemy-${e.t}`, scale: 1, tint: null, anim: `nk-enemy-${e.t}-idle` });
});

test('a malformed frame never throws: it logs "Invalid sprite frame" and renders the magenta checkerboard', async ({ page }) => {
    await boot(page);
    const logged = [];
    page.on('console', (m) => { if (m.type() === 'error') logged.push(m.text()); });
    const r = await page.evaluate(async () => {
        const { renderSheet } = await import('/src/art/enemySprites.js');
        const ok = ['....', '.11.', '.22.', '....'];
        const art = {
            w: 4, h: 4, accents: {},
            frames: {
                idle: [ok, ['....', '.11', '.22.', '....']],        // short row
                move: [ok, ok, ['....', '.zz.', '....', '....'], ok], // unknown character
                attack: [ok, ok, ok, ok.slice(0, 3)],               // too few rows
                death: [ok, ok],                                    // missing frame
            },
        };
        const { canvas, invalid } = renderSheet('test', art);
        const px = (x, y) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data];
        return { invalid, width: canvas.width, bad: px(4, 0), good: px(1, 1) };
    });
    expect(r.invalid).toBe(4);
    expect(r.width).toBe(13 * 4);
    expect(r.bad).toEqual([255, 0, 255, 255]);       // frame 1 (idle 1): checkerboard
    expect(r.good).toEqual([0x1a, 0x1d, 0x2e, 255]); // frame 0 drawn from the palette
    expect(logged).toEqual([
        'Invalid sprite frame [test:idle:1] at row 1',
        'Invalid sprite frame [test:move:2] at row 1',
        'Invalid sprite frame [test:attack:3] at row 3',
        'Invalid sprite frame [test:death:2] at row 0',
    ]);
});
