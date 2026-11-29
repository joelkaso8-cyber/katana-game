// Neon Sovereign pixel art: crisp (nearest) sampling, the Dash-Slash smear as the brightest
// frame, seamless background tiles, sprites wired into the run, rain cap and the Mobile
// Adaptive Guardrail (visual load only, never hitboxes).
import { test, expect } from '@playwright/test';

async function boot(page, mode = 'feeltest', url = '/') {
    await page.goto(url);
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate((m) => window.__sov.start(m), mode);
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
        const idle = key();
        g.input_.press('attack');
        await wait(50);
        const slash = key();
        await wait(250);
        g.input_.press('dash');
        await wait(60);
        const dash = key();
        await wait(300);
        g.input_.press('parry');
        await wait(50);
        const parry = key();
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
