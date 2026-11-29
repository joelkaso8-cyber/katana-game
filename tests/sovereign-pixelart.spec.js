// Neon Sovereign pixel art: crisp (nearest) sampling, the Dash-Slash smear as the brightest
// frame, seamless background tiles, sprites wired into the run, rain cap and the Mobile
// Adaptive Guardrail (visual load only, never hitboxes).
import { test, expect } from '@playwright/test';

async function boot(page, mode = 'feeltest', url = '/') {
    await page.goto(url);
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate((m) => window.__sov.start(m), mode);
}

/** Draws every hero x weapon sheet (boot only draws KAIRO; runs draw theirs on demand) and registers their anims. */
async function allHeroes(page) {
    await page.evaluate(async () => {
        const { PixelArtFactory, PLAYER_STYLES, HERO_IDS } = await import('/src/systems/PixelArtFactory.js');
        const { registerAnimations } = await import('/src/anim/Animations.js');
        PixelArtFactory.use(window.__NEON.textures);
        for (const h of HERO_IDS) for (const s of PLAYER_STYLES) PixelArtFactory.generatePlayer(s, h);
        registerAnimations(window.__NEON.anims);
    });
}

test('pixel-art config: pixelArt, roundPixels, no antialias, NEAREST sampling on generated sheets', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
        const G = window.__NEON;
        const gl = G.renderer.gl;
        const src = G.textures.get('player-idle').source[0];
        return {
            pixelArt: G.config.pixelArt, roundPixels: G.config.roundPixels, antialias: G.config.antialias,
            nearest: gl ? src.glTexture.minFilter === gl.NEAREST && src.glTexture.magFilter === gl.NEAREST : true,
        };
    });
    expect(r).toEqual({ pixelArt: true, roundPixels: true, antialias: false, nearest: true });
});

test('the Dash-Slash smear frame is the brightest single frame of every generated sheet', async ({ page }) => {
    await boot(page);
    await allHeroes(page);
    const r = await page.evaluate(async () => {
        const { TEXTURE_KEYS } = await import('/src/anim/Animations.js');
        const G = window.__NEON;
        let best = { key: '', frame: -1, lum: -1 };
        for (const key of TEXTURE_KEYS) {
            const tex = G.textures.get(key);
            const ctx = tex.getSourceImage().getContext('2d');
            for (const name of tex.getFrameNames()) {
                const f = tex.get(name);
                const d = ctx.getImageData(f.cutX, f.cutY, f.cutWidth, f.cutHeight).data;
                let sum = 0;
                for (let i = 0; i < d.length; i += 4) sum += ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255) * (d[i + 3] / 255);
                const lum = sum / (d.length / 4);
                if (lum > best.lum) best = { key, frame: Number(name), lum };
            }
        }
        return best;
    });
    expect(r.key.startsWith('player-dash-slash'), JSON.stringify(r)).toBe(true);
    expect(r.frame).toBe(1);
});

test('background layers: power-of-two width (GL REPEAT) and no seam where a tile wraps', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
        const G = window.__NEON;
        return ['bg-skyline', 'bg-bridges', 'bg-near', 'bg-floor'].map((key) => {
            const c = G.textures.get(key).getSourceImage();
            const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            const px = (x, y) => { const i = (y * c.width + x) * 4; return d[i] + d[i + 1] + d[i + 2] + d[i + 3]; };
            const colDiff = (a, b) => { let s = 0; for (let y = 0; y < c.height; y++) s += Math.abs(px(a, y) - px(b, y)); return s / c.height; };
            let worst = 0;
            for (let x = 0; x < c.width - 1; x++) worst = Math.max(worst, colDiff(x, x + 1));
            return { key, pot: (c.width & (c.width - 1)) === 0, seam: colDiff(c.width - 1, 0), worst };
        });
    });
    for (const l of r) {
        expect(l.pot, l.key).toBe(true);
        expect(l.seam, l.key).toBeLessThanOrEqual(l.worst); // the wrap edge is no worse than any column inside the tile
    }
});

