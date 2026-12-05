// M3 (pacing, death flow, per-wave chip draft, Glitch Market, Autopsy): the pure rules in
// src/waves.js, src/market.js and ChipManager.remove, then the live card flows.
import { test, expect } from '@playwright/test';
import { ChipManager, chipDraftRng } from '../src/systems/ChipManager.js';
import { MARKET_WAVES, isMarketWave, waveLengthBudget } from '../src/waves.js';
import { marketOffers, isSellable, marketHealCost, MARKET_BUY_COST, MARKET_SELL_VALUE } from '../src/market.js';
import { STARTER_CHIP_IDS, CHIP_ORDER } from '../src/data/chips.js';

const ALL = CHIP_ORDER;

test.describe('pure rules', () => {
    test('wave length budget and market waves', () => {
        expect(MARKET_WAVES).toEqual([5, 10, 15, 20, 25]);
        expect([1, 5, 9, 10, 25, 30].map(isMarketWave)).toEqual([false, true, false, true, true, false]);
        expect(waveLengthBudget(3)).toEqual({ min: 45, max: 90 });
        expect(waveLengthBudget(5)).toEqual({ min: 60, max: 90 });
        expect(waveLengthBudget(10)).toEqual({ min: 120, max: 240 });
        expect(waveLengthBudget(30)).toEqual({ min: 120, max: 240 });
    });

    test('ChipManager.remove drops one stack, the chip at zero', () => {
        const m = new ChipManager();
        m.add('afterimage-dash'); m.add('afterimage-dash');
        expect(m.remove('afterimage-dash')).toBe(true);
        expect(m.stacks('afterimage-dash')).toBe(1);
        expect(m.remove('afterimage-dash')).toBe(true);
        expect(m.has('afterimage-dash')).toBe(false);
        expect(m.remove('afterimage-dash')).toBe(false);
    });

    test('market offers: leave is always last, at most 2 deals, never an unaffordable or locked chip', () => {
        const m = new ChipManager();
        m.add('afterimage-dash'); m.add('glass-ronin');
        const base = { runShards: 500, hpFrac: 0.5, chips: m, unlocked: [...STARTER_CHIP_IDS, 'ion-siphon'], rng: chipDraftRng(11, 9) };
        const offers = marketOffers(base);
        expect(offers.length).toBeLessThanOrEqual(3);
        expect(offers[offers.length - 1].kind).toBe('leave');
        const buy = offers.find((o) => o.kind === 'buy');
        expect(buy.chip).toBe('ion-siphon'); // the only unlocked non-common chip
        expect(buy.cost).toBe(MARKET_BUY_COST.legendary);
        // no rare chip unlocked or affordable: the market sells a common instead of nothing
        const common = marketOffers({ ...base, runShards: 40, hpFrac: 1, unlocked: STARTER_CHIP_IDS, rng: chipDraftRng(3, 9) }).find((o) => o.kind === 'buy');
        expect(STARTER_CHIP_IDS).toContain(common.chip);
        expect(common.cost).toBe(MARKET_BUY_COST.common);
        expect(offers.some((o) => o.kind === 'buy' && o.chip === 'overvolt-conduit')).toBe(false); // locked
        // same seed, same offers
        expect(marketOffers({ ...base, chips: m, rng: chipDraftRng(11, 9) })).toEqual(offers);
        // broke: only the free exit
        expect(marketOffers({ ...base, runShards: 5, hpFrac: 0.5 }).map((o) => o.kind)).toEqual(['sell', 'leave']);
        // the repair price grows with the wave
        expect([5, 10, 25].map(marketHealCost)).toEqual([40, 60, 120]);
        // healthy and broke and empty-handed
        expect(marketOffers({ ...base, runShards: 5, hpFrac: 1, chips: new ChipManager() }).map((o) => o.kind)).toEqual(['leave']);
        // heal needs a wound and the price
        expect(marketOffers({ ...base, wave: 5, runShards: marketHealCost(5), hpFrac: 0.4, unlocked: STARTER_CHIP_IDS }).some((o) => o.kind === 'heal')).toBe(true);
        expect(marketOffers({ ...base, wave: 5, runShards: marketHealCost(5) - 1, hpFrac: 0.4, unlocked: STARTER_CHIP_IDS }).some((o) => o.kind === 'heal')).toBe(false);
        expect(marketOffers({ ...base, hpFrac: 1, unlocked: STARTER_CHIP_IDS }).some((o) => o.kind === 'heal')).toBe(false);
    });

    test('Glass Ronin (a max-HP risk) is not sellable; the sale is the cheapest sellable chip', () => {
        expect(isSellable('glass-ronin')).toBe(false);
        expect(isSellable('overvolt-conduit')).toBe(true);
        const m = new ChipManager();
        m.add('glass-ronin'); m.add('ion-siphon'); m.add('afterimage-dash');
        const sell = marketOffers({ runShards: 0, hpFrac: 1, chips: m, unlocked: ALL, rng: chipDraftRng(1, 9) }).find((o) => o.kind === 'sell');
        expect(sell.chip).toBe('afterimage-dash');
        expect(-sell.cost).toBe(MARKET_SELL_VALUE.common);
    });
});

