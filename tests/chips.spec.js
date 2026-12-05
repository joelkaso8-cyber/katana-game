// M2 (Protocol Chips core): ChipManager rules (stacks, cap, synergies, Glass Ronin,
// seeded draft), the level-up chip draft that fills the level-ups the 3 skills leave
// empty, the onKill / onWaveStart / onSheathe emitters, and each chip's effect in a
// live run. Under Playwright chip drafts stay off (existing specs keep their level-up
// flow) unless window.__NK_CHIPS__ is set or a test grants chips directly.
import { test, expect } from '@playwright/test';
import { ChipManager, chipDraftRng, draftWeights, AMPLIFIED_FIELDS } from '../src/systems/ChipManager.js';
import { CHIPS, CHIP_ORDER, CHIP_CAP } from '../src/data/chips.js';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

/** Into wave 1 of the campaign, intro skipped, rushers parked far away, hero untouchable. */
async function startRun(page, { chipsDraft = false } = {}) {
    await page.addInitScript((draft) => {
        if (draft) window.__NK_CHIPS__ = true;
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
    }, chipsDraft);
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
        g.hooks.log.length = 0;
    });
}

/** Lets the game run `n` frames. */
const frames = (page, n = 3) => page.evaluate((k) => new Promise((r) => {
    let i = 0;
    const tick = () => (++i >= k ? r() : requestAnimationFrame(tick));
    requestAnimationFrame(tick);
}), n);

// ---------------------------------------------------------------- ChipManager (pure)

test.describe('ChipManager', () => {
    test('stacks to maxStacks, caps at 6 chips, reports synergies as they complete', () => {
        const m = new ChipManager();
        expect(m.add('afterimage-dash')).toMatchObject({ added: true, stacks: 1, first: true, synergies: [] });
        m.add('afterimage-dash');
        m.add('afterimage-dash');
        expect(m.add('afterimage-dash')).toMatchObject({ added: false, stacks: 3 });
        const storm = m.add('overvolt-conduit');
        expect(storm.synergies.map((s) => s.id)).toEqual(['storm-echo']);
        expect(m.synergiesCompletedBy('hazard-siphon').map((s) => s.id)).toEqual(['prism-wake']);
        for (const id of ['riposte-cascade', 'skykiller-protocol', 'hazard-siphon', 'glass-ronin']) m.add(id);
        expect(m.size).toBe(CHIP_CAP);
        expect(m.canTake('phantom-sheathe')).toBe(false); // a 7th chip never fits
        expect(m.canTake('riposte-cascade')).toBe(true);  // a stack of an owned one does
        expect(ChipManager.from(m.serialize(7)).serialize(7)).toEqual(m.serialize(7));
    });

    test('Glass Ronin scales only damage, reach and duration (counts +1, booleans untouched, never itself)', () => {
        const m = new ChipManager();
        m.add('afterimage-dash');
        m.add('skykiller-protocol');
        const before = m.behavior('afterimage-dash');
        const sky = m.behavior('skykiller-protocol');
        m.add('glass-ronin');
        const after = m.behavior('afterimage-dash');
        expect(after.afterimageDamage).toBe(before.afterimageDamage * 2);
        expect(after.lifetimeMs).toBe(before.lifetimeMs * 2);
        expect(after.afterimageCount).toBe(before.afterimageCount + 1);
        expect(m.behavior('skykiller-protocol')).toEqual(sky); // only booleans and hit-stop: nothing to amplify
        expect(m.behavior('glass-ronin').chipEffectMult).toBe(2);
        for (const k of AMPLIFIED_FIELDS) expect(typeof k).toBe('string');
    });

    test('the draft is seeded per run and player, distinct, and never offers a maxed chip', () => {
        const roll = (seed, slot) => new ChipManager().rollOffers(chipDraftRng(seed, slot), 3, 0);
        expect(roll(42, 1)).toEqual(roll(42, 1));
        const many = new Set();
        for (let s = 0; s < 40; s++) many.add(roll(s, 1).join());
        expect(many.size).toBeGreaterThan(10);
        for (let s = 0; s < 40; s++) expect(new Set(roll(s, 2)).size).toBe(3);
        const m = new ChipManager();
        for (let i = 0; i < 3; i++) m.add('glass-ronin');
        for (let s = 0; s < 40; s++) expect(m.rollOffers(chipDraftRng(s, 1), 3, 0)).not.toContain('glass-ronin');
        expect(draftWeights(0)).toEqual({ common: 70, prototype: 25, legendary: 5 });
        expect(draftWeights(25).legendary).toBeGreaterThan(draftWeights(0).legendary);
    });

    test('no chip is a flat stat buff, and no chip text mentions slow-mo', () => {
        for (const id of CHIP_ORDER) {
            const c = CHIPS[id];
            expect(c.description).not.toMatch(/slow-?mo/i);
            expect(c.description).not.toMatch(/\+\d+%/); // behavior, not "+X%"
        }
    });
});

