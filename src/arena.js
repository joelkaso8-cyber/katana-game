// The scrolling arena: full-width backdrop, floor and walls (built once per run)
// and the elevated one-way platforms, which are rebuilt when the stage theme
// changes. Every texture is checked first, with plain rectangles as fallback,
// so headless runs never draw a missing-texture sprite.
import { rand } from './systems/Rng.js';
import { CONFIG } from './config.js';
import { skinPlatform } from './sprites.js';
import { ArenaAtmosphere } from './vfx/ArenaAtmosphere.js';

const BG_SCALE = 3; // 480x320 layers -> 1440x960, same scale as before
const LAYER_ALPHA = [0.42, 0.5, 0.62]; // art layers, back to front, over the dark camera background
// Far layers are also tinted toward a cool grey (desaturated) so the fighters pop.
const LAYER_TINT = [0x8890a8, 0xb4bccc];
const RIM_H = 2;               // px: the lit top edge of every one-way ledge
const RIM_ALPHA = 0.85;

export class Arena {
    constructor(scene) {
        this.scene = scene;
        this.themeIndex = -1;
        this.backdrop = [];
        this.groundSkins = [];
        this.platforms = [];      // { rect, skin, top, left, right }
        // Timed platforms (Order E) live here, never in `platforms`, so they never
        // appear in surfaces() or getSpawnPlatforms().
        this.timedPlatforms = [];
        this.solid = scene.physics.add.staticGroup();
        this.oneWay = scene.physics.add.staticGroup();
        // Moving ledges (biome elevators): dynamic bodies that ignore gravity and pushes.
        this.moving = scene.physics.add.group({ allowGravity: false, immovable: true });
        this.moveTime = 0;
        // Maps with art (maps.js `art`): image parallax layers, their platform tile and a
        // lighting wash, in place of the kit backdrop. Empty for the original maps.
        this.artLayers = [];      // { img, scrollFactor, scale }
        this.lighting = null;     // { rect, base, flicker, scan }
        this.tileKey = 'platform';
        this.lightTime = 0;
        // Cyber Arena maps (art.fx): rain, reflections, signs, vats and arcs.
        this.atmosphere = new ArenaAtmosphere(scene);
        scene.events.on('postupdate', this.syncMoving, this);
        scene.events.once('shutdown', () => scene.events.off('postupdate', this.syncMoving, this));
    }

    get theme() {
        return this.mapTheme || CONFIG.THEMES[Math.max(0, this.themeIndex)];
    }

    /**
     * Biome runs (Phase 2): one maps.js entry for the whole run. Its palette tints
     * the backdrop and ledges, its platforms replace the stage layout. Moving
     * platforms are built at their resting height (they move from Phase 3).
     */
    applyMap(map) {
        const art = map.art && this.scene.textures.exists(map.art.tiles.key) ? map.art : null;
        this.mapTheme = {
            name: map.name, bg: map.palette.bg,
            // Art maps bring their own colours: no tint over the layers or the tiles.
            backdropTint: art ? null : map.palette.accent,
            platformTint: art ? null : map.palette.accent, fallback: map.palette.bg,
        };
        this.themeIndex = -1;
        this.rimTint = map.palette.accent;
        this.buildArt(art);
        this.buildLayout(map.platforms);
    }

