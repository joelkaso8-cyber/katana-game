// Phase 3 in the running game: biome runs have no story, read their own waves,
// spawn the biome's Warden, end through the last wave, and stay out of the
// campaign records. Story mode is checked to be untouched.
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

function saveWith(extra) {
    return JSON.stringify({
        schemaVersion: 2, trueEndingUnlocked: false,
        achievements: {
            parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
            shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
        },
        lifetime: { totalParries: 0, peakShards: 0 },
        ...extra,
    });
}

async function startBiome(page, biome, { introSeen = true } = {}) {
    const values = { neon_katana_schema_version: '2', neon_katana_save_v2: saveWith({ selectedBiome: biome }) };
    if (introSeen) values[INTRO_SEEN] = '1';
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, values);
    await page.goto('/');
    await page.waitForFunction(() => {
        const g = window.__NEON?.scene?.getScene('Game');
        return !!(g && g.waveState === 'active' && g.enemies.length > 0);
    }, null, { timeout: 10_000 });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = Infinity;
        window.__dialogues = 0;
        g.events.on('dialogue-start', () => window.__dialogues++);
        const runner = g.dialogueRunner;
        const play = runner.play.bind(runner);
        runner.play = (...a) => { window.__dialogues++; return play(...a); };
    });
}

/** Clears the wave (every enemy gone), after jumping to wave index `jumpTo` - 1 if given. */
const clearWave = (page, jumpTo) => page.evaluate((j) => {
    const g = window.__NEON.scene.getScene('Game');
    if (typeof j === 'number') g.currentWave = j - 1;
    for (const e of g.enemies) e.dead = true;
}, jumpTo);

const waitWave = (page, index) => page.waitForFunction((i) => {
    const g = window.__NEON.scene.getScene('Game');
    return g.currentWave === i && g.waveState === 'active' && g.enemies.length > 0;
}, index, { timeout: 10_000 });

test('a biome run starts at wave 1 with no intro, and clears waves with no radio comms', async ({ page }) => {
    const errors = trackErrors(page);
    await startBiome(page, 'NEON_ROOFTOPS', { introSeen: false });
    const first = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return {
            dialogue: g.dialogueActive, label: window.__NEON.scene.getScene('UI').waveText.text,
            wave: g.biomeWave && { index: g.biomeWave.index, total: g.biomeWave.total, warden: g.biomeWave.warden },
            // The intro's "seen" flag is never set: no story played.
            introSeen: localStorage.getItem('neon_katana_intro_seen'),
        };
    });
    expect(first).toEqual({ dialogue: false, label: 'WAVE 1 / 30  ·  NEON ROOFTOPS', wave: { index: 0, total: 30, warden: false }, introSeen: null });
    await clearWave(page);
    await waitWave(page, 1);
    expect(await page.evaluate(() => ({ dialogues: window.__dialogues, active: window.__NEON.scene.getScene('Game').dialogueActive })))
        .toEqual({ dialogues: 0, active: false });
    expect(errors).toEqual([]);
});

test('wave 10 is the biome Warden from maps.js; clearing it continues to wave 11', async ({ page }) => {
    const errors = trackErrors(page);
    await startBiome(page, 'SKY_TEMPLE');
    await clearWave(page, 9);
    await page.waitForFunction(() => !!window.__NEON.scene.getScene('Game').boss, null, { timeout: 10_000 });
    const boss = await page.evaluate(async () => {
        const { MAPS } = await import('/src/data/maps.js');
        const b = window.__NEON.scene.getScene('Game').boss;
        const W = MAPS.SKY_TEMPLE.biomeWarden;
        return { name: b.name, hp: b.maxHp, warden: b.isWarden, id: b.wardenId, expected: { name: W.name, hp: Math.round(W.hp * 1.75), id: W.id } }; // BOSS_HP_MULT
    });
    expect(boss).toMatchObject({ name: boss.expected.name, hp: boss.expected.hp, warden: true, id: boss.expected.id });
    await clearWave(page);
    await waitWave(page, 10);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').victory)).toBe(false);
    expect(errors).toEqual([]);
});

