// Neon Sovereign Part 1: three structurally distinct maps end to end.
// Node tests: the map data, per-map waves / mini-bosses / boss, the pure hazard clock and solids,
// and the additive save keys. Browser tests: every map starts through the debug hook with its own
// floor texture (own pixels, no tint), landmarks that block bodies, a telegraphed hazard that hurts,
// its own particle emitter, and the menu picks and previews maps and hands mapId to SovGame.
import { test, expect } from '@playwright/test';
import { SOV } from '../src/data/sovereign.js';
import {
    SOV_MAPS, SOV_MAP_ORDER, DEFAULT_SOV_MAP, SOV_BOSS_IDS, LANDMARK_KINDS, CENTRE_CLEAR,
    mapSolids, mapHazards, hazardPhase, pushOutOfSolids, bossArchetypeFor,
} from '../src/data/sovereignMaps.js';
import { WaveDirector, waveWeights, miniBossFor } from '../src/systems/WaveDirector.js';
import { MetaSave, defaultMeta } from '../src/systems/MetaSave.js';
import { resetStorage, writeRawSave } from './helpers/sovereignTestUtils.js';

const META = 'neon_sovereign_v1_meta';
const C = { x: SOV.WORLD_W / 2, y: SOV.WORLD_H / 2 };

test.describe('maps (Node)', () => {
    test.beforeEach(() => resetStorage());

    test('3 maps with the full schema; landmarks, props, hazards, atmosphere and textures all distinct', () => {
        expect(SOV_MAP_ORDER).toHaveLength(3);
        expect(SOV_MAP_ORDER).toContain(DEFAULT_SOV_MAP);
        for (const id of SOV_MAP_ORDER) {
            const m = SOV_MAPS[id];
            for (const k of ['id', 'name', 'theme', 'bounds', 'waveTable', 'enemyPool', 'hazardRules', 'landmarks', 'props', 'atmosphere', 'miniBosses', 'mapBoss']) expect(m, `${id}.${k}`).toHaveProperty(k);
            expect(m.id).toBe(id);
            expect(m.bounds).toMatchObject({ w: expect.any(Number), h: expect.any(Number) });
            expect(m.landmarks.length).toBeGreaterThanOrEqual(3);
            for (const l of m.landmarks) expect(LANDMARK_KINDS[l.kind], `${id} landmark ${l.kind}`).toBeTruthy();
            expect(new Set(m.landmarks.map((l) => l.kind)).size).toBeGreaterThanOrEqual(3);
            expect(m.props.length).toBeGreaterThan(0);
            expect(m.hazardRules.length).toBeGreaterThanOrEqual(1);
            for (const h of m.hazardRules) expect(h.telegraphMs).toBeGreaterThan(0);
            expect(SOV_BOSS_IDS).toContain(m.mapBoss);
            for (const b of m.miniBosses) expect(SOV.ENEMIES[b].miniBoss, `${id} mini-boss ${b}`).toBe(true);
        }
        const distinct = (f) => new Set(SOV_MAP_ORDER.map((id) => JSON.stringify(f(SOV_MAPS[id])))).size;
        expect(distinct((m) => m.floorKey)).toBe(3);
        expect(distinct((m) => m.landmarks.map((l) => l.kind).sort())).toBe(3);
        expect(distinct((m) => m.props.map((p) => p.kind).sort())).toBe(3);
        expect(distinct((m) => m.hazardRules.map((h) => h.kind))).toBe(3);
        expect(distinct((m) => m.atmosphere.mote.kind)).toBe(3);
        expect(distinct((m) => m.mapBoss)).toBe(3);
        expect(distinct((m) => m.waveTable)).toBe(3);
        // The spawn point stays clear: no solid or hazard reaches within CENTRE_CLEAR of the centre.
        for (const id of SOV_MAP_ORDER) {
            for (const s of mapSolids(SOV_MAPS[id])) expect(Math.hypot(s.x - C.x, s.y - C.y) - s.r, `${id} ${s.kind}`).toBeGreaterThanOrEqual(CENTRE_CLEAR);
            for (const h of mapHazards(SOV_MAPS[id])) expect(Math.hypot(h.x - C.x, h.y - C.y) - h.radius, `${id} ${h.kind}`).toBeGreaterThanOrEqual(CENTRE_CLEAR - 100);
        }
    });

    test('waves follow the map: only its enemy pool, rusher / shooter in wave 1 (and 2 on the rooftops), its mini-bosses, its boss, seeded', () => {
        for (const id of SOV_MAP_ORDER) {
            const m = SOV_MAPS[id];
            for (let w = 1; w <= 14; w++) {
                const comp = WaveDirector.getWaveComposition(w, { seed: 77, mapId: id });
                expect(comp.mapId).toBe(id);
                for (const t of comp.enemies) expect(m.enemyPool, `${id} wave ${w}: ${t}`).toContain(t);
                for (const p of comp.plan) expect(m.enemyPool).toContain(p.type);
                if (w === 1 || (w === 2 && id === DEFAULT_SOV_MAP)) expect(Object.keys(waveWeights(w, id)).sort()).toEqual(['rusher', 'shooter']);
                const mb = miniBossFor(w, id);
                if (mb) expect([...m.miniBosses, m.namedMiniBoss]).toContain(mb);
                expect(comp).toEqual(WaveDirector.getWaveComposition(w, { seed: 77, mapId: id })); // same seed, same wave
            }
            expect(miniBossFor(4, id)).toBe(m.miniBosses[0]);
            expect(SOV_BOSS_IDS[bossArchetypeFor(m, 0)]).toBe(m.mapBoss); // the wave 5 boss
        }
        // The default map keeps the original mix; the maps really differ.
        expect(WaveDirector.getWaveComposition(8, { seed: 5 })).toEqual(WaveDirector.getWaveComposition(8, { seed: 5, mapId: DEFAULT_SOV_MAP }));
        const plans = SOV_MAP_ORDER.map((id) => JSON.stringify(WaveDirector.getWaveComposition(8, { seed: 5, mapId: id }).plan));
        expect(new Set(plans).size).toBe(3);
        expect(SOV_MAPS.obsidian_courtyard.enemyPool).not.toContain('sniper');
    });

    test('hazard clock: idle -> telegraph -> active -> cooldown -> telegraph on sim time, first warning >= 2.5 s in; solids push bodies out', () => {
        for (const id of SOV_MAP_ORDER) {
            for (const h of mapHazards(SOV_MAPS[id])) {
                const tStart = h.anchor;
                expect(tStart, `${id} ${h.kind}`).toBeGreaterThanOrEqual(2500);
                expect(hazardPhase(h, tStart - 1).state).toBe('idle');
                expect(hazardPhase(h, tStart + 1).state).toBe('telegraph');
                expect(hazardPhase(h, tStart + h.telegraphMs + 1).state).toBe('active');
                expect(hazardPhase(h, tStart + h.telegraphMs + h.activeMs + 1).state).toBe('cooldown');
                expect(hazardPhase(h, tStart + h.periodMs + 1)).toMatchObject({ state: 'telegraph', cycle: hazardPhase(h, tStart + 1).cycle + 1 });
            }
        }
        const solids = [{ x: 100, y: 100, r: 40 }];
        const q = pushOutOfSolids(solids, 110, 100, 14);
        expect(q.hit).toBe(true);
        expect(Math.hypot(q.x - 100, q.y - 100)).toBeCloseTo(54);
        expect(pushOutOfSolids(solids, 200, 100, 14)).toEqual({ x: 200, y: 100, hit: false });
    });

    test('save: selectedMap and mapBest are additive (legacy saves load silently), validated and kept', () => {
        const legacy = { ...defaultMeta(), cores: 12 };
        delete legacy.selectedMap;
        delete legacy.mapBest;
        writeRawSave(JSON.stringify(legacy));
        const m = new MetaSave();
        expect(m.data.cores).toBe(12);
        expect([m.selectedMap, m.mapBest('shrine_ruins')]).toEqual([DEFAULT_SOV_MAP, 0]);
        expect(defaultMeta()).not.toHaveProperty('selectedMap'); // a fresh save keeps its original shape
        expect(m.selectMap('nowhere')).toBe(false);
        expect(m.selectMap('shrine_ruins')).toBe(true);
        m.recordMapWave('shrine_ruins', 3);
        m.recordMapWave('shrine_ruins', 2); // never lowers the best
        m.recordMapWave('nowhere', 9);
        const again = new MetaSave();
        expect(again.data).toMatchObject({ selectedMap: 'shrine_ruins', mapBest: { shrine_ruins: 3 } });
        writeRawSave(JSON.stringify({ ...defaultMeta(), selectedMap: 'atlantis', mapBest: { atlantis: 4, obsidian_courtyard: 6 } }));
        const bad = new MetaSave();
        expect([bad.selectedMap, bad.mapBest('obsidian_courtyard'), bad.mapBest('atlantis')]).toEqual([DEFAULT_SOV_MAP, 6, 0]);
    });
});