    /**
     * Parallax layers + lighting for an art map, or back to the kit backdrop (art null).
     * Each layer is a view-sized TileSprite fixed to the camera (scrollFactor 0) whose
     * tile offset follows the camera by the layer's scrollFactor (update()), bottom-
     * aligned so the skyline's base sits at the floor. Never touches the world's time.
     */
    buildArt(art) {
        const s = this.scene;
        this.clearArt();
        this.tileKey = art ? art.tiles.key : 'platform';
        for (const layer of this.backdrop) layer.setVisible(!art);
        for (const g of this.groundSkins) if (g.setTexture && s.textures.exists(this.tileKey)) g.setTexture(this.tileKey);
        if (!art) return;
        this.atmosphere.build(art.fx || null);
        const W = CONFIG.ARENA_WIDTH;
        const H = CONFIG.WORLD_HEIGHT;
        art.layers.forEach((l, i) => {
            if (!s.textures.exists(l.key)) return;
            const src = s.textures.get(l.key).getSourceImage();
            const img = s.add.tileSprite(0, 0, W, H, l.key)
                .setOrigin(0, 0).setScrollFactor(0).setTileScale(l.scale).setDepth(-10 + i * 0.1)
                // Dimmed like the kit backdrop (bg-far at 0.45) so heroes and shots read on top.
                .setAlpha(l.alpha ?? LAYER_ALPHA[Math.min(i, LAYER_ALPHA.length - 1)]);
            img.tilePositionY = Math.max(0, (src.height * l.scale - H) / l.scale);
            if (i < art.layers.length - 1 && LAYER_TINT[i] !== undefined) img.setTint(LAYER_TINT[i]);
            this.artLayers.push({ img, scrollFactor: l.scrollFactor, scale: l.scale });
        });
        const L = art.lighting;
        if (L) {
            const rect = s.add.rectangle(0, 0, W, H, L.color, L.alpha).setOrigin(0, 0).setScrollFactor(0).setDepth(-9);
            let scan = null;
            if (L.scanlines !== undefined) {
                if (!s.textures.exists('nk-scanline')) {
                    const g = s.make.graphics({ x: 0, y: 0 }, false);
                    g.fillStyle(L.scanlines, 1).fillRect(0, 0, 4, 1);
                    g.generateTexture('nk-scanline', 4, 4);
                    g.destroy();
                }
                scan = s.add.tileSprite(0, 0, W, H, 'nk-scanline').setOrigin(0, 0).setScrollFactor(0).setDepth(20).setAlpha(0.06);
            }
            this.lighting = { rect, base: L.alpha, flicker: L.flicker, scan };
        }
        this.updateArt(0);
    }

    clearArt() {
        this.atmosphere.clear();
        for (const l of this.artLayers) if (l.img.active) l.img.destroy();
        this.artLayers = [];
        if (this.lighting) {
            this.lighting.rect.destroy();
            if (this.lighting.scan) this.lighting.scan.destroy();
        }
        this.lighting = null;
    }

    /** Parallax offsets from the camera, and the lighting's flicker (on world time). */
    updateArt(dt) {
        this.atmosphere.update(dt);
        if (!this.artLayers.length && !this.lighting) return;
        const cam = this.scene.cameras.main;
        for (const l of this.artLayers) l.img.tilePositionX = (cam.scrollX * l.scrollFactor) / l.scale;
        const L = this.lighting;
        if (!L) return;
        this.lightTime += dt;
        const t = this.lightTime;
        let a = L.base;
        if (L.flicker === 'neon') a = L.base * (Math.floor(t / 97) % 23 === 0 ? 0.4 : 1);
        else if (L.flicker === 'pulse') a = L.base * (0.75 + 0.25 * Math.sin(t / 420));
        else if (L.flicker === 'hazmat') a = L.base * (Math.floor(t / 600) % 2 ? 1 : 0.8);
        L.rect.setAlpha(a);
        if (L.scan) L.scan.tilePositionY = -t / 40;
    }

    static themeForWave(waveIndex) {
        return Math.min(
            CONFIG.THEMES.length - 1,
            Math.floor(waveIndex / CONFIG.WAVES_PER_THEME)
        );
    }

    buildStatic() {
        const s = this.scene;
        const W = CONFIG.WORLD_WIDTH;
        const H = CONFIG.WORLD_HEIGHT;

        // Backdrop: TileSprites repeat the layers across the whole world.
        for (const [key, alpha] of [['bg-far', 0.45], ['bg-towers', 0.16]]) {
            const layer = s.textures.exists(key)
                ? s.add.tileSprite(0, 0, W, H, key).setTileScale(BG_SCALE)
                : s.add.rectangle(0, 0, W, H, 0x161b26);
            layer.setOrigin(0, 0).setAlpha(alpha).setDepth(-10);
            this.backdrop.push(layer);
        }

        const ground = s.add.rectangle(W / 2, H - 20, W, 40, CONFIG.PLATFORM_COLOR);
        s.physics.add.existing(ground, true);
        this.solid.add(ground);
        this.groundSkins.push(this.skin(ground));

        for (const x of [12, W - 12]) {
            const wall = s.add.rectangle(x, H / 2, 24, H, CONFIG.WALL_COLOR);
            s.physics.add.existing(wall, true);
            this.solid.add(wall);
        }
    }

