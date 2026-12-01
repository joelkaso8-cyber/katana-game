// Neon Katana: the four art heroes (Phantom, Volt, Raze, Wraith) and four art arenas
// (Skyrail Rooftop, Reactor Core, Data Spire, Junkyard Slums), end to end in the browser:
// assets and keys, the Characters panel and Loadout previews, one wave on every new
// arena, every hero's kit on one arena, each arena's hazard, parry, slow-mo, wave
// progression and co-op with two different new heroes. Every test fails on a console
// error, a page error, a 404 or a Phaser missing-texture / missing-animation warning.
import { test, expect } from '@playwright/test';
import { CHARACTERS, CHARACTER_ORDER, HERO_SHEET_ROWS } from '../src/data/characters.js';
import { MAPS, MAP_ORDER, BIOME_OPTIONS } from '../src/data/maps.js';
import { ABILITIES } from '../src/data/abilities.js';

const INTRO_SEEN = 'neon_katana_intro_seen';
const NEW_HEROES = ['PHANTOM', 'VOLT', 'RAZE', 'WRAITH'];
const OLD_HEROES = ['KAZE', 'VEX', 'TITAN_X', 'NYX'];
const NEW_MAPS = ['SKYRAIL_ROOFTOP', 'REACTOR_CORE', 'DATA_SPIRE', 'JUNKYARD_SLUMS'];
const OLD_MAPS = ['NEON_ROOFTOPS', 'SUBTERRANEAN_REACTOR', 'SKY_TEMPLE', 'ORBITAL_SPIRE'];

/** Console errors, page errors, HTTP >= 400 and Phaser texture / animation warnings. */
function watch(page) {
    const problems = [];
    page.on('console', (m) => {
        const t = m.text();
        if (m.type() === 'error') problems.push(`console: ${t}`);
        else if (m.type() === 'warning' && /texture|animation|frame|missing/i.test(t)) problems.push(`warning: ${t}`);
    });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
    return problems;
}

function saveWith(extra) {
    return JSON.stringify({
        schemaVersion: 2, trueEndingUnlocked: false,
        achievements: {
            parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
            shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
        },
        lifetime: { totalParries: 0, peakShards: 0 },
        ...extra,
    });
}

/** A save that owns every hero, loaded before the page boots. */
async function seedAllHeroes(page, extra = {}) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, {
        [INTRO_SEEN]: '1', neon_katana_schema_version: '2',
        neon_katana_save_v2: saveWith({ unlockedCharacters: CHARACTER_ORDER, ...extra }),
    });
}

/** Boots the page (Playwright auto-starts a campaign run) and restarts into a biome run. */
async function startBiome(page, { hero, ability = CHARACTERS[hero].startingAbilityId, map, coop = null }) {
    if (!(await page.evaluate(() => !!window.__NEON))) {
        await page.goto('/');
    }
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game')?.player);
    await page.evaluate(([c, a, b, co]) => {
        const reg = window.__NEON.registry;
        reg.set('runConfig', { characterId: c, weaponId: 'KATANA', abilityId: a, biomeId: b });
        if (co) reg.set('coop', co); else reg.remove('coop');
        window.__NEON.scene.getScene('Game').handleRestart();
    }, [hero, ability, map, coop]);
    await page.waitForFunction(([c, b]) => {
        const g = window.__NEON.scene.getScene('Game');
        return g && g.player && g.character.id === c && g.biomeMap && g.biomeMap.id === b
            && g.waveState === 'active' && g.runTime > 100 && window.__NEON.scene.isActive('Game');
    }, [hero, map], { timeout: 15_000 });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const p of g.players) p.invincibleUntil = Infinity;
    });
}

/** A rusher with lots of HP at dx px from Player 1 (same floor), colliding like a wave spawn. */
async function spawnRusher(page, dx, { hp = 50, dy = 0 } = {}) {
    return page.evaluate(async ([offset, life, rise]) => {
        const { RusherEnemy } = await import('/src/enemy.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player.sprite;
        const e = new RusherEnemy(g, p.x + offset, p.y + rise);
        e.hp = life;
        g.physics.add.collider(e.sprite, g.solidPlatforms);
        g.physics.add.collider(e.sprite, g.oneWayPlatforms);
        g.enemies.push(e);
        (window.__nkEnemies = window.__nkEnemies || []).push(e);
        return window.__nkEnemies.length - 1;
    }, [dx, hp, dy]);
}

/** Removes every enemy (wave spawns included) so a check starts from an empty arena. */
async function clearEnemies(page) {
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const e of g.enemies) { e.dead = true; if (e.cleanup) e.cleanup(); if (e.skin) e.skin.destroy(); }
        g.enemies = [];
        for (const b of g.bullets) b.destroy();
        g.bullets = [];
        window.__nkEnemies = [];
    });
}

/** Waits until the Game's world clock (runTime) has moved `ms` further. */
async function waitRun(page, ms) {
    const t0 = await page.evaluate(() => window.__NEON.scene.getScene('Game').runTime);
    await page.waitForFunction((t) => window.__NEON.scene.getScene('Game').runTime >= t, t0 + ms, { timeout: 15_000 });
}

/** Holds a key for a few frames (a bare press can fall between two game frames). */
async function tap(page, key) {
    await page.keyboard.down(key);
    await page.waitForTimeout(60);
    await page.keyboard.up(key);
}


const anim = (page, slot = 0) => page.evaluate((i) => {
    const s = window.__NEON.scene.getScene('Game').players[i].skin.sprite;
    return { key: s.anims.currentAnim ? s.anims.currentAnim.key : null, tex: s.texture.key };
}, slot);

// ---------------------------------------------------------------- data and keys (Node)

