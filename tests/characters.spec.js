// Neon Sovereign Part 1: playable characters end to end.
// Node tests: the roster data, resolved stats (pairwise distinct), the kit rules in MetaSave and
// the per-character art (own sheets, never one sprite + tint). Browser tests: every character
// starts through the debug hook with its stats, sheets, trail and a working signature ability,
// the menu shows the details, and PLAY hands the characterId to SovGame.
import { test, expect } from '@playwright/test';
import { HERO_ORDER, HERO_KITS, getCharacter, CHARACTER_STAT_KEYS } from '../src/data/sovereignHeroes.js';
import { KATANA_STYLES } from '../src/data/katanaStyles.js';
import { ABILITIES } from '../src/data/sovereignAbilities.js';
import { PlayerStats } from '../src/systems/PlayerStats.js';
import { MetaSave, defaultMeta, resolveRunLoadout, sanitizeLoadout } from '../src/systems/MetaSave.js';
import { playerKey, STYLE_ART } from '../src/systems/PixelArtFactory.js';
import { makeScene, makePlayer, downscaleSilhouette32, resetStorage, writeRawSave } from './helpers/sovereignTestUtils.js';

const META = 'neon_sovereign_v1_meta';
const resolvedFor = (id) => new PlayerStats().applyMeta({ ...defaultMeta(), ...resolveRunLoadout(defaultMeta(), { characterId: id }) }).resolved();
/** |a - b| / max(|a|, |b|): 0 when equal, 1 when one side is 0. */
const relDiff = (a, b) => (a === b ? 0 : Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)));

