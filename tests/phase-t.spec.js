// Phase T: district hazards (pads, barriers, vents; none on boss waves or before
// wave 11) and five enemy archetypes mixed into waves 11+ without changing wave sizes.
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
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = Infinity;
        for (const e of g.enemies) { e.sprite.body.reset(2250, 600); e.stateTimer = 1e9; }
    });
}

/** Clears the arena and spawns wave `index` (0-based) through the real spawn path. */
async function forceWave(page, index) {
    await page.evaluate((i) => {
        const g = window.__NEON.scene.getScene('Game');
        for (const e of g.enemies) {
            e.dead = true;
            e.cleanup();
            if (e.skin) { e.skin.destroy(); g.skins = g.skins.filter((s) => s !== e.skin); }
            if (e.aura) e.aura.destroy();
        }
        g.enemies = [];
        g.boss = null;
        g.currentWave = i;
        g.spawnWave(i);
    }, index);
}

const tapKey = async (page, key, ms = 60) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };

test('hazards by district: none before wave 11 or on boss waves; the HUD names the active one', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const kinds = await page.evaluate(async () => {
        const { hazardKindFor } = await import('/src/hazards.js');
        return [0, 4, 9, 10, 14, 15, 19, 20, 24, 25, 28, 29].map((i) => [i + 1, hazardKindFor(i, (i + 1) % 5 === 0)]);
    });
    expect(kinds).toEqual([
        [1, null], [5, null], [10, null], [11, 'pads'], [15, null], [16, 'barriers'],
        [20, null], [21, 'vents'], [25, null], [26, 'vents'], [29, 'vents'], [30, null],
    ]);
    await forceWave(page, 10);
    await page.waitForTimeout(100);
    let s = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { kind: g.hazards.kind, pads: g.hazards.pads.length, hud: window.__NEON.scene.getScene('UI').hazardText.text };
    });
    expect(s).toEqual({ kind: 'pads', pads: 2, hud: 'HAZARD · JUMP PADS' });
    await forceWave(page, 14); // boss wave: clean arena
    await page.waitForTimeout(100);
    s = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { kind: g.hazards.kind, pads: g.hazards.pads.length, hud: window.__NEON.scene.getScene('UI').hazardText.text };
    });
    expect(s).toEqual({ kind: null, pads: 0, hud: '' });
    expect(errors).toEqual([]);
});

test('plasma vents: 1.2 s glow then 0.8 s of plasma; they hit a grounded hero, never an airborne one, and avoid the spawn spot', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const timing = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        g.hazards.setup(20, false, p.sprite.x);
        const avoid = g.hazards.vents.map((v) => Math.abs(v.x - p.sprite.x));
        const v = g.hazards.vents[0];
        v.phase = 'idle';
        v.t = 0;
        g.hazards.update(1); // idle -> telegraph
        let tele = 0;
        while (v.phase === 'telegraph') { g.hazards.update(16); tele += 16; }
        let active = 0;
        while (v.phase === 'active') { g.hazards.update(16); active += 16; }
        // Grounded hero standing in an active vent.
        v.x = p.sprite.x;
        v.phase = 'active';
        v.t = 800;
        v.hit.clear();
        p.invincibleUntil = 0;
        const hp0 = p.hp;
        g.hazards.update(16);
        const groundLoss = hp0 - p.hp;
        g.hazards.update(16); // same burst: no second hit
        const second = hp0 - p.hp;
        p.invincibleUntil = Infinity;
        return { kind: g.hazards.kind, count: g.hazards.vents.length, avoid, tele, active, groundLoss, second };
    });
    expect(timing.kind).toBe('vents');
    expect(timing.count).toBe(3);
    for (const d of timing.avoid) expect(d).toBeGreaterThanOrEqual(220);
    expect(Math.abs(timing.tele - 1200)).toBeLessThanOrEqual(16);
    expect(Math.abs(timing.active - 800)).toBeLessThanOrEqual(16);
    expect(timing.groundLoss).toBe(15);
    expect(timing.second).toBe(15);

    // The vent hit above starts the 60 ms player hit-stop (CombatResolver.onPlayerHit):
    // physics holds a jump on the ground until it ends. Sampling isAirborne() right after
    // a 60 ms tap raced that window (it failed when CDP round-trips were fast, as with
    // --workers=1), so wait for the hit-stop to end, jump, then wait for lift-off.
    await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').timeController.isInHitstop());
    await tapKey(page, 'Space');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').player.isAirborne(), null, { timeout: 5_000 });
    const air = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const v = g.hazards.vents[0];
        v.x = p.sprite.x;
        v.phase = 'active';
        v.t = 800;
        v.hit.clear();
        p.invincibleUntil = 0;
        const hp0 = p.hp;
        const airborne = p.isAirborne();
        g.hazards.update(16);
        p.invincibleUntil = Infinity;
        return { airborne, lost: hp0 - p.hp };
    });
    expect(air).toEqual({ airborne: true, lost: 0 });
    expect(errors).toEqual([]);
});