    // skinPlatform hides the rect and tiles it; without the texture the rect stays.
    skin(rect) {
        const key = this.scene.textures.exists(this.tileKey) ? this.tileKey : 'platform';
        if (!this.scene.textures.exists(key)) return rect;
        return skinPlatform(this.scene, rect, key);
    }

    /** Swaps in the layout and tints for a theme. Returns true when it changed. */
    applyTheme(index) {
        if (this.mapTheme || index === this.themeIndex) return false;
        if (this.tileKey !== 'platform') this.buildArt(null);
        const t = CONFIG.THEMES[index] || CONFIG.THEMES[0];
        this.rimTint = typeof t.platformTint === 'number' ? t.platformTint : 0x66e0ff;
        this.themeIndex = index;
        this.buildLayout(CONFIG.PLATFORM_LAYOUTS[index] || CONFIG.PLATFORM_LAYOUTS[0]);
        return true;
    }

    /** Rebuilds the one-way ledges from { x, y, w } entries and repaints. */
    buildLayout(layout) {
        this.clearPlatforms();
        const h = CONFIG.PLATFORM_HEIGHT;
        for (const p of layout) {
            const rect = this.scene.add.rectangle(p.x, p.y, p.w, h, CONFIG.ONEWAY_COLOR);
            if (p.move) {
                // Moving ledge (maps.js `move`): a dynamic, immovable, gravity-free body in
                // its own group (static bodies can't move). update() drives it.
                this.moving.add(rect);
                rect.body.setAllowGravity(false).setImmovable(true);
            } else {
                this.scene.physics.add.existing(rect, true);
                this.oneWay.add(rect);
            }
            rect.body.checkCollision.down = false;
            const skin = this.skin(rect);
            // Rim light: a thin additive line along the ledge's top so it reads against
            // any backdrop (moving ledges carry theirs in update()).
            const rim = this.scene.add.rectangle(p.x, p.y - h / 2 + RIM_H / 2, p.w, RIM_H, this.rimTint ?? 0x66e0ff, RIM_ALPHA)
                .setDepth((skin.depth || 0) + 0.5).setBlendMode('ADD');
            this.platforms.push({
                rect,
                rim,
                skin: skin === rect ? null : skin,
                top: p.y - h / 2,
                left: p.x - p.w / 2,
                right: p.x + p.w / 2,
                move: p.move ? { ...p.move, baseX: p.x, baseY: p.y } : null,
            });
        }
        this.moveTime = 0;
        this.paint();
    }

    /**
     * Moves the moving ledges along their path: offset = range * (1 - cos(2πt / period)) / 2,
     * upward for axis 'y', rightward for 'x'. Runs on world time (hit-stop
     * freezes it) and steers by velocity so riders are carried by physics.
     */
    update(delta) {
        const world = this.scene.physics.world;
        const dt = world.isPaused ? 0 : delta / world.timeScale;
        this.updateArt(dt);
        this.moveTime += dt;
        for (const p of this.platforms) {
            if (!p.move) continue;
            const m = p.move;
            const w = (Math.PI * 2) / m.periodMs;
            const speed = (m.range / 2) * w * Math.sin(w * this.moveTime) * 1000; // px/s
            const body = p.rect.body;
            if (m.axis === 'y') body.setVelocity(0, -speed);
            else body.setVelocity(speed, 0);
            p.top = p.rect.y - CONFIG.PLATFORM_HEIGHT / 2;
            p.left = p.rect.x - p.rect.width / 2;
            p.right = p.rect.x + p.rect.width / 2;
        }
    }

