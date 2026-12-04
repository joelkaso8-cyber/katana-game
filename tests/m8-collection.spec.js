// M8 (collection): sigils (a chip synergy's first completion ever, kept in chips.sigils), the
// Chip Lab's collection row and count, the save-migration matrix (every older save reaches
// v4 with every chip key), and one golden-path run through the real menus with nothing
// skipped: menu -> Loadout -> Chip Lab purchase -> deploy -> wave 1 clear (perk + chip
// cards) -> death -> share code -> hold-J rerun.
import { test, expect } from '@playwright/test';
import { STARTER_CHIP_IDS, decodeBuildCode } from '../src/data/chips.js';

const RECORD = 'neon_katana_save_v2';
const VERSION = 'neon_katana_schema_version';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

async function boot(page, values = {}, url = '/') {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, values);
    await page.goto(url);
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
}
const record = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), RECORD);

// ---------------------------------------------------------------- migration matrix

const MATRIX = [
    { name: 'v1 (loose keys, no record)', values: { neon_katana_shards: '40' }, shards: 40 },
    { name: 'v2 record', values: { [RECORD]: JSON.stringify({ schemaVersion: 2, trueEndingUnlocked: false, achievements: {}, lifetime: {} }), [VERSION]: '2', neon_katana_shards: '12' }, shards: 12 },
    {
        name: 'v3 record',
        values: { [RECORD]: JSON.stringify({ schemaVersion: 3, currency: { shards: 77 }, unlocks: { characters: ['KAZE'], weapons: ['KATANA'], stages: ['CAMPAIGN'], trails: ['default'] } }), [VERSION]: '3' },
        shards: 77,
    },
    {
        name: 'v4 from M2-M7 (no sigils key)',
        values: { [RECORD]: JSON.stringify({ schemaVersion: 4, currency: { shards: 5 }, chips: { unlocked: ['ion-siphon'], seen: ['ion-siphon'], mastery: { 'ion-siphon': 4 } } }), [VERSION]: '4' },
        shards: 5, unlocked: 'ion-siphon', mastery: { 'ion-siphon': 4 },
    },
    {
        name: 'v4 with junk chip data',
        values: { [RECORD]: JSON.stringify({ schemaVersion: 4, chips: { unlocked: 'all', seen: [1, 'nope'], mastery: [], sigils: ['storm-echo', 'storm-echo', 'fake', 7] } }), [VERSION]: '4' },
        shards: 0, sigils: ['storm-echo'],
    },
];

for (const m of MATRIX) {
    test(`migration: ${m.name} reaches v4 with every chip key, and a second boot changes nothing`, async ({ page }) => {
        const errors = trackErrors(page);
        await boot(page, m.values);
        // What the game reads (loadSave cleans the record; a v4 record is only rewritten on its next write).
        const s = await page.evaluate(async () => (await import('/src/save.js')).loadSave());
        expect(s.schemaVersion).toBe(4);
        expect((await record(page)).schemaVersion).toBe(4);
        expect(await page.evaluate((k) => localStorage.getItem(k), VERSION)).toBe('4');
        expect(s.currency.shards).toBe(m.shards);
        expect(Object.keys(s.chips).sort()).toEqual(['mastery', 'seen', 'sigils', 'unlocked']);
        for (const id of STARTER_CHIP_IDS) expect(s.chips.unlocked).toContain(id);
        if (m.unlocked) expect(s.chips.unlocked).toContain(m.unlocked);
        expect(s.chips.mastery).toEqual(m.mastery || {});
        expect(s.chips.sigils).toEqual(m.sigils || []);
        expect(s.corruption).toBeTruthy();
        const again = await page.evaluate(async () => (await import('/src/save.js')).migrateSave());
        expect(again.migrated).toBe(false);
        expect(errors).toEqual([]);
    });
}

// ---------------------------------------------------------------- sigils and collection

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

test('a synergy earns its sigil once ever: saved on flush, not again on a re-pair or the next run', async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page, {}, '/?debug=1');
    await waitForRun(page);
    const first = await page.evaluate(async () => {
        const save = await import('/src/save.js');
        const g = window.__NEON.scene.getScene('Game');
        window.__sigils = [];
        g.events.on('sigil-earned', (d) => window.__sigils.push(d.id));
        window.__test__.grantChip('afterimage-dash');
        window.__test__.grantChip('overvolt-conduit');
        g.player.chips.remove('overvolt-conduit');
        window.__test__.grantChip('overvolt-conduit');
        save.flush();
        return { events: [...window.__sigils], saved: save.loadSave().chips.sigils };
    });
    expect(first.events).toEqual(['storm-echo']);
    expect(first.saved).toEqual(['storm-echo']);
    await page.evaluate(() => { window.__NEON.scene.stop('UI'); window.__NEON.scene.getScene('Game').scene.restart(); });
    await waitForRun(page);
    const second = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const got = [];
        g.events.on('sigil-earned', (d) => got.push(d.id));
        window.__test__.grantChip('afterimage-dash');
        window.__test__.grantChip('overvolt-conduit');
        return got;
    });
    expect(second).toEqual([]);
    expect(errors).toEqual([]);
});