test.describe('registry (Node)', () => {
    test('new heroes, abilities, arenas and asset keys never shadow existing ones', () => {
        expect(CHARACTER_ORDER.slice(0, 4)).toEqual(OLD_HEROES);           // originals first, unchanged
        expect(CHARACTER_ORDER.slice(4, 8)).toEqual(NEW_HEROES);
        expect(MAP_ORDER.slice(0, 4)).toEqual(OLD_MAPS);
        expect(MAP_ORDER.slice(4, 8)).toEqual(NEW_MAPS);
        for (const id of OLD_HEROES) expect(CHARACTERS[id].art).toBeUndefined();   // kit heroes keep the tinted strips
        for (const id of OLD_MAPS) expect(MAPS[id].art).toBeUndefined();
        const animKeys = [];
        const assetKeys = [];
        for (const id of NEW_HEROES) {
            const a = CHARACTERS[id].art;
            expect(a.sheet).toMatch(/^nk-hero-/);
            assetKeys.push(a.sheet);
            for (const [name] of HERO_SHEET_ROWS) animKeys.push(`${a.anim}-${name}`);
            expect(ABILITIES[CHARACTERS[id].startingAbilityId]).toBeTruthy();
        }
        for (const id of NEW_MAPS) {
            const art = MAPS[id].art;
            expect(art.layers.length).toBeGreaterThanOrEqual(3);
            for (const l of art.layers) assetKeys.push(l.key);
            assetKeys.push(art.tiles.key);
            const factors = art.layers.map((l) => l.scrollFactor);
            expect([...factors].sort((x, y) => x - y)).toEqual(factors);    // back layers move least
            expect(BIOME_OPTIONS.some((o) => o.mapId === id)).toBe(true);
        }
        expect(new Set(animKeys).size).toBe(animKeys.length);
        expect(new Set(assetKeys).size).toBe(assetKeys.length);
        for (const k of assetKeys) expect(k.startsWith('nk-'), k).toBe(true);
        // Kit animation keys and textures are 'player-*' / 'enemy-*': no overlap.
        for (const k of animKeys) expect(/^(player|enemy)-/.test(k)).toBe(false);
        expect(new Set(MAP_ORDER).size).toBe(11);   // + Cyber Arena's 3
        expect(new Set(CHARACTER_ORDER).size).toBe(10); // + Cyber Arena's 2
    });

    test('the roster stays balanced: no new hero beats every original on HP, speed and dash together', () => {
        const s = (id) => CHARACTERS[id].stats;
        for (const id of NEW_HEROES) {
            const st = s(id);
            // A trade-off on every hero: never top on all of HP, speed and dash cooldown.
            const best = OLD_HEROES.every((o) => st.hp >= s(o).hp && st.speed >= s(o).speed && st.dashCooldown <= s(o).dashCooldown);
            expect(best, id).toBe(false);
            // Inside the originals' spread (0.8 - 1.45 HP, 0.88 - 1.25 speed).
            expect(st.hp).toBeGreaterThanOrEqual(0.8);
            expect(st.hp).toBeLessThanOrEqual(1.45);
            expect(st.speed).toBeGreaterThanOrEqual(0.88);
            expect(st.speed).toBeLessThanOrEqual(1.25);
        }
    });
});

// ---------------------------------------------------------------- assets and animations

test('assets: every new sheet, layer and tile loads (no 404); sheets slice into 8 x 8 frames of 32 px; animations play the right rows', async ({ page }) => {
    const problems = watch(page);
    await seedAllHeroes(page);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game')?.player);
    const r = await page.evaluate(async () => {
        const { CHARACTERS, HERO_SHEET_ROWS } = await import('/src/data/characters.js');
        const { MAPS } = await import('/src/data/maps.js');
        const g = window.__NEON.scene.getScene('Game');
        const heroes = {};
        for (const c of Object.values(CHARACTERS)) {
            if (!c.art) continue;
            const tex = g.textures.get(c.art.sheet);
            const src = tex.getSourceImage();
            heroes[c.id] = {
                size: [src.width, src.height], frames: tex.frameTotal - 1, // minus __BASE
                anims: HERO_SHEET_ROWS.map(([name, n], row) => {
                    const a = g.anims.get(`${c.art.anim}-${name}`);
                    return a ? [a.frames.length === n, a.frames[0].frame.name === row * c.art.columns, a.frames[0].textureKey === c.art.sheet] : null;
                }),
            };
        }
        const arenas = {};
        for (const m of Object.values(MAPS)) {
            if (!m.art) continue;
            arenas[m.id] = [...m.art.layers.map((l) => l.key), m.art.tiles.key].map((k) => g.textures.exists(k));
        }
        return { heroes, arenas };
    });
    for (const id of NEW_HEROES) {
        expect(r.heroes[id].size).toEqual([256, 256]);
        expect(r.heroes[id].frames).toBe(64);
        for (const a of r.heroes[id].anims) expect(a).toEqual([true, true, true]);
    }
    for (const id of NEW_MAPS) expect(r.arenas[id]).toEqual([true, true, true, true]);
    expect(problems).toEqual([]);
});

// ---------------------------------------------------------------- menus

