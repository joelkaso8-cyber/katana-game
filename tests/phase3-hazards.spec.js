// Phase 3: biome hazards from maps.js (laser grid, plasma floor, steam updraft,
// wind gust, zero-G, teleporter pads) and moving platforms (Reactor elevators).
// Each hazard is driven directly through BiomeHazards.update at a chosen time.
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
    ...(biome ? { selectedBiome: biome } : {}),
});

async function start(page, biome) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, { neon_katana_intro_seen: '1', neon_katana_schema_version: '2', neon_katana_save_v2: save(biome) });
    await page.goto('/');
    if (!biome) {
        await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
        await page.keyboard.press('Tab');
    }
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('Game')?.waveState === 'active', null, { timeout: 10_000 });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const e of g.enemies) { e.sprite.body.reset(2200, 300); e.stunnedUntil = Infinity; }
    });
}

test('biome hazards follow maps.js on fight waves, switch off for Wardens, and never appear in the campaign', async ({ page }) => {
    const errors = trackErrors(page);
    await start(page, 'SUBTERRANEAN_REACTOR');
    const fight = await page.evaluate(() => window.__NEON.scene.getScene('Game').biomeHazards.kinds);
    expect(fight).toEqual(['plasmaFloor', 'steamUpdraft']);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.currentWave = 8; // wave 10 is the Warden
        for (const e of g.enemies) e.dead = true;
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').biomeWave?.warden === true, null, { timeout: 10_000 });
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').biomeHazards.kinds)).toEqual([]);
    expect(errors).toEqual([]);
});

test('campaign runs build no biome hazards', async ({ page }) => {
    await start(page, null);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').biomeHazards.items.length)).toBe(0);
});

test('Neon Rooftops laser grid: harmless while off or warning, hurts a hero in a live beam', async ({ page }) => {
    const errors = trackErrors(page);
    await start(page, 'NEON_ROOFTOPS');
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const bh = g.biomeHazards;
        const p = g.player;
        const laser = bh.items.find((i) => i.kind === 'laser');
        const h = laser.h;
        p.sprite.body.reset(laser.x, p.sprite.y);
        const hit = (t) => { p.invincibleUntil = 0; const hp = p.hp; bh.time = t; bh.update(1); return hp - p.hp; };
        return { off: hit(0), warn: hit(h.offMs + 1), live: hit(h.offMs + h.warnMs + 1), damage: h.damage };
    });
    expect(out).toEqual({ off: 0, warn: 0, live: out.damage, damage: out.damage });
    expect(errors).toEqual([]);
});

test('Reactor plasma floor burns grounded heroes only; steam vents throw heroes up while live', async ({ page }) => {
    const errors = trackErrors(page);
    await start(page, 'SUBTERRANEAN_REACTOR');
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const bh = g.biomeHazards;
        const p = g.player;
        const plasma = bh.items.find((i) => i.kind === 'plasma');
        p.sprite.body.reset((plasma.x0 + plasma.x1) / 2, 656);
        p.sprite.body.blocked.down = true;
        p.invincibleUntil = 0;
        let hp = p.hp;
        bh.update(1);
        const grounded = hp - p.hp;
        p.sprite.body.blocked.down = false;
        p.sprite.body.touching.down = false;
        p.invincibleUntil = 0;
        bh.time += plasma.h.tickMs;
        hp = p.hp;
        bh.update(1);
        const airborne = hp - p.hp;
        // Steam: a live vent sets the hero's upward speed to at least the lift.
        const steam = bh.items.find((i) => i.kind === 'steam');
        p.invincibleUntil = Infinity;
        p.sprite.body.reset(steam.x, 600);
        bh.time = steam.h.offMs + steam.h.warnMs + 1;
        bh.update(1);
        return { grounded, airborne, damage: plasma.h.damage, vy: p.sprite.body.velocity.y, lift: steam.h.lift };
    });
    expect(out.grounded).toBe(out.damage);
    expect(out.airborne).toBe(0);
    expect(out.vy).toBeLessThanOrEqual(out.lift);
    expect(errors).toEqual([]);
});

