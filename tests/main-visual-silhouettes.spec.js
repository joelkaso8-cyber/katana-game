// Enemy pixel art (src/art/enemySprites.js): regular enemies (part 1), mini-bosses,
// the clone pod and the biome Wardens (part 2). Every sheet validates and registers
// its four animations, generation stays inside the boot budget, and no two sets
// share a silhouette (16x16 alpha-mask IoU < 0.75 on idle frame 0).
import { test, expect } from '@playwright/test';

const REGULAR = ['rusher', 'gunner', 'drone', 'turret', 'stalker', 'aegis', 'sniper', 'swarm'];
// brute is a mini-boss sheet now (72x72); counted once.
const MINI_BOSSES = ['brute', 'splitter', 'splitter_clone', 'cyber_samurai', 'tesla_warden'];
// Campaign bosses (part 3): a phase 1 and a phase 2 sheet each.
const BOSS_IDS = ['vault_guardian', 'chronos_phantom', 'warden_prime', 'dr_vance'];
const BOSSES = BOSS_IDS.flatMap((b) => [`${b}_p1`, `${b}_p2`]);
const TYPES = [...REGULAR, ...MINI_BOSSES, ...BOSSES];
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

test('every enemy, mini-boss, clone and Warden sheet is valid: 13 frames, idle / move / attack / death; no validator errors', async ({ page }) => {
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

test('sprite generation for the full roster (21 sheets) fits the 300 ms boot budget, at native sizes', async ({ page }) => {
    await boot(page);
    const { stats, sizes } = await page.evaluate(async () => {
        const m = await import('/src/art/enemySprites.js');
        const all = window.__NEON.cache.json.get(m.ENEMY_FRAMES_KEY);
        return { stats: m.ENEMY_ART_STATS, sizes: Object.fromEntries(Object.entries(all).map(([k, a]) => [k, [a.w, a.h]])) };
    });
    expect(sizes).toMatchObject({
        brute: [72, 72], splitter: [68, 68], splitter_clone: [40, 40], cyber_samurai: [64, 64], tesla_warden: [64, 64],
        vault_guardian_p1: [96, 96], vault_guardian_p2: [96, 96], chronos_phantom_p1: [96, 96], chronos_phantom_p2: [96, 96],
        warden_prime_p1: [128, 128], warden_prime_p2: [128, 128], dr_vance_p1: [96, 96], dr_vance_p2: [96, 96],
    });
    expect(Object.keys(sizes).sort()).toEqual([...TYPES].sort());
    expect(stats.sheets).toBe(21);
    expect(stats.invalid).toBe(0);
    expect(stats.ms).toBeLessThanOrEqual(300);
});

test('no two characters share a silhouette (IoU < 0.75); a boss\'s own _p1 / _p2 still differ (IoU < 0.96)', async ({ page }) => {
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
    expect(pairs).toHaveLength(210);
    const boss = (k) => k.replace(/_p[12]$/, '');
    const samePhasePair = ([a, b]) => a !== b && a.endsWith('_p1') && b.endsWith('_p2') && boss(a) === boss(b);
    const phasePairs = pairs.filter(samePhasePair);
    expect(phasePairs.map(([a]) => boss(a))).toEqual(BOSS_IDS);
    for (const [a, b, iou] of phasePairs) expect(iou, `${a} vs ${b} (phase delta)`).toBeLessThan(0.96);
    for (const [a, b, iou] of pairs.filter((p) => !samePhasePair(p))) expect(iou, `${a} vs ${b}`).toBeLessThan(0.75);
});

test('spawned enemies, the Splitter and its clones wear their own sheet at scale 1, untinted', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async (types) => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const look = (e) => {
            const s = e.skin.sprite;
            return { tex: s.texture.key, scale: s.scaleX, tint: e.skin.baseTint, anim: s.anims.currentAnim && s.anims.currentAnim.key };
        };
        const at = { x: p.sprite.x + 400, y: p.sprite.y - 40 };
        const plain = Object.fromEntries(types.map((t) => [t, look(g.spawnEnemy(t, at, 0, { eliteMod: null }))]));
        const elite = CONFIG.ELITE_MODIFIERS[0];
        return {
            plain,
            clone: look(g.spawnEnemy('splitter', at, 0, { clone: true, eliteMod: null })),
            eliteSplitter: look(g.spawnEnemy('splitter', at, 0, { eliteMod: elite })),
            eliteClone: look(g.spawnEnemy('splitter', at, 0, { clone: true, eliteMod: elite })),
            eliteRusher: look(g.spawnEnemy('rusher', at, 0, { eliteMod: elite })),
            eliteTint: CONFIG.ELITE_TINT, eliteScale: CONFIG.ELITE_SCALE,
        };
    }, [...REGULAR, 'brute', 'splitter']);
    const own = (k) => ({ tex: `nk-enemy-${k}`, scale: 1, tint: null, anim: `nk-enemy-${k}-idle` });
    for (const [t, got] of Object.entries(r.plain)) expect(got, t).toEqual(own(t));
    expect(r.clone).toEqual(own('splitter_clone'));
    expect(r.eliteSplitter).toEqual(own('splitter'));
    expect(r.eliteClone).toEqual(own('splitter_clone'));
    // A regular Elite still reads as an Elite.
    expect(r.eliteRusher).toEqual({ ...own('rusher'), tint: r.eliteTint, scale: r.eliteScale });
});