test('Characters panel: all 8 heroes, the new four pick with 5-8 and show an idle preview from their own sheet', async ({ page }) => {
    const problems = watch(page);
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true }));
    await seedAllHeroes(page);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').heroBtn);
    await page.keyboard.press('k');
    const panel = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return m.charPanel.cards.map((c) => ({
            id: c.id, state: c.state.text,
            preview: c.preview ? { tex: c.preview.texture.key, anim: c.preview.anims.currentAnim && c.preview.anims.currentAnim.key, playing: c.preview.anims.isPlaying, visible: c.preview.visible } : null,
        }));
    });
    expect(panel.map((c) => c.id)).toEqual([...OLD_HEROES, ...NEW_HEROES, 'SWORDSMAN', 'CYBER_NINJA']);
    // Kit heroes preview the kit idle strip (tinted like in a run).
    for (const c of panel.slice(0, 4)) expect(c.preview).toEqual({ tex: 'player-idle-sheet', anim: 'player-idle', playing: true, visible: true });
    for (const c of panel.slice(4, 8)) {
        const art = CHARACTERS[c.id].art;
        expect(c.preview).toEqual({ tex: art.sheet, anim: `${art.anim}-idle`, playing: true, visible: true });
        expect(c.state).toBe('SELECT');
    }
    for (const [key, id] of [['5', 'PHANTOM'], ['6', 'VOLT'], ['7', 'RAZE'], ['8', 'WRAITH']]) {
        await page.keyboard.press(key);
        const s = await page.evaluate(() => {
            const m = window.__NEON.scene.getScene('MenuScene');
            return { label: m.heroLabel.text, states: m.charPanel.cards.map((c) => c.state.text) };
        });
        expect(s.label).toBe(`HERO · ${CHARACTERS[id].name}`);
        expect(s.states[CHARACTER_ORDER.indexOf(id)]).toBe('SELECTED');
    }
    expect(problems).toEqual([]);
});

test('Loadout: the new heroes and arenas are in the columns; a hero preview plays and the arena strip scrolls in parallax', async ({ page }) => {
    const problems = watch(page);
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true }));
    await seedAllHeroes(page);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').heroBtn);
    await page.waitForTimeout(200);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(250); // past the arm delay
    const L = () => page.evaluate(() => {
        const l = window.__NEON.scene.getScene('Loadout');
        const hp = l.heroPreview;
        return {
            sel: { ...l.selection },
            hero: hp && hp.visible ? { tex: hp.texture.key, anim: hp.anims.currentAnim && hp.anims.currentAnim.key } : null,
            arena: { mapId: l.arenaPreview.mapId, xs: l.arenaPreview.layers.map((x) => x.img.tilePositionX), n: l.arenaPreview.layers.length },
        };
    });
    // Character column: step through every hero; the new four show their preview.
    const seenHeroes = [];
    for (let i = 0; i < CHARACTER_ORDER.length; i++) {
        const s = await L();
        seenHeroes.push(s.sel.character);
        if (CHARACTERS[s.sel.character].art) { // own-sheet heroes (the new four + Cyber Arena's two)
            const art = CHARACTERS[s.sel.character].art;
            expect(s.hero).toEqual({ tex: art.sheet, anim: `${art.anim}-idle` });
        } else {
            expect(s.hero).toEqual({ tex: 'player-idle-sheet', anim: 'player-idle' }); // kit heroes: the kit idle strip
        }
        await page.keyboard.press('ArrowRight');
    }
    expect([...seenHeroes].sort()).toEqual([...CHARACTER_ORDER].sort());
    // Biome column: every new arena shows 3 layers that drift at different speeds.
    await page.keyboard.press('4');
    const seenMaps = [];
    for (let i = 0; i < BIOME_OPTIONS.length; i++) {
        const s = await L();
        const o = BIOME_OPTIONS.find((x) => x.id === s.sel.biome);
        seenMaps.push(o.id);
        if (o.mapId && MAPS[o.mapId].art) { // art arenas (the new four + Cyber Arena's three)
            expect(s.arena.mapId).toBe(o.mapId);
            expect(s.arena.n).toBe(3);
            await page.waitForTimeout(300);
            const later = await L();
            const moved = later.arena.xs.map((x, k) => x - s.arena.xs[k]);
            expect(moved.every((d) => d > 0)).toBe(true);
            expect(moved[0]).toBeLessThan(moved[2]); // the back layer drifts slower than the front (in screen px)
        } else {
            expect(s.arena.n).toBe(2); // no art: the kit backdrop (bg-far + bg-towers), tinted
        }
        await page.keyboard.press('ArrowRight');
    }
    for (const id of NEW_MAPS) expect(seenMaps).toContain(id);
    expect(problems).toEqual([]);
});

// ---------------------------------------------------------------- one wave on every new arena

