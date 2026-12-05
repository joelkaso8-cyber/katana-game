// M4 (Shard unlocks): prototype and legendary chips are bought once with banked Shards in the
// Chip Lab (Loadout, C) and then join every chip draft and Glitch Market. When the unlocked
// pool can't fill a draft, Salvage cards (run Shards or a heal) fill the empty slots.
import { test, expect } from '@playwright/test';
import { ChipManager, chipDraftRng } from '../src/systems/ChipManager.js';
import { marketOffers } from '../src/market.js';
import { CHIPS, CHIP_ORDER, CHIP_CAP, STARTER_CHIP_IDS, CHIP_UNLOCK_PRICE, chipUnlockPrice } from '../src/data/chips.js';

const RARES = CHIP_ORDER.filter((id) => !STARTER_CHIP_IDS.includes(id));
/** A build with every starter at max stacks (the state a starter-only run reaches around wave 12). */
function maxedStarters() {
    const m = new ChipManager();
    for (const id of STARTER_CHIP_IDS) for (let i = 0; i < CHIPS[id].maxStacks; i++) m.add(id);
    return m;
}

test.describe('pure rules', () => {
    test('unlock prices: starters free, every other chip priced by rarity', () => {
        for (const id of STARTER_CHIP_IDS) expect(chipUnlockPrice(id)).toBeNull();
        for (const id of RARES) expect(chipUnlockPrice(id)).toBe(CHIP_UNLOCK_PRICE[CHIPS[id].rarity]);
        expect(CHIP_UNLOCK_PRICE).toEqual({ prototype: 250, legendary: 450 });
        expect(chipUnlockPrice('nope')).toBeNull();
    });

    test('draft after the starters run out: empty on a starter pool, unlocked rares only once bought', () => {
        const m = maxedStarters();
        expect(m.rollOffers(chipDraftRng(5, 1), 3, 12, [...STARTER_CHIP_IDS])).toEqual([]);
        const one = m.rollOffers(chipDraftRng(5, 1), 3, 12, [...STARTER_CHIP_IDS, 'overvolt-conduit']);
        expect(one).toEqual(['overvolt-conduit']);
        const all = m.rollOffers(chipDraftRng(5, 1), 3, 12, CHIP_ORDER);
        expect(all).toHaveLength(3);
        for (const id of all) expect(RARES).toContain(id);
        // the 6-chip cap: two rares fill it, the rest can never be offered, only stacks
        m.add('overvolt-conduit'); m.add('ion-siphon');
        expect(m.size).toBe(CHIP_CAP);
        for (let s = 0; s < 20; s++) {
            for (const id of m.rollOffers(chipDraftRng(s, 1), 3, 12, CHIP_ORDER)) expect(['overvolt-conduit', 'ion-siphon']).toContain(id);
        }
    });

    test('market after the starters run out: it sells an unlocked rare, never a locked one', () => {
        const m = maxedStarters();
        const base = { wave: 15, runShards: 500, hpFrac: 1, chips: m, rng: chipDraftRng(7, 9) };
        expect(marketOffers({ ...base, unlocked: [...STARTER_CHIP_IDS] }).some((o) => o.kind === 'buy')).toBe(false);
        const buy = marketOffers({ ...base, unlocked: [...STARTER_CHIP_IDS, 'phantom-sheathe'] }).find((o) => o.kind === 'buy');
        expect(buy.chip).toBe('phantom-sheathe');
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
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = Infinity; });
}

test('Chip Lab: C from Loadout opens it; U spends banked Shards once; ESC returns', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    await page.evaluate(() => {
        const sm = window.__NEON.scene;
        sm.stop('UI'); sm.stop('Game');
        sm.start('Loadout');
    });
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(250);
    await page.keyboard.press('c');
    await page.waitForFunction(() => window.__NEON.scene.isActive('ChipLab'));
    await page.waitForTimeout(250);

    // focus Overvolt Conduit (index 4: the first card of the second row)
    await page.keyboard.press('ArrowDown');
    const focused = await page.evaluate(() => window.__NEON.scene.getScene('ChipLab').cards[window.__NEON.scene.getScene('ChipLab').focus].id);
    expect(focused).toBe('overvolt-conduit');
    const before = await page.evaluate(() => window.__test__.chipSave());
    expect(before.unlocked).toEqual(STARTER_IDS_IN_PAGE);

    await page.keyboard.press('u'); // broke
    let s = await page.evaluate(() => window.__test__.chipSave());
    expect(s.unlocked).not.toContain('overvolt-conduit');
    expect(await page.evaluate(() => window.__NEON.scene.getScene('ChipLab').message.text)).toContain('needs');

    await page.evaluate(() => window.__test__.addShards(300 - window.__test__.chipSave().shards));
    await page.keyboard.press('u');
    s = await page.evaluate(() => window.__test__.chipSave());
    expect(s.unlocked).toContain('overvolt-conduit');
    expect(s.shards).toBe(50);
    await page.keyboard.press('u'); // already open: no second charge
    expect((await page.evaluate(() => window.__test__.chipSave())).shards).toBe(50);
    const card = await page.evaluate(() => window.__NEON.scene.getScene('ChipLab').cards[4].status.text);
    expect(card).toContain('UNLOCKED');

    await page.screenshot({ path: 'test-results/chip-lab.png' });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    expect(errors).toEqual([]);
});
const STARTER_IDS_IN_PAGE = [...STARTER_CHIP_IDS];