test('Sky Temple wind gust pushes airborne heroes sideways, never grounded ones', async ({ page }) => {
    const errors = trackErrors(page);
    await start(page, 'SKY_TEMPLE');
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const bh = g.biomeHazards;
        const p = g.player;
        p.invincibleUntil = Infinity;
        const wind = bh.items.find((i) => i.kind === 'wind');
        const h = wind.h;
        const push = (airborne) => {
            p.sprite.body.reset(1200, airborne ? 300 : 656);
            p.sprite.body.blocked.down = !airborne;
            p.sprite.body.touching.down = false;
            bh.time = h.warnMs + 1; // live, first gust
            const x0 = p.sprite.x;
            bh.update(100);
            return p.sprite.x - x0;
        };
        return { air: push(true), ground: push(false), dir: h.directions[0], force: h.force };
    });
    expect(Math.sign(out.air)).toBe(out.dir);
    expect(Math.abs(out.air)).toBeCloseTo(out.force * 0.1, 0);
    expect(out.ground).toBe(0);
    expect(errors).toEqual([]);
});

test('Orbital Spire: zero-G zones lower gravity inside only; teleporter pads link the arena edges', async ({ page }) => {
    const errors = trackErrors(page);
    await start(page, 'ORBITAL_SPIRE');
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const bh = g.biomeHazards;
        const p = g.player;
        p.invincibleUntil = Infinity;
        const zone = bh.items.find((i) => i.kind === 'zeroG');
        p.sprite.body.reset((zone.z.x0 + zone.z.x1) / 2, 500);
        bh.update(1);
        const inside = { zone: p.zoneGravity, gravityY: p.sprite.body.gravity.y };
        p.sprite.body.reset(300, 656);
        bh.update(1);
        const outside = { zone: p.zoneGravity, gravityY: p.sprite.body.gravity.y };
        // Teleporter: step on the left pad, come out by the right one; the cooldown stops a bounce.
        const pad = bh.items.find((i) => i.kind === 'pad' && i.x < 1200);
        p.sprite.body.reset(pad.x, pad.h.y - 10);
        bh.update(1);
        const arrived = p.sprite.x;
        bh.update(1);
        return { inside, outside, scale: zone.h.gravityScale, arrived, to: pad.to, width: pad.h.width, after: p.sprite.x };
    });
    expect(out.inside.zone).toBe(out.scale);
    expect(out.outside.zone).toBe(1);
    expect(out.inside.gravityY).toBeLessThan(out.outside.gravityY);
    expect(out.arrived).toBe(out.to - out.width);
    expect(out.after).toBe(out.arrived);
    expect(errors).toEqual([]);
});

test('Reactor elevators move between their rest height and range, and stay one-way ledges', async ({ page }) => {
    const errors = trackErrors(page);
    await start(page, 'SUBTERRANEAN_REACTOR');
    const out = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const lifts = g.arena.platforms.filter((p) => p.move);
        const samples = [];
        for (let i = 0; i < 12; i++) {
            await new Promise((r) => setTimeout(r, 200));
            samples.push(lifts.map((p) => p.rect.y));
        }
        return {
            count: lifts.length,
            ys: samples,
            moves: lifts.map((p) => ({ base: p.move.baseY, range: p.move.range })),
            oneWay: lifts.every((p) => p.rect.body.checkCollision.down === false && p.rect.body.allowGravity === false),
            inGroup: lifts.every((p) => g.arena.moving.contains(p.rect)),
        };
    });
    expect(out.count).toBe(2);
    expect(out.oneWay).toBe(true);
    expect(out.inGroup).toBe(true);
    out.moves.forEach((m, k) => {
        const ys = out.ys.map((s) => s[k]);
        expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(20);  // it really moves
        expect(Math.min(...ys)).toBeGreaterThanOrEqual(m.base - m.range - 4);
        expect(Math.max(...ys)).toBeLessThanOrEqual(m.base + 4);
    });
    expect(errors).toEqual([]);
});