test.describe('characters (Node)', () => {
    test.beforeEach(() => resetStorage());

    test('roster: >= 3 characters, each with weapon, signature ability, passive, palette and silhouette traits', () => {
        expect(HERO_ORDER.length).toBeGreaterThanOrEqual(3);
        for (const id of HERO_ORDER) {
            const c = getCharacter(id);
            expect(c.characterId).toBe(id);
            expect(KATANA_STYLES[c.startingWeaponId], `${id} startingWeaponId`).toBeTruthy();
            expect(ABILITIES[c.signatureAbility], `${id} signatureAbility`).toBeTruthy();
            expect(c.passive && c.passive.id).toBe(c.passivePerk);
            expect(c.palette).toMatchObject({ primary: expect.any(Number), weaponGlow: expect.any(Number) });
            expect(c.palette.trail).toHaveLength(2);
            for (const k of ['headwear', 'body', 'trim', 'trailPiece']) expect(typeof c.silhouetteTraits[k]).toBe('string');
        }
        const distinct = (f) => new Set(HERO_ORDER.map((id) => JSON.stringify(f(getCharacter(id))))).size;
        expect(distinct((c) => c.palette.weaponGlow)).toBe(HERO_ORDER.length);
        expect(distinct((c) => c.palette.trail)).toBe(HERO_ORDER.length);
        expect(distinct((c) => c.signatureAbility)).toBe(HERO_ORDER.length);
        expect(distinct((c) => c.startingWeaponId)).toBe(HERO_ORDER.length);
        expect(distinct((c) => c.silhouetteTraits.headwear)).toBe(HERO_ORDER.length);
    });

    test('resolved stats: every pair of characters differs by >= 15% in at least 3 of hp / moveSpeed / dashCooldown / dashCharges / armor', () => {
        const st = Object.fromEntries(HERO_ORDER.map((id) => [id, resolvedFor(id)]));
        expect(st.kairo).toEqual({ hp: 100, moveSpeed: 260, dashCooldown: 500, dashCharges: 1, armor: 0 });
        expect(st.titan09.armor).toBe(0.25);
        expect(st.nyx.dashCooldown).toBeCloseTo(300);
        for (let i = 0; i < HERO_ORDER.length; i++) {
            for (let j = i + 1; j < HERO_ORDER.length; j++) {
                const [a, b] = [HERO_ORDER[i], HERO_ORDER[j]];
                const differing = CHARACTER_STAT_KEYS.filter((k) => relDiff(st[a][k], st[b][k]) >= 0.15 - 1e-9);
                expect(differing.length, `${a} vs ${b}: ${differing.join(',')}`).toBeGreaterThanOrEqual(3);
            }
        }
    });

    test('kit rules: an explicit characterId equips the kit (owned weapon, signature ability); the save is untouched', () => {
        const all = { ...defaultMeta(), unlockedStyles: ['neon_katana', 'twin_daggers', 'heavy_odachi', 'rail_spear'] };
        const fresh = defaultMeta(); // owns neon_katana only
        for (const id of HERO_ORDER) {
            const k = HERO_KITS[id];
            if (id === all.selectedHero) {
                expect(resolveRunLoadout(all, { characterId: id })).toEqual(sanitizeLoadout(all));
                continue;
            }
            expect(resolveRunLoadout(all, { characterId: id })).toEqual({ selectedHero: id, selectedStyle: k.startingWeaponId, selectedAbility: k.signatureAbility });
            // Not bought yet: the kit weapon falls back to the Neon Katana, the ability still equips.
            expect(resolveRunLoadout(fresh, { characterId: id })).toEqual({ selectedHero: id, selectedStyle: 'neon_katana', selectedAbility: k.signatureAbility });
        }
        expect(resolveRunLoadout(fresh, { characterId: 'nobody' })).toEqual(sanitizeLoadout(fresh));
        expect(fresh.selectedHero).toBe('kairo');
        // A save from before the kits (no hero keys) still loads with its data.
        writeRawSave(JSON.stringify({ version: 1, cores: 5, upgrades: {}, unlockedStyles: ['neon_katana'], selectedStyle: 'neon_katana', clearedWaves: [], highScore: 0, lastRunSummary: null }));
        expect(new MetaSave().data).toMatchObject({ cores: 5, selectedHero: 'kairo', selectedStyle: 'neon_katana' });
    });

    test('art: every character has its own sheets (own texture keys, own silhouette, own pixels); no tint', () => {
        const scene = makeScene();
        const seen = { keys: new Set(), masks: new Set(), pixels: new Set() };
        for (const id of HERO_ORDER) {
            const k = HERO_KITS[id];
            const p = makePlayer({ heroId: id, styleId: k.startingWeaponId, abilityId: k.signatureAbility, scene });
            const key = playerKey('idle', STYLE_ART[k.startingWeaponId], id);
            expect(p.sprite.texture.key).toBe(key);
            seen.keys.add(key);
            seen.masks.add(downscaleSilhouette32(p).join('\n'));
            const img = scene.textures.get(key).img.data;
            let h = 0;
            for (let i = 0; i < img.length; i++) h = (Math.imul(h, 31) + img[i]) >>> 0;
            seen.pixels.add(h);
            expect(p.sprite.tintTopLeft === undefined || p.sprite.tintTopLeft === 0xffffff).toBe(true);
            expect(p.trail).toEqual(k.palette.trail);
        }
        expect(seen.keys.size).toBe(HERO_ORDER.length);
        expect(seen.masks.size).toBe(HERO_ORDER.length);
        expect(seen.pixels.size).toBe(HERO_ORDER.length);
    });

    test('armor absorbs its share of a hit; dash cooldown follows the kit', () => {
        const scene = makeScene();
        const titan = makePlayer({ heroId: 'titan09', scene });
        titan.takeDamage(20, 0, 0);
        expect(titan.hp).toBe(140 - 15);
        const kairo = makePlayer({ heroId: 'kairo', scene });
        kairo.takeDamage(20, 0, 0);
        expect(kairo.hp).toBe(80);
        expect(makePlayer({ heroId: 'nyx', scene }).stats.dashCooldown).toBeCloseTo(300);
        expect(makePlayer({ heroId: 'vex', scene }).stats.dashCooldown).toBeCloseTo(400);
    });
});

// ----- In the game -----

async function bootTo(page, characterId) {
    await page.goto('/');
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate((id) => window.__sov.start('feeltest', { characterId: id }), characterId);
}

test('every character starts through the debug hook with its stats, own sheets, trail and kit; no tint', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const shots = [];
    for (const id of HERO_ORDER) {
        await bootTo(page, id);
        const r = await page.evaluate(async () => {
            const g = window.__sov.game();
            const s = window.__sov.snapshot();
            const tex = g.textures.get(s.textureKey);
            const src = tex.getSourceImage();
            const c = document.createElement('canvas');
            c.width = src.width; c.height = src.height;
            const ctx = c.getContext('2d');
            ctx.drawImage(src, 0, 0);
            const d = ctx.getImageData(0, 0, 64, 64).data;
            let h = 0;
            for (let i = 0; i < d.length; i++) h = (Math.imul(h, 31) + d[i]) >>> 0;
            return { s, hash: h, tinted: g.player.sprite.isTinted };
        });
        shots.push(r);
        expect(r.s.characterId).toBe(id);
        expect(r.s.stats).toEqual(resolvedFor(id));
        expect(r.s.loadout.hero).toBe(id);
        expect(r.s.ability.id).toBe(id === 'kairo' ? 'phase_blink' : HERO_KITS[id].signatureAbility);
        expect(r.s.trail).toEqual(HERO_KITS[id].palette.trail);
        expect(r.tinted).toBe(false);
    }
    expect(new Set(shots.map((x) => x.s.textureKey)).size).toBe(HERO_ORDER.length);
    expect(new Set(shots.map((x) => x.hash)).size).toBe(HERO_ORDER.length);
    expect(errors).toEqual([]);
});

