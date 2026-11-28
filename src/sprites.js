// Pixel-art skins drawn over the physics hitboxes.
// Gameplay still runs on the invisible rectangles (same sizes as before); these
// images only follow them, so collisions, tests and feel are unchanged.
//
// Art: "Neon Sovereign" kit by SiriusForge (public/*.png). 32x32 character
// frames (figure 30px tall, feet on the bottom row, facing right) and a 16x16
// tile. Everything is scaled by a whole number so pixels stay square and sharp.

import { CONFIG } from './config.js';

export const SPRITE_SCALE = 2; // 32x32 -> 64x64 on screen, figure ~60px tall
export const TILE_SCALE = 2;   // 16x16 -> 32x32 blocks

// Body centre (ignoring the rifle) sits 1.5 source px left of the frame centre.
const BODY_OFFSET_X = -1.5 * SPRITE_SCALE;

const TELEGRAPH_COLOR = 0xffaa22;
const HIT_FLASH_COLOR = 0xffffff;

export function preloadSprites(scene) {
    // Served from public/ at the site root, in dev and in the built dist/.
    scene.load.image('player', 'player.png');
    scene.load.image('enemy', 'enemy.png');
    scene.load.image('platform', 'platform.png');
}

/** Hides a platform rectangle and covers it with tiled steel blocks. */
export function skinPlatform(scene, rect) {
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
        .tileSprite(rect.x, rect.y, rect.width, rect.height, 'platform')
        .setTileScale(TILE_SCALE)
        .setTilePosition(shiftPx / TILE_SCALE, 0) // tilePosition is in source-texture pixels
        .setDepth(rect.depth);
}

/**
 * A character image that tracks a hitbox rectangle: feet on the hitbox bottom,
 * flipped to `owner.facing`, copying the hitbox alpha (i-frame blink) and
 * turning the enemy fill-colour states into tints.
 */
export class CharacterSkin {
    constructor(scene, owner, key, { baseTint = null } = {}) {
        this.owner = owner;
        this.hitbox = owner.sprite;
        this.baseTint = baseTint;
        this.hitbox.setVisible(false);
        this.image = scene.add
            .image(this.hitbox.x, this.hitbox.y, key)
            .setOrigin(0.5, 1)
            .setScale(SPRITE_SCALE)
            .setDepth(this.hitbox.depth);
        this.sync(0);
    }

    sync(time) {
        const hb = this.hitbox;
        const img = this.image;
        if (!hb || !hb.active || !img.active) return;

        const facing = this.owner.facing < 0 ? -1 : 1;
        img.setFlipX(facing < 0);
        img.x = hb.x + BODY_OFFSET_X * facing;
        img.y = hb.y + hb.height / 2;
        img.alpha = hb.alpha;

        // Enemies signal states through their rectangle's fill colour.
        const fill = hb.fillColor;
        if (fill === HIT_FLASH_COLOR) {
            img.setTintFill(HIT_FLASH_COLOR);
        } else if (fill === TELEGRAPH_COLOR) {
            // Pulse orange so the wind-up reads clearly on the sprite.
            if (Math.floor(time / 80) % 2 === 0) img.setTintFill(TELEGRAPH_COLOR);
            else img.clearTint();
        } else if (this.baseTint !== null) {
            img.setTint(this.baseTint);
        } else {
            img.clearTint();
        }
    }

    destroy() {
        if (this.image && this.image.active) this.image.destroy();
    }
}

/** Faded copy of the player sprite for the dash trail. */
export function makePlayerGhost(scene, hitbox, facing) {
    const dir = facing < 0 ? -1 : 1;
    return scene.add
        .image(hitbox.x + BODY_OFFSET_X * dir, hitbox.y + hitbox.height / 2, 'player')
        .setOrigin(0.5, 1)
        .setScale(SPRITE_SCALE)
        .setFlipX(dir < 0)
        .setTintFill(CONFIG.PLAYER_COLOR);
}
