// Neon Sovereign Part 2: hazard tuning, map waves 1-5 with named mini-bosses, the wave 5 bosses'
// two phases, and map clears. Node tests check the data and pure rules; browser tests run the real
// game through window.__sov (start / game / snapshot) on every map.
import { test, expect } from '@playwright/test';
import { SOV_MAPS, SOV_MAP_ORDER, HAZARD_ENEMY, mapHazards, hazardPhase } from '../src/data/sovereignMaps.js';

const rule = (mapId) => SOV_MAPS[mapId].hazardRules[0];

// ----- Hazards -----

test.describe('hazards (Node)', () => {
    test('each map hazard has the tuned telegraph / active / cooldown, damage and effect', () => {
        expect(rule('neon_rooftops')).toMatchObject({ kind: 'steam_vent', telegraphMs: 1100, activeMs: 1400, cooldownMs: 5500, damage: 15, armorPen: 0.5 });
        expect(rule('neon_rooftops').knockback).toBeGreaterThan(0);
        expect(rule('obsidian_courtyard')).toMatchObject({ kind: 'lantern_flare', telegraphMs: 1300, activeMs: 1000, cooldownMs: 6500, damage: 25, burnDps: 5, burnMs: 2000 });
        expect(rule('shrine_ruins')).toMatchObject({ kind: 'root_eruption', telegraphMs: 1200, activeMs: 1800, cooldownMs: 6000, damage: 10, slow: 0.4, slowMs: 2000 });
        // Tight flare around the lanterns, wide root patches.
        expect(rule('obsidian_courtyard').radius).toBeLessThan(rule('neon_rooftops').radius + 30);
        expect(rule('shrine_ruins').radius).toBeGreaterThan(rule('obsidian_courtyard').radius);
        expect(HAZARD_ENEMY).toMatchObject({ enabled: true, damageMult: 0.5 });
        for (const id of SOV_MAP_ORDER) {
            for (const h of mapHazards(SOV_MAPS[id])) {
                expect(h.periodMs).toBe(h.telegraphMs + h.activeMs + h.cooldownMs);
                // Every cycle telegraphs first: no instant in a cycle is 'active' before its telegraph.
                const seq = [];
                for (let t = h.anchor - 50; t < h.anchor + h.periodMs * 2; t += 50) seq.push(hazardPhase(h, t).state);
                const firstActive = seq.indexOf('active');
                expect(seq.slice(0, firstActive)).toContain('telegraph');
                expect(seq[firstActive - 1]).toBe('telegraph');
            }
        }
    });
});

async function start(page, mapId, mode = 'feeltest', opts = {}) {
    await page.goto('/');
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate(([m, md, o]) => window.__sov.start(md, { mapId: m, ...o }), [mapId, mode, opts]);
}

/** Puts the player (or nothing) on hazard 0 and jumps the sim clock to 60 ms before its telegraph. */
async function armHazard(page, { onSpot = true } = {}) {
    return page.evaluate((on) => {
        const g = window.__sov.game();
        g.enemies.clear();
        const h = g.map.hazards[0];
        if (on) g.player.sprite.setPosition(h.x, h.y);
        g.player.hp = g.player.maxHp;
        g.player.invulnUntil = 0;
        g.simNow = h.anchor - 60;
        return { x: h.x, y: h.y, hp: g.player.hp, damage: h.damage, radius: h.radius };
    }, onSpot);
}

