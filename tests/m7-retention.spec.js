// M7 (retention): build share codes (end card + ?run=<code> replays the seed), the Daily
// Run's fixed chip pool and free chip of the day, and chip mastery ranks with one-time
// run-Shard bounties.
import { test, expect } from '@playwright/test';
import {
    CHIPS, CHIP_ORDER, encodeBuildCode, decodeBuildCode, dailyChip, chipMasteryRank, CHIP_MASTERY_PICKS, CHIP_MASTERY_BOUNTY,
} from '../src/data/chips.js';

test.describe('pure rules', () => {
    test('share codes round-trip, and untrusted codes are cleaned or refused', () => {
        const build = { v: 1, runSeed: 0xffffffff, chips: [{ id: 'afterimage-dash', stacks: 3 }, { id: 'ion-siphon', stacks: 1 }] };
        const code = encodeBuildCode(build);
        expect(code).toBe('NK1-1Z141Z3-A3H1');
        expect(decodeBuildCode(code)).toEqual(build);
        expect(decodeBuildCode(code.toLowerCase())).toEqual(build);
        expect(decodeBuildCode('NK1-0-')).toEqual({ v: 1, runSeed: 0, chips: [] });
        // stacks clamp, repeats and unknown letters drop
        expect(decodeBuildCode('NK1-A-A9A1Z2B2').chips).toEqual([{ id: 'afterimage-dash', stacks: 3 }, { id: 'riposte-cascade', stacks: 2 }]);
        for (const bad of ['', 'hello', 'NK1-', 'NK2-A-A1', 'NK1-ZZZZZZZZ-A1', 'NK1-A-A0', null]) expect(decodeBuildCode(bad)).toBeNull();
    });

    test('the Daily chip is the same all day, a real chip, and varies across days', () => {
        expect(dailyChip(20261205)).toBe(dailyChip(20261205));
        const month = Array.from({ length: 31 }, (_, i) => dailyChip(20261201 + i));
        for (const id of month) expect(CHIP_ORDER).toContain(id);
        expect(new Set(month).size).toBeGreaterThanOrEqual(5);
    });

    test('mastery ranks by lifetime picks', () => {
        expect([0, 2, 3, 9, 10, 24, 25, 99].map(chipMasteryRank)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
        expect(CHIP_MASTERY_PICKS).toEqual([3, 10, 25]);
        expect(CHIP_MASTERY_BOUNTY).toHaveLength(3);
    });
});

// ---------------------------------------------------------------- live

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

async function waitForRun(page) {
    await page.waitForFunction(() => {
        const g = window.__NEON?.scene?.getScene('Game');
        return window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true || !!(g && g.waveState === 'active' && g.runTime > 0);
    }, null, { timeout: 10_000 });
    if (await page.evaluate(() => window.__NEON.scene.getScene('UI').dialogueVisible === true)) await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });
}

async function startRun(page, url = '/?debug=1') {
    await page.addInitScript(() => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
    });
    await page.goto(url);
    await waitForRun(page);
}

test('?run=<code> seeds the first run with the shared seed', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page, '/?debug=1&run=NK1-K3J9Q2-A3B1');
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').runSeed)).toBe(parseInt('K3J9Q2', 36));
    expect(errors).toEqual([]);
});

test('Daily Run: the chip of the day is installed free, and the draft pool is every chip', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    await page.evaluate(() => {
        window.__NEON.registry.set('dailyRun', true);
        window.__NEON.scene.stop('UI');
        window.__NEON.scene.getScene('Game').scene.restart();
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').dailyDay != null && !!window.__NEON.scene.getScene('Game').player?.chips, null, { timeout: 10_000 });
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { day: g.dailyDay, ids: g.player.chips.ids(), stacks: g.player.chips.stacks(g.player.chips.ids()[0]), pool: g.chipPool(), picks: g.chipPicksRun, seed: g.runSeed };
    });
    expect(out.ids).toEqual([dailyChip(out.day)]);
    expect(out.stacks).toBe(1);
    expect(out.pool).toEqual([...CHIP_ORDER]); // not the save's 4 starters
    expect(out.picks).toEqual({}); // the free chip is not a pick
    expect(out.seed).toBe(out.day);
    expect(errors).toEqual([]);
});

test('mastery: the third lifetime pick of a chip reaches rank I and pays its bounty once', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const ranks = [];
        g.events.on('chip-mastery', (d) => ranks.push(d));
        const s0 = g.runShards;
        window.__test__.grantChip('afterimage-dash');
        window.__test__.grantChip('afterimage-dash');
        const s2 = g.runShards;
        window.__test__.grantChip('afterimage-dash');
        return { before: s2 - s0, after: g.runShards - s2, ranks };
    });
    expect(out.before).toBe(0);
    expect(out.after).toBe(CHIP_MASTERY_BOUNTY[0]);
    expect(out.ranks).toEqual([{ slot: 1, id: 'afterimage-dash', rank: 1, bounty: CHIP_MASTERY_BOUNTY[0] }]);
    expect(errors).toEqual([]);
});

test.describe('end card', () => {
    test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

    test('the Autopsy shows the build share code; C copies a link that replays it', async ({ page }) => {
        const errors = trackErrors(page);
        await startRun(page);
        const seed = await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            window.__test__.grantChip('skykiller-protocol');
            window.__test__.grantChip('ion-siphon');
            g.player.invincibleUntil = 0;
            window.__test__.damagePlayer(9999);
            return g.runSeed;
        });
        await page.waitForFunction(() => window.__NEON.scene.getScene('UI').endCardShown === true && !!window.__NEON.scene.getScene('UI').autopsyPanel, null, { timeout: 5000 });
        const code = await page.evaluate(() => window.__NEON.scene.getScene('UI').autopsyPanel.code);
        expect(decodeBuildCode(code)).toEqual({ v: 1, runSeed: seed, chips: [{ id: 'skykiller-protocol', stacks: 1 }, { id: 'ion-siphon', stacks: 1 }] });
        await page.screenshot({ path: 'test-results/share-code.png' });
        await page.keyboard.press('c');
        await expect.poll(() => page.evaluate(() => window.__NEON.scene.getScene('UI').autopsyPanel.copyHint.text)).toBe('link copied');
        expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`\\?run=${code}$`));
        expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').gameOver)).toBe(true); // C didn't restart
        expect(errors).toEqual([]);
    });
});

test('CHIPS sanity: every chip has a share letter', () => {
    expect(CHIP_ORDER.length).toBeLessThanOrEqual(26);
    for (const id of CHIP_ORDER) expect(CHIPS[id]).toBeTruthy();
});