test('the wave-30 boss opens the exit portal; stepping in ends the run: BIOME CLEAR, no campaign records', async ({ page }) => {
    const errors = trackErrors(page);
    await startBiome(page, 'ORBITAL_SPIRE');
    await clearWave(page, 29);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').boss?.kind === 'vance', null, { timeout: 10_000 });
    const hp = await page.evaluate(() => window.__NEON.scene.getScene('Game').boss.maxHp);
    // Kill it through the real kill path, with the hero well away from where it falls.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.sprite.body.reset(300, 600);
        g.boss.sprite.body.reset(1800, g.boss.sprite.y);
        g.boss.invincibleUntil = 0;
        g.hitEnemy(g.player, g.boss, g.boss.hp + 1, { source: 'slash' });
        // The boss's XP opens level-up cards (they pause the run; 100 XP can be two levels): pick each.
        for (let i = 0; i < 5 && g.skillSelectActive; i++) g.chooseSkill(g.skillOffers[0].id);
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').portal !== null, null, { timeout: 5_000 });
    await page.waitForTimeout(1000); // past the arm time: still no victory while nobody steps in
    const open = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { kind: g.portal.kind, x: g.portal.x, state: g.waveState, victory: g.victory };
    });
    expect(open).toEqual({ kind: 'exit', x: 1800, state: 'portal', victory: false });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.sprite.body.reset(g.portal.x, g.portal.y);
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').victory === true, null, { timeout: 5_000 });
    await page.waitForTimeout(300);
    const out = await page.evaluate(async () => {
        const { MAPS } = await import('/src/data/maps.js');
        const save = JSON.parse(localStorage.getItem('neon_katana_save_v2'));
        return {
            victory: window.__NEON.scene.getScene('Game').victory,
            texts: window.__NEON.scene.getScene('UI').children.list.filter((o) => typeof o.text === 'string').map((o) => o.text),
            archive: save.archive ?? [], bestWave: save.bestWave ?? 0, runs: save.career && save.career.runs,
            bestTime: localStorage.getItem('neon_katana_best_time'),
            trueEnding: window.__NEON.scene.getScene('Game').trueEnding,
        };
    });
    expect(hp).toBe(140); // Dr. Vance (80 x BOSS_HP_MULT), the cadence's wave-30 boss
    expect(out.trueEnding).toBe(false); // the story ending stays the campaign's
    expect(out.victory).toBe(true);
    expect(out.texts).toContain('BIOME CLEAR');
    expect(out.archive).toEqual([]);
    expect(out.bestWave).toBe(0);
    expect(out.runs).toBe(1);
    expect(out.bestTime).toBeNull();
    expect(errors).toEqual([]);
});

test('Endless Rotation swaps biome after each Warden: ledges, gravity, banner and HUD follow', async ({ page }) => {
    const errors = trackErrors(page);
    await startBiome(page, 'ENDLESS_ROTATION');
    const before = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { map: g.biomeMap.id, label: window.__NEON.scene.getScene('UI').waveText.text };
    });
    expect(before).toEqual({ map: 'NEON_ROOFTOPS', label: 'WAVE 1  ·  CYCLE 1  ·  NEON ROOFTOPS' });
    await clearWave(page, 3);
    await waitWave(page, 3);
    const after = await page.evaluate(async () => {
        const { MAPS } = await import('/src/data/maps.js');
        const g = window.__NEON.scene.getScene('Game');
        const ui = window.__NEON.scene.getScene('UI');
        const m = MAPS.SUBTERRANEAN_REACTOR;
        return {
            map: g.biomeMap.id, ledges: g.arena.platforms.length, expected: m.platforms.length,
            theme: g.arena.theme.name, gravity: g.player.gravityScale, mapGravity: m.atmosphere.gravityScale,
            cycle: g.biomeWave.cycle, banner: ui.stageTitle.text, label: ui.waveText.text,
        };
    });
    expect(after).toMatchObject({
        map: 'SUBTERRANEAN_REACTOR', theme: 'SUBTERRANEAN REACTOR', cycle: 1, banner: 'CYCLE 2',
        label: 'WAVE 4  ·  CYCLE 2  ·  SUBTERRANEAN REACTOR',
    });
    expect(after.ledges).toBe(after.expected);
    expect(after.gravity).toBeCloseTo(after.mapGravity, 9);
    // That biome's Warden is escalated for cycle 2.
    await clearWave(page, 5);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').boss?.isWarden === true, null, { timeout: 10_000 });
    const boss = await page.evaluate(async () => {
        const { MAPS } = await import('/src/data/maps.js');
        const b = window.__NEON.scene.getScene('Game').boss;
        const W = MAPS.SUBTERRANEAN_REACTOR.biomeWarden;
        return { id: b.wardenId, hp: b.maxHp, expected: Math.round((W.hp + W.hpPerCycle) * 1.75) };
    });
    expect(boss.id).toBe('CORE_FORGEMASTER');
    expect(boss.hp).toBe(boss.expected);
    expect(errors).toEqual([]);
});

