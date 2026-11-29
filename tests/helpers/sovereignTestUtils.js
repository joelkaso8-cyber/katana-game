// Node-side harness for the Neon Sovereign expansion tests. It runs the REAL systems
// (EnemySystem, CombatSystem, ProjectileSystem, SovereignAbilitySystem, SovereignPlayer with
// PixelArtFactory art, MetaSave, Armory) against a minimal fake scene: chainable no-op display
// objects, an in-memory texture manager that keeps every drawn pixel, a capped pool manager that
// recycles objects like a Phaser Group, and in-memory localStorage. No Phaser, no browser.
import { SOV } from '../../src/data/sovereign.js';
import { PlayerStats } from '../../src/systems/PlayerStats.js';
import { SovereignPlayer } from '../../src/systems/SovereignPlayer.js';
import { EnemySystem } from '../../src/systems/EnemySystem.js';
import { CombatSystem } from '../../src/systems/CombatSystem.js';
import { ProjectileSystem } from '../../src/systems/ProjectileSystem.js';
import { SovereignAbilitySystem } from '../../src/systems/SovereignAbilitySystem.js';
import { MetaSave, META_KEY, defaultMeta } from '../../src/systems/MetaSave.js';
import { Armory, styleForKey, nextUnlockText } from '../../src/systems/Armory.js';
import { ARMORY_UPGRADES, ARMORY_MAX_LEVEL } from '../../src/data/armory.js';
import { STYLE_ORDER } from '../../src/data/katanaStyles.js';
import { playerKey } from '../../src/systems/PixelArtFactory.js';
import { createRng } from '../../src/systems/Rng.js';

// ----- localStorage (MetaSave reads window.localStorage) -----

const store = new Map();
const memoryStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => store.clear(),
};
if (typeof globalThis.window === 'undefined') globalThis.window = { localStorage: memoryStorage };
else if (!globalThis.window.localStorage) globalThis.window.localStorage = memoryStorage;

/** Empties the in-memory localStorage (a fresh install). */
export function resetStorage() { memoryStorage.clear(); }
/** Writes a raw string under the MetaSave key (corrupt-save tests). */
export function writeRawSave(raw) { memoryStorage.setItem(META_KEY, raw); }

// ----- Fake display objects -----

/** Graphics-like object: every method is a chainable no-op. */
function chainProxy() {
    const p = new Proxy(function () {}, { get: (t, k) => (k === 'scene' ? null : () => p), apply: () => p });
    return p;
}

class FakeSprite {
    constructor(scene, x, y, key) {
        this.scene = scene;
        this.x = x;
        this.y = y;
        this.active = true;
        this.visible = true;
        this.scaleX = 1;
        this.scaleY = 1;
        this.alpha = 1;
        this.flipX = false;
        this.texture = { key };
        this.frame = this.frameFor(key);
        this.anims = { currentAnim: null, stop: () => { this.anims.currentAnim = null; } };
    }
    frameFor(key) {
        const t = this.scene.textures.get(key);
        const f = t && t.frames[0];
        return { name: 0, width: f ? f.width : 32, height: f ? f.height : 32 };
    }
    /** ms of stun left (sim clock), like the HUD would read it. */
    get stunMs() { return Math.max(0, (this.stunUntil || 0) - this.scene.simNow); }
    setTexture(key) { this.texture = { key }; this.frame = this.frameFor(key); return this; }
    setPosition(x, y) { this.x = x; this.y = y; return this; }
    setScale(x, y = x) { this.scaleX = x; this.scaleY = y; return this; }
    setAlpha(a) { this.alpha = a; return this; }
    setFlipX(f) { this.flipX = f; return this; }
    setActive(v) { this.active = v; return this; }
    setVisible(v) { this.visible = v; return this; }
    play(cfg) { this.anims.currentAnim = { key: typeof cfg === 'string' ? cfg : cfg.key }; return this; }
    chain() { return this; }
    once() { return this; }
    destroy() { this.scene = null; }
    setDepth() { return this; }
    setTint() { return this; }
    setTintFill() { return this; }
    clearTint() { return this; }
    setRotation() { return this; }
    setBlendMode() { return this; }
    setOrigin() { return this; }
}

/** Texture manager that keeps the pixels PixelArtFactory draws (createCanvas -> ImageData). */
function makeTextures() {
    const map = new Map();
    return {
        exists: (k) => map.has(k),
        get: (k) => map.get(k),
        createCanvas(key, w, h) {
            const tex = {
                key, w, h, frames: {}, img: null,
                getContext: () => ({
                    createImageData: (W, H) => ({ width: W, height: H, data: new Uint8ClampedArray(W * H * 4) }),
                    putImageData: (img) => { tex.img = img; },
                }),
                add(name, src, x, y, fw, fh) { tex.frames[name] = { x, y, width: fw, height: fh }; },
                refresh() {},
            };
            map.set(key, tex);
            return tex;
        },
    };
}