test('every hazard telegraphs before it hurts, then applies its effect (vent: armor pen + knockback, flare: burn, roots: slow)', async ({ page }) => {
    test.setTimeout(90_000);
    for (const id of SOV_MAP_ORDER) {
        await start(page, id, 'feeltest', { characterId: 'titan09' }); // armor 0.25: shows the vent's penetration
        const h0 = await armHazard(page);
        // Sample every frame until the hit: the hazard must be seen telegraphing while hp is untouched.
        const trace = await page.evaluate(async () => {
            const out = [];
            const t0 = performance.now();
            while (performance.now() - t0 < 6000) {
                const s = window.__sov.snapshot();
                out.push({ state: s.map.hazards[0].state, hp: s.player.hp, hits: s.map.hazards[0].hits });
                if (s.map.hazards[0].hits > 0) break;
                await new Promise((r) => requestAnimationFrame(r));
            }
            return out;
        });
        const firstHit = trace.findIndex((x) => x.hits > 0);
        expect(firstHit, `${id}: the hazard hit`).toBeGreaterThan(0);
        const before = trace.slice(0, firstHit);
        expect(before.some((x) => x.state === 'telegraph'), `${id}: telegraph seen first`).toBe(true);
        expect(before.every((x) => x.hp === h0.hp), `${id}: no damage before active`).toBe(true);
        expect(trace[firstHit].state).toBe('active');
        const s = await page.evaluate(() => window.__sov.snapshot());
        if (id === 'neon_rooftops') {
            expect(h0.hp - s.player.hp).toBe(Math.round(15 * (1 - 0.25 * 0.5))); // 13: half the armor ignored
            const t0 = await page.evaluate(() => window.__sov.game().simNow);
            await page.waitForFunction((s0) => window.__sov.game().simNow >= s0 + 250, t0);
            const p = await page.evaluate(() => window.__sov.snapshot().player);
            expect(Math.hypot(p.x - h0.x, p.y - h0.y)).toBeGreaterThan(20); // shoved off the vent
        } else if (id === 'obsidian_courtyard') {
            expect(s.player.burnMs).toBeGreaterThan(1000);
            expect(s.player.burnDps).toBe(5);
            const hpAfterBurst = s.player.hp;
            const t0 = await page.evaluate(() => window.__sov.game().simNow);
            await page.waitForFunction((s0) => window.__sov.game().simNow >= s0 + 700, t0);
            expect(await page.evaluate(() => window.__sov.snapshot().player.hp)).toBeLessThan(hpAfterBurst); // burning
        } else {
            expect(h0.hp - s.player.hp).toBe(Math.round(10 * (1 - 0.25)));
            expect(s.player.slowMs).toBeGreaterThan(1000);
            expect(s.player.slowMult).toBeCloseTo(0.6);
        }
    }
});

test('snapshot().hazards: each spot reports id, mapId, phase, phaseRemainingMs and activeZone; idle -> telegraph -> active -> cooldown', async ({ page }) => {
    test.setTimeout(90_000);
    for (const id of SOV_MAP_ORDER) {
        await start(page, id, 'feeltest');
        const contract = await page.evaluate(() => window.__sov.snapshot().hazards);
        expect(contract.length, `${id}: hazard spots`).toBeGreaterThan(0);
        for (const h of contract) {
            expect(Object.keys(h)).toEqual(expect.arrayContaining(['id', 'mapId', 'phase', 'phaseRemainingMs', 'activeZone']));
            expect(h.mapId).toBe(id);
            expect(['idle', 'telegraph', 'active', 'cooldown']).toContain(h.phase);
        }
        expect(new Set(contract.map((h) => h.id)).size).toBe(contract.length); // ids are unique
        await armHazard(page, { onSpot: false });
        const r = rule(id);
        // Every frame from just before the telegraph to the end of the active phase, spot 0 only.
        const trace = await page.evaluate(async () => {
            const g = window.__sov.game();
            g.simNow = g.map.hazards[0].anchor - 60; // re-armed here so the first sample is still idle
            const out = [];
            const t0 = performance.now();
            while (performance.now() - t0 < 8000) {
                const h = window.__sov.snapshot().hazards[0];
                out.push(h);
                if (h.phase === 'cooldown') break;
                await new Promise((res) => requestAnimationFrame(res));
            }
            return out;
        });
        const phases = trace.map((h) => h.phase).filter((p, i, a) => p !== a[i - 1]);
        expect(phases, `${id}: lifecycle order`).toEqual(['idle', 'telegraph', 'active', 'cooldown']);
        for (const h of trace) {
            if (h.phase === 'telegraph') {
                expect(h.activeZone).toBeNull();
                expect(h.phaseRemainingMs).toBeGreaterThan(0);
                expect(h.phaseRemainingMs).toBeLessThanOrEqual(r.telegraphMs);
            } else if (h.phase === 'active') {
                expect(h.activeZone).toMatchObject({ radius: r.radius });
                expect(h.phaseRemainingMs).toBeLessThanOrEqual(r.activeMs);
            } else if (h.phase === 'cooldown') {
                expect(h.activeZone).toBeNull();
                expect(h.phaseRemainingMs).toBeLessThanOrEqual(r.cooldownMs);
            }
        }
    }
});

