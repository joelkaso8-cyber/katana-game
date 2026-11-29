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