// ---------------------------------------------------------------- level-up draft

test('level-ups past the 3 skills earn a chip credit; the wave-clear draft spends it: card, pick, HUD, save', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page, { chipsDraft: true });
    const card = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const id of Object.keys(g.player.skills)) g.player.skills[id] = true; // every skill taken
        g.gainXp(g.xpForNextLevel() - g.xp);
        const midFight = { active: g.skillSelectActive, credits: g.player.chipCredits }; // no card mid-fight
        g.offerChips(1);
        return { midFight, active: g.skillSelectActive, credits: g.player.chipCredits, ids: (g.skillOffers || []).map((o) => o.id), paused: g.physics.world.isPaused, title: window.__NEON.scene.getScene('UI').skillContainer?.list?.[1]?.text };
    });
    expect(card.midFight).toEqual({ active: false, credits: 1 });
    expect(card.credits).toBe(0);
    expect(card.active).toBe(true);
    expect(card.ids).toHaveLength(3);
    for (const id of card.ids) expect(id.startsWith('chip:')).toBe(true);
    expect(card.paused).toBe(true);
    expect(card.title).toContain('PROTOCOL CHIP');
    await page.waitForTimeout(450); // the cards arm before they take input
    await page.keyboard.press('1');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').skillSelectActive === false);
    const after = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.flushProgress();
        const save = JSON.parse(localStorage.getItem('neon_katana_save_v2'));
        return { owned: g.player.chips.ids(), resumed: !g.physics.world.isPaused, hud: window.__NEON.scene.getScene('UI').perkText.text, save: save.chips };
    });
    expect(after.owned).toEqual([card.ids[0].slice(5)]);
    expect(after.resumed).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__NEON.scene.getScene('UI').perkText.text)).toContain('CHIPS 1/6');
    expect(after.save.unlocked).toEqual(['afterimage-dash', 'riposte-cascade', 'skykiller-protocol', 'hazard-siphon']); // a pick never grows the draft pool
    expect(after.save.mastery[after.owned[0]]).toBe(1);
    expect(after.save.seen).toEqual(expect.arrayContaining(card.ids.map((id) => id.slice(5))));
    expect(errors).toEqual([]);
});

test('under automation without __NK_CHIPS__ an empty level-up still opens nothing', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const id of Object.keys(g.player.skills)) g.player.skills[id] = true;
        g.gainXp(g.xpForNextLevel() - g.xp);
        return { active: g.skillSelectActive, pending: g.pendingLevelUps, chips: g.player.chips.size };
    });
    expect(out).toEqual({ active: false, pending: 0, chips: 0 });
    expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- hooks

test('onKill carries the killer and airborne; onWaveStart the 1-based wave; onSheathe fires once per idle stretch', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const out = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const kills = [];
        const waves = [];
        const fk = (x) => kills.push({ me: x.player === p, airborne: x.airborne });
        const fw = (x) => waves.push(x.wave);
        g.hooks.on('onKill', fk).on('onWaveStart', fw);
        const e = g.enemies[0];
        e.hp = 0.5;
        g.hitEnemy(p, e, 5, { source: 'ability' });
        for (let i = 0; i < 5 && g.skillSelectActive; i++) g.chooseSkill(g.skillOffers[0].id); // the kill's level-up card
        g.beginWave(4);
        g.hooks.off('onKill', fk).off('onWaveStart', fw);
        return { kills, waves };
    });
    expect(out.kills).toEqual([{ me: true, airborne: false }]);
    expect(out.waves).toEqual([5]);
    await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); g.hooks.log.length = 0; g.player.idleMs = 0; g.player.sheathed = false; });
    await page.waitForTimeout(1400);
    const sheathes = await page.evaluate(() => window.__NEON.scene.getScene('Game').hooks.log.filter((h) => h.name === 'onSheathe'));
    expect(sheathes).toHaveLength(1);
    expect(sheathes[0].idleMs).toBeGreaterThanOrEqual(1000);
    expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- chip effects

