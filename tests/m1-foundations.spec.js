// M1 (Protocol Chips foundations): deterministic PRNG, chip data contract, new hooks on
// the existing HookBus, and save schema v4 (v3 -> v4 migration and round-trip).
import { test, expect } from '@playwright/test';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRng, stringToSeed, seedGameRng, rand, shuffle } from '../src/systems/Rng.js';
import { HookBus } from '../src/systems/HookBus.js';
import { HOOKS } from '../src/data/hooks.js';
import {
    CHIPS, CHIP_ORDER, CHIP_SYNERGIES, CHIP_CAP, MAX_HITSTOP_MS, SYNERGY_HITSTOP_MS,
    activeChipSynergies, resolveBehavior, serializeBuild, deserializeBuild,
} from '../src/data/chips.js';
import { SYNERGIES as LEGACY_SYNERGIES } from '../src/synergies.js';
import { ChipManager, chipDraftRng } from '../src/systems/ChipManager.js';
import { STARTER_CHIP_IDS } from '../src/data/chips.js';

const RECORD = 'neon_katana_save_v2';
const VERSION = 'neon_katana_schema_version';

test.describe('PRNG', () => {
    test('same seed, same sequence; different seed, different sequence', () => {
        const a = createRng(12345), b = createRng(12345), c = createRng(12346);
        const sa = Array.from({ length: 50 }, a), sb = Array.from({ length: 50 }, b), sc = Array.from({ length: 50 }, c);
        expect(sa).toEqual(sb);
        expect(sa).not.toEqual(sc);
        for (const v of sa) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
        expect(createRng('2026-12-04')()).toBe(createRng(stringToSeed('2026-12-04'))());
    });

    test('the game stream and shuffle replay from a reseed', () => {
        seedGameRng(99);
        const run1 = [rand(), rand(), shuffle([1, 2, 3, 4, 5, 6, 7, 8])];
        seedGameRng(99);
        const run2 = [rand(), rand(), shuffle([1, 2, 3, 4, 5, 6, 7, 8])];
        expect(run1).toEqual(run2);
    });
});

test.describe('chip data contract', () => {
    test('8 chips, 4 synergies, every id resolves and every hook exists on the bus', () => {
        expect(CHIP_ORDER).toHaveLength(8);
        expect(CHIP_ORDER).toContain('hazard-siphon');
        expect(CHIP_SYNERGIES).toHaveLength(4);
        for (const c of Object.values(CHIPS)) {
            expect(c.hooks.length, c.id).toBeGreaterThan(0);
            for (const h of c.hooks) expect(HOOKS[h], `${c.id} hook ${h}`).toBeTruthy();
            expect(Object.keys(c.juice).length, `${c.id} juice`).toBeGreaterThan(0);
        }
        for (const s of CHIP_SYNERGIES) {
            expect(s.requires.length).toBeGreaterThanOrEqual(2);
            for (const r of s.requires) expect(CHIPS[r], `${s.id} requires ${r}`).toBeTruthy();
            expect(s.juice.hitstopMs).toBe(SYNERGY_HITSTOP_MS);
            expect(s.juice.sting).toBeTruthy();
        }
        expect(activeChipSynergies(['hazard-siphon', 'afterimage-dash']).map((s) => s.id)).toEqual(['prism-wake']);
    });

    test('no time-scale, no slow-mo wording, no flat stat buffs, hitstop under the cap', () => {
        const src = readFileSync(new URL('../src/data/chips.js', import.meta.url), 'utf8');
        expect(src).not.toMatch(/timescalePulse/i);
        expect(src.toLowerCase()).not.toContain('phaser');
        const text = JSON.stringify([CHIPS, CHIP_SYNERGIES]);
        expect(text).not.toMatch(/slow-?mo/i);
        const banned = /^(damage|hp|maxHp|speed|moveSpeed|attackSpeed)(Mult|Bonus|Pct)?$/i;
        for (const c of Object.values(CHIPS)) {
            for (const k of [...Object.keys(c.behavior), ...Object.keys(c.perStack ?? {})]) expect(k, `${c.id}.${k}`).not.toMatch(banned);
            const j = c.juice;
            expect((j.hitstopMs ?? 0) + (j.hitstopPulseMs ?? 0) + (c.behavior.hitstopPulseMs ?? 0) + 2 * (c.perStack?.hitstopPulseMs ?? 0), c.id).toBeLessThanOrEqual(MAX_HITSTOP_MS);
        }
    });

    test('chip synergies do not collide with the legacy flat-bonus synergies', () => {
        const legacy = new Set(LEGACY_SYNERGIES.map((s) => s.id));
        for (const s of CHIP_SYNERGIES) expect(legacy.has(s.id)).toBe(false);
    });

    test('stacking intensifies behavior and clamps at maxStacks', () => {
        const a = CHIPS['afterimage-dash'];
        expect(resolveBehavior(a, 1).afterimageCount).toBe(1);
        expect(resolveBehavior(a, 3).afterimageCount).toBe(3);
        expect(resolveBehavior(a, 9).afterimageCount).toBe(3);
        expect(resolveBehavior(CHIPS['skykiller-protocol'], 3).hitstopPulseMs).toBe(300);
    });

    test('build serialization round-trips and cleans untrusted input', () => {
        const build = serializeBuild(42, [{ id: 'afterimage-dash', stacks: 2 }, { id: 'glass-ronin', stacks: 1 }]);
        expect(deserializeBuild(JSON.parse(JSON.stringify(build)))).toEqual(build);
        expect(build).toEqual({ v: 1, runSeed: 42, chips: [{ id: 'afterimage-dash', stacks: 2 }, { id: 'glass-ronin', stacks: 1 }] });
        const dirty = deserializeBuild({
            runSeed: 7,
            chips: [{ id: 'nope', stacks: 2 }, { id: 'ion-siphon', stacks: 99 }, { id: 'ion-siphon', stacks: 1 }, ...CHIP_ORDER.map((id) => ({ id }))],
        });
        expect(dirty.chips[0]).toEqual({ id: 'ion-siphon', stacks: 3 });
        expect(dirty.chips).toHaveLength(CHIP_CAP);
        expect(new Set(dirty.chips.map((c) => c.id)).size).toBe(CHIP_CAP);
        expect(deserializeBuild(null)).toEqual({ v: 1, runSeed: 0, chips: [] });
    });
});