test('non-boss enemies take 50% hazard damage with a shove (switchable); bosses take none', async ({ page }) => {
    test.setTimeout(90_000);
    for (const id of SOV_MAP_ORDER) {
        await start(page, id);
        const h = await armHazard(page, { onSpot: false });
        await page.evaluate(({ x, y }) => {
            const g = window.__sov.game();
            g.player.godMode = true;
            g.enemies.spawn('rusher', x, y, 1, { hp: 1000 }).speed = 0;
            g.enemies.spawn('boss', x + 10, y, 1, { hp: 5000, isBoss: true, r: 46 }).speed = 0;
        }, h);
        await page.waitForFunction(() => window.__sov.snapshot().map.hazards[0].enemyHits > 0, null, { timeout: 5000 });
        const r = await page.evaluate(() => {
            const g = window.__sov.game();
            const e = g.enemies.list.find((x) => x.type === 'rusher');
            const b = g.enemies.list.find((x) => x.isBoss);
            return { hp: e.hp, boss: b.hp, stunned: e.stunUntil > g.simNow, kb: Math.hypot(e.kbx, e.kby) };
        });
        expect(r.hp).toBeCloseTo(1000 - h.damage * 0.5);
        expect(r.boss).toBe(5000);
        expect(r.stunned || r.kb > 0).toBe(true);
        // Switched off: an enemy on an active spot is left alone.
        await start(page, id);
        const h2 = await armHazard(page, { onSpot: false });
        await page.evaluate(({ x, y }) => {
            const g = window.__sov.game();
            g.player.godMode = true;
            g.map.enemyHazards = false;
            g.enemies.spawn('rusher', x, y, 1, { hp: 1000 }).speed = 0;
        }, h2);
        await page.waitForFunction(() => window.__sov.snapshot().map.hazards[0].state === 'cooldown', null, { timeout: 5000 });
        expect(await page.evaluate(() => window.__sov.game().enemies.list.find((x) => x.type === 'rusher').hp)).toBe(1000);
    }
});

// ----- Waves 1-5 and named mini-bosses -----

test.describe('waves 1-5 (Node)', () => {
    test('each map: wave 1 onboarding, wave 2 flank, wave 3 named mini-boss + escorts mid-wave, wave 4 elite synergy, wave 5 boss', async () => {
        const { WaveDirector } = await import('../src/systems/WaveDirector.js');
        const { SOV } = await import('../src/data/sovereign.js');
        const named = {};
        for (const id of SOV_MAP_ORDER) {
            const m = SOV_MAPS[id];
            const c = (w) => WaveDirector.getWaveComposition(w, { seed: 3, mapId: id });
            expect(Object.keys(c(1).weights).sort()).toEqual(['rusher', 'shooter']);
            expect(c(1).miniBoss).toBeNull();
            expect(c(2).pattern).toBe('flank');
            const w3 = c(3);
            expect(w3.miniBoss).toBe(m.namedMiniBoss);
            expect(w3.midWaveProgress).toBe(0.5);
            expect(w3.escorts.length).toBeGreaterThan(0);
            const def = SOV.ENEMIES[m.namedMiniBoss];
            expect(def).toMatchObject({ named: true, miniBoss: true, poolCost: 3 });
            named[id] = m.namedMiniBoss;
            const w4 = c(4);
            expect(w4.weights.elite).toBeGreaterThanOrEqual(0.25); // Shielded Elite units
            expect((w4.weights.shooter || 0) + (w4.weights.sniper || 0)).toBeGreaterThanOrEqual(0.3); // ranged pressure
            expect(w4.plan.every((p) => p.elites.every((x) => x === null))).toBe(true); // no modifier rolls before wave 5
            expect(w4.miniBoss).toBe(m.miniBosses[0]);
            expect(c(5)).toMatchObject({ isBossWave: true, miniBoss: null, plan: [] });
        }
        expect(named).toEqual({ neon_rooftops: 'overclocked_enforcer', obsidian_courtyard: 'lantern_warden', shrine_ruins: 'rootbound_tengu' });
        expect(SOV_MAPS.neon_rooftops.mapBoss).toBe('chrono_enforcer');
        expect(SOV_MAPS.obsidian_courtyard.mapBoss).toBe('volt_behemoth');
        expect(SOV_MAPS.shrine_ruins.mapBoss).toBe('crimson_samurai');
    });
});