// ----- In the game -----

async function startMap(page, mapId, mode = 'feeltest') {
    await page.goto('/');
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate(([id, m]) => window.__sov.start(m, { mapId: id }), [mapId, mode]);
}

test('every map renders its own floor, landmarks, props, hazards and particles (own textures, no tint)', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const seen = [];
    for (const id of SOV_MAP_ORDER) {
        await startMap(page, id);
        await page.waitForFunction(() => window.__sov.snapshot().map.particles.alive > 0, null, { timeout: 5000 });
        const r = await page.evaluate(() => {
            const g = window.__sov.game();
            const s = window.__sov.snapshot();
            const floor = g.children.list.filter((o) => o.texture && o.texture.key === s.map.floorKey);
            const src = g.textures.get(s.map.floorKey).getSourceImage();
            const c = document.createElement('canvas');
            c.width = 256; c.height = 256;
            c.getContext('2d').drawImage(src, 400, 400, 256, 256, 0, 0, 256, 256);
            const d = c.getContext('2d').getImageData(0, 0, 256, 256).data;
            let h = 0;
            for (let i = 0; i < d.length; i += 4) h = (Math.imul(h, 31) + d[i] + d[i + 1] * 3 + d[i + 2] * 7) >>> 0;
            const lmImgs = g.children.list.filter((o) => o.texture && o.texture.key.startsWith('sov-lm-'));
            const emitters = g.children.list.filter((o) => o.type === 'ParticleEmitter');
            return {
                s, hash: h,
                floor: floor.map((o) => ({ w: o.displayWidth, h: o.displayHeight, tinted: o.isTinted })),
                lmTinted: lmImgs.some((o) => o.isTinted), lmCount: lmImgs.length,
                emitters: emitters.map((e) => e.texture.key),
                rainVisible: g.rain.drops.filter((d) => d.visible).length,
            };
        });
        seen.push(r);
        const m = SOV_MAPS[id];
        expect(r.s.mapId).toBe(id);
        expect(r.s.map.floorKey).toBe(m.floorKey);
        expect(r.floor).toEqual([{ w: SOV.WORLD_W, h: SOV.WORLD_H, tinted: false }]);
        expect(r.lmCount).toBe(m.landmarks.length);
        expect(r.lmTinted).toBe(false);
        expect(r.s.map.landmarks.length).toBeGreaterThanOrEqual(3);
        expect(r.s.map.props.length).toBe(m.props.length);
        expect(r.s.map.hazards.length).toBeGreaterThanOrEqual(1);
        expect(r.s.map.particles.textureKey).toBe(`sov-mote-${id}`);
        expect(r.emitters).toEqual([`sov-mote-${id}`]);
        expect(r.rainVisible).toBeLessThanOrEqual(m.atmosphere.rain);
    }
    expect(new Set(seen.map((x) => x.s.map.floorKey)).size).toBe(3);
    expect(new Set(seen.map((x) => x.hash)).size).toBe(3); // different pixels, not one floor recoloured
    expect(new Set(seen.map((x) => x.s.map.landmarks.map((l) => l.textureKey).sort().join())).size).toBe(3);
    expect(errors).toEqual([]);
});

