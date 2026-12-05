// M9: milestone chip unlocks. A locked chip opens for free once any stage's best wave reaches
// its milestone (10 / 15 / 20 / 30), alongside the M4 Shard price; the run toasts it on the clear.
import { test, expect } from '@playwright/test';
import { CHIP_MILESTONE_WAVE, STARTER_CHIP_IDS, chipMilestoneWave } from '../src/data/chips.js';

test('every non-starter chip has a milestone wave; starters none', () => {
    expect(CHIP_MILESTONE_WAVE).toEqual({ 'overvolt-conduit': 10, 'glass-ronin': 15, 'phantom-sheathe': 20, 'ion-siphon': 30 });
    for (const id of STARTER_CHIP_IDS) expect(chipMilestoneWave(id)).toBeNull();
});

async function boot(page) {
    await page.addInitScript(() => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
    });
    await page.goto('/?debug=1');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game')?.player);
}

test('checkUnlocks opens chips by best wave on any stage, never spends Shards, keeps registry order', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const save = await import('/src/save.js');
        const s = save.loadSave();
        s.currency.shards = 7;
        s.progress.perStage.NEON_ROOFTOPS = { bestWave: 16, bossesDefeated: [], wardensDefeated: [] };
        const added = save.checkUnlocks(s);
        const again = save.checkUnlocks(s);
        return { added, again, unlocked: s.chips.unlocked, shards: s.currency.shards };
    });
    expect(r.added).toEqual([{ kind: 'chips', id: 'overvolt-conduit' }, { kind: 'chips', id: 'glass-ronin' }]);
    expect(r.again).toEqual([]);
    expect(r.unlocked).toEqual([...STARTER_CHIP_IDS, 'overvolt-conduit', 'glass-ronin']);
    expect(r.shards).toBe(7);
});

test('clearing wave 10 in a run unlocks Overvolt Conduit, saves it and toasts once', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page);
    const r = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const got = [];
        g.events.on('chip-unlocked', (d) => got.push(d));
        g.currentWave = 8; g.recordClear(); // wave 9: no milestone, nothing written early
        const w9 = JSON.parse(localStorage.getItem('neon_katana_save_v2'))?.chips?.unlocked ?? [];
        g.currentWave = 9; g.recordClear(); // wave 10
        g.recordClear(); // the same clear again: no second toast
        return { got, w9, saved: JSON.parse(localStorage.getItem('neon_katana_save_v2')).chips.unlocked, pool: g.chipPool() };
    });
    expect(r.w9).not.toContain('overvolt-conduit');
    expect(r.got).toEqual([{ id: 'overvolt-conduit', wave: 10 }]);
    expect(r.saved).toContain('overvolt-conduit');
    expect(r.pool).toContain('overvolt-conduit'); // joins this run's next draft
    expect(errors).toEqual([]);
});

test('Chip Lab shows both ways in on a locked card', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => { const sm = window.__NEON.scene; sm.stop('UI'); sm.stop('Game'); sm.start('ChipLab'); });
    await page.waitForFunction(() => window.__NEON.scene.isActive('ChipLab'));
    await page.waitForTimeout(300);
    const texts = await page.evaluate(() => window.__NEON.scene.getScene('ChipLab').cards.map((c) => c.status.text));
    expect(texts[4]).toContain('◆ 250 / WAVE 10');
    expect(texts[7]).toContain('◆ 450 / WAVE 30');
    await page.screenshot({ path: 'test-results/m9-chip-lab.png' });
});