for (const [i, mapId] of NEW_MAPS.entries()) {
    const hero = NEW_HEROES[i];
    test(`smoke: ${hero} on ${mapId}: parallax, tiles, ledges hold, parry, slow-mo, wave 1 -> wave 2`, async ({ page }) => {
        test.setTimeout(60_000);
        const problems = watch(page);
        await seedAllHeroes(page);
        await startBiome(page, { hero, map: mapId });
        const art = MAPS[mapId].art;
        const setup = await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            return {
                layers: g.arena.artLayers.map((l) => ({ key: (l.img.displayTexture || l.img.texture).key, sf: l.scrollFactor, visible: l.img.visible })),
                kitBackdrop: g.arena.backdrop.map((b) => b.visible),
                tiles: [...g.arena.platforms.filter((p) => p.skin).map((p) => p.skin), ...g.arena.groundSkins].map((sk) => (sk.displayTexture || sk.texture).key),
                hazards: g.biomeHazards.kinds,
                skin: g.player.skin.sprite.texture.key,
            };
        });
        expect(setup.layers.map((l) => l.key)).toEqual(art.layers.map((l) => l.key));
        expect(setup.layers.every((l) => l.visible)).toBe(true);
        expect(setup.kitBackdrop.every((v) => v === false)).toBe(true);
        expect(new Set(setup.tiles)).toEqual(new Set([art.tiles.key]));
        expect(setup.hazards).toEqual(MAPS[mapId].hazards.map((h) => h.type));
        expect(setup.skin).toBe(CHARACTERS[hero].art.sheet);

        // Parallax: after the camera moves, each layer has scrolled by its own factor.
        await clearEnemies(page);
        await page.keyboard.down('d');
        await page.waitForFunction(() => window.__NEON.scene.getScene('Game').cameras.main.scrollX > 300, null, { timeout: 10_000 });
        await page.keyboard.up('d');
        const px = await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            return { cam: g.cameras.main.scrollX, layers: g.arena.artLayers.map((l) => l.img.tilePositionX * l.scale) };
        });
        // Within 2 px (the camera lerps on after the frame that set the offsets), and the
        // back layers scroll less than the front ones.
        art.layers.forEach((l, k) => expect(Math.abs(px.layers[k] - px.cam * l.scrollFactor)).toBeLessThan(2));
        expect(px.layers[0]).toBeLessThan(px.layers[1]);
        expect(px.layers[1]).toBeLessThan(px.layers[2]);

        // Ledges hold the hero: dropped just above the first raised ledge, it lands on it.
        const ledge = await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            const p = g.arena.platforms.find((q) => !q.move);
            g.player.sprite.body.reset((p.left + p.right) / 2, p.top - 60);
            return p.top;
        });
        await waitRun(page, 700);
        const stood = await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            const b = g.player.sprite.body;
            return { bottom: b.bottom, down: b.blocked.down || b.touching.down };
        });
        expect(stood.down).toBe(true);
        expect(Math.abs(stood.bottom - ledge)).toBeLessThan(3);

        // Parry: a shot at the hero, cut while it is in reach, flies back.
        await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            g.player.sprite.body.reset(400, 600);
        });
        await waitRun(page, 300);
        const parry = await page.evaluate(async () => {
            const { Bullet } = await import('/src/bullet.js');
            const { CONFIG } = await import('/src/config.js');
            const g = window.__NEON.scene.getScene('Game');
            const pl = g.player;
            pl.facing = 1;
            const b = new Bullet(g, pl.sprite.x + 46, pl.sprite.y, -CONFIG.BULLET_SPEED * 0.2, 0);
            g.bullets.push(b);
            window.__nkShot = b;
            window.__nkParries = 0;
            g.hooks.on('onParry', () => { window.__nkParries += 1; });
            return true;
        });
        expect(parry).toBe(true);
        await tap(page, 'j');
        await page.waitForFunction(() => window.__nkShot.deflected === true, null, { timeout: 3000 });
        expect(await page.evaluate(() => window.__nkParries)).toBeGreaterThanOrEqual(1);

        // Slow-mo through the time controller: world time scale changes, then returns. (Right
        // after the parry the world sits in hit-stop, paused rather than slowed: wait it out.)
        const want = await page.evaluate(async () => 1 / (await import('/src/config.js')).CONFIG.WORLD_TIMESCALE);
        await page.keyboard.down('e');
        await page.waitForFunction((w) => {
            const g = window.__NEON.scene.getScene('Game');
            const tc = g.timeController;
            return tc.slowmoActive && !tc.isInHitstop() && Math.abs(g.physics.world.timeScale - w) < 1e-9;
        }, want, { timeout: 3000 });
        await page.keyboard.up('e');
        await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').timeController.slowmoActive && window.__NEON.scene.getScene('Game').physics.world.timeScale === 1, null, { timeout: 3000 });

        // Wave progression: clear wave 1, wave 2 starts (from the arena's own table).
        await page.waitForFunction(() => {
            const g = window.__NEON.scene.getScene('Game');
            for (const e of g.enemies.slice()) if (!e.dead) { e.invincibleUntil = 0; e.hp = 1; g.hitEnemy(g.player, e, 99, { source: 'slash', combo: false }); }
            return g.currentWave >= 1 && g.waveState === 'active';
        }, null, { timeout: 30_000, polling: 250 });
        const wave = await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            return { index: g.biomeWave.index, total: g.biomeWave.total, warden: g.biomeWave.warden };
        });
        expect(wave).toEqual({ index: 1, total: 30, warden: false });
        expect(problems).toEqual([]);
    });
}

// ---------------------------------------------------------------- every hero's kit on one arena

test('rotation on Skyrail: idle / run / slash / dash play from each new hero\'s own sheet', async ({ page }) => {
    test.setTimeout(90_000);
    const problems = watch(page);
    await seedAllHeroes(page);
    for (const hero of NEW_HEROES) {
        await startBiome(page, { hero, map: 'SKYRAIL_ROOFTOP' });
        await clearEnemies(page);
        const a = CHARACTERS[hero].art.anim;
        await waitRun(page, 300);
        expect(await anim(page)).toEqual({ key: `${a}-idle`, tex: CHARACTERS[hero].art.sheet });
        await page.keyboard.down('d');
        await page.waitForFunction((k) => window.__NEON.scene.getScene('Game').player.skin.sprite.anims.currentAnim.key === k, `${a}-run`, { timeout: 3000 });
        await page.keyboard.up('d');
        await waitRun(page, 400);
        await tap(page, 'j');
        await page.waitForFunction((k) => window.__NEON.scene.getScene('Game').player.skin.sprite.anims.currentAnim.key === k, `${a}-slash`, { timeout: 3000 });
        await waitRun(page, 500);
        await tap(page, 'Shift');
        await page.waitForFunction((k) => window.__NEON.scene.getScene('Game').player.skin.sprite.anims.currentAnim.key === k, `${a}-dash`, { timeout: 3000 });
    }
    expect(problems).toEqual([]);
});

