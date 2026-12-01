// Phase 2: loadout persistence (round-trip through the existing save slots, with
// the preserved IDs), sanitising locked / unknown picks, RunConfig resolution, and
// the Loadout Select screen (keyboard, controller, mouse; randomize; locked picks).
import { test, expect } from '@playwright/test';
import { makeUnlockedSave } from './fixtures/save.js';
import { BIOME_OPTIONS } from '../src/data/maps.js';

// What a fresh save can play: the defaults plus the free Cyber Arena heroes and weapons.
// Save v3: a fresh save owns KAZE and KATANA only.
const FRESH_HEROES = ['KAZE'];
const FRESH_WEAPONS = ['KATANA'];
/** A v3 save with every stage open (these tests pick maps) and only the given heroes / weapons. */
const stagesOpen = ({ characters = ['KAZE'], weapons = ['KATANA'] } = {}) => JSON.stringify(makeUnlockedSave({
    unlocks: { characters, weapons, stages: BIOME_OPTIONS.map((o) => o.id), trails: ['default'] },
}));

const INTRO_SEEN = 'neon_katana_intro_seen';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

async function seed(page, values) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, values);
}

/** Real menu (webdriver reported false) plus a scriptable controller. */
async function realMenu(page) {
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
        window.__pads = [];
        Object.defineProperty(Navigator.prototype, 'getGamepads', { value() { return window.__pads.slice(); }, configurable: true });
    });
}

const loadoutState = (page) => page.evaluate(() => {
    const s = window.__NEON.scene.getScene('Loadout');
    return {
        active: window.__NEON.scene.isActive('Loadout'),
        selection: { ...s.selection }, focus: s.focus,
        names: s.columns.map((c) => c.name.text), locks: s.columns.map((c) => c.lock.text),
        message: s.message.text,
    };
});

async function openLoadout(page) {
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').startBtn);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(200); // past the arm delay
}

test('persistence round-trip: picks land in the existing save slots and a reload runs them', async ({ page }) => {
    const errors = trackErrors(page);
    await seed(page, {
        [INTRO_SEEN]: '1', neon_katana_schema_version: '3',
        neon_katana_save_v2: stagesOpen({ characters: ['KAZE', 'VEX'], weapons: ['KATANA', 'RAIL_SPEAR'] }),
    });
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    const out = await page.evaluate(async () => {
        const L = await import('/src/loadout.js');
        const picks = { character: 'VEX', weapon: 'RAIL_SPEAR', ability: 'EMP_SHOCKWAVE', biome: 'ORBITAL_SPIRE' };
        const stored = L.saveLoadout(picks);
        const record = JSON.parse(localStorage.getItem('neon_katana_save_v2'));
        return {
            stored, loaded: L.getLoadout(),
            slots: {
                character: record.selectedCharacter, ability: record.selectedAbility, biome: record.selectedBiome,
                weapon: localStorage.getItem('neon_katana_equipped_weapon'),
            },
            // Locked (NYX, HEAVY_CLAYMORE) and unknown picks fall back to the defaults.
            sanitized: L.sanitizeLoadout({ character: 'NYX', weapon: 'HEAVY_CLAYMORE', ability: 'BOGUS', biome: '' }),
            empty: L.sanitizeLoadout(null),
        };
    });
    const picks = { character: 'VEX', weapon: 'RAIL_SPEAR', ability: 'EMP_SHOCKWAVE', biome: 'ORBITAL_SPIRE' };
    expect(out.stored).toEqual(picks);
    expect(out.loaded).toEqual(picks);
    expect(out.slots).toEqual({ character: 'VEX', ability: 'EMP_SHOCKWAVE', biome: 'ORBITAL_SPIRE', weapon: 'RAIL_SPEAR' });
    expect(out.sanitized).toEqual({ character: 'KAZE', weapon: 'KATANA', ability: 'PHASE_BLINK', biome: 'CAMPAIGN' });
    expect(out.empty).toEqual({ character: 'KAZE', weapon: 'KATANA', ability: 'PHASE_BLINK', biome: 'CAMPAIGN' });

    await page.reload();
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game')?.player?.abilityCtl);
    const run = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { config: g.runConfig, weapon: g.weapon.id, hero: g.character.id, ability: g.player.abilityCtl.def.id };
    });
    expect(run.config).toEqual({
        characterId: 'VEX', weaponId: 'RAIL_SPEAR', abilityId: 'EMP_SHOCKWAVE', biomeId: 'ORBITAL_SPIRE',
        mode: 'biome', mapId: 'ORBITAL_SPIRE', rotation: [], swapEveryWaves: null,
    });
    expect(run).toMatchObject({ weapon: 'RAIL_SPEAR', hero: 'VEX', ability: 'EMP_SHOCKWAVE' });
    expect(errors).toEqual([]);
});