function makeAnims(textures) {
    const anims = new Set();
    return {
        textureManager: textures,
        exists: (k) => anims.has(k),
        create: (cfg) => { anims.add(cfg.key); },
        generateFrameNumbers: (key, { start, end }) => Array.from({ length: end - start + 1 }, (_, i) => ({ key, frame: start + i })),
    };
}

/** Capped pools that recycle released objects first, like Phaser Groups with maxSize. */
class FakePools {
    constructor(scene) {
        this.scene = scene;
        this.pools = Object.fromEntries(Object.entries(SOV.POOL_CAPS).map(([k]) => [k, []]));
    }
    get(name, key, x, y) {
        const pool = this.pools[name];
        let o = pool.find((p) => !p.active);
        if (!o) {
            if (pool.length >= SOV.POOL_CAPS[name]) return null;
            o = new FakeSprite(this.scene, x, y, key);
            pool.push(o);
        }
        return o.setActive(true).setVisible(true).setTexture(key).setPosition(x, y).setAlpha(1).setScale(1);
    }
    release(name, o) { o.setActive(false).setVisible(false); }
    count(name) { return this.pools[name].filter((p) => p.active).length; }
}

class Emitter {
    constructor() { this.h = new Map(); }
    on(n, fn, ctx) { (this.h.get(n) || this.h.set(n, []).get(n)).push({ fn, ctx }); return this; }
    once(n, fn, ctx) { const w = (...a) => { this.off(n, w); fn.apply(ctx, a); }; return this.on(n, w); }
    off(n, fn) { if (!fn) this.h.delete(n); else this.h.set(n, (this.h.get(n) || []).filter((x) => x.fn !== fn)); return this; }
    emit(n, ...a) { for (const { fn, ctx } of [...(this.h.get(n) || [])]) fn.apply(ctx, a); return true; }
}

const noop = () => {};
let currentScene = null;

/**
 * A fake SovGame with the real EnemySystem, ProjectileSystem and CombatSystem. The player is a
 * stand-in until makePlayer() puts a real SovereignPlayer in. opts.seed pins scene.rng.
 */
export function makeScene({ seed = 1234 } = {}) {
    const textures = makeTextures();
    const scene = {
        simNow: 0, runSeed: seed, rng: createRng(seed), textures, anims: makeAnims(textures),
        events: new Emitter(),
        add: {
            sprite: (x, y, key) => new FakeSprite(scene, x, y, key),
            graphics: () => chainProxy(),
        },
        stats: { kills: 0, elitesKilled: 0, bossesKilled: 0, miniBossesKilled: 0, hits: 0, crits: 0, dashHits: 0, cores: 0, bonusScore: 0 },
        juice: { shake: noop, rumble: noop, hitstop: noop, addEnergy: noop },
        fx: { burst: noop, ring: noop, afterimage: noop, arc: noop, spawn: noop },
        splatter: { splat: noop },
        combo: { addKill: noop, rank: () => null },
        audioSys: new Proxy({}, { get: () => noop }),
        shrines: null,
        input_: null,
        onPlayerDeath: noop,
    };
    scene.pools = new FakePools(scene);
    scene.enemies = new EnemySystem(scene, scene.pools);
    scene.projectiles = new ProjectileSystem(scene, scene.pools);
    scene.combat = new CombatSystem(scene);
    scene.player = standInPlayer(scene);
    currentScene = scene;
    return scene;
}

/** A target the enemies can chase when no real player was made (perf runs). */
function standInPlayer(scene) {
    return {
        scene, x: 600, y: 400, r: SOV.PLAYER_RADIUS, aim: 0, pNow: 0, dead: false, invulnUntil: 0, stats: new PlayerStats(),
        takeDamage: () => true, knock: noop, takeRiposteCrit: () => false,
    };
}

/** A real SovereignPlayer (real 64x64 art) with the hero / weapon / ability loadout applied. */
export function makePlayer({ heroId = 'kairo', abilityId = 'phase_blink', styleId = 'neon_katana', upgrades = {}, x = 0, y = 0, scene = currentScene || makeScene() } = {}) {
    const meta = { upgrades, selectedStyle: styleId, selectedHero: heroId, selectedAbility: abilityId };
    const stats = new PlayerStats().applyMeta(meta);
    const p = new SovereignPlayer(scene, x, y, stats);
    scene.player = p;
    return p;
}

