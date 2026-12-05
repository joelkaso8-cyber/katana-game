// Roguelike rebalance: tougher enemies and bosses, a third phase for hover bosses, chip drafts
// earned by level-ups (spent at wave clear), stages earned only, tighter heals.
import { test, expect } from '@playwright/test';
import { ENEMY_HP_MULT, ENEMY_DAMAGE_MULT, BOSS_HP_MULT, POST_BOSS_HEAL_FRACTION, waveDamageMult } from '../src/waves.js';
import { MARKET_HEAL_FRAC } from '../src/market.js';
import { CONFIG } from '../src/config.js';

test('pure rules: multipliers and margins', () => {
    expect([ENEMY_HP_MULT, ENEMY_DAMAGE_MULT, BOSS_HP_MULT]).toEqual([1.75, 1.25, 1.75]);
    expect(waveDamageMult(1)).toBeCloseTo(1.25, 9);
    expect(POST_BOSS_HEAL_FRACTION).toBe(0.15);
    expect(MARKET_HEAL_FRAC).toBe(0.25);
    expect(CONFIG.BOSS_P3_PCT).toBeLessThan(CONFIG.BOSS_PHASE2_PCT);
});

async function startRun(page) {
    await page.addInitScript(() => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
    });
    await page.goto('/?debug=1');
    await page.waitForFunction(() => {
        const g = window.__NEON?.scene?.getScene('Game');
        return !!(g && g.player && g.enemies);
    }, null, { timeout: 10_000 });
}

test('a hover boss enters phase 3 at 25% HP: faster fire, every shot a fan', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await startRun(page);
    const r = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        g.spawnBoss(CONFIG.WAVES[4].boss, 4);
        for (let i = 0; i < 100 && !g.boss; i++) await new Promise((res) => setTimeout(res, 50)); // after the spawn telegraph
        const b = g.boss;
        const out = { kind: b.kind, can: b.canPhase2 };
        b.hp = Math.floor(b.maxHp * 0.5); b.checkPhase2();
        out.p2 = { phase2: b.phase2, phase3: !!b.phase3, interval: b.fireInterval };
        b.hp = Math.floor(b.maxHp * 0.2); b.checkPhase2();
        out.p3 = { phase3: b.phase3, interval: b.fireInterval };
        return out;
    });
    expect(r).toMatchObject({ kind: 'guardian', can: true, p2: { phase2: true, phase3: false } });
    expect(r.p3.phase3).toBe(true);
    expect(r.p3.interval).toBeLessThan(r.p2.interval);
    expect(errors).toEqual([]);
});

test('stages cannot be bought; heroes still can', async ({ page }) => {
    await startRun(page);
    const r = await page.evaluate(async () => {
        const save = await import('/src/save.js');
        const s = save.loadSave();
        s.currency.shards = 5000;
        save.writeSave(s);
        return { price: save.unlockPrice('stages', 'NEON_ROOFTOPS'), stage: save.buyUnlock('stages', 'NEON_ROOFTOPS'), hero: save.buyUnlock('characters', 'VEX'), shards: save.getShards() };
    });
    expect(r).toEqual({ price: null, stage: 'poor', hero: 'bought', shards: 5000 - 450 });
});
