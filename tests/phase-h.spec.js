// Phase H: 30-wave progression (waves 16-30, six stages, milestone bosses, scaling).
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

async function startGameplay(page) {
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = Infinity; });
}

// Clears the current wave silently and spawns wave `index` (0-based) directly.
async function forceWave(page, index) {
    await page.evaluate((idx) => {
        const g = window.__NEON.scene.getScene('Game');
        for (const e of g.enemies) {
            e.dead = true;
            e.cleanup();
            if (e.skin) {
                e.skin.destroy();
                g.skins = g.skins.filter((s) => s !== e.skin);
            }
            if (e.aura) e.aura.destroy();
        }
        g.enemies = [];
        g.boss = null;
        for (const b of g.bullets) b.destroy();
        g.bullets = [];
        g.currentWave = idx;
        g.spawnWave(idx);
    }, index);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').waveState === 'active', null, { timeout: 5_000 });
}

const total = (w) => (w.rushers ?? 0) + (w.gunners ?? 0) + (w.drones ?? 0) + (w.turrets ?? 0);

test('CONFIG defines 30 valid waves with escalating normal waves 16-29', async ({ page }) => {
    await page.goto('/');
    const c = await page.evaluate(async () => {
        const { CONFIG, eliteChanceFor } = await import('/src/config.js');
        return {
            waves: CONFIG.WAVES,
            elite: CONFIG.WAVES.map((_, i) => eliteChanceFor(i)),
            eliteMax: CONFIG.ELITE_CHANCE_MAX,
            eliteBase: CONFIG.ELITE_CHANCE,
            themes: CONFIG.THEMES.length,
            layouts: CONFIG.PLATFORM_LAYOUTS.length,
            perTheme: CONFIG.WAVES_PER_THEME,
            bountyFrom: CONFIG.BOUNTY_FROM_WAVE_INDEX,
            storageKeys: Object.values(CONFIG.STORAGE_KEYS),
        };
    });
    expect(c.waves.length).toBe(30);
    expect(c.themes).toBe(c.waves.length / c.perTheme);
    expect(c.layouts).toBe(c.themes);

    // Every normal wave: whole, non-negative counts and at least one enemy.
    for (const [i, w] of c.waves.entries()) {
        if (w.boss) continue;
        for (const k of ['rushers', 'gunners', 'drones', 'turrets']) {
            expect(Number.isInteger(w[k] ?? 0), `wave ${i + 1} ${k}`).toBe(true);
            expect(w[k] ?? 0).toBeGreaterThanOrEqual(0);
        }
        expect(total(w), `wave ${i + 1}`).toBeGreaterThan(0);
    }

    // Waves 16-29: only 20 and 25 are bosses; enemy counts never drop wave to wave
    // inside a stage, and each stage's average is bigger than the one before.
    const late = c.waves.slice(15, 29);
    const bossWaves = late.map((w, i) => (w.boss ? i + 16 : null)).filter(Boolean);
    expect(bossWaves).toEqual([20, 25]);
    const stageAvg = (from, to) => {
        const ws = c.waves.slice(from - 1, to).filter((w) => !w.boss);
        return ws.reduce((s, w) => s + total(w), 0) / ws.length;
    };
    expect(stageAvg(16, 19)).toBeGreaterThan(stageAvg(11, 14));
    expect(stageAvg(21, 24)).toBeGreaterThan(stageAvg(16, 19));
    expect(stageAvg(26, 29)).toBeGreaterThan(stageAvg(21, 24));
    for (const [from, to] of [[16, 19], [21, 24], [26, 29]]) {
        for (let n = from + 1; n <= to; n++) {
            expect(total(c.waves[n - 1]), `wave ${n}`).toBeGreaterThanOrEqual(total(c.waves[n - 2]));
        }
    }

    // Elite chance: none before wave 4, the base chance through wave 15, then rising.
    expect(c.elite.slice(0, 3)).toEqual([0, 0, 0]);
    const normalElite = c.waves.map((w, i) => (w.boss ? null : c.elite[i])).filter((x) => x !== null);
    for (let i = 1; i < normalElite.length; i++) expect(normalElite[i]).toBeGreaterThanOrEqual(normalElite[i - 1]);
    for (let i = 15; i < 29; i++) {
        if (c.waves[i].boss) continue;
        expect(c.elite[i]).toBeGreaterThan(c.eliteBase);
        expect(c.elite[i]).toBeLessThanOrEqual(c.eliteMax);
    }

    // Bounties run on every wave from 2 on, so all of 16-30 get one.
    expect(c.bountyFrom).toBeLessThanOrEqual(15);
    // Storage convention unchanged: every key is still neon_katana_*.
    for (const k of c.storageKeys) expect(k).toMatch(/^neon_katana_/);
});