test('run scene: one bounded rooftop arena (no tiling), 1.8x camera, shadows, rain <= 200 on the camera, sprites animate', async ({ page }) => {
    await boot(page, 'run');
    await page.waitForFunction(() => window.__sov.game().enemies.list.some((x) => x.type === 'rusher' || x.type === 'shooter'), null, { timeout: 8000 });
    const r = await page.evaluate(() => {
        const g = window.__sov.game();
        const tiles = g.children.list.filter((o) => o.type === 'TileSprite').length;
        const arena = g.children.list.filter((o) => o.texture && o.texture.key === 'sov-arena')
            .map((o) => ({ w: o.displayWidth, h: o.displayHeight, sf: o.scrollFactorX }));
        const e = g.enemies.list.find((x) => x.type === 'rusher' || x.type === 'shooter');
        return {
            tiles, arena, zoom: g.cameras.main.zoom, shadows: g.arena.shadows.commandBuffer.length > 0, rain: g.rain.drops.length, rainOnCamera: g.rain.drops.every((d) => d.scrollFactorX === 0),
            playerAnim: g.player.sprite.anims.currentAnim.key, enemyAnim: e.anims.currentAnim.key, enemyPlaying: e.anims.isPlaying,
            noRotation: g.player.sprite.rotation === 0,
        };
    });
    expect(r.tiles).toBe(0);
    expect(r.arena).toEqual([{ w: 2400, h: 2400, sf: 1 }]);
    expect(r.zoom).toBeCloseTo(1.8);
    expect(r.shadows).toBe(true);
    expect(r.rain).toBeLessThanOrEqual(200);
    expect(r.rainOnCamera).toBe(true);
    expect(r.playerAnim).toMatch(/^sov:player-(idle|run)$/);
    expect(r.enemyAnim).toMatch(/^sov:enemy-(rusher|shooter)-/);
    expect(r.enemyPlaying).toBe(true);
    expect(r.noRotation).toBe(true);
});

test('actions drive the player animation; the Armory style picks the sprite set', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('neon_sovereign_v1_meta', JSON.stringify({
        version: 1, cores: 0, upgrades: { maxHp: 0, magnetRadius: 0, critChance: 0, extraDash: 0, dashSlashWidth: 0, startingRerolls: 0, slowMoMax: 0, splatterDensity: 0 },
        unlockedStyles: ['neon_katana', 'twin_daggers'], selectedStyle: 'twin_daggers', clearedWaves: [], highScore: 0, lastRunSummary: null,
    })));
    await boot(page);
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        const key = () => g.player.sprite.anims.currentAnim.key;
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        // Waits (up to 400 ms) for the action's animation instead of a fixed sleep, so a stalled
        // frame under parallel test load can't read the previous animation.
        const after = async (action, re) => {
            g.input_.press(action);
            for (let t = 0; t < 40 && !re.test(key()); t++) await wait(10);
            return key();
        };
        const idle = key();
        const slash = await after('attack', /slash/);
        await wait(250);
        const dash = await after('dash', /dash-slash/);
        await wait(300);
        const parry = await after('parry', /parry/);
        return { idle, slash, dash, parry };
    });
    expect(r).toEqual({ idle: 'sov:player-idle-twin', slash: 'sov:player-slash-twin', dash: 'sov:player-dash-slash-twin', parry: 'sov:player-parry-twin' });
});

test('Shielded Elite shows the hex shield overlay and plays the break flash when it breaks', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        const e = g.enemies.spawn('elite', 1500, 1200, 1, { hp: 10000 });
        const shield = e.shieldImg;
        const had = !!shield && shield.anims.currentAnim.key === 'sov:enemy-shielded-shield';
        g.combat.damageEnemy(e, 200, 'test'); // breaks the 50-point shield
        const breaking = shield.anims.currentAnim.key;
        await new Promise((res) => setTimeout(res, 500));
        return { had, breaking, gone: !shield.active && !e.shieldImg };
    });
    expect(r).toEqual({ had: true, breaking: 'sov:enemy-shielded-break', gone: true });
});