/** An enemy spawned through the real EnemySystem at wave 0 (base, unscaled HP). 'boss' = a full boss. */
export function makeEnemy(type, { x = 0, y = 0, hp, wave = 0, scene = currentScene || makeScene(), ...extra } = {}) {
    if (type === 'boss') Object.assign(extra, { isBoss: true, r: 46 });
    if (hp !== undefined) extra.hp = hp;
    return scene.enemies.spawn(type, x, y, wave, extra);
}

export const makeEnemySystem = (scene = currentScene || makeScene()) => scene.enemies;

/** The ability system for the player's equipped ability. */
export const makeAbilitySystem = (scene = currentScene, player = scene.player) => new SovereignAbilitySystem(scene, player.stats.ability);

/**
 * Advances `system` by ms of sim time in 60 fps steps (scene clock, player clock, then
 * system.update(dt, now, target)). Returns the wall-clock ms the updates took.
 */
export function tickMs(system, ms, { fps = 60 } = {}) {
    const scene = system.scene;
    const steps = Math.max(1, Math.round((ms * fps) / 1000));
    const start = scene.simNow;
    let wall = 0;
    for (let i = 1; i <= steps; i++) {
        const now = start + (ms * i) / steps;
        const dt = (now - scene.simNow) / 1000;
        scene.simNow = now;
        if (scene.player) scene.player.pNow += dt * 1000;
        const t0 = performance.now();
        system.update(dt, now, scene.player);
        wall += performance.now() - t0;
    }
    return wall;
}

// ----- Pixel checks -----

function framesOf(player, anim) {
    const tex = player.scene.textures.get(playerKey(anim, player.art, player.hero));
    if (!tex) throw new Error(`no texture for ${anim}`);
    return Object.keys(tex.frames).map((n) => ({ tex, f: tex.frames[n] }));
}

/**
 * Brightest pixel of every frame of a player animation: max luminance x alpha, ties go to the
 * first pixel in row-major order. Returns [{ x, y, rgba: [r, g, b, a] }].
 */
export function getBrightestPixelPerFrame(player, anim) {
    return framesOf(player, anim).map(({ tex, f }) => {
        const d = tex.img.data;
        let best = -1;
        let out = null;
        for (let y = 0; y < f.height; y++) {
            for (let x = 0; x < f.width; x++) {
                const i = ((f.y + y) * tex.w + f.x + x) * 4;
                const v = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) * d[i + 3];
                if (v > best) { best = v; out = { x, y, rgba: [d[i], d[i + 1], d[i + 2], d[i + 3]] }; }
            }
        }
        return out;
    });
}

/** Idle frame 0 as a 32x32 occupancy mask (a 2x2 block is set if any pixel has alpha > 120). */
export function downscaleSilhouette32(player) {
    const [{ tex, f }] = framesOf(player, 'idle');
    const d = tex.img.data;
    const rows = Array.from({ length: 32 }, () => Array(32).fill(0));
    for (let y = 0; y < f.height; y++) {
        for (let x = 0; x < f.width; x++) {
            if (d[((f.y + y) * tex.w + f.x + x) * 4 + 3] > 120) rows[y >> 1][x >> 1] = 1;
        }
    }
    return rows.map((r) => r.join(''));
}

// ----- Meta -----

/** The Game Over retention line for a save shape; allMaxed builds a fully bought save. */
export function buildRetentionLine({ cores = 0, unlockedStyles = ['neon_katana'], upgrades = {}, allMaxed = false } = {}) {
    const d = defaultMeta();
    d.cores = cores;
    if (allMaxed) {
        d.unlockedStyles = [...STYLE_ORDER];
        for (const u of ARMORY_UPGRADES) d.upgrades[u.id] = ARMORY_MAX_LEVEL;
    } else {
        d.unlockedStyles = [...unlockedStyles];
        Object.assign(d.upgrades, upgrades);
    }
    return nextUnlockText(d);
}

/**
 * The Armory's weapon slots over a fresh MetaSave: pressKey('Z'..'V') and clickSlot(id) run the
 * same Armory.chooseStyle the scene calls (buy if needed, then select).
 */
export function createArmoryHarness({ cores = 0, unlockedStyles = ['neon_katana'] } = {}) {
    resetStorage();
    const meta = new MetaSave();
    meta.data.cores = cores;
    meta.data.unlockedStyles = [...unlockedStyles];
    const armory = new Armory(meta);
    return {
        meta, armory,
        pressKey(k) { const id = styleForKey(k); return id ? armory.chooseStyle(id) : false; },
        clickSlot(id) { return armory.chooseStyle(id); },
        get selectedStyle() { return meta.data.selectedStyle; },
        get cores() { return meta.data.cores; },
    };
}
