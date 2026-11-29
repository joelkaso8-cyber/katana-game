// The scrolling arena: full-width backdrop, floor and walls (built once per run)
// and the elevated one-way platforms, which are rebuilt when the stage theme
// changes. Every texture is checked first, with plain rectangles as fallback,
// so headless runs never draw a missing-texture sprite.
import { CONFIG } from './config.js';
import { skinPlatform } from './sprites.js';

const BG_SCALE = 3; // 480x320 layers -> 1440x960, same scale as before

export class Arena {
    constructor(scene) {
        this.scene = scene;
        this.themeIndex = -1;
        this.backdrop = [];
        this.groundSkins = [];
        this.platforms = [];      // { rect, skin, top, left, right }
        this.solid = scene.physics.add.staticGroup();
        this.oneWay = scene.physics.add.staticGroup();
        // Moving ledges (biome elevators): dynamic bodies that ignore gravity and pushes.
        this.moving = scene.physics.add.group({ allowGravity: false, immovable: true });
        this.moveTime = 0;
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
        this.mapTheme = {
            name: map.name, bg: map.palette.bg, backdropTint: map.palette.accent,
            platformTint: map.palette.accent, fallback: map.palette.bg,
        };
        this.themeIndex = -1;
        this.buildLayout(map.platforms);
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
        if (!this.scene.textures.exists('platform')) return rect;
        return skinPlatform(this.scene, rect);
    }

    /** Swaps in the layout and tints for a theme. Returns true when it changed. */
    applyTheme(index) {
        if (this.mapTheme || index === this.themeIndex) return false;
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
            this.platforms.push({
                rect,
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
     * upward for axis 'y', rightward for 'x'. Runs on world time (slow-mo slows it,
     * hit-stop freezes it) and steers by velocity so riders are carried by physics.
     */
    update(delta) {
        const world = this.scene.physics.world;
        const dt = world.isPaused ? 0 : delta / world.timeScale;
        this.moveTime += dt;
        for (const p of this.platforms) {
            if (!p.move) continue;
            const m = p.move;
            const w = (Math.PI * 2) / m.periodMs;
            const speed = (m.range / 2) * w * Math.sin(w * this.moveTime) * 1000; // px/s
            const body = p.rect.body;
            if (m.axis === 'y') body.setVelocity(0, -speed);
            else body.setVelocity(speed, 0);
            if (p.skin) p.skin.setPosition(p.rect.x, p.rect.y);
            p.top = p.rect.y - CONFIG.PLATFORM_HEIGHT / 2;
            p.left = p.rect.x - p.rect.width / 2;
            p.right = p.rect.x + p.rect.width / 2;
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
            const useGround = groundOnly || raised.length === 0 || Math.random() < 0.5;
            const surf = useGround ? all[0] : raised[Math.floor(Math.random() * raised.length)];
            const x = surf.left + Math.random() * (surf.right - surf.left);
            if (avoidX !== null && Math.abs(x - avoidX) < avoidDist) continue;
            if (taken.some((t) => t.top === surf.top && Math.abs(t.x - x) < spacing)) continue;
            const point = { x, top: surf.top };
            taken.push(point);
            return point;
        }
        // Crowded: fall back to any floor spot.
        const x = 60 + Math.random() * (CONFIG.WORLD_WIDTH - 120);
        return { x, top: CONFIG.GROUND_TOP };
    }

    destroy() {
        this.clearPlatforms();
    }
}