test('RunConfig: campaign / biome / endless resolve from maps.js; tampered saves fall back safely', async ({ page }) => {
    await seed(page, { [INTRO_SEEN]: '1', neon_katana_schema_version: '3', neon_katana_save_v2: stagesOpen() });
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    const out = await page.evaluate(async () => {
        const L = await import('/src/loadout.js');
        const S = await import('/src/save.js');
        const base = { character: 'KAZE', weapon: 'KATANA', ability: 'PHASE_BLINK' };
        const endless = L.resolveRunConfig({ ...base, biome: 'ENDLESS_ROTATION' });
        const raw = JSON.parse(localStorage.getItem('neon_katana_save_v2'));
        raw.selectedAbility = 'BOGUS';
        raw.selectedBiome = 42;
        localStorage.setItem('neon_katana_save_v2', JSON.stringify(raw));
        const clean = S.loadSave();
        return {
            campaign: L.resolveRunConfig({ ...base, biome: 'CAMPAIGN' }),
            sky: L.resolveRunConfig({ ...base, biome: 'SKY_TEMPLE' }).mapId,
            endless: { mode: endless.mode, mapId: endless.mapId, rotation: endless.rotation, swap: endless.swapEveryWaves },
            clean: { ability: clean.selectedAbility, biome: clean.selectedBiome },
            refused: S.setAbilityBiomePicks({ ability: 'NOPE', biome: 'CAMPAIGN' }),
            random: Array.from({ length: 20 }, () => L.randomLoadout()),
        };
    });
    expect(out.campaign).toMatchObject({ mode: 'campaign', mapId: null, rotation: [] });
    expect(out.sky).toBe('SKY_TEMPLE');
    expect(out.endless).toEqual({
        mode: 'endless', mapId: 'NEON_ROOFTOPS', swap: 3,
        rotation: ['NEON_ROOFTOPS', 'SUBTERRANEAN_REACTOR', 'SKY_TEMPLE', 'ORBITAL_SPIRE'],
    });
    expect(out.clean).toEqual({ ability: 'PHASE_BLINK', biome: 'CAMPAIGN' });
    expect(out.refused).toBe(false);
    // Only KAZE and KATANA are owned here: randomize never picks a locked option.
    for (const r of out.random) {
        expect(FRESH_HEROES).toContain(r.character);
        expect(FRESH_WEAPONS).toContain(r.weapon);
    }
});

test('Loadout screen: START opens it; every column cycles through its registry in order', async ({ page }) => {
    const errors = trackErrors(page);
    await realMenu(page);
    await seed(page, { [INTRO_SEEN]: '1' });
    await openLoadout(page);
    const reg = await page.evaluate(async () => {
        const C = await import('/src/data/characters.js');
        const W = await import('/src/data/weapons.js');
        const A = await import('/src/data/abilities.js');
        const M = await import('/src/data/maps.js');
        return {
            character: C.CHARACTER_ORDER.map((id) => C.CHARACTERS[id].name),
            weapon: W.WEAPON_ORDER.map((id) => W.WEAPONS[id].name),
            ability: A.ABILITY_ORDER.map((id) => A.ABILITIES[id].name),
            biome: M.BIOME_OPTIONS.map((o) => (o.mapId ? M.MAPS[o.mapId].name : o.name)),
        };
    });
    let s = await loadoutState(page);
    expect(s.selection).toEqual({ character: 'KAZE', weapon: 'KATANA', ability: 'PHASE_BLINK', biome: 'CAMPAIGN' });
    expect(s.focus).toBe(0);
    const slots = ['character', 'weapon', 'ability', 'biome'];
    for (let col = 0; col < 4; col++) {
        const names = reg[slots[col]];
        const first = (await loadoutState(page)).names[col];
        const start = names.indexOf(first); // ability starts on Kairo's starting ability
        const seen = [];
        for (let i = 0; i < names.length; i++) {
            seen.push((await loadoutState(page)).names[col]);
            await page.keyboard.press('ArrowRight');
        }
        expect(seen).toEqual([...names.slice(start), ...names.slice(0, start)]);
        expect((await loadoutState(page)).names[col]).toBe(first); // wrapped around
        await page.keyboard.press('ArrowDown');
    }
    s = await loadoutState(page);
    expect(s.focus).toBe(0); // ↓ from the last column wraps to the first
    expect(errors).toEqual([]);
});