test('Mobile Adaptive Guardrail: < 45 FPS lowers rain and splatter, never hitboxes or speeds', async ({ page }) => {
    await boot(page, 'feeltest');
    const r = await page.evaluate(() => {
        const g = window.__sov.game();
        const snap = () => JSON.stringify({ r: g.player.r, w: g.player.w, speed: g.playerStats.moveSpeed, dashW: g.player.dashWidth, scale: g.player.sprite.scaleX });
        const before = snap();
        const guard = new g.perfGuard.constructor(g); // fresh guard: the live one may already have sampled frames
        for (let i = 0; i < 100; i++) guard.sample(30); // ~33 FPS: one step after the 2 s warm-up
        const step1 = { level: guard.level, rain: g.rain.limit, splat: g.splatter.maxDraws };
        for (let i = 0; i < 200; i++) guard.sample(30);
        const step2 = { level: guard.level, rain: g.rain.limit, splat: g.splatter.maxDraws };
        return { step1, step2, same: before === snap() };
    });
    expect(r.step1).toEqual({ level: 1, rain: 100, splat: 20 });
    expect(r.step2).toEqual({ level: 2, rain: 40, splat: 10 });
    expect(r.same).toBe(true);
});

test('a healthy frame rate never degrades', async ({ page }) => {
    await boot(page, 'feeltest');
    const level = await page.evaluate(() => {
        const g = window.__sov.game();
        const guard = new g.perfGuard.constructor(g);
        for (let i = 0; i < 400; i++) guard.sample(16.7);
        return guard.level;
    });
    expect(level).toBe(0);
});

test('Sovereign animations never hijack the campaign ones (shared global anims)', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON.anims.exists('player-idle')); // the campaign registered its hero
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate(() => window.__sov.start('feeltest'));
    const r = await page.evaluate(() => {
        const G = window.__NEON;
        const g = window.__sov.game();
        return {
            campaignIdle: G.anims.get('player-idle').frames[0].textureKey,
            sovIdle: G.anims.get('sov:player-idle').frames[0].textureKey,
            playerTexture: g.player.sprite.texture.key,
        };
    });
    expect(r).toEqual({ campaignIdle: 'player-idle-sheet', sovIdle: 'player-idle', playerTexture: 'player-idle' });
});

// ----- 64 x 64 heroes (Phase 1 expansion) -----

test('64x64 heroes: every player frame is 64x64; hitbox r 14, on-screen size 64 px at scale 1', async ({ page }) => {
    await boot(page);
    await allHeroes(page);
    const r = await page.evaluate(async () => {
        const { TEXTURE_KEYS } = await import('/src/anim/Animations.js');
        const G = window.__NEON;
        const bad = [];
        for (const key of TEXTURE_KEYS.filter((k) => k.startsWith('player-'))) {
            const tex = G.textures.get(key);
            for (const name of tex.getFrameNames()) {
                const f = tex.get(name);
                if (f.cutWidth !== 64 || f.cutHeight !== 64) bad.push(`${key}#${name}`);
            }
        }
        const p = window.__sov.game().player;
        return { bad, hitbox: p.hitboxRadius, r: p.r, render: p.renderSize, scale: p.sprite.scaleX, display: p.sprite.displayWidth };
    });
    expect(r.bad).toEqual([]);
    expect(r).toMatchObject({ hitbox: 14, r: 14, render: 64, scale: 1, display: 64 });
});

test('smear invariant: the Dash-Slash smear frame of every hero holds the brightest pixel of the whole atlas', async ({ page }) => {
    await boot(page);
    await allHeroes(page);
    const r = await page.evaluate(async () => {
        const { TEXTURE_KEYS } = await import('/src/anim/Animations.js');
        const G = window.__NEON;
        let smearMin = Infinity;
        let otherMax = -1;
        let otherAt = '';
        const smears = [];
        for (const key of TEXTURE_KEYS) {
            const tex = G.textures.get(key);
            const ctx = tex.getSourceImage().getContext('2d');
            for (const name of tex.getFrameNames()) {
                const f = tex.get(name);
                const d = ctx.getImageData(f.cutX, f.cutY, f.cutWidth, f.cutHeight).data;
                let max = 0;
                for (let i = 0; i < d.length; i += 4) max = Math.max(max, ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255) * (d[i + 3] / 255));
                if (/^player-dash-slash/.test(key) && Number(name) === 1) { smearMin = Math.min(smearMin, max); smears.push(key); } else if (max > otherMax) { otherMax = max; otherAt = `${key}#${name}`; }
            }
        }
        return { smearMin, otherMax, otherAt, smears: smears.length };
    });
    expect(r.smears).toBe(16); // 4 heroes x 4 weapons
    expect(r.smearMin, r.otherAt).toBeGreaterThan(r.otherMax);
});