test('jump pads launch the hero and give back every jump; barriers block the way', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const pad = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        g.hazards.setup(10, false, p.sprite.x);
        g.hazards.pads[0].x = p.sprite.x;
        g.hazards.update(16);
        return { vy: p.sprite.body.velocity.y, jumps: p.jumpsLeft, launched: p.padLaunched };
    });
    expect(pad.vy).toBeLessThanOrEqual(-899);
    expect(pad).toMatchObject({ jumps: 2, launched: true });
    await page.waitForTimeout(250); // well past coyote time, still in the air
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').player.jumpsLeft)).toBe(2);
    await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').player.isAirborne(), null, { timeout: 4_000 });

    // Back on the floor (the pad launch may have landed the hero on a ledge, which
    // is above a barrier's 120 px top), then a barrier just ahead stops the walk.
    await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const p = window.__NEON.scene.getScene('Game').player;
        p.sprite.body.reset(300, CONFIG.GROUND_TOP - CONFIG.PLAYER_HEIGHT / 2 - 1);
    });
    await page.waitForTimeout(200);
    const wall = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        g.hazards.setup(15, false, 99999);
        const b = g.hazards.barriers[0];
        b.rect.body.reset(p.sprite.x + 90, b.rect.y);
        b.rect.body.setVelocityX(0);
        b.home = b.rect.x; // parked at its home: it only turns around past +-180 px, so it stays put
        p.facing = 1;
        return { kind: g.hazards.kind, count: g.hazards.barriers.length, x: b.rect.x };
    });
    expect(wall).toMatchObject({ kind: 'barriers', count: 2 });
    await page.keyboard.down('d');
    await page.waitForTimeout(700);
    await page.keyboard.up('d');
    const px = await page.evaluate(() => window.__NEON.scene.getScene('Game').player.sprite.x);
    expect(px).toBeLessThan(wall.x - 11 - 14 + 3);
    expect(errors).toEqual([]);
});

test('archetypes mix into waves 11+ only, keep wave sizes, and follow the tiers', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const mix = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const run = (i) => g.mixArchetypes(Array(20).fill('rusher'), i);
        const kinds = (q) => [...new Set(q.filter((t) => t !== 'rusher'))].sort();
        return {
            w10: run(9).filter((t) => t !== 'rusher').length,
            w11: { n: run(10).filter((t) => t !== 'rusher').length, kinds: kinds(run(10)) },
            w16: kinds(run(15)),
            w21: kinds(run(20)),
        };
    });
    expect(mix.w10).toBe(0);
    expect(mix.w11.n).toBe(5);
    expect(mix.w11.kinds).toEqual(['stalker', 'swarm']);
    expect(mix.w16).toEqual(['aegis', 'sniper', 'stalker', 'swarm']);
    expect(mix.w21).toEqual(['aegis', 'brute', 'sniper', 'stalker', 'swarm']);

    // Real spawns: wave 9 has none; wave 22 keeps its size with a quarter archetypes.
    const base = ['rusher', 'gunner', 'drone', 'turret'];
    await forceWave(page, 8);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').waveState === 'active', null, { timeout: 5_000 });
    const w9 = await page.evaluate(() => window.__NEON.scene.getScene('Game').enemies.map((e) => e.type));
    expect(w9.every((t) => base.includes(t))).toBe(true);
    await forceWave(page, 21);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').waveState === 'active', null, { timeout: 5_000 });
    const w22 = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const w = CONFIG.WAVES[21];
        const types = window.__NEON.scene.getScene('Game').enemies.map((e) => e.type);
        return { types, expected: w.rushers + w.gunners + w.drones + w.turrets };
    });
    expect(w22.types.length).toBe(w22.expected);
    expect(w22.types.filter((t) => !base.includes(t)).length).toBe(Math.round(w22.expected * 0.25));
    expect(errors).toEqual([]);
});