test('biome Wardens wear their sheet by base: phantom -> cyber_samurai, guardian -> tesla_warden; telegraphs play attack', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const { MAPS } = await import('/src/data/maps.js');
        const g = window.__NEON.scene.getScene('Game');
        const defs = Object.values(MAPS).map((m) => m.biomeWarden).filter(Boolean);
        const out = {};
        for (const base of ['phantom', 'guardian']) {
            const def = defs.find((d) => d.base === base);
            const before = g.enemies.length;
            g.spawnBoss({ warden: def, kind: base === 'phantom' ? 'phantom' : undefined, name: def.name, tint: def.tint, hp: 1e6 });
            const t0 = performance.now();
            while (!g.enemies.slice(before).some((e) => e.isWarden) && performance.now() - t0 < 5000) await new Promise((res) => setTimeout(res, 50));
            const w = g.enemies.slice(before).find((e) => e.isWarden);
            w.pattern.phase = 'telegraph';
            w.pattern.timer = 1e9;
            w.skin.sync(0);
            const s = w.skin.sprite;
            out[base] = { tex: s.texture.key, scale: s.scaleX, tint: w.skin.baseTint, anim: s.anims.currentAnim && s.anims.currentAnim.key };
        }
        return out;
    });
    expect(r.phantom).toEqual({ tex: 'nk-enemy-cyber_samurai', scale: 1, tint: null, anim: 'nk-enemy-cyber_samurai-attack' });
    expect(r.guardian).toEqual({ tex: 'nk-enemy-tesla_warden', scale: 1, tint: null, anim: 'nk-enemy-tesla_warden-attack' });
});

test('campaign bosses spawn on their _p1 sheet and swap to _p2 once a hit takes them to 50% HP; no console errors', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = await boot(page);
    const r = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 1e15;
        const frame = () => new Promise((res) => setTimeout(res, 60));
        const look = (b) => ({ tex: b.skin.sprite.texture.key, scale: b.skin.sprite.scaleX, tint: b.skin.baseTint });
        const out = {};
        for (const name of ['VAULT GUARDIAN', 'CHRONOS PHANTOM', 'WARDEN PRIME', 'DR. VANCE']) {
            const waveIndex = CONFIG.WAVES.findIndex((w) => w.boss && w.boss.name === name);
            const prev = g.boss;
            g.spawnBoss({ ...CONFIG.WAVES[waveIndex].boss }, waveIndex);
            const t0 = performance.now();
            while ((!g.boss || g.boss === prev) && performance.now() - t0 < 5000) await frame();
            const b = g.boss;
            await frame();
            const p1 = look(b);
            // One real hit from just above half HP takes it to phase 2.
            b.hp = Math.floor(b.maxHp * 0.5) + 1;
            b.invincibleUntil = 0;
            b.takeHit(b.sprite.x - 20, 1, 2);
            const t1 = performance.now();
            while (b.skin.sprite.texture.key === p1.tex && performance.now() - t1 < 2000) await frame();
            out[name] = { p1, p2: look(b), half: b.hp <= b.maxHp * 0.5, anim: b.skin.sprite.anims.currentAnim && b.skin.sprite.anims.currentAnim.key };
            b.hp = 0;
            b.dead = true; // out of the way of the next boss
            b.skin.destroy();
            b.sprite.destroy();
            g.enemies = g.enemies.filter((e) => e !== b);
        }
        return out;
    });
    for (const [name, id] of [['VAULT GUARDIAN', 'vault_guardian'], ['CHRONOS PHANTOM', 'chronos_phantom'], ['WARDEN PRIME', 'warden_prime'], ['DR. VANCE', 'dr_vance']]) {
        expect(r[name].p1, name).toEqual({ tex: `nk-enemy-${id}_p1`, scale: 1, tint: null });
        expect(r[name].p2, name).toEqual({ tex: `nk-enemy-${id}_p2`, scale: 1, tint: null });
        expect(r[name].half, name).toBe(true);
        expect(r[name].anim, name).toMatch(new RegExp(`^nk-enemy-${id}_p2-`));
    }
    expect(errors).toEqual([]);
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