test('landmarks block the player and enemies; a telegraphed hazard warns, then hurts once per cycle', async ({ page }) => {
    for (const id of SOV_MAP_ORDER) {
        await startMap(page, id);
        const block = await page.evaluate(() => {
            const g = window.__sov.game();
            const sol = g.map.solids[0];
            g.enemies.clear();
            g.player.sprite.setPosition(sol.x + 3, sol.y);
            const e = g.enemies.spawn('rusher', sol.x - 3, sol.y, 1, { hp: 100000 });
            return { sol, er: e.r, s0: g.simNow };
        });
        // 120 ms of game time (the first frames of a run can stall on texture uploads).
        await page.waitForFunction((s0) => window.__sov.game().simNow >= s0 + 120, block.s0);
        const after = await page.evaluate(() => {
            const g = window.__sov.game();
            const e = g.enemies.list.find((x) => x.alive && x.type === 'rusher');
            return { p: { x: g.player.x, y: g.player.y }, e: e ? { x: e.x, y: e.y } : null };
        });
        const { sol } = block;
        expect(Math.hypot(after.p.x - sol.x, after.p.y - sol.y), `${id} player`).toBeGreaterThanOrEqual(sol.r + 14 - 0.5);
        expect(Math.hypot(after.e.x - sol.x, after.e.y - sol.y), `${id} enemy`).toBeGreaterThanOrEqual(sol.r + block.er - 0.5);

        // Hazard: stand on the first spot, jump the sim clock to just before its warning.
        const h0 = await page.evaluate(() => {
            const g = window.__sov.game();
            g.enemies.clear();
            const h = g.map.hazards[0];
            g.player.sprite.setPosition(h.x, h.y);
            g.player.hp = g.player.maxHp;
            g.player.invulnUntil = 0;
            g.map.enemyHazards = false;
            g.simNow = h.anchor - 60;
            return { hp: g.player.hp, damage: h.damage, burn: (h.burnDps || 0) * (h.burnMs || 0) / 1000 };
        });
        await page.waitForFunction(() => window.__sov.snapshot().map.hazards[0].state === 'telegraph', null, { timeout: 3000 });
        const during = await page.evaluate(() => window.__sov.game().player.hp);
        expect(during, `${id}: the warning itself does no damage`).toBe(h0.hp);
        await page.waitForFunction(() => window.__sov.snapshot().map.hazards[0].hits > 0, null, { timeout: 4000 });
        await page.waitForFunction(() => window.__sov.snapshot().map.hazards[0].state === 'cooldown', null, { timeout: 4000 });
        const r = await page.evaluate(() => ({ hp: window.__sov.game().player.hp, hits: window.__sov.snapshot().map.hazards[0].hits }));
        expect(r.hits, `${id}: once per cycle`).toBe(1);
        // kairo: no armor. A flare also burns (up to 5 dmg/s for 2 s on top of the burst).
        expect(r.hp).toBeLessThanOrEqual(h0.hp - h0.damage);
        expect(r.hp).toBeGreaterThanOrEqual(h0.hp - h0.damage - h0.burn - 0.01);
    }
});

