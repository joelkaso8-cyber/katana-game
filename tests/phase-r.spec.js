// Phase R: double jump, aerial slash (+25% reach, x1.2 damage), the landing
// shockwave after an aerial slash, and ground hazards missing airborne heroes.
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

async function startRun(page) {
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });
    // Calm arena: enemies parked far away, hero untouchable unless a test says otherwise.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = Infinity;
        for (const e of g.enemies) { e.sprite.body.reset(2250, 600); e.stateTimer = 1e9; }
        window.__dj = 0;
        g.events.on('player-double-jump', (pl) => { window.__dj++; window.__djVy = pl.sprite.body.velocity.y; });
    });
}

const hero = (page) => page.evaluate(() => {
    const p = window.__NEON.scene.getScene('Game').player;
    return { jumps: p.jumpsLeft, vy: p.sprite.body.velocity.y, air: p.isAirborne(), y: p.sprite.y };
});

async function tap(page, key, ms = 60) {
    await page.keyboard.down(key);
    await page.waitForTimeout(ms);
    await page.keyboard.up(key);
}

const waitLanded = (page) => page.waitForFunction(() => {
    const p = window.__NEON.scene.getScene('Game').player;
    return !p.isAirborne() && p.jumpsLeft === 2;
}, null, { timeout: 3_000 });

test('a single jump leaves the ground and lands back with both jumps restored', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    expect(await hero(page)).toMatchObject({ jumps: 2, air: false });
    await tap(page, 'Space');
    const up = await hero(page);
    expect(up.air).toBe(true);
    expect(up.jumps).toBe(1);
    await waitLanded(page);
    expect(await hero(page)).toMatchObject({ jumps: 2, air: false });
    expect(await page.evaluate(() => window.__dj)).toBe(0);
    expect(errors).toEqual([]);
});

test('double jump: 2 -> 1 -> 0, a third press does nothing, landing restores 2', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    await tap(page, 'Space');
    await page.waitForTimeout(120);
    await tap(page, 'Space');
    expect((await hero(page)).jumps).toBe(0);
    // A fresh upward kick at the moment it fires (releasing the key later cuts it, like any jump).
    expect(await page.evaluate(() => window.__djVy)).toBeLessThan(-500);
    expect(await page.evaluate(() => window.__dj)).toBe(1);
    await page.waitForTimeout(120);
    await tap(page, 'Space');
    expect((await hero(page)).jumps).toBe(0);
    expect(await page.evaluate(() => window.__dj)).toBe(1); // no third jump
    await waitLanded(page);
    expect((await hero(page)).jumps).toBe(2);
    expect(errors).toEqual([]);
});

test('ground hazards miss an airborne hero and hit a grounded one', async ({ page }) => {
    await startRun(page);
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = 0; });
    await tap(page, 'Space');
    const air = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const before = p.hp;
        const dealt = g.hitWithGroundHazard(p, 10, p.sprite.x + 30);
        return { airborne: p.isAirborne(), dealt, lost: before - p.hp };
    });
    expect(air).toEqual({ airborne: true, dealt: 0, lost: 0 });
    await waitLanded(page);
    const ground = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.invincibleUntil = 0;
        const before = p.hp;
        const dealt = g.hitWithGroundHazard(p, 10, p.sprite.x + 30);
        return { dealt, lost: before - p.hp };
    });
    expect(ground).toEqual({ dealt: 10, lost: 10 });
});

test('aerial slash: 1.25x reach, 1.2x damage, and the landing sends a shockwave (once per 0.6 s)', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);

    // Same cut on the ground and in the air against a rusher in reach (direct hit test).
    const cut = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const e = g.enemies.find((x) => x.type === 'rusher');
        const hitWith = (aerial) => {
            e.hp = 100;
            e.invincibleUntil = 0;
            e.state = 'patrol';
            e.sprite.body.reset(p.sprite.x + p.facing * 40, p.sprite.y);
            p.slashAerial = aerial;
            p.slashState = 'active';
            p.slashHits = new Set();
            const width = p.getSlashRect().w;
            g.checkSlashHitsFor(p);
            p.slashState = 'idle';
            p.slashAerial = false;
            return { width, dealt: 100 - e.hp };
        };
        const ground = hitWith(false);
        const air = hitWith(true);
        e.sprite.body.reset(2250, 600);
        return { ground, air };
    });
    expect(cut.air.width / cut.ground.width).toBeCloseTo(1.25, 6);
    expect(cut.air.dealt / cut.ground.dealt).toBeCloseTo(1.2, 6);

    // A real aerial slash: jump, J in the air, land -> shockwave.
    await tap(page, 'Space');
    await page.waitForTimeout(80);
    await tap(page, 'j');
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').player.aerialSlashPending)).toBe(true);
    await waitLanded(page);
    const shock = await page.evaluate(() => window.__NEON.scene.getScene('Game').lastLandShock);
    expect(shock).not.toBeNull();

    // Cooldown: a second aerial landing right away sends nothing new.
    const again = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const first = g.lastLandShock.at;
        g.onPlayerLanded(g.player, { aerialSlash: true, doubleJumped: false });
        return g.lastLandShock.at === first;
    });
    expect(again).toBe(true);

    // An enemy beside the landing spot is pushed away.
    const pushed = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const e = g.enemies.find((x) => x.type === 'rusher');
        e.sprite.body.reset(p.sprite.x + 50, p.sprite.y);
        p.landShockReadyAt = 0;
        g.onPlayerLanded(p, { aerialSlash: true, doubleJumped: false });
        return { hits: g.lastLandShock.hits, vx: e.sprite.body.velocity.x };
    });
    expect(pushed.hits).toBeGreaterThanOrEqual(1);
    expect(pushed.vx).toBeGreaterThan(0);
    expect(errors).toEqual([]);
});

test('jumping never slashes', async ({ page }) => {
    await startRun(page);
    await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        window.__slashes = 0;
        const s = audio.playSlash.bind(audio);
        audio.playSlash = () => { window.__slashes++; s(); };
    });
    await tap(page, 'Space');
    await page.waitForTimeout(120);
    await tap(page, 'Space');
    await waitLanded(page);
    expect(await page.evaluate(() => window.__slashes)).toBe(0);
});