/** Spawns `type` 260 px left of the player in feeltest; the player is godMode only when asked. */
async function spawnMini(page, type, { god = true } = {}) {
    return page.evaluate(([t, gm]) => {
        const g = window.__sov.game();
        g.enemies.clear();
        g.player.godMode = gm;
        g.map.enemyHazards = false;
        const e = g.enemies.spawn(t, g.player.x - 260, g.player.y, 3);
        e.readyAt = 0;
        return { uid: e.uid, key: e.texture.key, frame: e.frame.name, miniBoss: e.isMiniBoss };
    }, [type, god]);
}

test('Overclocked Enforcer: aim line first, then a dash that leaves electric trails', async ({ page }) => {
    await start(page, 'neon_rooftops');
    const r = await spawnMini(page, 'overclocked_enforcer');
    expect(r).toMatchObject({ key: 'sov-mb-overclocked_enforcer', frame: 'f0', miniBoss: true });
    await page.waitForFunction(() => window.__sov.game().enemies.list.some((e) => e.ai === 'aim'), null, { timeout: 5000 });
    expect(await page.evaluate(() => window.__sov.game().enemies.hazards.length)).toBe(0); // nothing laid down while aiming
    await page.waitForFunction(() => window.__sov.game().enemies.hazards.some((h) => h.kind === 'trail'), null, { timeout: 3000 });
});

test('Lantern Warden: channels on a lantern and fires its flare; 40 damage mid-channel interrupts it', async ({ page }) => {
    await start(page, 'obsidian_courtyard');
    await spawnMini(page, 'lantern_warden');
    await page.waitForFunction(() => window.__sov.game().enemies.list.some((e) => e.ai === 'channel'), null, { timeout: 6000 });
    const spot = await page.evaluate(() => { const e = window.__sov.game().enemies.list.find((x) => x.ai === 'channel'); return { x: e.channelSpot.x, y: e.channelSpot.y }; });
    await page.waitForFunction(() => window.__sov.game().enemies.list.some((e) => e.flaresTriggered > 0), null, { timeout: 4000 });
    const st = await page.evaluate((sp) => window.__sov.snapshot().map.hazards.find((h) => h.x === sp.x && h.y === sp.y).state, spot);
    expect(['telegraph', 'active']).toContain(st); // the triggered lantern warns first
    // Interrupt: hit it hard while it channels.
    await start(page, 'obsidian_courtyard');
    await spawnMini(page, 'lantern_warden');
    await page.waitForFunction(() => window.__sov.game().enemies.list.some((e) => e.ai === 'channel'), null, { timeout: 6000 });
    await page.evaluate(() => { const g = window.__sov.game(); const e = g.enemies.list.find((x) => x.ai === 'channel'); g.combat.environmentDamage(e, 60, e.x, e.y); });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => { const e = window.__sov.game().enemies.list.find((x) => x.type === 'lantern_warden'); return { i: e.interrupted || 0, f: e.flaresTriggered || 0 }; })).toEqual({ i: 1, f: 0 });
});

