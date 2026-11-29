// Neon Sovereign Phase 4 (META): MetaSave schema and fallbacks, first-clear x2 cores,
// Armory costs and levels, Katana styles, and PlayerStats.applyMeta feeding the run.
import { test, expect } from '@playwright/test';

const KEY = 'neon_sovereign_v1_meta';

async function boot(page, mode = 'feeltest', seed = undefined) {
    if (seed !== undefined) await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, seed]);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate((m) => window.__sov.start(m), mode);
}

test('fresh save: v1 defaults, no warning', async ({ page }) => {
    const warns = [];
    page.on('console', (m) => { if (m.type() === 'warning' && m.text().includes('MetaSave')) warns.push(m.text()); });
    await boot(page);
    const d = await page.evaluate(() => window.__NEON.registry.get('sovMeta').data);
    expect(d).toEqual({
        version: 1, cores: 0,
        upgrades: { maxHp: 0, magnetRadius: 0, critChance: 0, extraDash: 0, dashSlashWidth: 0, startingRerolls: 0, slowMoMax: 0, splatterDensity: 0 },
        unlockedStyles: ['neon_katana'], selectedStyle: 'neon_katana', selectedHero: 'kairo', selectedAbility: 'phase_blink',
        clearedWaves: [], highScore: 0, lastRunSummary: null,
    });
    expect(warns).toEqual([]);
});

for (const [name, seed] of [['corrupt JSON', '{oops'], ['unknown version', '{"version":2,"cores":999}'], ['missing keys', '{"version":1,"cores":40}']]) {
    test(`${name}: falls back to defaults with exactly one console.warn`, async ({ page }) => {
        const warns = [];
        page.on('console', (m) => { if (m.type() === 'warning' && m.text().includes('MetaSave')) warns.push(m.text()); });
        await boot(page, 'feeltest', seed);
        const d = await page.evaluate(() => window.__NEON.registry.get('sovMeta').data);
        expect(d.version).toBe(1);
        expect(d.cores).toBe(name === 'missing keys' ? 40 : 0);
        expect(d.selectedStyle).toBe('neon_katana');
        expect(warns.length).toBe(1);
    });
}

test('first clear of a wave pays x2 cores and is remembered', async ({ page }) => {
    await boot(page, 'run');
    const r = await page.evaluate(() => {
        const g = window.__sov.game();
        g.waves.wave = 3;
        const first = g.awardCores(2, true);
        g.onWaveEnd(3);
        const again = g.awardCores(2, true);
        const saved = JSON.parse(localStorage.getItem('neon_sovereign_v1_meta'));
        return { first, again, cleared: saved.clearedWaves, cores: saved.cores };
    });
    expect(r.first).toBe(4);
    expect(r.again).toBe(2);
    expect(r.cleared).toContain(3);
    expect(r.cores).toBe(4 + 4 + 2); // onWaveEnd pays its own first-clear x2 before marking wave 3
});

test('Armory: 5 levels at 15/30/60/110/180, then MAX; styles cost 75 / 120 and apply', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const { Armory } = await import('/src/systems/Armory.js');
        const meta = window.__NEON.registry.get('sovMeta');
        meta.data.cores = 1000;
        const a = new Armory(meta);
        const costs = [];
        for (let i = 0; i < 6; i++) { costs.push(a.cost('maxHp')); a.buyUpgrade('maxHp'); }
        const left = meta.data.cores;
        const odachi = a.chooseStyle('heavy_odachi');
        const afterOdachi = meta.data.cores;
        const saved = JSON.parse(localStorage.getItem('neon_sovereign_v1_meta'));
        return { costs, left, odachi, afterOdachi, savedStyle: saved.selectedStyle, savedHp: saved.upgrades.maxHp };
    });
    expect(r.costs).toEqual([15, 30, 60, 110, 180, null]);
    expect(r.left).toBe(1000 - 395);
    expect(r.odachi).toBe(true);
    expect(r.afterOdachi).toBe(1000 - 395 - 120);
    expect(r.savedStyle).toBe('heavy_odachi');
    expect(r.savedHp).toBe(5);
});

test('applyMeta at run start: upgrades and the Heavy Odachi change the player', async ({ page }) => {
    const seed = JSON.stringify({
        version: 1, cores: 0,
        upgrades: { maxHp: 2, magnetRadius: 1, critChance: 5, extraDash: 1, dashSlashWidth: 0, startingRerolls: 2, slowMoMax: 0, splatterDensity: 0 },
        unlockedStyles: ['neon_katana', 'heavy_odachi'], selectedStyle: 'heavy_odachi', clearedWaves: [], highScore: 0, lastRunSummary: null,
    });
    await boot(page, 'feeltest', seed);
    const r = await page.evaluate(() => {
        const g = window.__sov.game();
        const s = g.playerStats;
        return { hp: g.player.hp, magnet: s.magnet, crit: s.critChance, charges: s.dashCharges, rerolls: g.xp.rerolls, width: g.player.dashWidth, kb: s.knockback, parry: s.parryWindow, armor: s.armorBreak };
    });
    expect(r.hp).toBe(120);
    expect(r.magnet).toBe(150);
    expect(r.crit).toBeCloseTo(0.3);
    expect(r.charges).toBe(2);
    expect(r.rerolls).toBe(3);
    expect(r.width).toBeCloseTo(28 * 1.8);
    expect(r.kb).toBe(360);
    expect(r.parry).toBe(160);
    expect(r.armor).toBe(2);
});

test('the Armory scene opens from the Sovereign menu and buys with a key', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page);
    await page.evaluate(() => {
        window.__NEON.registry.get('sovMeta').data.cores = 20;
        for (const s of window.__NEON.scene.getScenes(true)) window.__NEON.scene.stop(s.scene.key);
        window.__NEON.scene.start('SovMenu');
    });
    await page.waitForFunction(() => window.__NEON.scene.isActive('SovMenu'));
    await page.keyboard.press('a');
    await page.waitForFunction(() => window.__NEON.scene.isActive('SovArmory'));
    await page.keyboard.press('1');
    await page.waitForTimeout(100);
    const d = await page.evaluate(() => window.__NEON.registry.get('sovMeta').data);
    expect(d.upgrades.maxHp).toBe(1);
    expect(d.cores).toBe(5);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON.scene.isActive('SovMenu'));
    expect(errors).toEqual([]);
});