test('VOID STEP (Phantom): blinks forward with i-frames and cuts every enemy on the path; NIGHTFALL refunds on a kill', async ({ page }) => {
    const problems = watch(page);
    await seedAllHeroes(page);
    await startBiome(page, { hero: 'PHANTOM', map: 'SKYRAIL_ROOFTOP' });
    await clearEnemies(page);
    await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); g.player.sprite.body.reset(400, 640); g.player.facing = 1; g.player.invincibleUntil = 0; });
    await waitRun(page, 300);
    await spawnRusher(page, 90, { hp: 1 });
    await spawnRusher(page, 170, { hp: 50 });
    const r = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const x0 = p.sprite.x;
        const hp = window.__nkEnemies.map((e) => e.hp);
        const fired = p.abilityCtl.tryActivate();
        return { fired, moved: p.sprite.x - x0, iframes: p.invincibleUntil > performance.now() + 300, hpBefore: hp,
            hpAfter: window.__nkEnemies.map((e) => (e.dead ? 0 : e.hp)), cd: p.abilities.remaining('ability') };
    });
    expect(r.fired).toBe(true);
    expect(r.moved).toBeGreaterThan(200);
    expect(r.iframes).toBe(true);
    expect(r.hpAfter[0]).toBe(0);                       // killed on the path
    expect(r.hpAfter[1]).toBeLessThan(r.hpBefore[1]);   // cut on the path
    // NIGHTFALL: that kill came within 1.5 s of the step, so half the 6 s cooldown came back.
    expect(r.cd).toBeLessThanOrEqual(ABILITIES.VOID_STEP.cooldownSec * 1000 * 0.5 + 50);
    expect(problems).toEqual([]);
});

test('THUNDER STRIKE (Volt): charges, then hits the nearest enemy ahead and chains, stunning each; STATIC CHARGE arcs every 4th slash', async ({ page }) => {
    const problems = watch(page);
    await seedAllHeroes(page);
    await startBiome(page, { hero: 'VOLT', map: 'SKYRAIL_ROOFTOP' });
    await clearEnemies(page);
    await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); g.player.sprite.body.reset(400, 640); g.player.facing = 1; });
    await waitRun(page, 300);
    await spawnRusher(page, 160);
    await spawnRusher(page, 300);
    await spawnRusher(page, 450);  // 150 px past the second: reached through the chain
    const before = await page.evaluate(() => window.__nkEnemies.map((e) => e.hp));
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').player.abilityCtl.tryActivate())).toBe(true);
    // Nothing happens during the 0.4 s charge.
    expect(await page.evaluate(() => window.__nkEnemies.map((e) => e.hp))).toEqual(before);
    await waitRun(page, 500);
    const after = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return window.__nkEnemies.map((e) => ({ hp: e.hp, stunned: e.stunnedUntil > g.runTime }));
    });
    for (const [k, e] of after.entries()) {
        expect(e.hp, `enemy ${k}`).toBeLessThan(before[k]);
        expect(e.stunned, `enemy ${k}`).toBe(true);
    }
    // Static Charge: 4 slash hits -> 1 arc onto another enemy.
    const arc = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const [a] = window.__nkEnemies;
        g.lastStaticArc = null;
        for (let i = 0; i < 4; i++) g.hooks.emit('onHit', { player: g.player, enemy: a, damage: 1, source: 'slash', comboStep: 0, result: 'hit' });
        return g.lastStaticArc ? { from: g.lastStaticArc.from === a, to: window.__nkEnemies.indexOf(g.lastStaticArc.to) } : null;
    });
    expect(arc).not.toBeNull();
    expect(arc.from).toBe(true);
    expect(arc.to).toBeGreaterThan(0);
    expect(problems).toEqual([]);
});

test('CLUSTER CHARGE (Raze): 3 charges stick, a second press detonates them; their tweens are killed before they go; BLAST STEP mines burst', async ({ page }) => {
    const problems = watch(page);
    await seedAllHeroes(page);
    await startBiome(page, { hero: 'RAZE', map: 'SKYRAIL_ROOFTOP' });
    await clearEnemies(page);
    await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); g.player.sprite.body.reset(400, 640); g.player.facing = 1; });
    await waitRun(page, 300);
    await spawnRusher(page, 150);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').player.abilityCtl.tryActivate())).toBe(true);
    const thrown = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__nkCharges = g.player.abilityCtl.active.state.charges.map((c) => c.g);
        return { n: window.__nkCharges.length, tweens: window.__nkCharges.map((o) => g.tweens.getTweensOf(o).length) };
    });
    expect(thrown.n).toBe(3);
    expect(thrown.tweens.every((t) => t > 0)).toBe(true);
    // Too early: the second press is ignored until a charge is armed.
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').player.abilityCtl.tryActivate())).toBe(false);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').player.abilityCtl.active.state.charges.every((c) => c.stuck), null, { timeout: 5000 });
    const hp0 = await page.evaluate(() => window.__nkEnemies[0].hp);
    const det = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const fired = g.player.abilityCtl.tryActivate();
        return {
            fired, active: !!g.player.abilityCtl.active,
            gone: window.__nkCharges.map((o) => !o.active), tweens: window.__nkCharges.map((o) => g.tweens.getTweensOf(o).length),
            hp: window.__nkEnemies[0].hp,
        };
    });
    expect(det.fired).toBe(true);
    expect(det.active).toBe(false);
    expect(det.gone).toEqual([true, true, true]);
    expect(det.tweens).toEqual([0, 0, 0]);
    expect(det.hp).toBeLessThan(hp0);
    // BLAST STEP: a dash drops a mine that bursts 0.6 s later, then leaves nothing behind.
    await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); g.hooks.emit('onDash', { player: g.player }); });
    const mine = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__nkMine = g.emberMines[0].g;
        return { n: g.emberMines.length, tweens: g.tweens.getTweensOf(window.__nkMine).length };
    });
    expect(mine).toEqual({ n: 1, tweens: 1 });
    await waitRun(page, 800);
    expect(await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { n: g.emberMines.length, active: window.__nkMine.active, tweens: g.tweens.getTweensOf(window.__nkMine).length };
    })).toEqual({ n: 0, active: false, tweens: 0 });
    expect(problems).toEqual([]);
});

