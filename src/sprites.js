// Pixel-art skins drawn over the physics hitboxes.
// Gameplay still runs on the invisible rectangles (same sizes as before); these
// sprites only follow them, so collisions, tests and feel are unchanged.
//
// Art: "Neon Sovereign" kit by SiriusForge (public/). 32x32 character frames
// (figure 30px tall, feet on the bottom row, facing right), a 16x16 tile and
// 480x320 background layers. Everything is scaled by a whole number so pixels
// stay square and sharp (main.js sets pixelArt: true -> nearest filtering).

import { CONFIG } from './config.js';
import { CHARACTERS as CHARACTER_DATA, CHARACTER_ORDER, HERO_SHEET_ROWS } from './data/characters.js';
import { MAPS } from './data/maps.js';
import { createEnemySprites, ENEMY_FRAMES_KEY, ENEMY_FRAMES_URL } from './art/enemySprites.js';

export const SPRITE_SCALE = 2; // 32x32 -> 64x64 on screen, figure ~60px tall
export const TILE_SCALE = 2;   // 16x16 -> 32x32 blocks
const BG_SCALE = 3;            // 480x320 -> 1440x960, cropped to the arena

// Body centre (ignoring the rifle) sits 1.5 source px left of the frame centre.
const BODY_OFFSET_X = -1.5 * SPRITE_SCALE;

const FRAME = { frameWidth: 32, frameHeight: 32 };
const TELEGRAPH_COLOR = 0xffaa22;
const HIT_FLASH_COLOR = 0xffffff;
const HIT_POSE_MS = 220;

// One-row strips from the kit. key -> [file, frameRate, repeat]
const ANIMS = {
    'player-idle':   ['sheets/player-idle.png',   6, -1],
    'player-run':    ['sheets/player-run.png',   12, -1],
    'player-jump':   ['sheets/player-jump.png',  10,  0],
    'player-fall':   ['sheets/player-fall.png',   8, -1],
    'player-attack': ['sheets/player-attack.png', 24,  0],
    'player-hit':    ['sheets/player-hit.png',   12,  0],
    'player-death':  ['sheets/player-death.png', 10,  0],
    'enemy-idle':    ['sheets/enemy-idle.png',    6, -1],
    'enemy-walk':    ['sheets/enemy-walk.png',   10, -1],
    'enemy-attack':  ['sheets/enemy-attack.png', 10,  0],
    'enemy-death':   ['sheets/enemy-death.png',  10,  0],
};
const sheetKey = (animKey) => `${animKey}-sheet`;

export function preloadSprites(scene) {
    // Served from public/ at the site root, in dev and in the built dist/.
    // Static frames stay loaded as the fallback if an animation is unavailable.
    scene.load.image('player', 'player.png');
    scene.load.image('enemy', 'enemy.png');
    scene.load.image('platform', 'platform.png');
    scene.load.image('bg-far', 'sheets/bg-far.png');
    scene.load.image('bg-towers', 'sheets/bg-towers.png');
    // Enemy / boss pixel-art frames (src/art/enemySprites.js builds the sheets from them).
    if (!scene.cache.json.exists(ENEMY_FRAMES_KEY)) scene.load.json(ENEMY_FRAMES_KEY, ENEMY_FRAMES_URL);
    for (const [key, [file]] of Object.entries(ANIMS)) {
        scene.load.spritesheet(sheetKey(key), file, FRAME);
    }
    // Heroes with their own sheet (characters.js art) and arenas with image layers
    // (maps.js art), from public/assets. Keys are nk-* so nothing shadows the kit's.
    for (const id of CHARACTER_ORDER) {
        const art = CHARACTER_DATA[id].art;
        if (art) scene.load.spritesheet(art.sheet, art.file, { frameWidth: art.frameSize, frameHeight: art.frameSize });
    }
    for (const m of Object.values(MAPS)) {
        if (!m.art) continue;
        for (const l of m.art.layers) scene.load.image(l.key, l.file);
        scene.load.image(m.art.tiles.key, m.art.tiles.file);
        for (const pr of Object.values(m.art.props || {})) scene.load.image(pr.key, pr.file);
    }
}