test('Endless Rotation: each Warden opens a NEXT portal; entering it moves the run into the next biome', async ({ page }) => {
    const errors = trackErrors(page);
    await startBiome(page, 'ENDLESS_ROTATION');
    await clearWave(page, 2); // to the first Warden
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').boss?.isWarden === true, null, { timeout: 10_000 });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.sprite.body.reset(300, 600);
        g.boss.sprite.body.reset(1500, g.boss.sprite.y);
        g.boss.invincibleUntil = 0;
        g.hitEnemy(g.player, g.boss, g.boss.hp + 1, { source: 'slash' });
        for (let i = 0; i < 5 && g.skillSelectActive; i++) g.chooseSkill(g.skillOffers[0].id);
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').portal !== null, null, { timeout: 5_000 });
    await page.waitForTimeout(1000);
    const open = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { kind: g.portal.kind, label: g.portal.text.text, map: g.biomeMap.id, state: g.waveState, wave: g.currentWave };
    });
    // The run waits at the portal: still Neon Rooftops, still wave 3.
    expect(open).toEqual({ kind: 'next', label: 'TO SUBTERRANEAN REACTOR', map: 'NEON_ROOFTOPS', state: 'portal', wave: 2 });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.sprite.body.reset(g.portal.x, g.portal.y);
    });
    await waitWave(page, 3);
    const after = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { map: g.biomeMap.id, cycle: g.biomeWave.cycle, portal: g.portal, victory: g.victory };
    });
    expect(after).toEqual({ map: 'SUBTERRANEAN_REACTOR', cycle: 1, portal: null, victory: false });
    expect(errors).toEqual([]);
});

test('a specific biome opens no portal for its Warden or its earlier bosses', async ({ page }) => {
    const errors = trackErrors(page);
    await startBiome(page, 'NEON_ROOFTOPS');
    await clearWave(page, 4);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').boss?.name === 'SLUM ENFORCER', null, { timeout: 10_000 });
    await clearWave(page);
    await waitWave(page, 5);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').portal)).toBeNull();
    await clearWave(page, 9);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').boss?.isWarden === true, null, { timeout: 10_000 });
    await clearWave(page);
    await waitWave(page, 10);
    expect(await page.evaluate(() => ({ portal: window.__NEON.scene.getScene('Game').portal, map: window.__NEON.scene.getScene('Game').biomeMap.id })))
        .toEqual({ portal: null, map: 'NEON_ROOFTOPS' });
    expect(errors).toEqual([]);
});

test('story mode is untouched: intro plays, HUD counts 30 waves, campaign waves and stage banner', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript((k) => localStorage.setItem(k, '1'), INTRO_SEEN); // a seen intro is skippable
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    const g0 = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { biome: g.biomeRun, mode: g.runConfig.mode, wave: g.biomeWave };
    });
    expect(g0).toEqual({ biome: false, mode: 'campaign', wave: null });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').waveState === 'active');
    const s = await page.evaluate(() => ({
        label: window.__NEON.scene.getScene('UI').waveText.text,
        banner: window.__NEON.scene.getScene('UI').stageTitle.text,
        enemies: window.__NEON.scene.getScene('Game').enemies.map((e) => e.type).sort(),
    }));
    expect(s.label).toBe('WAVE 1 / 30  ·  NEON SLUMS');
    expect(s.banner).toBe('STAGE 1 / 6');
    expect(s.enemies).toEqual(['rusher', 'rusher']);
    expect(errors).toEqual([]);
});