test('PHASE SHOT (Wraith): passes through the arena wall and every enemy, and parries enemy shots back; SPECTRAL ECHO doubles them', async ({ page }) => {
    const problems = watch(page);
    await seedAllHeroes(page);
    await startBiome(page, { hero: 'WRAITH', map: 'SKYRAIL_ROOFTOP' });
    await clearEnemies(page);
    // Face the left wall from close by: a solid (x 0-24) between the hero and the world edge.
    await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); g.player.sprite.body.reset(260, 640); g.player.facing = -1; });
    await waitRun(page, 300);
    await spawnRusher(page, -110);
    const shot = await page.evaluate(async () => {
        const { Bullet } = await import('/src/bullet.js');
        const g = window.__NEON.scene.getScene('Game');
        const pl = g.player;
        // An enemy shot crossing the bolt's path.
        const b = new Bullet(g, pl.sprite.x - 160, pl.sprite.y - 4, 0, 0);
        g.bullets.push(b);
        window.__nkShot = b;
        window.__nkParries = 0;
        g.hooks.on('onParry', () => { window.__nkParries += 1; });
        window.__nkMinX = Infinity;
        const hp = window.__nkEnemies[0].hp;
        const fired = pl.abilityCtl.tryActivate();
        window.__nkBolt = pl.abilityCtl.active.state.bolt;
        return { fired, hp };
    });
    expect(shot.fired).toBe(true);
    await page.waitForFunction(() => {
        const b = window.__nkBolt;
        window.__nkMinX = Math.min(window.__nkMinX, b.x);
        return b.x < 0 || b.travelled >= 1100;
    }, null, { timeout: 5000, polling: 'raf' });
    const r = await page.evaluate(() => ({
        minX: window.__nkMinX, hp: window.__nkEnemies[0].hp, deflected: window.__nkShot.deflected,
        mult: window.__nkShot.damageMult, parries: window.__nkParries,
    }));
    expect(r.minX).toBeLessThan(12);               // went through the wall at x 0-24
    expect(r.hp).toBeLessThan(shot.hp);            // and through the enemy
    expect(r.deflected).toBe(true);                // the enemy shot it met was parried back
    expect(r.parries).toBeGreaterThanOrEqual(1);
    expect(r.mult).toBe(2);                        // Spectral Echo
    expect(problems).toEqual([]);
});

// ---------------------------------------------------------------- arena hazards

test('Skyrail: billboard surge hurts above a live billboard only; slick floor makes a dash slide', async ({ page }) => {
    const problems = watch(page);
    await seedAllHeroes(page);
    await startBiome(page, { hero: 'PHANTOM', map: 'SKYRAIL_ROOFTOP' });
    await clearEnemies(page);
    const h = MAPS.SKYRAIL_ROOFTOP.hazards[0];
    const r = await page.evaluate(([off, warn]) => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.invincibleUntil = 0;
        const board = g.biomeHazards.items.find((it) => it.kind === 'surge');
        p.sprite.body.reset(board.b.x, board.g.y);
        p.sprite.body.setAllowGravity(false);
        const hp0 = p.hp;
        g.biomeHazards.time = off + 10;               // warn: no damage
        g.biomeHazards.update(1);
        const afterWarn = p.hp;
        g.biomeHazards.time = off + warn + 10;        // live
        g.biomeHazards.update(1);
        p.sprite.body.setAllowGravity(true);
        return { hp0, afterWarn, afterLive: p.hp };
    }, [h.offMs, h.warnMs]);
    expect(r.afterWarn).toBe(r.hp0);
    expect(r.afterLive).toBe(r.hp0 - h.damage);
    // Slick floor: a dash ending on it keeps sliding; on normal floor it stops dead.
    const slide = async (x) => {
        await page.evaluate((px) => {
            const g = window.__NEON.scene.getScene('Game');
            g.player.invincibleUntil = Infinity;
            g.player.sprite.body.reset(px, 650);
            g.player.facing = 1;
        }, x);
        await waitRun(page, 400);
        await tap(page, 'Shift');
        await page.waitForFunction(() => window.__NEON.scene.getScene('Game').player.dashActiveTimer > 0, null, { timeout: 2000 });
        await page.waitForFunction(() => window.__NEON.scene.getScene('Game').player.dashActiveTimer <= 0, null, { timeout: 2000 });
        return page.evaluate(() => {
            const p = window.__NEON.scene.getScene('Game').player;
            return { vx: Math.abs(p.sprite.body.velocity.x), traction: p.traction };
        });
    };
    const slick = await slide(720);
    expect(slick.traction).toBeCloseTo(0.2);
    expect(slick.vx).toBeGreaterThan(150);
    const dry = await slide(420);
    expect(dry.traction).toBe(1);
    expect(dry.vx).toBeLessThan(5);
    expect(problems).toEqual([]);
});

