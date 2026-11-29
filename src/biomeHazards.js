// Biome hazards (Phase 3): the `hazards` of the current biome in src/data/maps.js.
// Separate from hazards.js (the campaign's district pads / barriers / vents), so
// the campaign is untouched. Rebuilt when a biome starts; switched off on Warden
// waves (setActive) so a Warden fight is only the Warden. Heroes only: enemies
// ignore biome hazards. All timers run on world time (slow-mo slows them).
//   laserGrid     vertical beams: off -> warn (thin flicker) -> live (damage)
//   plasmaFloor   floor stretches that burn a grounded hero every tickMs
//   steamUpdraft  vents that, when live, throw heroes upward (lift)
//   windGust      periodic sideways push on airborne heroes (alternating direction)
//   zeroG         zones where gravity drops to gravityScale
//   teleporter    paired floor pads: step on one, come out at its partner
import { CONFIG } from './config.js';

const DEPTH = 7;
const heroRect = (pl) => ({
    x: pl.sprite.x - CONFIG.PLAYER_WIDTH / 2, y: pl.sprite.y - CONFIG.PLAYER_HEIGHT / 2,
    w: CONFIG.PLAYER_WIDTH, h: CONFIG.PLAYER_HEIGHT,
});
const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** 'off' | 'warn' | 'live' for a repeating off -> warn -> live cycle at time t. */
function cyclePhase(t, offMs, warnMs, liveMs) {
    const p = t % (offMs + warnMs + liveMs);
    if (p < offMs) return 'off';
    return p < offMs + warnMs ? 'warn' : 'live';
}

export class BiomeHazards {
    constructor(scene) {
        this.scene = scene;
        this.items = [];
        this.time = 0;
        this.active = false;
        this.map = null;
    }