test('Afterimage Dash: a dash leaves ghosts that cut an enemy standing in the path', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (let i = 0; i < 3; i++) window.__test__.grantChip('afterimage-dash');
        const p = g.player;
        p.facing = 1;
        const e = g.enemies[0];
        e.sprite.body.reset(p.sprite.x + 20, p.sprite.y);
        e.sprite.body.setAllowGravity(false);
    });
    const hp0 = await page.evaluate(() => window.__NEON.scene.getScene('Game').enemies[0].hp);
    await page.keyboard.down('Shift');
    await page.waitForTimeout(60);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { hits: g.chipFx.stats.ghostHits, hp: g.enemies[0].hp, ghosts: g.chipFx.ghosts.length };
    });
    expect(out.hits).toBeGreaterThanOrEqual(1);
    expect(out.hp).toBeLessThan(hp0);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').chipFx.ghosts.length)).toBe(0); // they expire
    expect(errors).toEqual([]);
});

test('Riposte Cascade: a parry sends a shockwave; an early (perfect) parry reaches half again as far', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const out = await page.evaluate(async () => {
        const { Bullet } = await import('/src/bullet.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        window.__test__.grantChip('riposte-cascade');
        const near = g.enemies[0];
        near.sprite.body.reset(p.sprite.x - 110, p.sprite.y); // outside 90, inside 135
        const parry = (elapsed) => {
            const b = new Bullet(g, p.sprite.x + p.facing * 38, p.sprite.y, -p.facing * 100, 0);
            g.bullets.push(b);
            p.slashState = 'active';
            p.slashTimer = p.currentSwing().parryWindowMs - elapsed;
            p.slashHits = new Set();
            g.checkSlashHitsFor(p);
            p.slashState = 'idle';
            return { ...g.chipFx.lastShockwave };
        };
        const late = parry(90);
        const hpLate = near.hp;
        const early = parry(0);
        return { late, early, hpLate, hpEarly: near.hp };
    });
    expect(out.late.perfect).toBe(false);
    expect(out.late.caught).toBe(0);
    expect(out.early.perfect).toBe(true);
    expect(out.early.radius).toBe(out.late.radius * 1.5);
    expect(out.early.caught).toBe(1);
    expect(out.hpEarly).toBeLessThan(out.hpLate);
    expect(errors).toEqual([]);
});

test('Skykiller Protocol: an airborne kill refunds the dash and the air dashes', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__test__.grantChip('skykiller-protocol');
        g.player.sprite.body.reset(g.player.sprite.x, 200);
    });
    await frames(page, 2);
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.abilities.use('dash', { cooldownMs: 500 });
        p.airDashesLeft = 0;
        const air = p.isAirborne();
        const e = g.enemies[0];
        e.hp = 0.5;
        g.hitEnemy(p, e, 5, { source: 'ability' });
        return { air, cd: p.dashCooldownTimer, airDashes: p.airDashesLeft, max: p.airDashMax, refunds: g.chipFx.stats.skyRefunds };
    });
    expect(out.air).toBe(true);
    expect(out.cd).toBe(0);
    expect(out.airDashes).toBe(out.max);
    expect(out.refunds).toBe(1);
    expect(errors).toEqual([]);
});

test('Phantom Sheathe: dashing through enemies marks them; standing idle detonates every mark', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__test__.grantChip('phantom-sheathe');
        const p = g.player;
        p.facing = 1;
        const e = g.enemies[0];
        e.sprite.body.reset(p.sprite.x + 40, p.sprite.y);
        e.sprite.body.setAllowGravity(false);
    });
    await page.keyboard.down('Shift');
    await page.waitForTimeout(60);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(200);
    const marked = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { marks: g.chipFx.marks.size, hp: g.enemies[0].hp };
    });
    expect(marked.marks).toBe(1);
    await page.waitForTimeout(1300);
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { marks: g.chipFx.marks.size, hp: g.enemies[0].hp, det: g.chipFx.lastDetonation };
    });
    expect(out.marks).toBe(0);
    expect(out.det.reason).toBe('sheathe');
    expect(out.hp).toBeLessThan(marked.hp);
    expect(errors).toEqual([]);
});

