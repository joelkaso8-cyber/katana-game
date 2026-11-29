// Neon Sovereign Phase 2 (DENSITY): __bosstest, pool hard caps, wave mix and scaling,
// XP magnet / level curve / chime, the PERK_DRAFT overlay and its Tab reroll.
import { test, expect } from '@playwright/test';

async function boot(page, mode) {
    await page.goto('/');
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate((m) => window.__sov.start(m), mode);
}

test('__bosstest: wave 5 boss intro, telegraphs, kill rewards and high-tier draft', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await page.waitForFunction(() => typeof window.__bosstest === 'function');
    const verdict = await page.evaluate(() => window.__bosstest());
    expect(verdict, JSON.stringify(await page.evaluate(() => window.__lastReport))).toBe('PASS');
    expect(errors).toEqual([]);
});

test('pools refuse spawns past their hard caps', async ({ page }) => {
    await boot(page, 'feeltest');
    const r = await page.evaluate(() => {
        const g = window.__sov.game();
        for (let i = 0; i < 200; i++) g.enemies.spawn('dummy', 100 + (i % 20) * 50, 100 + Math.floor(i / 20) * 50);
        for (let i = 0; i < 350; i++) g.projectiles.fire(1200, 1200, 0, 0, { owner: 'player' });
        for (let i = 0; i < 600; i++) g.fx.spawn('sov_dot', 1200, 1200, { life: 5000 });
        for (let i = 0; i < 450; i++) g.xp.drop(300, 300);
        return { e: g.enemies.count, p: g.projectiles.list.length, f: g.fx.live.length, s: g.xp.list.length };
    });
    expect(r).toEqual({ e: 150, p: 300, f: 500, s: 400 });
});

test('waves: quota, wave 1 67/33 rusher/shooter (no elite), 10% elite from wave 3, HP and speed scaling, boss every 5th wave', async ({ page }) => {
    await boot(page, 'run');
    const r = await page.evaluate(async () => {
        const { SOV, waveHpMult, waveSpeedMult, bossStatsFor } = await import('/src/data/sovereign.js');
        const g = window.__sov.game();
        const sample = (wave) => { // % of 4000 picks per type
            g.waves.wave = wave;
            const counts = { rusher: 0, shooter: 0, elite: 0 };
            for (let i = 0; i < 4000; i++) { const t = g.waves.pickType(); counts[t] = (counts[t] || 0) + 1; }
            return Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Math.round(v / 40)]));
        };
        const mix3 = sample(3);
        const mix = sample(1); // last, so target() and burstSize() below read wave 1
        return {
            mix, mix3,
            hp3: waveHpMult(3), sp20: waveSpeedMult(20), boss5: bossStatsFor(5), boss10: bossStatsFor(10),
            target1: g.waves.target(), burst1: g.waves.burstSize(), cap: SOV.MAX_ACTIVE_ENEMIES,
        };
    });
    // Wave 1
    expect(Math.abs(r.mix.rusher - 67)).toBeLessThan(5);
    expect(Math.abs(r.mix.shooter - 33)).toBeLessThan(5);
    expect(r.mix.elite).toBe(0);
    // Wave 3: the Shielded Elite joins at 10%
    expect(Math.abs(r.mix3.elite - 10)).toBeLessThan(4);
    expect(r.hp3).toBeCloseTo(1.45);
    expect(r.sp20).toBe(1.6);
    expect(r.boss5).toEqual({ index: 0, hp: 450, armor: 150 });
    expect(r.boss10.hp).toBeCloseTo(630);
    expect(r.boss10.armor).toBeCloseTo(195);
    expect(r.target1).toBeGreaterThanOrEqual(15);
    expect(r.burst1).toBeGreaterThanOrEqual(60);
});

test('a live wave spawns enemies and its kills count toward the quota', async ({ page }) => {
    await boot(page, 'run');
    await page.waitForFunction(() => window.__sov.game().waves.phase === 'fight' && window.__sov.game().enemies.count >= 10, null, { timeout: 8000 });
    const r = await page.evaluate(() => {
        const g = window.__sov.game();
        g.player.godMode = true;
        const e = g.enemies.list[0];
        g.combat.kill(e, 'test');
        return { wave: g.waves.wave, killed: g.waves.killed, quota: g.waves.quota };
    });
    expect(r).toEqual({ wave: 1, killed: 1, quota: 70 });
});

test('XP: magnet pulls shards, 5 + N*3 curve, rising chime, draft opens and Tab rerolls', async ({ page }) => {
    await boot(page, 'feeltest');
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        const p = g.player;
        g.xp.drop(p.x + 100, p.y);     // inside the 120 px magnet
        g.xp.drop(p.x + 400, p.y);     // outside
        await new Promise((res) => setTimeout(res, 600));
        const afterMagnet = { collected: g.xp.collected, left: g.xp.list.length };
        const steps = [];
        for (let i = 0; i < 7; i++) { g.xp.collect(); steps.push(g.xp.lastSemitone); }
        return { afterMagnet, steps, level: g.xp.level, xp: g.xp.xp, state: g.state, rerolls: g.xp.rerolls };
    });
    expect(r.afterMagnet).toEqual({ collected: 1, left: 1 });
    expect(r.steps[r.steps.length - 1]).toBeGreaterThan(r.steps[0]);
    expect(r.level).toBe(2);             // level 1 needs 8 shards
    expect(r.xp).toBe(0);
    expect(r.state).toBe('PERK_DRAFT');
    await page.waitForTimeout(200);
    const before = await page.evaluate(() => window.__sov.game().xp.currentDraft.offer.map((o) => o.perk.id).join());
    await page.keyboard.press('Tab');
    const after = await page.evaluate(() => ({ rerolls: window.__sov.game().xp.rerolls, state: window.__sov.game().state }));
    expect(after).toEqual({ rerolls: 0, state: 'PERK_DRAFT' });
    await page.waitForTimeout(200);
    await page.keyboard.press('1');
    const done = await page.evaluate(() => ({ state: window.__sov.game().state, perks: window.__sov.game().perks.taken.length }));
    expect(done).toEqual({ state: 'PLAY', perks: 1 });
    expect(before.length).toBeGreaterThan(0);
});