test('BLINK STALKER, AEGIS GUARD and SWARM DRONE: telegraphs, abilities and counters', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const r = await page.evaluate(async () => {
        const { BlinkStalker, AegisGuard, SwarmDrone } = await import('/src/archetypes.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.facing = 1;
        const out = {};

        // Stalker: 0.6 s shimmer, then blinks 40 px behind the hero's facing.
        const s = new BlinkStalker(g, p.sprite.x + 300, p.sprite.y);
        s.setState('move', 0);
        s.update(0, 16, p);
        out.stalkerTele = s.state;
        let t = 0;
        while (s.state === 'telegraph') { s.update(0, 16, p); t += 16; }
        out.shimmerMs = t;
        out.blinkX = s.blinkTo.x;
        out.expectX = p.sprite.x - 40;
        s.cleanup();
        // Cut mid-shimmer: no blink.
        const s2 = new BlinkStalker(g, p.sprite.x + 300, p.sprite.y);
        s2.setState('move', 0);
        s2.update(0, 16, p);
        s2.takeHit(p.sprite.x, 1, 1);
        for (let i = 0; i < 60; i++) s2.update(0, 16, p);
        out.cutState = s2.state;
        out.cutBlink = s2.blinkTo;
        s2.cleanup();

        // Aegis: blocks the front, not behind, not from above.
        const a = new AegisGuard(g, p.sprite.x + 200, p.sprite.y);
        a.facing = 1;
        out.front = a.guard(a.sprite.x + 50, a.sprite.y, false, 1);
        out.shieldAfter = a.shieldHp;
        out.behind = a.guard(a.sprite.x - 50, a.sprite.y, false, 1);
        out.above = a.guard(a.sprite.x + 20, a.sprite.y - 120, true, 1);
        // Through the real slash path: facing the hero -> blocked; turned away -> hit.
        a.sprite.body.reset(p.sprite.x + 40, p.sprite.y);
        g.enemies.push(a);
        const slash = () => { p.slashState = 'active'; p.slashHits = new Set(); g.checkSlashHitsFor(p); p.slashState = 'idle'; };
        a.facing = -1; // looking at the hero
        const hp0 = a.hp;
        slash();
        out.frontHp = hp0 - a.hp;
        a.invincibleUntil = 0;
        a.facing = 1; // back turned
        slash();
        out.backHp = hp0 - a.hp;
        g.enemies = g.enemies.filter((e) => e !== a);
        a.cleanup();

        // Swarm: ground cuts miss; airborne ones land; it circles above head height.
        const d = new SwarmDrone(g, p.sprite.x, p.sprite.y - 200);
        out.groundCut = d.guard(p.sprite.x, p.sprite.y, false);
        out.airCut = d.guard(p.sprite.x, p.sprite.y, true);
        d.cleanup();
        return out;
    });
    const o = r;
    expect(o.stalkerTele).toBe('telegraph');
    expect(Math.abs(o.shimmerMs - 600)).toBeLessThanOrEqual(16);
    expect(o.blinkX).toBe(o.expectX);
    expect(o.cutState).not.toBe('strike');
    expect(o.cutBlink).toBeNull();
    expect(o).toMatchObject({ front: 'blocked', shieldAfter: 5, behind: null, above: null, groundCut: 'miss', airCut: null });
    expect(o.frontHp).toBe(0);
    expect(o.backHp).toBeGreaterThan(0);

    // The drone keeps above head height while circling (driven by the real loop).
    await page.evaluate(async () => {
        const { SwarmDrone } = await import('/src/archetypes.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        window.__drone = new SwarmDrone(g, p.sprite.x, p.sprite.y - 150);
        window.__drone.stateTimer = 1e9;
        for (let i = 0; i < 90; i++) window.__drone.update(0, 16, p);
    });
    await page.waitForTimeout(200);
    const dy = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (let i = 0; i < 30; i++) window.__drone.update(0, 16, g.player);
        const d = g.player.sprite.y - window.__drone.sprite.y;
        window.__drone.cleanup();
        return d;
    });
    expect(dy).toBeGreaterThan(50);
    expect(errors).toEqual([]);
});