test('signature abilities: F casts each kit ability, the cooldown starts, a second F is denied on cooldown', async ({ page }) => {
    for (const id of HERO_ORDER) {
        await bootTo(page, id);
        await page.evaluate(() => {
            const g = window.__sov.game();
            g.player.godMode = true;
            g.enemies.clear();
            g.player.aim = 0;
            g.input_.mouseAimAt = -1e9; // aim from player.aim, not the mouse
            g.enemies.spawn('dummy', g.player.x + 160, g.player.y, 1, { hp: 100000 }).speed = 0;
        });
        // Past the first frames of the run (texture uploads can stall them longer than the 120 ms input buffer).
        await page.waitForFunction(() => window.__sov.game().simNow > 300 && window.__sov.game().fsm.acceptsInput);
        await page.keyboard.press('f');
        await expect.poll(() => page.evaluate(() => window.__sov.snapshot().ability.remainingMs), { message: `${id} cast` }).toBeGreaterThan(0);
        const r = await page.evaluate(() => window.__sov.snapshot().ability);
        const want = HERO_KITS[id].signatureAbility;
        expect(r.id).toBe(want);
        expect(r.remainingMs).toBeGreaterThan(ABILITIES[want].cooldownMs - 1500);
        // Phase Blink's backstab starts a hitstop; presses then wait in the 120 ms buffer, which a slow
        // frame under test load can outlast. Press again once input is live, until the denial shows.
        await page.waitForFunction(() => window.__sov.game().fsm.acceptsInput);
        await expect(async () => {
            await page.keyboard.press('f');
            expect(await page.evaluate(() => window.__sov.snapshot().ability.lastFailReason), `${id} second F`).toBe('cooldown');
        }).toPass({ timeout: 5000 });
        expect(await page.evaluate(() => window.__sov.game().abilities.casts), `${id}: denied, not recast`).toBe(1);
    }
});

test('menu: characters show stats, signature and look; PLAY hands characterId to SovGame', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate(() => {
        for (const s of window.__NEON.scene.getScenes(true)) window.__NEON.scene.stop(s.scene.key);
        window.__NEON.scene.start('SovBoot', { next: 'SovMenu' });
    });
    await page.waitForFunction(() => window.__NEON.scene.isActive('SovMenu') && !!window.__NEON.registry.get('sovMeta'));
    const seen = [];
    for (let i = 0; i < HERO_ORDER.length; i++) {
        const r = await page.evaluate(() => {
            const m = window.__NEON.scene.getScene('SovMenu');
            return { hero: m.selected('hero'), detail: m.heroDetail.text, styles: m.loadoutOptions('style') };
        });
        const c = getCharacter(r.hero);
        expect(r.detail).toContain(c.role.toUpperCase());
        expect(r.detail).toContain(ABILITIES[c.signatureAbility].name);
        expect(r.detail).toContain(c.silhouetteTraits.headwear);
        expect(r.detail).toMatch(/HP \d+ .*SPEED \d+ .*DASH .*ARMOR \d+%/);
        seen.push(r.hero);
        if (i < HERO_ORDER.length - 1) {
            await page.keyboard.press('1');
            await page.waitForFunction((prev) => window.__NEON.scene.getScene('SovMenu').selected('hero') !== prev, r.hero);
        }
    }
    expect(seen).toEqual(HERO_ORDER);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__sov.game()?.sys.isActive() && window.__sov.game().simNow > 0);
    const g = await page.evaluate(() => ({ id: window.__sov.snapshot().characterId, req: window.__sov.game().requestedCharacter }));
    expect(g).toEqual({ id: HERO_ORDER[HERO_ORDER.length - 1], req: HERO_ORDER[HERO_ORDER.length - 1] });
    const stored = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).selectedHero, META);
    expect(stored).toBe(HERO_ORDER[HERO_ORDER.length - 1]);
});
