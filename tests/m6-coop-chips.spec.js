// M6 (co-op chips): the Host runs every chip; each snapshot carries both builds ({ id, stacks })
// and the Phantom marks, and chip visuals and sounds go through mirrored VFXManager calls
// (chipGhost / chipLine / chipCue) so the Guest replays them. Player 2 gets their own
// post-wave chip draft after Player 1's. Two real phones can't link inside Playwright, so
// the Host side runs in a local co-op run and the Guest renderer is fed its snapshot.
import { test, expect } from '@playwright/test';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

/** A two-player run (Player 2 on controller 2), chip drafts on, both heroes untouchable. */
async function startCoopRun(page) {
    await page.addInitScript(() => {
        window.__NK_CHIPS__ = true;
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
    });
    await page.goto('/?debug=1');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game')?.player);
    await page.evaluate(() => {
        window.__NEON.registry.set('coop', { p2Pad: 1 });
        window.__NEON.scene.stop('UI');
        window.__NEON.scene.getScene('Game').scene.restart();
    });
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return !!(g && g.player2 && g.players.length === 2) && (window.__NEON.scene.getScene('UI')?.dialogueVisible === true || g.runTime > 0);
    }, null, { timeout: 10_000 });
    if (await page.evaluate(() => window.__NEON.scene.getScene('UI').dialogueVisible === true)) await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active' && !!g.chipFx;
    }, null, { timeout: 10_000 });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const p of g.players) p.invincibleUntil = Infinity;
        for (const e of g.enemies) { e.sprite.body.reset(2250, 600); e.stunnedUntil = Infinity; e.hp = 100; }
    });
}

test('post-wave chip draft: Player 1 picks, then Player 2 gets their own card', async ({ page }) => {
    const errors = trackErrors(page);
    await startCoopRun(page);
    const first = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__cards = [];
        g.events.on('skill-select', (d) => window.__cards.push({ owner: d.owner, wave: d.wave, n: d.offers.length }));
        window.__done = false;
        for (const p of g.players) p.chipCredits = 1; // each earned by a level-up past the skills
        g.offerChips(3).then(() => { window.__done = true; });
        return { owner: g.skillOwner && g.skillOwner.slot, active: g.skillSelectActive };
    });
    expect(first).toEqual({ owner: 1, active: true });
    await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); g.chooseSkill(g.skillOffers[0].id); });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').skillOwner?.slot === 2);
    await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); g.chooseSkill(g.skillOffers[0].id); });
    await page.waitForFunction(() => window.__done === true);
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { cards: window.__cards, p1: g.players[0].chips.size, p2: g.players[1].chips.size, paused: g.time.paused };
    });
    expect(out.cards).toEqual([{ owner: 0, wave: 3, n: 3 }, { owner: 2, wave: 3, n: 3 }]);
    expect(out).toMatchObject({ p1: 1, p2: 1, paused: false });
    expect(errors).toEqual([]);
});

test('Host snapshot carries both builds, the marks and the chip visuals; the Guest rebuilds and replays them', async ({ page }) => {
    const errors = trackErrors(page);
    await startCoopRun(page);
    const snap = await page.evaluate(async () => {
        const { coopNet } = await import('/src/net/coopNet.js');
        const g = window.__NEON.scene.getScene('Game');
        g.mirrorVfx(); // what a Host does at create
        let sent = null;
        coopNet.sendSnapshot = (d) => { sent = d; };
        window.__test__.grantChip('afterimage-dash', 1);
        window.__test__.grantChip('phantom-sheathe', 2);
        window.__test__.grantChip('phantom-sheathe', 2);
        window.__test__.grantChip('overvolt-conduit', 2);
        const [a, b] = g.enemies;
        a.sprite.body.reset(g.player2.sprite.x + 60, g.player2.sprite.y);
        b.sprite.body.reset(a.sprite.x + 60, a.sprite.y);
        g.chipFx.marks.set(a, g.player2);
        g.chipFx.chain(g.player2, a, 1, 200, 1);            // an Overvolt arc: chipLine
        g.chipFx.onDash({ player: g.player });               // Afterimage plan, spawned on update
        g.chipFx.spawnGhosts(g.player, false);              // chipGhost (returns the box the Host hits with)
        const ghostOk = g.chipFx.ghosts.length === 1 && g.chipFx.ghosts[0].g.active;
        g.timeController.hitstopEndRealTime = 0;
        g.netAcc = 50;
        g.sendSnapshot(1);
        return { ...sent, ghostOk };
    });
    expect(snap.ghostOk).toBe(true);
    expect(snap.p[0].ch).toEqual([['afterimage-dash', 1]]);
    expect(snap.p[1].ch).toEqual([['phantom-sheathe', 2], ['overvolt-conduit', 1]]);
    expect(snap.mk).toHaveLength(1);
    const names = snap.fx.map((f) => f[0]);
    expect(names).toContain('chipLine');
    expect(names).toContain('chipGhost');

    // The Guest side: empty builds, the snapshot arrives, updateGuest applies it.
    const guest = await page.evaluate((d) => {
        const g = window.__NEON.scene.getScene('Game');
        for (const name of ['chipGhost', 'chipLine', 'chipCue', 'sparkBurst', 'floatText', 'hitSpark', 'damageNumber']) delete g.vfx[name]; // a Guest has no mirror
        g.netGfx = g.add.graphics();
        g.netHaz = g.add.graphics();
        g.netWait = g.add.text(0, 0, '');
        for (const p of g.players) { p.chips = null; p.chipBuildKey = undefined; }
        g.netRole = 'guest';
        g.snap = d;
        g.netFx = d.fx.map(([name, ...args]) => [name, args]);
        g.updateGuest(16);
        const p2 = g.players[1].chips;
        return { p2: p2.ids().map((id) => [id, p2.stacks(id)]), p1: g.players[0].chips.ids(), replayed: g.netFx.length, marks: g.netGfx.commandBuffer.length > 0 };
    }, snap);
    expect(guest.p2).toEqual([['phantom-sheathe', 2], ['overvolt-conduit', 1]]);
    expect(guest.p1).toEqual(['afterimage-dash']);
    expect(guest.replayed).toBe(0);
    expect(guest.marks).toBe(true);
    // the Guest's HUD lists its own (Player 2's) chips
    await expect.poll(() => page.evaluate(() => window.__NEON.scene.getScene('UI').perkText.text)).toContain('PHANTOM SHEATHE x2');
    expect(errors).toEqual([]);
});

test('a hostile build in a snapshot is cleaned: unknown ids dropped, stacks clamped, cap kept', async ({ page }) => {
    const errors = trackErrors(page);
    await startCoopRun(page);
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.netGfx = g.add.graphics();
        g.netHaz = g.add.graphics();
        g.netWait = g.add.text(0, 0, '');
        g.netRole = 'guest';
        const p = (ch) => ({ x: 200, y: 500, f: 1, hp: 50, mh: 100, d: false, rl: 0, rp: 0, el: 0, ss: 'idle', dt: 0, vx: 0, vy: 0, g: 1, ch });
        g.snap = { w: 0, t: 1, p: [p([]), p([['nope', 3], ['glass-ronin', 99], ['ion-siphon', 1]])], e: [], b: [], z: [], fx: [], mk: [] };
        g.updateGuest(16);
        const c = g.players[1].chips;
        return c.ids().map((id) => [id, c.stacks(id)]);
    });
    expect(out).toEqual([['glass-ronin', 3], ['ion-siphon', 1]]);
    expect(errors).toEqual([]);
});