test('milestone waves: 15 Vault Guardian, 20 Phantom, 25 Warden Prime, 30 Dr. Vance', async ({ page }) => {
    await page.goto('/');
    const m = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const { WAVE_COMMS } = await import('/src/story.js');
        const pick = (n) => CONFIG.WAVES[n - 1].boss;
        return {
            w15: pick(15), w20: pick(20), w25: pick(25), w30: pick(30),
            comms: Object.keys(WAVE_COMMS).map(Number),
        };
    });
    expect(m.w15.name).toBe('VAULT GUARDIAN');
    expect(m.w20.kind).toBe('phantom');
    expect(m.w25).toMatchObject({ name: 'WARDEN PRIME', hp: 60 });
    expect(m.w25.fireMs).toBeLessThan(1400); // faster trigger than the Vault Guardian
    expect(m.w30).toMatchObject({ kind: 'vance', name: 'DR. VANCE' });
    for (const n of [16, 20, 21, 25, 26, 29]) expect(m.comms).toContain(n);
});

test('late waves spawn in game: stage themes, scaled Phantom, Warden Prime and full wave counts', async ({ page }) => {
    const errors = trackErrors(page);
    await startGameplay(page);

    await forceWave(page, 15);
    const w16 = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const w = CONFIG.WAVES[15];
        return {
            theme: g.arena.theme.name,
            enemies: g.enemies.length,
            expected: w.rushers + w.gunners + w.drones + w.turrets,
            bounty: g.bounty && g.bounty.wave,
            hud: window.__NEON.scene.getScene('UI').waveText.text,
        };
    });
    expect(w16.theme).toBe('DATA VAULT');
    expect(w16.enemies).toBe(w16.expected);
    expect(w16.bounty).toBe(15);

    await forceWave(page, 19);
    const w20 = await page.evaluate(async () => {
        const { PhantomEnemy } = await import('/src/enemy.js');
        const g = window.__NEON.scene.getScene('Game');
        return { phantom: g.boss instanceof PhantomEnemy, hp: g.boss.maxHp, theme: g.arena.theme.name };
    });
    expect(w20).toEqual({ phantom: true, hp: 123, theme: 'DATA VAULT' });

    await forceWave(page, 24);
    const w25 = await page.evaluate(async () => {
        const { BossEnemy, PhantomEnemy } = await import('/src/enemy.js');
        const g = window.__NEON.scene.getScene('Game');
        return {
            boss: g.boss instanceof BossEnemy && !(g.boss instanceof PhantomEnemy),
            name: g.boss.name, hp: g.boss.maxHp, theme: g.arena.theme.name,
        };
    });
    expect(w25).toEqual({ boss: true, name: 'WARDEN PRIME', hp: 105, theme: 'CHRONOS CORE' });

    await forceWave(page, 28);
    const w29 = await page.evaluate(() => ({
        theme: window.__NEON.scene.getScene('Game').arena.theme.name,
        hud: window.__NEON.scene.getScene('UI').waveText.text,
    }));
    expect(w29.theme).toBe('CONTROL ROOM');
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('UI').waveText.text)).toContain('WAVE 29 / 30');
    expect(errors).toEqual([]);
});

test('beating the wave 15 and wave 25 bosses no longer ends the run', async ({ page }) => {
    const errors = trackErrors(page);
    await startGameplay(page);
    for (const idx of [14, 24]) {
        await forceWave(page, idx);
        const s = await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            const boss = g.boss;
            boss.invincibleUntil = 0;
            const res = boss.takeHit(boss.sprite.x, 1, boss.hp);
            if (res === 'kill') g.registerKill(boss);
            // The boss XP can open the level-up cards, which pause the clock: pick one.
            while (g.skillSelectActive && g.skillOffers) g.chooseSkill(g.skillOffers[0].id);
            return { res, victory: g.victory };
        });
        expect(s).toEqual({ res: 'kill', victory: false });
    }
    expect(errors).toEqual([]);
});