test('draft after the starters run out: Salvage fills the gap, an unlocked rare comes back into it', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const r = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const id of ['afterimage-dash', 'riposte-cascade', 'skykiller-protocol', 'hazard-siphon']) {
            for (let i = 0; i < 3; i++) window.__test__.grantChip(id, 1);
        }
        const out = { spent: g.chipOffers(g.player, { force: true }).map((o) => o.id) };
        // the starter pool is empty: the post-wave draft still shows (Salvage), once per wave
        out.first = g.chipOffers(g.player).length;
        out.second = g.chipOffers(g.player).length;
        window.__test__.addShards(250);
        out.bought = window.__test__.buyChipUnlock('glass-ronin');
        out.withRare = g.chipOffers(g.player, { force: true }).map((o) => o.id);
        return out;
    });
    expect(r.spent).toEqual(['salvage:shards', 'salvage:patch']);
    expect(r.first).toBe(2);
    expect(r.second).toBe(0);
    expect(r.bought).toBe('bought');
    expect(r.withRare).toEqual(['chip:glass-ronin', 'salvage:shards', 'salvage:patch']);
    expect(errors).toEqual([]);
});

test('Salvage picks: Shards go to the run, the patch heals; the card says why there are no chips', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    await page.evaluate(() => {
        for (const id of ['afterimage-dash', 'riposte-cascade', 'skykiller-protocol', 'hazard-siphon']) {
            for (let i = 0; i < 3; i++) window.__test__.grantChip(id, 1);
        }
    });
    expect(await page.evaluate(() => window.__test__.forceChipDraft(1))).toBe(true);
    await page.waitForFunction(() => !!window.__NEON.scene.getScene('UI').skillContainer);
    const texts = await page.evaluate(() => window.__NEON.scene.getScene('UI').skillContainer.list.filter((o) => typeof o.text === 'string').map((o) => o.text).join(' | '));
    expect(texts).toContain('PROTOCOL CHIP');
    expect(texts).toContain('CHIP LAB');
    expect(texts).toContain('SALVAGE DATA');
    await page.waitForTimeout(2500); // the stage banner and card fade-in clear
    await page.screenshot({ path: 'test-results/chip-salvage.png' });

    const shards = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const before = g.runShards;
        g.chooseSkill('salvage:shards');
        return { gained: g.runShards - before, paused: g.time.paused, open: g.skillSelectActive, wave: g.currentWave };
    });
    expect(shards.gained).toBe(10 + 3 * (shards.wave + 1));
    expect(shards.open).toBe(false);
    expect(shards.paused).toBe(false);

    const hp = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.hp = Math.round(g.player.maxHp / 2);
        const before = g.player.hp;
        g.applySkill('salvage:patch', g.player);
        return { healed: g.player.hp - before, max: g.player.maxHp };
    });
    expect(hp.healed).toBeCloseTo(hp.max * 0.15, 5);
    expect(errors).toEqual([]);
});