test('Chip Lab collection: lit sigils, hints for the rest, and the collection count', async ({ page }) => {
    const errors = trackErrors(page);
    const saved = { schemaVersion: 4, chips: { unlocked: [], seen: ['afterimage-dash', 'ion-siphon'], mastery: { 'riposte-cascade': 2 }, sigils: ['prism-wake'] } };
    await boot(page, { [RECORD]: JSON.stringify(saved), [VERSION]: '4' }, '/?debug=1');
    await page.evaluate(() => {
        const sm = window.__NEON.scene;
        sm.stop('UI'); sm.stop('Game');
        sm.start('ChipLab');
    });
    await page.waitForFunction(() => window.__NEON.scene.isActive('ChipLab'));
    await page.waitForTimeout(300);
    const out = await page.evaluate(() => {
        const l = window.__NEON.scene.getScene('ChipLab');
        return { sigils: l.sigils.map((s) => [s.id, s.name.text]), count: l.collected, balance: l.balance.text };
    });
    expect(out.sigils).toContainEqual(['prism-wake', '◆ SIGIL · PRISM WAKE']);
    expect(out.sigils).toContainEqual(['storm-echo', '◇ SIGIL · ???']);
    expect(out.count).toBe(4); // 3 chips seen (2 offered + 1 picked) + 1 sigil
    expect(out.balance).toContain('COLLECTION 4/12');
    await page.screenshot({ path: 'test-results/chip-lab-collection.png' });
    expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- golden path

test('golden path: menu, Chip Lab purchase, deploy, a cleared wave with real cards, death, share code, rerun', async ({ page }) => {
    test.setTimeout(90_000);
    const errors = trackErrors(page);
    // A real player: not automated, so menus, perk cards and chip drafts all run as shipped.
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true }));
    await boot(page, {}, '/?debug=1');
    await page.waitForFunction(() => window.__NEON.scene.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').heroBtn);
    await page.evaluate(() => window.__test__.addShards(300));
    await page.waitForTimeout(250);

    // Menu -> Loadout -> Chip Lab: unlock Overvolt Conduit (second row, first card).
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(250);
    await page.keyboard.press('c');
    await page.waitForFunction(() => window.__NEON.scene.isActive('ChipLab'));
    await page.waitForTimeout(250);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('u');
    expect((await page.evaluate(() => window.__test__.chipSave())).unlocked).toContain('overvolt-conduit');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Game') && window.__NEON.scene.getScene('Game').runTime >= 0);

    // Play wave 1 to its end: skip dialogue, take card 1 on every card, cut down what spawns.
    const deadline = Date.now() + 45_000;
    for (;;) {
        expect(Date.now()).toBeLessThan(deadline);
        const st = await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            const ui = window.__NEON.scene.getScene('UI');
            return { dialogue: !!(ui && ui.dialogueVisible), card: !!(ui && ui.skillContainer), wave: g.currentWave, chips: g.player.chips.size };
        });
        if (st.wave >= 1 && st.chips >= 1 && !st.card && !st.dialogue) break;
        if (st.dialogue) await page.keyboard.press('Tab');
        else if (st.card) await page.keyboard.press('1');
        else {
            await page.evaluate(() => {
                const g = window.__NEON.scene.getScene('Game');
                g.player.invincibleUntil = Infinity;
                for (const e of g.enemies.slice()) if (!e.dead && e.sprite.active) g.hitEnemy(g.player, e, 9999, { source: 'ability' });
            });
        }
        await page.waitForTimeout(150);
    }

    // Death -> end card with the build's share code -> hold J reruns.
    const before = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 0;
        window.__test__.damagePlayer(99999);
        return { seed: g.runSeed, chips: g.player.chips.ids() };
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI').endCardShown === true && !!window.__NEON.scene.getScene('UI').autopsyPanel, null, { timeout: 8000 });
    const code = await page.evaluate(() => window.__NEON.scene.getScene('UI').autopsyPanel.code);
    const build = decodeBuildCode(code);
    expect(build.runSeed).toBe(before.seed);
    expect(build.chips.map((c) => c.id)).toEqual(before.chips);
    await page.waitForTimeout(700);
    await page.keyboard.down('j');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g && !g.gameOver && g.player && g.player.hp > 0 && window.__NEON.scene.getScene('UI')?.endCardShown !== true;
    }, null, { timeout: 5000 });
    await page.keyboard.up('j');
    expect(errors).toEqual([]);
});