test('hero silhouettes differ pairwise at a 32x32 downscale', async ({ page }) => {
    await boot(page);
    await allHeroes(page);
    const diffs = await page.evaluate(() => {
        const G = window.__NEON;
        const mask = (key) => {
            const tex = G.textures.get(key);
            const f = tex.get(0);
            const d = tex.getSourceImage().getContext('2d').getImageData(f.cutX, f.cutY, 64, 64).data;
            const m = new Uint8Array(32 * 32);
            for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (d[(y * 64 + x) * 4 + 3] > 120) m[(y >> 1) * 32 + (x >> 1)] = 1;
            return m;
        };
        const heroes = { kairo: 'player-idle', vex: 'player-idle-vex', titan09: 'player-idle-titan09', nyx: 'player-idle-nyx' };
        const masks = Object.fromEntries(Object.entries(heroes).map(([h, k]) => [h, mask(k)]));
        const ids = Object.keys(masks);
        const out = {};
        for (let i = 0; i < ids.length; i++) {
            for (let j = i + 1; j < ids.length; j++) {
                let n = 0;
                for (let k = 0; k < 1024; k++) n += masks[ids[i]][k] !== masks[ids[j]][k] ? 1 : 0;
                out[`${ids[i]}/${ids[j]}`] = n;
            }
        }
        return out;
    });
    for (const [pair, n] of Object.entries(diffs)) expect(n, pair).toBeGreaterThanOrEqual(40);
});

test('hero lighting: no full dark outline, a top-left rim, an emissive accent visor', async ({ page }) => {
    await boot(page);
    await allHeroes(page);
    const r = await page.evaluate(() => {
        const G = window.__NEON;
        const accents = { 'player-idle': [0, 255, 255], 'player-idle-vex': [255, 0, 255], 'player-idle-titan09': [255, 170, 0], 'player-idle-nyx': [43, 255, 176] };
        const out = {};
        for (const [key, acc] of Object.entries(accents)) {
            const tex = G.textures.get(key);
            const f = tex.get(0);
            const d = tex.getSourceImage().getContext('2d').getImageData(f.cutX, f.cutY, 64, 64).data;
            const A = (x, y) => (x < 0 || y < 0 || x > 63 || y > 63 ? 0 : d[(y * 64 + x) * 4 + 3]);
            const lum = (x, y) => { const i = (y * 64 + x) * 4; return 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; };
            let edges = 0; let dark = 0; let tl = 0; let tlN = 0; let br = 0; let brN = 0; let visor = false;
            for (let y = 0; y < 64; y++) {
                for (let x = 0; x < 64; x++) {
                    if (A(x, y) < 255) continue;
                    const i = (y * 64 + x) * 4;
                    if (y < 24 && d[i] === acc[0] && d[i + 1] === acc[1] && d[i + 2] === acc[2]) visor = true;
                    const up = A(x, y - 1) < 120 || A(x - 1, y) < 120;
                    const down = A(x, y + 1) < 120 || A(x + 1, y) < 120;
                    if (!up && !down) continue;
                    edges++;
                    if (d[i] === 8 && d[i + 1] === 8 && d[i + 2] === 26) dark++; // P.shadow
                    if (up && !down) { tl += lum(x, y); tlN++; }
                    if (down && !up) { br += lum(x, y); brN++; }
                }
            }
            out[key] = { darkFrac: dark / edges, tl: tl / tlN, br: br / brN, visor };
        }
        return out;
    });
    for (const [key, v] of Object.entries(r)) {
        expect(v.darkFrac, key).toBeLessThan(0.25);
        expect(v.tl, key).toBeGreaterThan(v.br);
        expect(v.visor, key).toBe(true);
    }
});