test('Loadout screen: a locked pick blocks DEPLOY with a message; randomize, ESC keeps picks, ENTER deploys', async ({ page }) => {
    const errors = trackErrors(page);
    await realMenu(page);
    await seed(page, { [INTRO_SEEN]: '1', neon_katana_schema_version: '3', neon_katana_save_v2: stagesOpen() });
    await openLoadout(page);

    // VEX is locked on a fresh save: it can be viewed, not deployed.
    await page.keyboard.press('ArrowRight');
    let s = await loadoutState(page);
    expect(s.names[0]).toBe('VEX');
    expect(s.locks[0]).toContain('LOCKED');
    await page.keyboard.press('Enter');
    s = await loadoutState(page);
    expect(s.active).toBe(true);
    expect(s.message).toContain('VEX is locked');

    // Randomize only lands on playable picks.
    await page.keyboard.press('r');
    s = await loadoutState(page);
    expect(FRESH_HEROES).toContain(s.selection.character);
    expect(FRESH_WEAPONS).toContain(s.selection.weapon);
    expect(s.message).toBe('Randomized.');

    // Pick EMP + Sky Temple, ESC back to the menu: the picks are saved.
    await page.keyboard.press('3');
    // Bounds = list sizes (10 abilities, 13 biome options with Cyber Arena).
    for (let i = 0; i < 10 && (await loadoutState(page)).selection.ability !== 'EMP_SHOCKWAVE'; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('4');
    for (let i = 0; i < 13 && (await loadoutState(page)).selection.biome !== 'SKY_TEMPLE'; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON.scene.isActive('MenuScene'));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('neon_katana_save_v2')));
    expect(saved).toMatchObject({ selectedAbility: 'EMP_SHOCKWAVE', selectedBiome: 'SKY_TEMPLE' });

    // Back in: the screen restores them; ENTER deploys into that run.
    await page.waitForTimeout(200);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(200);
    s = await loadoutState(page);
    expect(s.selection).toMatchObject({ ability: 'EMP_SHOCKWAVE', biome: 'SKY_TEMPLE' });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !!window.__NEON.scene.getScene('Game')?.player?.abilityCtl && window.__NEON.scene.isActive('Game'));
    const run = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { config: g.runConfig, registry: window.__NEON.registry.get('runConfig') };
    });
    expect(run.config).toMatchObject({ abilityId: 'EMP_SHOCKWAVE', biomeId: 'SKY_TEMPLE', mode: 'biome', mapId: 'SKY_TEMPLE' });
    expect(run.registry).toEqual(run.config);
    expect(errors).toEqual([]);
});

test('Loadout screen: controller D-pad cycles and changes column, X randomizes, A deploys; mouse arrows work', async ({ page }) => {
    const errors = trackErrors(page);
    await realMenu(page);
    await seed(page, { [INTRO_SEEN]: '1' });
    await openLoadout(page);
    const BTN = { A: 0, X: 2, RIGHT: 15, DOWN: 13 };
    const press = async (btn) => {
        await page.evaluate((b) => {
            if (!window.__pads.length) {
                window.__pads.push({
                    index: 0, id: 'Test Pad', connected: true, mapping: 'standard', timestamp: 0,
                    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0],
                });
            }
            window.__pads[0].buttons[b] = { pressed: true, touched: true, value: 1 };
        }, btn);
        await page.waitForTimeout(80);
        await page.evaluate((b) => { window.__pads[0].buttons[b] = { pressed: false, touched: false, value: 0 }; }, btn);
        await page.waitForTimeout(80);
    };
    await press(BTN.DOWN);                 // -> WEAPON column
    await press(BTN.DOWN);                 // -> ABILITY column
    await press(BTN.RIGHT);                // PHASE_BLINK -> GRAVITY_WELL
    let s = await loadoutState(page);
    expect(s.focus).toBe(2);
    expect(s.selection.ability).toBe('GRAVITY_WELL');

    // Mouse: the BIOME column's ▶ arrow.
    const at = await page.evaluate(() => {
        const col = window.__NEON.scene.getScene('Loadout').columns[3];
        return { x: col.next.x, y: col.next.y };
    });
    const box = await page.locator('#game canvas').boundingBox();
    await page.mouse.click(box.x + (at.x / 1280) * box.width, box.y + (at.y / 720) * box.height);
    s = await loadoutState(page);
    expect(s.focus).toBe(3);
    expect(s.selection.biome).toBe('NEON_ROOFTOPS');

    await press(BTN.X);
    expect((await loadoutState(page)).message).toBe('Randomized.');
    const picked = (await loadoutState(page)).selection;
    await press(BTN.A);
    await page.waitForFunction(() => window.__NEON.scene.isActive('Game') && !!window.__NEON.scene.getScene('Game')?.runConfig);
    const cfg = await page.evaluate(() => window.__NEON.scene.getScene('Game').runConfig);
    expect(cfg).toMatchObject({ characterId: picked.character, weaponId: picked.weapon, abilityId: picked.ability, biomeId: picked.biome });
    expect(errors).toEqual([]);
});