// ---------------------------------------------------------------- live

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

async function startRun(page) {
    await page.addInitScript(() => {
        window.__NK_CHIPS__ = true;
        window.__NK_MARKET__ = true;
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
    });
    await page.goto('/?debug=1');
    await page.waitForFunction(() => {
        const g = window.__NEON?.scene?.getScene('Game');
        return window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true || !!(g && g.waveState === 'active' && g.runTime > 0);
    }, null, { timeout: 10_000 });
    if (await page.evaluate(() => window.__NEON.scene.getScene('UI').dialogueVisible === true)) await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active' && g.enemies.length >= 2;
    }, null, { timeout: 10_000 });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = Infinity;
        for (const e of g.enemies) { e.sprite.body.reset(2250, 600); e.stunnedUntil = Infinity; e.hp = 100; }
    });
}

const cardTitle = (page) => page.evaluate(() => window.__NEON.scene.getScene('UI').skillContainer?.list?.[1]?.text);

test('after a cleared wave a seeded chip draft appears, pauses the run, and resolves on a pick', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const shown = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__done = false;
        g.player.chipCredits = 1; // earned by a level-up past the skills
        g.offerChips(1).then(() => { window.__done = true; });
        return { active: g.skillSelectActive, paused: g.physics.world.isPaused, ids: g.skillOffers.map((o) => o.id) };
    });
    expect(shown.active).toBe(true);
    expect(shown.paused).toBe(true);
    expect(shown.ids).toHaveLength(3);
    for (const id of shown.ids) expect(STARTER_CHIP_IDS).toContain(id.slice(5)); // only the unlocked starters
    expect(await cardTitle(page)).toBe('WAVE 1 CLEARED  ·  PROTOCOL CHIP');
    await page.waitForTimeout(450);
    await page.keyboard.press('2');
    await page.waitForFunction(() => window.__done === true);
    const after = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { owned: g.player.chips.ids(), paused: g.physics.world.isPaused, active: g.skillSelectActive };
    });
    expect(after.owned).toEqual([shown.ids[1].slice(5)]);
    expect(after.paused).toBe(false);
    expect(after.active).toBe(false);
    expect(errors).toEqual([]);
});