test('draft pool: only unlocked chips are offered; starters are the four commons', () => {
    expect(STARTER_CHIP_IDS.map((id) => CHIPS[id].rarity)).toEqual(['common', 'common', 'common', 'common']);
    const seenStarter = new Set(), seenWithIon = new Set();
    for (let seed = 1; seed <= 60; seed++) {
        for (const id of new ChipManager().rollOffers(chipDraftRng(seed, 1), 3, 25, STARTER_CHIP_IDS)) seenStarter.add(id);
        for (const id of new ChipManager().rollOffers(chipDraftRng(seed, 1), 3, 25, [...STARTER_CHIP_IDS, 'ion-siphon'])) seenWithIon.add(id);
    }
    expect([...seenStarter].sort()).toEqual([...STARTER_CHIP_IDS].sort());
    expect(seenWithIon.has('ion-siphon')).toBe(true);
    expect(seenWithIon.has('glass-ronin')).toBe(false);
    // the same seed and slot always draft the same cards
    const a = new ChipManager().rollOffers(chipDraftRng(7, 1), 3, 10, STARTER_CHIP_IDS);
    expect(new ChipManager().rollOffers(chipDraftRng(7, 1), 3, 10, STARTER_CHIP_IDS)).toEqual(a);
});

test('HookBus emits onKill, onWaveStart and onSheathe on the shared bus; unknown names still throw', () => {
    const bus = new HookBus(new EventEmitter());
    const seen = [];
    for (const name of ['onKill', 'onWaveStart', 'onSheathe']) bus.on(name, (p) => seen.push([name, p]));
    bus.emit('onKill', { enemy: null, airborne: true, element: null });
    bus.emit('onWaveStart', { wave: 3 });
    bus.emit('onSheathe', { idleMs: 1000 });
    expect(seen.map((s) => s[0])).toEqual(['onKill', 'onWaveStart', 'onSheathe']);
    expect(bus.log.map((l) => l.name)).toEqual(['onKill', 'onWaveStart', 'onSheathe']);
    expect(() => bus.emit('onDamageTaken', {})).toThrow(/Unknown hook/);
});

// ---- save schema v4 (browser: the save module reads localStorage) ----

async function boot(page, values = {}) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, values);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
}
const record = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), RECORD);

test('v3 -> v4: record keeps its data, gains chips + corruption defaults, version key moves to 4, second boot is a no-op', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const v3 = {
        schemaVersion: 3, trueEndingUnlocked: false,
        currency: { shards: 321 },
        unlocks: { characters: ['KAZE', 'VEX'], weapons: ['KATANA'], stages: ['CAMPAIGN'], trails: ['default'] },
        progress: { perStage: {} },
    };
    await boot(page, { [RECORD]: JSON.stringify(v3), [VERSION]: '3' });
    const s = await record(page);
    expect(s.schemaVersion).toBe(4);
    expect(await page.evaluate((k) => localStorage.getItem(k), VERSION)).toBe('4');
    expect(s.currency.shards).toBe(321); // no refund, no change
    expect(s.unlocks.characters).toEqual(['KAZE', 'VEX']);
    expect(s.chips).toEqual({ unlocked: ['afterimage-dash', 'riposte-cascade', 'skykiller-protocol', 'hazard-siphon'], seen: [], mastery: {}, sigils: [] });
    expect(s.corruption).toEqual({ unlocked: false, level: 0, best: 0 });

    const again = await page.evaluate(async () => {
        const save = await import('/src/save.js');
        return save.migrateSave();
    });
    expect(again.migrated).toBe(false);
    expect(errors).toEqual([]);
});

test('v4 round-trip: chips and corruption survive writeSave/loadSave and flush; junk is cleaned', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const save = await import('/src/save.js');
        const s = save.loadSave();
        s.chips = { unlocked: ['ion-siphon', 'ghost-chip'], seen: ['ion-siphon'], mastery: { 'afterimage-dash': 12, 'ghost-chip': 5, 'ion-siphon': -3 } };
        s.corruption = { unlocked: true, level: 99, best: 4 };
        save.writeSave(s);
        save.flush();
        return { loaded: save.loadSave(), raw: JSON.parse(localStorage.getItem('neon_katana_save_v2')), flush: typeof save.flush };
    });
    expect(r.flush).toBe('function');
    for (const rec of [r.loaded, r.raw]) {
        expect(rec.schemaVersion).toBe(4);
        // starters are always in the pool; a stored purchase (ion-siphon) is kept; unknown ids are dropped
        expect(rec.chips).toEqual({ unlocked: [...['afterimage-dash', 'riposte-cascade', 'skykiller-protocol', 'hazard-siphon'], 'ion-siphon'], seen: ['ion-siphon'], mastery: { 'afterimage-dash': 12 }, sigils: [] });
        expect(rec.corruption).toEqual({ unlocked: true, level: 10, best: 10 });
    }
});