test('Reactor Core: an energy beam warns, then hurts a hero inside it while live', async ({ page }) => {
    const problems = watch(page);
    await seedAllHeroes(page);
    await startBiome(page, { hero: 'VOLT', map: 'REACTOR_CORE' });
    await clearEnemies(page);
    const h = MAPS.REACTOR_CORE.hazards[0];
    const r = await page.evaluate(([off, warn]) => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.invincibleUntil = 0;
        const beam = g.biomeHazards.items.find((it) => it.kind === 'beam' && it.b.offsetMs === 0);
        p.sprite.body.reset((beam.b.x0 + beam.b.x1) / 2, beam.b.y);
        p.sprite.body.setAllowGravity(false);
        const hp0 = p.hp;
        g.biomeHazards.time = off + 10;
        g.biomeHazards.update(1);
        const warnAlpha = beam.g.alpha;
        const afterWarn = p.hp;
        g.biomeHazards.time = off + warn + 10;
        g.biomeHazards.update(1);
        p.sprite.body.setAllowGravity(true);
        return { hp0, afterWarn, afterLive: p.hp, warnAlpha, liveAlpha: beam.g.alpha };
    }, [h.offMs, h.warnMs]);
    expect(r.afterWarn).toBe(r.hp0);
    expect(r.warnAlpha).toBeGreaterThan(0);
    expect(r.afterLive).toBe(r.hp0 - h.damage);
    expect(r.liveAlpha).toBeGreaterThan(0.5);
    expect(problems).toEqual([]);
});

test('Data Spire: an EMP pulse jams abilities (HUD shows JAMMED), then they work again', async ({ page }) => {
    const problems = watch(page);
    await seedAllHeroes(page);
    await startBiome(page, { hero: 'RAZE', ability: 'VOID_STEP', map: 'DATA_SPIRE' });
    await clearEnemies(page);
    const h = MAPS.DATA_SPIRE.hazards[0];
    const jam = await page.evaluate(([period, jamMs]) => {
        const g = window.__NEON.scene.getScene('Game');
        g.biomeHazards.time = period - jamMs + 50;     // inside the jam
        g.biomeHazards.update(1);
        const ui = window.__NEON.scene.getScene('UI');
        ui.updateAbilityRing();
        return { jammed: g.biomeHazards.abilitiesJammed(), fired: g.player.abilityCtl.tryActivate(), hud: ui.abilityRing.jam.visible };
    }, [h.periodMs, h.jamMs]);
    expect(jam).toEqual({ jammed: true, fired: false, hud: true });
    const free = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.biomeHazards.time = 100;                     // early in the cycle: no pulse
        g.biomeHazards.update(1);
        const ui = window.__NEON.scene.getScene('UI');
        ui.updateAbilityRing();
        return { jammed: g.biomeHazards.abilitiesJammed(), fired: g.player.abilityCtl.tryActivate(), hud: ui.abilityRing.jam.visible };
    });
    expect(free).toEqual({ jammed: false, fired: true, hud: false });
    expect(problems).toEqual([]);
});

test('Junkyard: a toxic puddle poisons (ticks without knockback, lingers after leaving); scrap cover stops shots and breaks after 3 cuts with no tween left', async ({ page }) => {
    test.setTimeout(60_000);
    const problems = watch(page);
    await seedAllHeroes(page);
    await startBiome(page, { hero: 'WRAITH', map: 'JUNKYARD_SLUMS' });
    await clearEnemies(page);
    const tox = MAPS.JUNKYARD_SLUMS.hazards[0];
    // Poison: stand in the first puddle, then step out; damage keeps ticking for lingerMs.
    const [x0, x1] = tox.segments[0];
    await page.evaluate((x) => { const g = window.__NEON.scene.getScene('Game'); g.player.invincibleUntil = 0; g.player.sprite.body.reset(x, 650); }, (x0 + x1) / 2);
    await page.waitForFunction(() => { const g = window.__NEON.scene.getScene('Game'); return g.biomeHazards.poisoned(g.player); }, null, { timeout: 3000 });
    const hp0 = await page.evaluate(() => window.__NEON.scene.getScene('Game').player.hp);
    await page.evaluate((x) => { window.__NEON.scene.getScene('Game').player.sprite.body.reset(x, 650); }, x0 - 120);
    await waitRun(page, tox.tickMs * 2 + 100);
    const mid = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { hp: g.player.hp, poisoned: g.biomeHazards.poisoned(g.player), vx: g.player.sprite.body.velocity.x };
    });
    expect(mid.poisoned).toBe(true);
    expect(mid.hp).toBeLessThan(hp0);
    expect(Math.abs(mid.vx)).toBeLessThan(5);       // no knockback from the ticks
    await waitRun(page, tox.lingerMs + 200);
    expect(await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); return g.biomeHazards.poisoned(g.player); })).toBe(false);

    // Scrap cover: an enemy shot stops on it (and chips it), then 2 more cuts break it.
    // The wave keeps spawning gunners, so stray shots are cleared right before each step
    // and the cuts run in one synchronous step (no frame for another shot to land).
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = Infinity; });
    await clearEnemies(page);
    const cover = await page.evaluate(async () => {
        const { Bullet } = await import('/src/bullet.js');
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const it = g.biomeHazards.items.find((x) => x.kind === 'scrap');
        window.__nkScrap = it;
        g.player.sprite.body.reset(it.x - 70, 650);
        g.player.facing = 1;
        // Fired from just past the pile's right edge, toward the hero behind it.
        const b = new Bullet(g, it.x + it.w / 2 + 4, it.y, -CONFIG.BULLET_SPEED, 0);
        g.bullets.push(b);
        window.__nkShot = b;
        return { hp: it.hp };
    });
    await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').bullets.includes(window.__nkShot), null, { timeout: 3000 });
    const chipped = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { hp: window.__nkScrap.hp, playerX: g.player.sprite.x, scrapX: window.__nkScrap.x };
    });
    expect(chipped.hp).toBe(cover.hp - 1);         // the shot ended on the cover, not the hero
    expect(chipped.playerX).toBeLessThan(chipped.scrapX);
    const cuts = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const it = window.__nkScrap;
        for (const b of g.bullets) b.destroy();
        g.bullets = [];
        it.hp = 2;                                 // as the shot left it (asserted above)
        const r = { x: it.x - 30, y: it.y - 20, w: 60, h: 40 };
        const n1 = g.biomeHazards.hitRect(r, new Set());
        const flash = g.tweens.getTweensOf(it.g).length; // the hit flash runs on its own tween
        const n2 = g.biomeHazards.hitRect(r, new Set());
        return { n1, flash, n2, broken: it.broken, active: it.g.active, tweens: g.tweens.getTweensOf(it.g).length, again: g.biomeHazards.hitRect(r, new Set()) };
    });
    expect(cuts).toEqual({ n1: 1, flash: 1, n2: 1, broken: true, active: false, tweens: 0, again: 0 });
    expect(problems).toEqual([]);
});

