// Phase 3: Biome Wardens run the attackPattern from maps.js (every move exists and
// fires, damage moves hurt heroes through takeDamage, shots are parryable boss
// shots, escalation shortens telegraphs), and finite runs give a bonus perk draft.
import { test, expect } from '@playwright/test';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

const save = (biome) => JSON.stringify({
    schemaVersion: 2, trueEndingUnlocked: false,
    achievements: {
        parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
        shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
    },
    lifetime: { totalParries: 0, peakShards: 0 },
    selectedBiome: biome,
});

/** Starts a biome run and jumps to its Warden (wave 10). */
async function toWarden(page, biome) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, { neon_katana_intro_seen: '1', neon_katana_schema_version: '2', neon_katana_save_v2: save(biome) });
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('Game')?.waveState === 'active', null, { timeout: 10_000 });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = Infinity;
        g.currentWave = 8;
        for (const e of g.enemies) e.dead = true;
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').boss?.isWarden === true, null, { timeout: 10_000 });
}

test('every attackPattern move in maps.js has an implementation', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    const missing = await page.evaluate(async () => {
        const { MOVES } = await import('/src/wardens.js');
        const { MAPS } = await import('/src/data/maps.js');
        return Object.values(MAPS).flatMap((m) => m.biomeWarden.attackPattern.map((s) => s.move)).filter((mv) => !MOVES[mv]);
    });
    expect(missing).toEqual([]);
});

for (const biome of ['NEON_ROOFTOPS', 'SUBTERRANEAN_REACTOR', 'SKY_TEMPLE', 'ORBITAL_SPIRE']) {
    test(`${biome} Warden cycles its whole attack pattern in order without errors`, async ({ page }) => {
        const errors = trackErrors(page);
        await toWarden(page, biome);
        const out = await page.evaluate(async (id) => {
            const { MAPS } = await import('/src/data/maps.js');
            const g = window.__NEON.scene.getScene('Game');
            const w = g.boss;
            const steps = MAPS[id].biomeWarden.attackPattern.map((s) => s.move);
            // Drive the pattern directly in 50 ms steps until two full cycles ran.
            for (let i = 0; i < 2000 && w.pattern.log.length < steps.length * 2; i++) {
                if (w.state === 'dash' || w.state === 'recover') { w.state = 'stalk'; w.sprite.body.setVelocityX(0); }
                w.pattern.update(50, g.player);
            }
            return { log: w.pattern.log, steps, base: w.hovers ? 'guardian' : 'phantom', expectedBase: MAPS[id].biomeWarden.base };
        }, biome);
        expect(out.log).toEqual([...out.steps, ...out.steps]);
        expect(out.base).toBe(out.expectedBase);
        expect(errors).toEqual([]);
    });
}

test('Warden moves hurt heroes through takeDamage (source hazard) and its shots are parryable boss shots', async ({ page }) => {
    const errors = trackErrors(page);
    await toWarden(page, 'NEON_ROOFTOPS');
    const out = await page.evaluate(async () => {
        const { MOVES } = await import('/src/wardens.js');
        const { MAPS } = await import('/src/data/maps.js');
        const g = window.__NEON.scene.getScene('Game');
        const w = g.boss;
        const p = g.player;
        const pattern = MAPS.NEON_ROOFTOPS.biomeWarden.attackPattern;
        const drop = pattern.find((s) => s.move === 'billboardDrop');
        // A billboard lands on the hero's column.
        p.invincibleUntil = 0;
        const hp0 = p.hp;
        const fx = { objs: [], add(o) { this.objs.push(o); return o; }, clear() { for (const o of this.objs) o.destroy(); this.objs = []; } };
        MOVES.billboardDrop.telegraph(w, drop, p, fx);
        MOVES.billboardDrop.run(w, drop, p, fx);
        const dropped = hp0 - p.hp;
        p.invincibleUntil = Infinity;
        // An aimed shot: a boss bullet the blade can deflect.
        const before = g.bullets.length;
        MOVES.aimedShot.run(w, pattern.find((s) => s.move === 'aimedShot'), p);
        const shot = g.bullets[before];
        return {
            dropped, damage: drop.damage, hazard: g.hooks.log.some((h) => h.name === 'onDamaged' && h.source === 'hazard' && !h.blocked),
            fromBoss: shot.fromBoss, deflects: shot.deflect(p.sprite.x, p.facing, w.sprite.x),
        };
    });
    expect(out.dropped).toBe(out.damage);
    expect(out).toMatchObject({ hazard: true, fromBoss: true, deflects: true });
    expect(errors).toEqual([]);
});

test('escalation: the finite-run Warden is unescalated; a cycle-3 Warden has shorter telegraphs and more HP', async ({ page }) => {
    const errors = trackErrors(page);
    await toWarden(page, 'SKY_TEMPLE');
    const first = await page.evaluate(() => {
        const w = window.__NEON.scene.getScene('Game').boss;
        return { mult: w.pattern.telegraphMult, hp: w.maxHp, cycle: w.cycle };
    });
    // Endless Rotation escalates per cycle: the same Warden on its third cycle.
    await page.evaluate(async () => {
        const { wardenFor } = await import('/src/systems/BiomeWaves.js');
        const g = window.__NEON.scene.getScene('Game');
        window.__first = g.boss;
        g.spawnBoss(g.wardenOpts(wardenFor({ mapId: 'SKY_TEMPLE', cycle: 2 })), g.currentWave);
    });
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.boss?.isWarden === true && g.boss !== window.__first;
    }, null, { timeout: 10_000 });
    const third = await page.evaluate(() => {
        const w = window.__NEON.scene.getScene('Game').boss;
        return { mult: w.pattern.telegraphMult, hp: w.maxHp, cycle: w.cycle };
    });
    expect(first).toMatchObject({ mult: 1, cycle: 0 });
    expect(third.cycle).toBe(2);
    expect(third.mult).toBeLessThan(first.mult);
    expect(third.hp).toBeGreaterThan(first.hp);
    expect(errors).toEqual([]);
});

test('a Warden that is not the last gives a bonus perk draft (two drafts, real menu)', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    });
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, { neon_katana_intro_seen: '1', neon_katana_schema_version: '2', neon_katana_save_v2: save('NEON_ROOFTOPS') });
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').startBtn);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(200);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game')?.waveState === 'active', null, { timeout: 10_000 });
    // Jump to the first Warden wave and clear it.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = Infinity;
        window.__drafts = 0;
        g.events.on('perk-select', () => {
            window.__drafts++;
            // Pick the first card on the next frame, like a player would.
            setTimeout(() => g.choosePerk(g.perkOffers[0].id), 30);
        });
        // M3: a real (non-automated) browser also gets the per-wave chip draft after the perks.
        g.events.on('skill-select', ({ wave }) => {
            if (wave) setTimeout(() => g.chooseSkill(g.skillOffers[0].id), 30);
        });
        g.biomeWave = { ...g.biomeWave, warden: true, last: false };
        g.currentWave = 2;
        for (const e of g.enemies) e.dead = true;
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').currentWave === 3, null, { timeout: 10_000 });
    expect(await page.evaluate(() => window.__drafts)).toBe(2);
    expect(errors).toEqual([]);
});
