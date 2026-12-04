// M5 (JuiceBus): every chip and synergy plays its `juice` profile through one bus: real-time
// hit-stop clamped to MAX_HITSTOP_MS, camera shake, a synthesized sound per sfxLayer, spark
// trails within CHIP_VFX_BUDGET per player, and one sting per synergy per run. No slow-mo.
import { test, expect } from '@playwright/test';
import { CHIPS, CHIP_SYNERGIES, CHIP_VFX_BUDGET, MAX_HITSTOP_MS } from '../src/data/chips.js';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

async function startRun(page) {
    await page.addInitScript(() => {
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
        // record every sound key the bus plays
        g.chipFx.juice.played = [];
        const sfx = g.chipFx.juice.sfx.bind(g.chipFx.juice);
        g.chipFx.juice.sfx = (k) => { g.chipFx.juice.played.push(k); sfx(k); };
    });
}

test('every sfxLayer in the chip data has a synth recipe; no profile asks for more than the hit-stop cap', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/?debug=1');
    const recipes = await page.evaluate(async () => Object.keys((await import('/src/audio.js')).CHIP_SFX));
    const profiles = [...Object.values(CHIPS).map((c) => c.juice), ...CHIP_SYNERGIES.map((s) => s.juice)];
    for (const j of profiles) {
        if (j.sfxLayer) expect(recipes).toContain(j.sfxLayer);
        expect((j.hitstopMs || 0) + (j.hitstopPulseMs || 0)).toBeLessThanOrEqual(MAX_HITSTOP_MS);
    }
    for (const s of CHIP_SYNERGIES) expect(s.juice.sting).toMatch(/^sting\./);
    expect(errors).toEqual([]);
});

test('JuiceBus clamps hit-stop, keeps trails within the particle budget and drains it in real time', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const j = g.chipFx.juice;
        j.play({ hitstopMs: 5000 }, { owner: g.player });
        const freeze = g.timeController.hitstopEndRealTime - performance.now();
        g.timeController.hitstopEndRealTime = 0;
        let peak = 0;
        for (let i = 0; i < 40; i++) {
            j.play({ trailSpec: { color: '#ffffff', length: 40, lifetimeMs: 300, particles: 30 } }, { owner: g.player, x: 300, y: 300 });
            peak = Math.max(peak, j.particles(1));
        }
        return { freeze, peak, dropped: j.stats.dropped, scale: [g.physics.world.timeScale, g.tweens.timeScale, g.anims.globalTimeScale] };
    });
    expect(out.freeze).toBeLessThanOrEqual(MAX_HITSTOP_MS);
    expect(out.freeze).toBeGreaterThan(MAX_HITSTOP_MS - 50);
    expect(out.peak).toBe(CHIP_VFX_BUDGET);
    expect(out.dropped).toBeGreaterThan(0);
    expect(out.scale).toEqual([1, 1, 1]);
    await expect.poll(() => page.evaluate(() => window.__NEON.scene.getScene('Game').chipFx.juice.particles(1)), { timeout: 2000 }).toBe(0);
    expect(errors).toEqual([]);
});

test('each chip trigger plays its own sound through the bus', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const played = await page.evaluate(async () => {
        const { Bullet } = await import('/src/bullet.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const fx = g.chipFx;
        const [a, b] = g.enemies;
        for (const id of ['riposte-cascade', 'ion-siphon', 'skykiller-protocol', 'hazard-siphon', 'overvolt-conduit', 'phantom-sheathe']) window.__test__.grantChip(id);
        // perfect parry: Riposte shockwave + Ion Siphon
        const shot = new Bullet(g, p.sprite.x + p.facing * 38, p.sprite.y, -p.facing * 100, 0);
        g.bullets.push(shot);
        p.slashState = 'active';
        p.slashTimer = p.currentSwing().parryWindowMs;
        p.slashHits = new Set();
        g.checkSlashHitsFor(p);
        p.slashState = 'idle';
        // Hazard Siphon eats a shot during a dash
        const eat = new Bullet(g, p.sprite.x, p.sprite.y, 0, 0);
        g.bullets.push(eat);
        p.chipCharge = null;
        p.dashActiveTimer = 100;
        fx.update();
        p.dashActiveTimer = 0;
        // charged slash: Overvolt arcs from A to B
        a.stunnedUntil = 0;
        a.sprite.body.reset(p.sprite.x + p.facing * 40, p.sprite.y);
        b.sprite.body.reset(a.sprite.x + p.facing * 60, a.sprite.y);
        p.slashState = 'active';
        p.slashHits = new Set();
        g.checkSlashHitsFor(p);
        p.slashState = 'idle';
        // Phantom Sheathe detonation
        fx.marks.set(b, p);
        fx.detonate(p, 'test');
        // Skykiller: an airborne kill
        p.sprite.body.reset(p.sprite.x, 200);
        p.sprite.body.blocked.down = false;
        p.sprite.body.touching.down = false;
        fx.onKill({ player: p, enemy: null, airborne: true });
        g.timeController.hitstopEndRealTime = 0;
        return fx.juice.played;
    });
    for (const k of ['sfx.parry.shock', 'sfx.ion', 'sfx.siphon', 'sfx.overvolt', 'sfx.phantom', 'sfx.skykiller']) expect(played).toContain(k);
    expect(errors).toEqual([]);
});

test('a synergy stings once per run, even when it is broken and completed again', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page);
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        window.__test__.grantChip('afterimage-dash');
        window.__test__.grantChip('overvolt-conduit');
        const first = g.chipFx.juice.stats.stings;
        p.chips.remove('overvolt-conduit');
        window.__test__.grantChip('overvolt-conduit');
        g.timeController.hitstopEndRealTime = 0;
        return { first, after: g.chipFx.juice.stats.stings, played: g.chipFx.juice.played };
    });
    expect(out.first).toBe(1);
    expect(out.after).toBe(1);
    expect(out.played.filter((k) => k === 'sting.synergy.storm-echo')).toHaveLength(1);
    expect(errors).toEqual([]);
});