/** The animation key of a hero's sheet row, e.g. heroAnimKey('phantom', 'slash') = 'phantom-slash'. */
export const heroAnimKey = (anim, name) => `${anim}-${name}`;

/**
 * What a hero's menu / loadout preview plays: its own sheet's idle row, or for the
 * kit heroes (no art) the kit's idle strip with the tint they get in a run.
 */
export function heroPreview(id) {
    const c = CHARACTER_DATA[id];
    if (!c) return null;
    if (c.art) return { texture: c.art.sheet, anim: heroAnimKey(c.art.anim, 'idle'), tint: null };
    return { texture: sheetKey('player-idle'), anim: 'player-idle', tint: c.silhouette.tint };
}

/** Registers every animation once (the manager is global, so restarts reuse them). */
export function createAnimations(scene) {
    createEnemySprites(scene); // regular enemies' own sheets (src/art/enemySprites.js)
    for (const [key, [, frameRate, repeat]] of Object.entries(ANIMS)) {
        const tex = sheetKey(key);
        if (scene.anims.exists(key) || !scene.textures.exists(tex)) continue;
        scene.anims.create({
            key,
            frames: scene.anims.generateFrameNumbers(tex),
            frameRate,
            repeat,
        });
    }
    // Own-sheet heroes: one animation per sheet row (HERO_SHEET_ROWS order).
    for (const id of CHARACTER_ORDER) {
        const art = CHARACTER_DATA[id].art;
        if (!art || !scene.textures.exists(art.sheet)) continue;
        HERO_SHEET_ROWS.forEach(([name, frames, frameRate, repeat], row) => {
            const key = heroAnimKey(art.anim, name);
            if (scene.anims.exists(key)) return;
            const start = row * art.columns;
            scene.anims.create({
                key,
                frames: scene.anims.generateFrameNumbers(art.sheet, { start, end: start + frames - 1 }),
                frameRate,
                repeat,
            });
        });
    }
}

/** Dimmed night skyline + deco towers behind the arena. */
export function addBackdrop(scene) {
    const layers = [
        ['bg-far', 0.45],
        ['bg-towers', 0.16],
    ];
    for (const [key, alpha] of layers) {
        if (!scene.textures.exists(key)) continue;
        // Top-anchored and centred: the moon and tower tops stay in view, the
        // layer's bottom edge falls below the floor.
        scene.add
            .image(CONFIG.ARENA_WIDTH / 2, 0, key)
            .setOrigin(0.5, 0)
            .setScale(BG_SCALE)
            .setAlpha(alpha)
            .setDepth(-10);
    }
}

/** Hides a platform rectangle and covers it with tiled blocks (the kit's steel, or an arena's tile). */
export function skinPlatform(scene, rect, key = 'platform') {
    rect.setVisible(false);
    // Make the pattern symmetric: centre either a block edge or a block middle on the
    // platform, whichever leaves the bigger partial blocks at the two ends.
    const block = 16 * TILE_SCALE;
    const mod = (n) => ((n % block) + block) % block;
    const endPiece = (n) => mod(n) || block; // 0 means the end is a whole block
    const edgeCentred = endPiece(rect.width / 2);
    const middleCentred = endPiece(rect.width / 2 - block / 2);
    const leftPiece = Math.max(edgeCentred, middleCentred);
    const shiftPx = (block - leftPiece) % block;
    return scene.add
        .tileSprite(rect.x, rect.y, rect.width, rect.height, key)
        .setTileScale(TILE_SCALE)
        .setTilePosition(shiftPx / TILE_SCALE, 0) // tilePosition is in source-texture pixels
        .setDepth(rect.depth);
}

