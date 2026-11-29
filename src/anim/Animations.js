// Every Neon Sovereign animation, built from the PixelArtFactory spritesheets. Called once at
// boot; anims are global, so a repeat call skips keys that already exist.
// Animation key = 'sov:' + texture key: the campaign already owns the global animations
// 'player-idle', 'player-run', 'player-hit' and 'player-death' (sprites.js, its rifle-hero
// sheets), so un-prefixed keys would silently play the campaign's art here, or break it.
import { PLAYER_ANIMS, PLAYER_STYLES, HERO_IDS, playerKey } from '../systems/PixelArtFactory.js';

// Per player action: frame rate and repeat (-1 = loop, 0 = play once and hold the last frame).
const PLAYER_TIMING = {
    idle: [8, -1], run: [14, -1], slash: [22, 0], 'dash-slash': [28, 0], parry: [16, 0], hit: [14, 0], death: [8, 0],
};

// [key, frames, frameRate, repeat]
const OTHER = [
    ['enemy-rusher-scuttle', 4, 12, -1],
    ['enemy-rusher-lunge', 3, 14, 0],
    ['enemy-shooter-hover', 4, 8, -1],
    ['enemy-shooter-fire', 2, 10, 0],
    ['enemy-shielded-walk', 4, 7, -1],
    ['enemy-shielded-shield', 2, 6, -1],
    ['enemy-shielded-break', 3, 14, 0],
    ['enemy-stalker-walk', 4, 10, -1],
    ['enemy-stalker-shimmer', 3, 14, -1],
    ['enemy-stalker-strike', 2, 12, 0],
    ['enemy-sniper-walk', 4, 7, -1],
    ['enemy-sniper-charge', 2, 6, -1],
    ['enemy-swarm-skitter', 3, 16, -1],
    ['enemy-swarm-lunge', 2, 14, 0],
    ['enemy-brute-walk', 4, 6, -1],
    ['enemy-brute-slam', 3, 4, 0],
    ['enemy-splitter-walk', 4, 8, -1],
    ['boss-chrono_enforcer', 6, 10, -1],
    ['boss-volt_behemoth', 4, 8, -1],
    ['boss-volt_behemoth-slam', 4, 10, 0],
    ['boss-crimson_samurai', 4, 6, -1],
    ['boss-crimson_samurai-iai', 4, 12, 0],
];

/** Animation key of a Sovereign texture strip. */
export const animKey = (textureKey) => `sov:${textureKey}`;

/** Every texture strip that gets an animation, and the animation keys registered for them. */
export const TEXTURE_KEYS = [
    ...HERO_IDS.flatMap((h) => PLAYER_STYLES.flatMap((s) => Object.keys(PLAYER_ANIMS).map((a) => playerKey(a, s, h)))),
    ...OTHER.map((o) => o[0]),
];
export const ANIMATION_KEYS = TEXTURE_KEYS.map(animKey);

export function registerAnimations(anims) {
    const add = (key, frames, frameRate, repeat) => {
        // Hero sheets are generated on demand: only textures that exist get their animation now.
        if (anims.exists(animKey(key)) || !anims.textureManager.exists(key)) return;
        anims.create({ key: animKey(key), frames: anims.generateFrameNumbers(key, { start: 0, end: frames - 1 }), frameRate, repeat });
    };
    for (const hero of HERO_IDS) {
        for (const style of PLAYER_STYLES) {
            for (const [anim, n] of Object.entries(PLAYER_ANIMS)) add(playerKey(anim, style, hero), n, ...PLAYER_TIMING[anim]);
        }
    }
    for (const o of OTHER) add(...o);
}