test('a run uses the map: waves, mini-boss table and the map boss on wave 5', async ({ page }) => {
    for (const id of SOV_MAP_ORDER) {
        await startMap(page, id, 'bosstest');
        await page.waitForFunction(() => window.__sov.game().bosses.boss, null, { timeout: 8000 });
        const r = await page.evaluate(() => {
            const g = window.__sov.game();
            return { waveMap: g.waves.mapId, comp: g.waves.comp && g.waves.comp.mapId, archetype: g.bosses.archetype, name: g.bosses.boss.bossName };
        });
        expect(r.waveMap).toBe(id);
        expect(r.comp).toBe(id);
        expect(SOV_BOSS_IDS[r.archetype]).toBe(SOV_MAPS[id].mapBoss);
        expect(r.name).toBe(SOV.BOSS_NAMES[SOV_BOSS_IDS.indexOf(SOV_MAPS[id].mapBoss)]);
    }
});

test('menu: key 4 picks the map, the preview shows theme, hazards, boss and clear status; PLAY hands mapId to SovGame', async ({ page }) => {
    await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } },
        [META, JSON.stringify({ ...defaultMeta(), mapBest: { obsidian_courtyard: 5 } })]);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate(() => {
        for (const s of window.__NEON.scene.getScenes(true)) window.__NEON.scene.stop(s.scene.key);
        window.__NEON.scene.start('SovBoot', { next: 'SovMenu' });
    });
    await page.waitForFunction(() => window.__NEON.scene.isActive('SovMenu') && !!window.__NEON.registry.get('sovMeta'));
    const read = () => page.evaluate(() => {
        const m = window.__NEON.scene.getScene('SovMenu');
        return { id: m.selectedMap(), name: m.mapSlot.name.text, preview: m.mapSlot.preview.text };
    });
    const seen = [];
    for (let i = 0; i < SOV_MAP_ORDER.length; i++) {
        const r = await read();
        const m = SOV_MAPS[r.id];
        expect(r.name).toBe(m.name);
        expect(r.preview).toContain(m.theme);
        expect(r.preview).toContain(m.hazardRules[0].label);
        expect(r.preview).toContain(SOV.BOSS_NAMES[SOV_BOSS_IDS.indexOf(m.mapBoss)].toUpperCase());
        expect(r.preview).toContain(r.id === 'obsidian_courtyard' ? 'CLEARED' : 'NOT CLEARED');
        seen.push(r.id);
        await page.keyboard.press('4');
        await page.waitForFunction((prev) => window.__NEON.scene.getScene('SovMenu').selectedMap() !== prev, r.id);
    }
    expect(seen).toEqual(SOV_MAP_ORDER);
    await page.keyboard.press('4'); // -> obsidian_courtyard
    await page.waitForFunction(() => window.__NEON.scene.getScene('SovMenu').selectedMap() === 'obsidian_courtyard');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__sov.game()?.sys.isActive() && window.__sov.game().simNow > 0);
    expect(await page.evaluate(() => window.__sov.snapshot().mapId)).toBe('obsidian_courtyard');
    expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).selectedMap, META)).toBe('obsidian_courtyard');
});