/**
 * An animated character sprite that tracks a hitbox rectangle: feet on the
 * hitbox bottom, flipped to `owner.facing`, copying the hitbox alpha (i-frame
 * blink), turning enemy fill-colour states into tints and picking the animation
 * from the owner's state.
 */
export class CharacterSkin {
    /**
     * phase2: { anim, when(owner) } swaps the animation prefix (a boss's _p2 sheet) the
     * first frame when(owner) is true; it never swaps back.
     */
    constructor(scene, owner, kind, { baseTint = null, scale = SPRITE_SCALE, anim = null, phase2 = null } = {}) {
        this.scene = scene;
        this.owner = owner;
        this.kind = kind; // 'player' | 'enemy'
        // Animation prefix: the kit's 'player-*' / 'enemy-*' strips, a hero's own sheet
        // ('phantom' -> phantom-idle ... phantom-death, which also has slash and dash), or
        // a regular enemy's sheet ('nk-enemy-rusher' -> -idle, -move, -attack, -death).
        this.anim = anim || kind;
        const own = this.anim !== kind;
        this.names = kind === 'enemy'
            ? { idle: 'idle', move: own ? 'move' : 'walk', attack: 'attack', death: 'death' }
            : { idle: 'idle', run: 'run', jump: 'jump', fall: 'fall', attack: own ? 'slash' : 'attack', dash: own ? 'dash' : 'run', hit: 'hit', death: 'death' };
        this.hitbox = owner.sprite;
        this.baseTint = baseTint;
        this.phase2 = phase2;
        // Kit and hero sheets: body centre 1.5 source px left of frame centre. Enemy art is centred.
        this.bodyOffsetX = kind === 'enemy' && own ? 0 : -1.5 * scale;
        this.lastHp = owner.hp;
        this.hitPoseUntil = 0;
        this.dying = false;

        this.hitbox.setVisible(false);
        this.sprite = scene.add
            .sprite(this.hitbox.x, this.hitbox.y, kind)
            .setOrigin(0.5, 1)
            .setScale(scale)
            .setDepth(this.hitbox.depth);
        this.play(this.key('idle'));
        this.sync(0);
    }

    /** This skin's animation key for a pose (idle, run, jump, fall, attack, dash, hit, death). */
    key(pose) {
        return `${this.anim}-${this.names[pose]}`;
    }

    /** Plays an animation only when both the sprite texture and the animation are valid. */
    play(animKey, ignoreIfPlaying = true) {
        const s = this.sprite;
        if (!s || !s.active || !s.texture || s.texture.key === '__MISSING') return false;
        if (!this.scene.anims.exists(animKey)) return false;
        // Phaser's ignoreIfPlaying only covers a running animation; a finished one-shot
        // (jump, attack, hit, death) would restart and loop. Keep it on its last frame.
        const current = s.anims.currentAnim;
        if (ignoreIfPlaying && current && current.key === animKey) return true;
        s.play(animKey, ignoreIfPlaying);
        return true;
    }

    sync(time) {
        const hb = this.hitbox;
        const s = this.sprite;
        if (this.dying || !hb || !hb.active || !s.active) return;

        const facing = this.owner.facing < 0 ? -1 : 1;
        s.setFlipX(facing < 0);
        s.x = hb.x + this.bodyOffsetX * facing;
        s.y = hb.y + hb.height / 2;
        s.alpha = hb.alpha;

        // Enemies signal states through their rectangle's fill colour.
        const fill = hb.fillColor;
        if (fill === HIT_FLASH_COLOR) {
            s.setTintFill(HIT_FLASH_COLOR);
        } else if (fill === TELEGRAPH_COLOR) {
            // Pulse orange so the wind-up reads clearly on the sprite.
            if (Math.floor(time / 80) % 2 === 0) s.setTintFill(TELEGRAPH_COLOR);
            else s.clearTint();
        } else if (this.baseTint !== null) {
            s.setTint(this.baseTint);
        } else {
            s.clearTint();
        }

        if (this.phase2 && this.anim !== this.phase2.anim && this.phase2.when(this.owner)) this.anim = this.phase2.anim;
        this.syncAnimSpeed();
        this.play(this.kind === 'player' ? this.pickPlayerAnim(time) : this.pickEnemyAnim());
    }