test('Rootbound Tengu: marks the spot, dives, and spawns telegraphed root eruptions on impact', async ({ page }) => {
    await start(page, 'shrine_ruins');
    await spawnMini(page, 'rootbound_tengu');
    await page.waitForFunction(() => window.__sov.game().enemies.list.some((e) => e.ai === 'mark'), null, { timeout: 6000 });
    await page.waitForFunction(() => window.__sov.game().enemies.list.some((e) => e.dives > 0), null, { timeout: 4000 });
    const temps = await page.evaluate(() => window.__sov.snapshot().map.hazards.filter((h) => h.temp));
    expect(temps.length).toBe(3);
    expect(temps.every((h) => h.kind === 'root_eruption' && ['idle', 'telegraph'].includes(h.state))).toBe(true);
});

test('a named mini-boss drops a recovery pickup that heals and fills slow-mo energy', async ({ page }) => {
    await start(page, 'neon_rooftops');
    await spawnMini(page, 'overclocked_enforcer');
    const r = await page.evaluate(() => {
        const g = window.__sov.game();
        const e = g.enemies.list.find((x) => x.type === 'overclocked_enforcer');
        g.player.hp = 40;
        g.juice.energy = 0;
        g.combat.kill(e, 'test');
        const drops = window.__sov.snapshot().pickups;
        g.player.sprite.setPosition(drops[0].x, drops[0].y);
        return { drops: drops.length };
    });
    expect(r.drops).toBe(1);
    await page.waitForFunction(() => window.__sov.snapshot().pickups.length === 0, null, { timeout: 3000 });
    const after = await page.evaluate(() => ({ hp: window.__sov.game().player.hp, max: window.__sov.game().player.maxHp, energy: window.__sov.game().juice.energy }));
    expect(after.hp).toBeCloseTo(40 + after.max * 0.3);
    expect(after.energy).toBeGreaterThan(0.3);
});

// ----- Wave 5 bosses: two phases -----

const BOSS_OF = { neon_rooftops: 'chrono_enforcer', obsidian_courtyard: 'volt_behemoth', shrine_ruins: 'crimson_samurai' };

async function bossFight(page, mapId) {
    await start(page, mapId, 'bosstest');
    await page.waitForFunction(() => { const g = window.__sov.game(); return g.bosses.boss && g.bosses.boss.alive && g.state === 'PLAY'; }, null, { timeout: 10000 });
    await page.evaluate(() => { window.__sov.game().player.godMode = true; });
}

/** Makes the boss start `name` next frame (phase as given), skipping the rotation. */
async function forceAttack(page, name, phase = 1) {
    await page.evaluate(([n, ph]) => {
        const b = window.__sov.game().bosses;
        b.bossPhase = ph;
        b.stunUntil = 0;
        b.attack = null;
        b.phase = 'idle';
        b.step = b.attackList.indexOf(n);
        b.phaseUntil = 0;
    }, [name, phase]);
    await page.waitForFunction((n) => (window.__sov.game().bosses.attack || {}).name === n, name, { timeout: 3000 });
}