    /**
     * Moving ledges' tiles and rims follow their bodies AFTER the physics step
     * ('postupdate'): set from update() they trailed the body by one frame.
     */
    syncMoving() {
        for (const p of this.platforms) {
            if (!p.move || !p.rect.active) continue;
            if (p.skin) p.skin.setPosition(p.rect.x, p.rect.y);
            if (p.rim) p.rim.setPosition(p.rect.x, p.rect.y - CONFIG.PLATFORM_HEIGHT / 2 + RIM_H / 2);
        }
    }

    paint() {
        const t = this.theme;
        this.scene.cameras.main.setBackgroundColor(t.bg);
        for (const layer of this.backdrop) {
            if (layer.setTint) {
                if (t.backdropTint === null) layer.clearTint();
                else layer.setTint(t.backdropTint);
            } else {
                layer.setFillStyle(t.fallback);
            }
        }
        const skins = [...this.groundSkins, ...this.platforms.map((p) => p.skin || p.rect)];
        for (const sk of skins) {
            if (!sk.setTint) continue; // fallback rectangles keep their flat colour
            if (t.platformTint === null) sk.clearTint();
            else sk.setTint(t.platformTint);
        }
    }

    clearPlatforms() {
        for (const p of this.platforms) {
            if (p.skin && p.skin.active) p.skin.destroy();
            if (p.rim && p.rim.active) p.rim.destroy();
        }
        // Destroys the rects and their static bodies; the colliders keep the group.
        this.oneWay.clear(true, true);
        this.moving.clear(true, true);
        this.platforms = [];
    }

    /** Standing surfaces: the floor plus every fixed elevated platform (spawns, loot, teleports). */
    surfaces() {
        return [
            { top: CONFIG.GROUND_TOP, left: 60, right: CONFIG.WORLD_WIDTH - 60, ground: true },
            ...this.platforms.filter((p) => !p.move).map((p) => ({ top: p.top, left: p.left + 16, right: p.right - 16, ground: false })),
        ];
    }

    /**
     * PERMANENT spawn platforms (Order 0 contract): the floor and every fixed ledge, as
     * fresh { top, left, right, ground } objects. Moving ledges and timed platforms
     * (timedPlatforms) are never in it.
     */
    getSpawnPlatforms() {
        return this.surfaces();
    }

    /**
     * Top of the highest standing surface under x at or below `minTop`
     * (a y value; larger is lower). The floor spans the whole arena, so there is
     * always an answer; it is GROUND_TOP when nothing else fits.
     */
    surfaceTopAt(x, minTop = 0) {
        let best = CONFIG.GROUND_TOP;
        for (const s of this.surfaces()) {
            if (x < s.left || x > s.right || s.top < minTop - 2) continue;
            if (s.top < best) best = s.top;
        }
        return best;
    }

    /**
     * A random spot on a surface: { x, top }. Half the picks use the floor.
     * `avoid` is a list of x positions (per surface top) to keep `spacing` from.
     */
    randomSurfacePoint({ groundOnly = false, avoidX = null, avoidDist = 0, taken = [], spacing = 56 } = {}) {
        const all = this.surfaces();
        const raised = all.filter((s) => !s.ground);
        for (let attempt = 0; attempt < 24; attempt++) {
            const useGround = groundOnly || raised.length === 0 || rand() < 0.5;
            const surf = useGround ? all[0] : raised[Math.floor(rand() * raised.length)];
            const x = surf.left + rand() * (surf.right - surf.left);
            if (avoidX !== null && Math.abs(x - avoidX) < avoidDist) continue;
            if (taken.some((t) => t.top === surf.top && Math.abs(t.x - x) < spacing)) continue;
            const point = { x, top: surf.top };
            taken.push(point);
            return point;
        }
        // Crowded: fall back to any floor spot.
        const x = 60 + rand() * (CONFIG.WORLD_WIDTH - 120);
        return { x, top: CONFIG.GROUND_TOP };
    }

    destroy() {
        this.clearPlatforms();
        this.clearArt();
    }
}