test('Hazard Siphon + Overvolt: dash eats a shot, the next slash carries its element and arcs (2 HP per arc)', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const out = await page.evaluate(async () => {
        const { Bullet } = await import('/src/bullet.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        window.__test__.grantChip('hazard-siphon');
        window.__test__.grantChip('overvolt-conduit');
        // A gunner-style shot (no owner = volt) sitting on the dashing hero.
        const b = new Bullet(g, p.sprite.x, p.sprite.y, 0, 0);
        g.bullets.push(b);
        p.dashActiveTimer = 100;
        g.chipFx.update();
        p.dashActiveTimer = 0;
        const charge = p.chipCharge && p.chipCharge.element;
        const eaten = !b.sprite.active;
        // The next swing hits A; B stands within arc range.
        const [a, bEnemy] = g.enemies;
        a.stunnedUntil = 0;
        a.sprite.body.reset(p.sprite.x + p.facing * 40, p.sprite.y);
        bEnemy.sprite.body.reset(a.sprite.x + p.facing * 60, a.sprite.y);
        const hpB = bEnemy.hp;
        p.invincibleUntil = 0;
        const hp0 = p.hp;
        p.slashState = 'active';
        p.slashHits = new Set();
        g.checkSlashHitsFor(p);
        p.slashState = 'idle';
        p.invincibleUntil = Infinity;
        return { charge, eaten, stunned: a.stunnedUntil > g.runTime, arcHit: bEnemy.hp < hpB, hpLost: hp0 - p.hp, left: p.chipCharge };
    });
    expect(out.charge).toBe('volt');
    expect(out.eaten).toBe(true);
    expect(out.stunned).toBe(true);
    expect(out.arcHit).toBe(true);
    expect(out.hpLost).toBe(2);
    expect(out.left).toBe(null); // the charge is spent by that swing
    expect(errors).toEqual([]);
});

test('Glass Ronin halves max HP once; synergies light up on the HUD', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const max0 = p.maxHp;
        window.__test__.grantChip('glass-ronin');
        const max1 = p.maxHp;
        window.__test__.grantChip('glass-ronin');
        window.__test__.grantChip('afterimage-dash');
        window.__test__.grantChip('overvolt-conduit');
        return { max0, max1, max2: p.maxHp, hp: p.hp, build: p.chips.serialize(g.runSeed) };
    });
    expect(out.max1).toBe(Math.round(out.max0 / 2));
    expect(out.max2).toBe(out.max1); // a second stack doesn't halve again
    expect(out.hp).toBeLessThanOrEqual(out.max1);
    expect(out.build.chips).toEqual([
        { id: 'glass-ronin', stacks: 2 }, { id: 'afterimage-dash', stacks: 1 }, { id: 'overvolt-conduit', stacks: 1 },
    ]);
    await expect.poll(() => page.evaluate(() => window.__NEON.scene.getScene('UI').perkText.text)).toContain('◆ STORM ECHO');
    expect(errors).toEqual([]);
});

test('a forced chip draft shows rarity tags and the synergy an offer would complete', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__test__.grantChip('afterimage-dash');
        const shown = window.__test__.forceChipDraft();
        return { shown, offers: g.skillOffers };
    });
    expect(out.shown).toBe(true);
    for (const o of out.offers) {
        expect(o.tag).toMatch(/^(COMMON|PROTOTYPE|LEGENDARY) · (NEW|STACK \d\/3)$/);
        const completes = ['overvolt-conduit', 'hazard-siphon'].includes(o.chip);
        expect(!!o.synergy).toBe(completes);
    }
    await page.waitForTimeout(450);
    await page.screenshot({ path: 'test-results/chip-draft.png' });
    await page.keyboard.press('2');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').skillSelectActive === false);
    expect(errors).toEqual([]);
});