test('each map wave 5 boss: phase 1 telegraphs, a burst stops at half HP, an invulnerable roar, phase 2 attacks, then a clean kill', async ({ page }) => {
    test.setTimeout(120_000);
    const { PHASE_ATTACKS } = await import('../src/systems/BossDirector.js');
    const { SOV_BOSS_IDS } = await import('../src/data/sovereignMaps.js');
    for (const id of SOV_MAP_ORDER) {
        await bossFight(page, id);
        const arch = SOV_BOSS_IDS.indexOf(BOSS_OF[id]);
        expect((await page.evaluate(() => window.__sov.snapshot().boss)).id).toBe(BOSS_OF[id]);
        await page.waitForFunction(() => window.__sov.snapshot().boss.telegraphed.length >= 1, null, { timeout: 8000 });
        const p1 = await page.evaluate(() => window.__sov.snapshot().boss.telegraphed);
        for (const n of p1) expect(PHASE_ATTACKS[arch][0]).toContain(n);
        // Snapshot contract in phase 1: id, mapId, phase, hp, maxHp, invulnerable, phaseTransitionRemainingMs.
        const s1 = await page.evaluate(() => window.__sov.snapshot().boss);
        expect(s1).toMatchObject({ id: BOSS_OF[id], mapId: id, phase: 1, invulnerable: false, phaseTransitionRemainingMs: 0 });
        expect(s1.maxHp).toBeGreaterThan(0);
        expect(s1.hp).toBeGreaterThan(s1.maxHp / 2);
        // One burst far beyond half: it stops at exactly half and the transition starts, immune.
        const burst = await page.evaluate(() => {
            const g = window.__sov.game();
            const b = g.bosses.boss;
            b.shield = 0;
            g.combat.damageEnemy(b, b.hp * 3, 'test');
            const s = window.__sov.snapshot().boss;
            const again = g.combat.damageEnemy(b, 1e6, 'test');
            return { hp: b.hp, max: b.maxHp, s, immune: !!again.immune, alive: b.alive };
        });
        expect(burst.hp).toBeCloseTo(burst.max / 2);
        expect(burst.s).toMatchObject({ phase: 'transition', transitioning: true, invulnerable: true, maxHp: burst.max });
        expect(burst.s.hp).toBeCloseTo(burst.max / 2);
        expect(burst.s.phaseTransitionRemainingMs).toBeGreaterThan(0);
        expect(burst.s.phaseTransitionRemainingMs).toBeLessThanOrEqual(1200);
        expect(burst.immune).toBe(true);
        expect(burst.alive).toBe(true);
        await page.waitForFunction(() => window.__sov.snapshot().boss.phase === 2, null, { timeout: 4000 });
        expect(await page.evaluate(() => window.__sov.snapshot().boss)).toMatchObject({ phase: 2, invulnerable: false, phaseTransitionRemainingMs: 0 });
        // Phase 2 attacks come (no soft-lock), from the phase 2 list.
        await page.waitForFunction(() => window.__sov.snapshot().boss.log.some((x) => x.phase === 2), null, { timeout: 8000 });
        const p2 = await page.evaluate(() => window.__sov.snapshot().boss.log.filter((x) => x.phase === 2).map((x) => x.name));
        for (const n of p2) expect(PHASE_ATTACKS[arch][1]).toContain(n);
        // And it dies, ending the wave.
        await page.evaluate(() => { const g = window.__sov.game(); const b = g.bosses.boss; b.shield = 0; g.combat.damageEnemy(b, b.hp + 1, 'test'); });
        await page.waitForFunction(() => window.__sov.snapshot().boss.done, null, { timeout: 4000 });
    }
});

test('Chrono Enforcer: the Temporal Bubble slows projectiles; phase 2 bubbles burst the vents; Echo Clones replay blink paths', async ({ page }) => {
    await bossFight(page, 'neon_rooftops');
    await forceAttack(page, 'chrono_blink');
    await page.waitForFunction(() => window.__sov.game().bosses.paths.length > 0, null, { timeout: 3000 });
    await forceAttack(page, 'temporal_bubble', 2);
    await page.waitForFunction(() => window.__sov.snapshot().boss.slowZones > 0, null, { timeout: 3000 });
    const r = await page.evaluate(() => {
        const b = window.__sov.game().bosses;
        const z = b.slowZones[0];
        return { inside: b.projectileTimeScale(z.x, z.y), outside: b.projectileTimeScale(z.x + z.r + 50, z.y), vents: window.__sov.snapshot().map.hazards.filter((h) => !h.temp && ['telegraph', 'active'].includes(h.state)).length };
    });
    expect(r.inside).toBeCloseTo(0.35);
    expect(r.outside).toBe(1);
    expect(r.vents).toBeGreaterThan(0);
    await forceAttack(page, 'echo_clones', 2);
    expect(await page.evaluate(() => window.__sov.game().bosses.attack.paths.length)).toBeGreaterThan(0);
});