test('Junkyard: no neon-magenta block sits behind the HUD bars at the start of a run (the old sign looked like a UI glitch)', async ({ page }) => {
    const problems = watch(page);
    await seedAllHeroes(page);
    await startBiome(page, { hero: 'WRAITH', map: 'JUNKYARD_SLUMS' });
    const hits = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        // HUD band: the bars, the ability ring and its label (screen px).
        const band = { x0: 0, x1: 700, y0: 0, y1: 240 };
        let count = 0;
        for (const l of g.arena.artLayers) {
            const src = l.img.displayTexture.getSourceImage();
            const c = document.createElement('canvas');
            c.width = src.width;
            c.height = src.height;
            const ctx = c.getContext('2d');
            ctx.drawImage(src, 0, 0);
            const px = ctx.getImageData(0, 0, src.width, src.height).data;
            for (let sy = band.y0; sy < band.y1; sy += 3) {
                for (let sx = band.x0; sx < band.x1; sx += 3) {
                    const x = Math.floor(((sx / l.scale + l.img.tilePositionX) % src.width + src.width) % src.width);
                    const y = Math.floor(sy / l.scale + l.img.tilePositionY);
                    if (y < 0 || y >= src.height) continue;
                    const i = (y * src.width + x) * 4;
                    const [r, gg, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
                    if (a > 0 && r > 200 && gg < 110 && b > 120) count++; // the sign's magenta
                }
            }
        }
        return count;
    });
    expect(hits).toBe(0);
    expect(problems).toEqual([]);
});

// ---------------------------------------------------------------- co-op

test('co-op: two different new heroes, each on its own sheet and ability, both controllable', async ({ page }) => {
    test.setTimeout(60_000);
    const problems = watch(page);
    await page.addInitScript(() => {
        const mk = (index) => ({
            index, id: `Test Pad ${index}`, connected: true, mapping: 'standard', timestamp: 0,
            buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0],
        });
        window.__pads = [mk(0), mk(1)];
        Object.defineProperty(Navigator.prototype, 'getGamepads', { value() { return window.__pads.slice(); }, configurable: true });
    });
    await seedAllHeroes(page);
    await startBiome(page, { hero: 'PHANTOM', map: 'JUNKYARD_SLUMS', coop: { p2Pad: 1, p2Character: 'VOLT' } });
    await clearEnemies(page);
    const setup = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.players.map((p) => ({
            slot: p.slot, character: p.character, passive: p.passive, ability: p.abilityCtl.def.id,
            tex: p.skin.sprite.texture.key, tint: p.skin.baseTint,
        }));
    });
    expect(setup).toEqual([
        { slot: 1, character: 'PHANTOM', passive: 'NIGHTFALL', ability: 'VOID_STEP', tex: 'nk-hero-phantom', tint: null },
        { slot: 2, character: 'VOLT', passive: 'STATIC_CHARGE', ability: 'THUNDER_STRIKE', tex: 'nk-hero-volt', tint: null },
    ]);
    const xs = () => page.evaluate(() => window.__NEON.scene.getScene('Game').players.map((p) => p.sprite.x));
    await waitRun(page, 300);
    // Keyboard moves Player 1 only.
    let before = await xs();
    await page.keyboard.down('d');
    await page.waitForTimeout(300);
    await page.keyboard.up('d');
    await page.waitForTimeout(250);
    let after = await xs();
    expect(after[0]).toBeGreaterThan(before[0] + 30);
    expect(Math.abs(after[1] - before[1])).toBeLessThan(6);
    // Controller 2 moves Player 2 only, and its Y fires Volt's ability.
    before = after;
    await page.evaluate(() => { window.__pads[1].axes[0] = 1; });
    await page.waitForTimeout(300);
    await page.evaluate(() => { window.__pads[1].axes[0] = 0; });
    await page.waitForTimeout(250);
    after = await xs();
    expect(after[1]).toBeGreaterThan(before[1] + 30);
    expect(Math.abs(after[0] - before[0])).toBeLessThan(6);
    await page.evaluate(() => { window.__pads[1].buttons[3] = { pressed: true, touched: true, value: 1 }; });
    await page.waitForFunction(() => !!window.__NEON.scene.getScene('Game').players[1].abilityCtl.active, null, { timeout: 3000 });
    await page.evaluate(() => { window.__pads[1].buttons[3] = { pressed: false, touched: false, value: 0 }; });
    expect(await anim(page, 1)).toMatchObject({ tex: 'nk-hero-volt' });
    expect(problems).toEqual([]);
});