    // Animations follow world time: frozen in hit-stop and dialogue, slowed in slow-mo
    // (the player keeps its 0.85x speed, everyone else drops to the world rate).
    syncAnimSpeed() {
        const world = this.scene.physics.world;
        const tc = this.scene.timeController;
        let rate = 1;
        if (world.isPaused) rate = 0;
        else if (tc && tc.slowmoActive) {
            rate = this.kind === 'player' ? CONFIG.PLAYER_SLOWMO_FACTOR : CONFIG.WORLD_TIMESCALE;
        }
        // Chrono Shift slows enemies only (src/systems/ChronoField.js).
        const chrono = this.scene.chrono;
        if (this.kind !== 'player' && chrono && chrono.active) rate *= chrono.timeModifier;
        this.sprite.anims.timeScale = rate;
    }

    pickPlayerAnim(time) {
        const p = this.owner;
        const body = this.hitbox.body;
        if (p.hp < this.lastHp) this.hitPoseUntil = time + HIT_POSE_MS;
        this.lastHp = p.hp;

        if (p.hp <= 0) return this.key('death');
        if (time < this.hitPoseUntil) return this.key('hit');
        if (p.slashState !== 'idle') return this.key('attack');
        if (p.dashActiveTimer > 0) return this.key('dash');
        const onGround = body.blocked.down || body.touching.down;
        if (!onGround) return body.velocity.y < 0 ? this.key('jump') : this.key('fall');
        if (Math.abs(body.velocity.x) > 20) return this.key('run');
        return this.key('idle');
    }

    pickEnemyAnim() {
        const e = this.owner;
        if (['telegraph', 'lunge', 'dive', 'aim', 'charge', 'strike', 'bash'].includes(e.state)) return this.key('attack');
        // Wardens: a pattern step's telegraph and active phase, or the walking Warden's dash.
        if (e.pattern && (e.pattern.phase !== 'gap' || e.state === 'dash')) return this.key('attack');
        if (e.hovers) return this.key('idle'); // the boss and drones glide, they don't walk
        if (Math.abs(this.hitbox.body.velocity.x) > 10) return this.key('move');
        return this.key('idle');
    }

    /**
     * Detaches from the (destroyed) hitbox, plays the death animation in place,
     * then fades out. Falls back to removing the sprite at once.
     */
    die() {
        if (this.dying) return;
        this.dying = true;
        const s = this.sprite;
        if (!s || !s.active) return;
        s.clearTint();
        s.alpha = 1;
        s.anims.timeScale = 1;
        if (!this.play(this.key('death'), false)) {
            this.destroy();
            return;
        }
        s.once('animationcomplete', () => {
            this.scene.tweens.add({
                targets: s,
                alpha: 0,
                delay: 250,
                duration: 300,
                onComplete: () => this.destroy(),
            });
        });
    }

    destroy() {
        if (this.sprite && this.sprite.active) this.sprite.destroy();
    }
}

/**
 * Faded copy of the player for the dash trail, using the skin's current
 * animation frame so the silhouette matches the pose.
 */
export function makePlayerGhost(scene, hitbox, facing, skin = null) {
    const dir = facing < 0 ? -1 : 1;
    const src = skin && skin.sprite && skin.sprite.active ? skin.sprite : null;
    const key = src && src.texture.key !== '__MISSING' ? src.texture.key : 'player';
    const frame = src && key === src.texture.key ? src.frame.name : undefined;
    return scene.add
        .image(hitbox.x + BODY_OFFSET_X * dir, hitbox.y + hitbox.height / 2, key, frame)
        .setOrigin(0.5, 1)
        .setScale(SPRITE_SCALE)
        .setFlipX(dir < 0)
        .setTintFill(CONFIG.PLAYER_COLOR);
}