test('Volt Behemoth: the Arc Conduit snaps behind a landmark; the Magnetized Charge stuns it 1.5 s on a landmark', async ({ page }) => {
    await bossFight(page, 'obsidian_courtyard');
    await forceAttack(page, 'arc_conduit');
    await page.waitForFunction(() => window.__sov.game().bosses.phase === 'exec', null, { timeout: 3000 });
    // Hide behind a landmark: put one between the boss and the player.
    await page.evaluate(() => {
        const g = window.__sov.game();
        const b = g.bosses.boss;
        const an = g.bosses.attack.anchor;
        const o = g.map.solids.filter((x) => x !== an).sort((u, v) => Math.hypot(u.x - b.x, u.y - b.y) - Math.hypot(v.x - b.x, v.y - b.y))[0];
        const d = Math.hypot(o.x - b.x, o.y - b.y);
        g.player.sprite.setPosition(o.x + ((o.x - b.x) / d) * (o.r + 40), o.y + ((o.y - b.y) / d) * (o.r + 40));
    });
    await page.waitForFunction(() => window.__sov.snapshot().boss.stunned, null, { timeout: 3000 });
    // Magnetized charge straight at a landmark.
    await page.evaluate(() => {
        const g = window.__sov.game();
        const b = g.bosses.boss;
        const o = g.map.solids.find((x) => x.kind === 'obsidian_pillar');
        b.x = o.x - 300; b.y = o.y;
        g.player.sprite.setPosition(o.x + 200, o.y);
    });
    await forceAttack(page, 'magnetized_charge', 2);
    await page.waitForFunction(() => window.__sov.snapshot().boss.stunned, null, { timeout: 4000 });
    const until = await page.evaluate(() => window.__sov.game().bosses.stunUntil - window.__sov.game().simNow);
    expect(until).toBeGreaterThan(1000);
    expect(until).toBeLessThanOrEqual(1500);
});

test('Crimson Samurai: a parried Iaijutsu Draw staggers it; Triple Phantom Cut ends in a recovery window; Crimson Domain rings the fight with roots', async ({ page }) => {
    await bossFight(page, 'shrine_ruins');
    await page.evaluate(() => { const g = window.__sov.game(); g.player.godMode = false; g.player.hp = 1000; g.player.stats.maxHp = 1000; });
    await forceAttack(page, 'iaijutsu_draw');
    await page.evaluate(() => { const p = window.__sov.game().player; p.parryUntil = p.pNow + 5000; }); // holding a parry through the draw
    await page.waitForFunction(() => window.__sov.snapshot().boss.stunned, null, { timeout: 3000 });
    expect(await page.evaluate(() => window.__sov.game().player.hp)).toBe(1000);
    await page.evaluate(() => { const p = window.__sov.game().player; p.parryUntil = 0; p.godMode = true; });
    await forceAttack(page, 'triple_phantom_cut', 2);
    await page.waitForFunction(() => window.__sov.snapshot().boss.stunned, null, { timeout: 6000 });
    await forceAttack(page, 'crimson_domain', 2);
    await page.waitForFunction(() => window.__sov.snapshot().map.hazards.filter((h) => h.temp).length === 12, null, { timeout: 3000 });
});

// ----- Full runs: waves 1-5 on every map, then the map is cleared -----

/**
 * Drives a real 'run' through waves 1-5: the WaveDirector spawns, picks the mini-bosses and ends
 * waves as in play; this only speeds up the kills (godMode player, every enemy killed each poll,
 * the kill count nudged to the mini-boss mark / quota), takes the boss through both phases and
 * picks the first card of any perk draft. Returns what the run fielded and recorded.
 */