test('SHOCKWAVE BRUTE and VOLT SNIPER: telegraphs, ring vs jump and dash, rail shot vs line of sight', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const r = await page.evaluate(async () => {
        const { ShockwaveBrute, VoltSniper } = await import('/src/archetypes.js');
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const out = {};

        // Brute: 0.9 s wind-up, then a ring that hits a grounded hero once.
        const b = new ShockwaveBrute(g, p.sprite.x + 150, p.sprite.y + CONFIG.PLAYER_HEIGHT / 2 - 34);
        b.setState('move', 0);
        b.update(0, 16, p);
        out.bruteTele = b.state;
        let t = 0;
        while (b.state === 'telegraph') { b.update(0, 16, p); t += 16; }
        out.windupMs = t;
        out.rings = b.rings.length;
        const ring = b.rings[0];
        ring.y = p.sprite.y + CONFIG.PLAYER_HEIGHT / 2;
        p.invincibleUntil = 0;
        let hp0 = p.hp;
        for (let i = 0; i < 80; i++) b.updateRings(16, p);
        out.groundLoss = hp0 - p.hp;
        // A hero in the air: the ring passes underneath.
        b.slam();
        const r2 = b.rings[b.rings.length - 1];
        r2.y = p.sprite.y + CONFIG.PLAYER_HEIGHT / 2;
        const realAir = p.isAirborne;
        p.isAirborne = () => true;
        p.invincibleUntil = 0;
        hp0 = p.hp;
        for (let i = 0; i < 80; i++) b.updateRings(16, p);
        out.airLoss = hp0 - p.hp;
        // Dashing on the ground doesn't help: dash i-frames are pierced.
        p.isAirborne = realAir;
        b.slam();
        const r3 = b.rings[b.rings.length - 1];
        r3.y = p.sprite.y + CONFIG.PLAYER_HEIGHT / 2;
        p.invincibleUntil = performance.now() + 5000;
        p.dashIframesUntil = p.invincibleUntil;
        hp0 = p.hp;
        for (let i = 0; i < 80; i++) b.updateRings(16, p);
        out.dashLoss = hp0 - p.hp;
        p.invincibleUntil = Infinity;
        b.cleanup();

        // Sniper: 1.1 s sight (with line of sight), then a 900 px/s rail shot.
        let shot = null;
        const sn = new VoltSniper(g, Math.max(150, p.sprite.x - 450), p.sprite.y, (s) => { shot = s; g.bullets.push(s); });
        sn.setState('move', 0);
        sn.update(0, 16, p);
        out.sniperTele = sn.state;
        t = 0;
        while (sn.state === 'telegraph') { sn.update(0, 16, p); t += 16; }
        out.sightMs = t;
        out.shotSpeed = shot ? Math.hypot(shot.sprite.body.velocity.x, shot.sprite.body.velocity.y) : 0;
        // A platform between them blocks the sight.
        const plat = g.arena.platforms[0];
        const cx = (plat.left + plat.right) / 2;
        sn.sprite.body.reset(cx, plat.top + 120);
        out.losBlocked = sn.hasLOS(cx, plat.top - 120);
        out.losClear = sn.hasLOS(cx + 400, plat.top + 120);
        sn.cleanup();
        return out;
    });
    expect(r.bruteTele).toBe('telegraph');
    expect(Math.abs(r.windupMs - 900)).toBeLessThanOrEqual(16);
    expect(r.rings).toBe(1);
    expect(r.groundLoss).toBe(20);
    expect(r.airLoss).toBe(0);
    expect(r.dashLoss).toBe(20);
    expect(r.sniperTele).toBe('telegraph');
    expect(Math.abs(r.sightMs - 1100)).toBeLessThanOrEqual(16);
    expect(r.shotSpeed).toBeCloseTo(900, 0);
    expect(r.losBlocked).toBe(false);
    expect(r.losClear).toBe(true);
    expect(errors).toEqual([]);
});