    /** Builds the hazards of a maps.js entry (replacing the previous biome's). */
    build(map) {
        this.clear();
        this.map = map;
        this.time = 0;
        const s = this.scene;
        for (const h of map.hazards) {
            const color = h.color ?? map.palette.particle;
            if (h.type === 'laserGrid') {
                for (const x of h.xs) {
                    const g = s.add.rectangle(x, CONFIG.WORLD_HEIGHT / 2, h.width, CONFIG.WORLD_HEIGHT, color, 0).setDepth(DEPTH);
                    this.items.push({ h, kind: 'laser', x, g });
                }
            } else if (h.type === 'plasmaFloor') {
                for (const [x0, x1] of h.segments) {
                    const g = s.add.rectangle((x0 + x1) / 2, CONFIG.GROUND_TOP - 3, x1 - x0, 6, color, 0.75).setDepth(DEPTH);
                    this.items.push({ h, kind: 'plasma', x0, x1, g, nextTick: new Map() });
                }
            } else if (h.type === 'steamUpdraft') {
                for (const x of h.xs) {
                    const g = s.add.rectangle(x, CONFIG.GROUND_TOP - h.height / 2, h.width, h.height, color, 0).setDepth(DEPTH);
                    this.items.push({ h, kind: 'steam', x, g });
                }
            } else if (h.type === 'windGust') {
                const g = s.add.rectangle(CONFIG.WORLD_WIDTH / 2, CONFIG.WORLD_HEIGHT / 2, CONFIG.WORLD_WIDTH, CONFIG.WORLD_HEIGHT, color, 0).setDepth(DEPTH);
                this.items.push({ h, kind: 'wind', g, dir: h.directions[0] });
            } else if (h.type === 'zeroG') {
                for (const z of h.zones) {
                    const g = s.add.rectangle((z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2, z.x1 - z.x0, z.y1 - z.y0, color, 0.08)
                        .setStrokeStyle(1, color, 0.35).setDepth(DEPTH);
                    this.items.push({ h, kind: 'zeroG', z, g });
                }
            } else if (h.type === 'teleporter') {
                for (const [a, b] of h.pairs) {
                    for (const [from, to] of [[a, b], [b, a]]) {
                        const g = s.add.rectangle(from, h.y, h.width, 8, color, 0.8).setDepth(DEPTH);
                        this.items.push({ h, kind: 'pad', x: from, to, g });
                    }
                }
            }
        }
        this.padCooldown = new Map();
        this.setActive(this.active);
    }

    /** On for fight waves, off (hidden, harmless) for Warden waves. */
    setActive(on) {
        this.active = on;
        for (const it of this.items) it.g.setVisible(on);
        if (!on) for (const pl of this.scene.players || []) pl.setZoneGravity(1);
    }

    /** Hazard types currently live in this biome (HUD / tests). */
    get kinds() {
        return this.active && this.map ? this.map.hazards.map((h) => h.type) : [];
    }

    update(delta) {
        if (!this.active || !this.items.length) return;
        const world = this.scene.physics.world;
        const dt = world.isPaused ? 0 : delta / world.timeScale;
        if (dt <= 0) return;
        this.time += dt;
        const heroes = this.scene.livePlayers();
        const zone = new Map(heroes.map((pl) => [pl, 1]));
        for (const it of this.items) {
            const h = it.h;
            if (it.kind === 'laser') {
                const phase = cyclePhase(this.time, h.offMs, h.warnMs, h.activeMs);
                it.g.setAlpha(phase === 'live' ? 0.85 : phase === 'warn' ? (Math.floor(this.time / 80) % 2 ? 0.35 : 0.1) : 0);
                if (phase !== 'live') continue;
                const r = { x: it.x - h.width / 2, y: 0, w: h.width, h: CONFIG.WORLD_HEIGHT };
                for (const pl of heroes) if (overlaps(r, heroRect(pl))) pl.takeDamage(h.damage, it.x, 'hazard');
            } else if (it.kind === 'plasma') {
                for (const pl of heroes) {
                    if (pl.sprite.x < it.x0 || pl.sprite.x > it.x1) continue;
                    const due = it.nextTick.get(pl) ?? 0;
                    if (this.time < due) continue;
                    if (this.scene.hitWithGroundHazard(pl, h.damage, pl.sprite.x)) it.nextTick.set(pl, this.time + h.tickMs);
                }
            } else if (it.kind === 'steam') {
                const phase = cyclePhase(this.time, h.offMs, h.warnMs, h.activeMs);
                it.g.setAlpha(phase === 'live' ? 0.3 : phase === 'warn' ? 0.1 : 0);
                if (phase !== 'live') continue;
                const r = { x: it.x - h.width / 2, y: CONFIG.GROUND_TOP - h.height, w: h.width, h: h.height };
                const boost = this.scene.timeController.getPlayerVelocityBoost();
                for (const pl of heroes) {
                    if (!overlaps(r, heroRect(pl))) continue;
                    const body = pl.sprite.body;
                    body.setVelocityY(Math.min(body.velocity.y, h.lift * boost));
                }
            } else if (it.kind === 'wind') {
                const p = this.time % h.periodMs;
                const gust = Math.floor(this.time / h.periodMs);
                it.dir = h.directions[gust % h.directions.length];
                const warn = p < h.warnMs;
                const live = p >= h.warnMs && p < h.warnMs + h.durationMs;
                it.g.setAlpha(live ? 0.06 : warn ? 0.03 : 0);
                if (!live) continue;
                for (const pl of heroes) {
                    if (h.airOnly && !pl.isAirborne()) continue;
                    const body = pl.sprite.body;
                    const vx = body.velocity.x;
                    const vy = body.velocity.y;
                    const x = Math.max(CONFIG.PLAYER_WIDTH, Math.min(CONFIG.WORLD_WIDTH - CONFIG.PLAYER_WIDTH, pl.sprite.x + it.dir * h.force * (dt / 1000)));
                    body.reset(x, pl.sprite.y);
                    body.setVelocity(vx, vy);
                }
            } else if (it.kind === 'zeroG') {
                const z = it.z;
                for (const pl of heroes) {
                    if (pl.sprite.x >= z.x0 && pl.sprite.x <= z.x1 && pl.sprite.y >= z.y0 && pl.sprite.y <= z.y1) zone.set(pl, h.gravityScale);
                }
            } else if (it.kind === 'pad') {
                const r = { x: it.x - h.width / 2, y: h.y - 8, w: h.width, h: 16 };
                for (const pl of heroes) {
                    if ((this.padCooldown.get(pl) ?? 0) > this.time || !overlaps(r, heroRect(pl))) continue;
                    // Come out beside the partner pad, on the arena side, keeping velocity.
                    const inward = it.to > CONFIG.WORLD_WIDTH / 2 ? -1 : 1;
                    const body = pl.sprite.body;
                    const vx = body.velocity.x;
                    const vy = body.velocity.y;
                    body.reset(it.to + inward * h.width, pl.sprite.y);
                    body.setVelocity(vx, vy);
                    this.padCooldown.set(pl, this.time + h.cooldownMs);
                    this.scene.vfx.dustPuff(it.to, h.y);
                }
            }
        }
        for (const [pl, g] of zone) pl.setZoneGravity(g);
    }

    clear() {
        for (const it of this.items) if (it.g && it.g.active) it.g.destroy();
        this.items = [];
        for (const pl of this.scene.players || []) pl.setZoneGravity(1);
    }

    /** Scene shutdown: drop the shapes only (the heroes' bodies are already gone). */
    destroy() {
        for (const it of this.items) if (it.g && it.g.active) it.g.destroy();
        this.items = [];
    }
}