test('Glitch Market: waves 5-25 only, repair and leave spend or keep the run\'s Shards', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const skipped = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        await g.offerMarket(4);
        return g.marketActive;
    });
    expect(skipped).toBe(false); // not a market wave: resolves at once
    // Wound the hero, give 100 Shards, open the market at wave 5.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.runShards = 100;
        g.player.hp = Math.round(g.player.maxHp * 0.4);
        window.__done = false;
        g.offerMarket(5).then(() => { window.__done = true; });
    });
    expect(await cardTitle(page)).toBe('GLITCH MARKET  ·  WAVE 5');
    const kinds = await page.evaluate(() => window.__NEON.scene.getScene('Game').marketDeals.map((o) => o.kind));
    expect(kinds).toEqual(['buy', 'heal', 'leave']); // no rare unlocked: a common for sale
    await page.waitForTimeout(450);
    const before = await page.evaluate(() => window.__NEON.scene.getScene('Game').player.hp);
    await page.keyboard.press('2'); // field repair
    await page.waitForFunction(() => window.__done === true);
    const healed = await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); return { hp: g.player.hp, shards: g.runShards, paused: g.physics.world.isPaused }; });
    expect(healed.hp).toBeGreaterThan(before);
    expect(healed.shards).toBe(100 - marketHealCost(5));
    expect(healed.paused).toBe(false);
    // Open again and walk away: nothing changes.
    await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); window.__done = false; g.offerMarket(10).then(() => { window.__done = true; }); });
    await page.waitForTimeout(450);
    const last = await page.evaluate(() => window.__NEON.scene.getScene('Game').marketDeals.length);
    await page.keyboard.press(String(last));
    await page.waitForFunction(() => window.__done === true);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').runShards)).toBe(100 - marketHealCost(5));
    expect(errors).toEqual([]);
});

test('death card: Autopsy panels, and holding the attack key reruns in well under 3 s', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const t0 = Date.now();
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 0;
        g.grantChip(g.player, 'afterimage-dash');
        window.__first = g;
        window.__test__.damagePlayer(5);   // a counted hit, then the killing blow
        g.player.invincibleUntil = 0;
        window.__test__.damagePlayer(9999);
    });
    await page.waitForFunction(() => window.__first.gameOver === true && window.__NEON.scene.getScene('UI').endCardShown === true, null, { timeout: 5000 });
    const autopsy = await page.evaluate(() => window.__first.autopsyCard());
    expect(Object.values(autopsy.damageBySource).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(5);
    expect(autopsy.chips).toEqual([{ id: 'afterimage-dash', name: 'Afterimage Dash', stacks: 1 }]);
    const texts = await page.evaluate(() => window.__NEON.scene.getScene('UI').children.list.filter((c) => c.type === 'Text').map((c) => c.text));
    expect(texts).toContain('AUTOPSY');
    expect(texts).toContain('PARRY RATE');
    expect(texts.some((t) => /hold J to rerun/.test(t))).toBe(true);
    // Hold the attack key: the run restarts without the menu.
    await page.keyboard.down('j');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.gameOver === false; // scene.restart() reuses the Game scene object
    }, null, { timeout: 3000 });
    await page.keyboard.up('j');
    const restarted = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { gameOver: g.gameOver, alive: g.player.hp > 0, active: window.__NEON.scene.isActive('Game') };
    });
    expect(restarted).toEqual({ gameOver: false, alive: true, active: true });
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(errors).toEqual([]);
});

test('one chip draft per wave: a level-up draft replaces the post-wave one, the next wave drafts again', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const r = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const n = () => g.chipOffers(g.player).length;
        const out = { first: n(), second: n() };       // same wave: the second is refused
        g.currentWave += 1;
        out.nextWave = n();
        out.forced = g.chipOffers(g.player, { force: true }).length; // tests/debug bypass the limit
        return out;
    });
    expect(r).toEqual({ first: 3, second: 0, nextWave: 3, forced: 3 });
    expect(errors).toEqual([]);
});

test('rerun needs a fresh press: mashing or an attack held through the death never skips the card', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    await page.keyboard.down('j'); // still holding attack when the hero dies
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 0;
        window.__test__.damagePlayer(9999);
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI').endCardShown === true, null, { timeout: 5000 });
    await page.waitForTimeout(1800); // well past the 600 ms grace + 350 ms hold
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').gameOver)).toBe(true);
    // mash like a panicking player: taps of 70 ms every 140 ms for 1.5 s
    await page.keyboard.up('j');
    for (let i = 0; i < 11; i++) {
        await page.keyboard.down('j');
        await page.waitForTimeout(70);
        await page.keyboard.up('j');
        await page.waitForTimeout(70);
    }
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').gameOver)).toBe(true);
    // an intentional hold still reruns
    await page.keyboard.down('j');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').gameOver === false, null, { timeout: 2000 });
    await page.keyboard.up('j');
    expect(errors).toEqual([]);
});