async function runToWave5Clear(page, mapId) {
    await start(page, mapId, 'run', { seed: 4242 });
    const clean = [];
    const deadline = Date.now() + 150_000;
    while (Date.now() < deadline) {
        const st = await page.evaluate(() => {
            const g = window.__sov.game();
            if (!g) return { gone: true };
            g.player.godMode = true;
            const w = g.waves;
            if (g.state === 'PERK_DRAFT') g.events.emit('input:pick1');
            // Wave 1 plays out until the map's hazard has run a full telegraph + active cycle in it.
            if (w.phase === 'fight' && !w.isBossWave && !(w.wave === 1 && w.cyclesThisWave < 1)) {
                const m = w.mini;
                if (m && !m.spawned) w.killed = Math.max(w.killed, Math.ceil(w.quota * m.at));
                for (const e of [...g.enemies.list]) if (e.alive && !e.isBoss) g.combat.kill(e, 'test');
                if (!m || m.spawned) w.killed = Math.max(w.killed, w.quota);
            } else if (w.isBossWave && g.state === 'PLAY') {
                const bd = g.bosses;
                const b = bd.boss;
                for (const e of [...g.enemies.list]) if (e.alive && !e.isBoss) g.combat.kill(e, 'test');
                if (b && b.alive && !bd.transitioning) { b.shield = 0; g.combat.damageEnemy(b, b.hp + 1, 'test'); }
            }
            const s = window.__sov.snapshot();
            return { wave: s.wave.wave, phase: s.wave.phase, last: s.wave.lastTransition, cleared: s.mapCleared, boss: s.boss, log: s.wave.log, hazardCycles: s.wave.hazardCycles, hazards: s.hazards };
        });
        if (st.last && !clean.some((c) => c.wave === st.last.wave)) clean.push({ wave: st.last.wave, clean: st.last.clean });
        if (st.cleared) return { ...st, clean };
        await page.waitForTimeout(120);
    }
    throw new Error(`${mapId}: no wave 5 clear in time`);
}

for (const id of SOV_MAP_ORDER) {
    test(`full run on ${id}: waves 1-5 spawn the wave 3 named mini-boss and the wave 5 boss; the clear is saved and shown`, async ({ page }) => {
        test.setTimeout(180_000);
        const m = SOV_MAPS[id];
        const r = await runToWave5Clear(page, id);
        expect(r.log).toEqual(expect.arrayContaining([
            { wave: 3, miniBoss: m.namedMiniBoss },
            { wave: 4, miniBoss: m.miniBosses[0] },
            { wave: 5, boss: BOSS_OF[id] },
        ]));
        expect(r.log.filter((x) => x.boss)).toEqual([{ wave: 5, boss: BOSS_OF[id] }]);
        expect(r.clean.map((c) => c.wave)).toEqual([1, 2, 3, 4, 5]);
        expect(r.clean.every((c) => c.clean)).toBe(true); // every transition left nothing behind
        expect(r.boss).toMatchObject({ id: BOSS_OF[id], done: true, phase: 2 });
        expect(r.hazardCycles[1], 'a hazard cycle completed in wave 1').toBeGreaterThanOrEqual(1);
        expect(r.hazards.every((h) => h.mapId === id)).toBe(true);
        // Saved: the map's best wave is 5 and it reads as cleared; the menu says so.
        const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).mapBest, 'neon_sovereign_v1_meta');
        expect(saved[id]).toBeGreaterThanOrEqual(5);
        await page.evaluate((mid) => {
            for (const s of window.__NEON.scene.getScenes(true)) window.__NEON.scene.stop(s.scene.key);
            window.__NEON.registry.get('sovMeta').selectMap(mid);
            window.__NEON.scene.start('SovMenu');
        }, id);
        await page.waitForFunction(() => window.__NEON.scene.isActive('SovMenu'));
        const preview = await page.evaluate(() => window.__NEON.scene.getScene('SovMenu').mapSlot.preview.text);
        expect(preview).toContain('BEST  wave 5');
        expect(preview).toMatch(/·\s+CLEARED/);
        expect(preview).not.toContain('NOT CLEARED');
        // The other maps stay uncleared.
        for (const other of SOV_MAP_ORDER.filter((x) => x !== id)) {
            expect(await page.evaluate((o) => window.__NEON.registry.get('sovMeta').isMapCleared(o), other)).toBe(false);
        }
    });
}
