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
// Added with the four art arenas (maps.js lists their parameters):
//   billboardSurge  ledges whose air electrifies (off -> warn -> live)
//   slickZone       low-traction floor (Player.setTraction: dashes and stops slide)
//   energyBeam      horizontal beams over part of the arena (off -> warn -> live)
//   empPulse        arena-wide pulse: abilitiesJammed() is true for jamMs
//   toxicPuddle     a grounded hero is poisoned: Player.takePoison every tickMs, for
//                   lingerMs after leaving (no knockback, no i-frames)
//   scrapCover      destructible piles: hitRect() takes slashes, blocksShot() stops
//                   enemy shots; a broken pile's tweens are killed before it goes
import { CONFIG } from './config.js';
import { audio } from './audio.js';

// Telegraph cue per hazard kind, played once as an item enters its 'warn' phase.
const WARN_CUES = { laser: 'laser', steam: 'geyser', wind: 'stalker', surge: 'emp', beam: 'laser', emp: 'emp' };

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
        this.jammed = false;     // empPulse: active abilities refuse to fire
        this.poison = null;      // toxicPuddle: hero -> { until, nextTick }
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
            } else if (h.type === 'billboardSurge') {
                for (const b of h.boards) {
                    const g = s.add.rectangle(b.x, b.y - CONFIG.PLATFORM_HEIGHT / 2 - h.height / 2, b.w, h.height, color, 0)
                        .setStrokeStyle(2, color, 0).setDepth(DEPTH);
                    this.items.push({ h, kind: 'surge', b, g });
                }
            } else if (h.type === 'slickZone') {
                for (const [x0, x1] of h.segments) {
                    const g = s.add.rectangle((x0 + x1) / 2, CONFIG.GROUND_TOP - 2, x1 - x0, 4, color, 0.45).setDepth(DEPTH);
                    this.items.push({ h, kind: 'slick', x0, x1, g });
                }
            } else if (h.type === 'energyBeam') {
                for (const b of h.beams) {
                    const g = s.add.rectangle((b.x0 + b.x1) / 2, b.y, b.x1 - b.x0, h.thickness, color, 1).setAlpha(0).setDepth(DEPTH);
                    this.items.push({ h, kind: 'beam', b, g });
                }
            } else if (h.type === 'empPulse') {
                // Screen-space ring (fixed to the view): it reads as arena-wide.
                const g = s.add.circle(CONFIG.ARENA_WIDTH / 2, CONFIG.ARENA_HEIGHT / 2, 10)
                    .setStrokeStyle(4, color, 0).setScrollFactor(0).setDepth(DEPTH);
                this.items.push({ h, kind: 'emp', g });
            } else if (h.type === 'toxicPuddle') {
                for (const [x0, x1] of h.segments) {
                    const g = s.add.rectangle((x0 + x1) / 2, CONFIG.GROUND_TOP - 3, x1 - x0, 6, color, 0.7).setDepth(DEPTH);
                    this.items.push({ h, kind: 'toxic', x0, x1, g });
                }
                this.poison = new Map();
            } else if (h.type === 'scrapCover') {
                const key = map.art && map.art.props && map.art.props.scrap ? map.art.props.scrap.key : null;
                for (const x of h.xs) {
                    const y = CONFIG.GROUND_TOP - h.height / 2;
                    const g = key && s.textures.exists(key)
                        ? s.add.image(x, CONFIG.GROUND_TOP, key).setOrigin(0.5, 1).setDisplaySize(h.width + 8, h.height + 8).setDepth(DEPTH)
                        : s.add.rectangle(x, y, h.width, h.height, 0x4a2e2a).setDepth(DEPTH);
                    this.items.push({ h, kind: 'scrap', x, y, w: h.width, hgt: h.height, hp: h.hp, g, broken: false });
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
        for (const it of this.items) if (it.g && it.g.active) it.g.setVisible(on && !it.broken);
        if (!on) {
            this.jammed = false;
            for (const pl of this.scene.players || []) {
                pl.setZoneGravity(1);
                if (pl.setTraction) pl.setTraction(1);
            }
        }
    }

    /** empPulse: true while abilities are jammed (AbilityController refuses to fire). */
    abilitiesJammed() {
        return this.active && this.jammed;
    }

    /** toxicPuddle: true while a hero is poisoned (HUD / tests). */
    poisoned(pl) {
        return !!(this.poison && this.poison.has(pl));
    }

    /** scrapCover: a slash rect hits each intact pile once per swing (`hits`). Returns piles hit. */
    hitRect(r, hits) {
        if (!this.active) return 0;
        let n = 0;
        for (const it of this.items) {
            if (it.kind !== 'scrap' || it.broken || hits.has(it)) continue;
            if (!overlaps(r, { x: it.x - it.w / 2, y: it.y - it.hgt / 2, w: it.w, h: it.hgt })) continue;
            hits.add(it);
            this.damageScrap(it);
            n++;
        }
        return n;
    }

    /** scrapCover: an enemy shot (rect) that reaches an intact pile stops there and chips it. */
    blocksShot(r) {
        if (!this.active) return false;
        for (const it of this.items) {
            if (it.kind !== 'scrap' || it.broken) continue;
            if (!overlaps(r, { x: it.x - it.w / 2, y: it.y - it.hgt / 2, w: it.w, h: it.hgt })) continue;
            this.damageScrap(it);
            return true;
        }
        return false;
    }

    damageScrap(it) {
        const s = this.scene;
        it.hp -= 1;
        s.tweens.killTweensOf(it.g);
        it.g.setAlpha(1);
        if (it.hp > 0) {
            s.tweens.add({ targets: it.g, alpha: 0.45, duration: 60, yoyo: true });
            return;
        }
        // Broken: its tweens go first, then the pile (no tween left pointing at it).
        it.broken = true;
        if (s.vfx) s.vfx.dustPuff(it.x, CONFIG.GROUND_TOP);
        it.g.destroy();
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
        const traction = new Map(heroes.map((pl) => [pl, 1]));
        let jammed = false;
        const cued = new Set(); // one cue per hazard kind per tick: in-sync items share it
        const cue = (it, phase) => {
            if (phase !== it.lastPhase && phase === 'warn' && !cued.has(it.kind)) {
                cued.add(it.kind);
                audio.playTelegraph(WARN_CUES[it.kind]);
            }
            it.lastPhase = phase;
        };
        for (const it of this.items) {
            const h = it.h;
            if (it.kind === 'laser') {
                const phase = cyclePhase(this.time, h.offMs, h.warnMs, h.activeMs);
                cue(it, phase);
                it.g.setAlpha(phase === 'live' ? 0.85 : phase === 'warn' ? (Math.floor(this.time / 80) % 2 ? 0.35 : 0.1) : 0);
                if (phase !== 'live') continue;
                const r = { x: it.x - h.width / 2, y: 0, w: h.width, h: CONFIG.WORLD_HEIGHT };
                for (const pl of heroes) if (overlaps(r, heroRect(pl))) pl.takeDamage(h.damage, it.x, 'hazard', 'Laser Grid');
            } else if (it.kind === 'plasma') {
                for (const pl of heroes) {
                    if (pl.sprite.x < it.x0 || pl.sprite.x > it.x1) continue;
                    const due = it.nextTick.get(pl) ?? 0;
                    if (this.time < due) continue;
                    if (this.scene.hitWithGroundHazard(pl, h.damage, pl.sprite.x, { attacker: 'Plasma Floor' })) it.nextTick.set(pl, this.time + h.tickMs);
                }
            } else if (it.kind === 'steam') {
                const phase = cyclePhase(this.time, h.offMs, h.warnMs, h.activeMs);
                cue(it, phase);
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
                cue(it, warn ? 'warn' : live ? 'live' : 'off');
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
            } else if (it.kind === 'surge') {
                const phase = cyclePhase(this.time, h.offMs, h.warnMs, h.activeMs);
                cue(it, phase);
                const flick = Math.floor(this.time / 70) % 2;
                it.g.setFillStyle(h.color, phase === 'live' ? (flick ? 0.35 : 0.22) : phase === 'warn' ? 0.06 : 0);
                it.g.setStrokeStyle(2, h.color, phase === 'live' ? 0.9 : phase === 'warn' ? (flick ? 0.6 : 0.15) : 0);
                if (phase !== 'live') continue;
                const r = { x: it.b.x - it.b.w / 2, y: it.g.y - h.height / 2, w: it.b.w, h: h.height };
                for (const pl of heroes) if (overlaps(r, heroRect(pl))) pl.takeDamage(h.damage, it.b.x, 'hazard', 'Billboard Surge');
            } else if (it.kind === 'slick') {
                for (const pl of heroes) {
                    // Feet on the floor line, not isAirborne(): a dash turns gravity off, so
                    // Arcade stops reporting the ground mid-dash, and the slide is decided then.
                    const onFloor = Math.abs(pl.sprite.body.bottom - CONFIG.GROUND_TOP) <= 4;
                    if (!onFloor || pl.sprite.x < it.x0 || pl.sprite.x > it.x1) continue;
                    traction.set(pl, Math.min(traction.get(pl), h.traction));
                }
            } else if (it.kind === 'beam') {
                // Each beam runs the same cycle, shifted by its offsetMs.
                const period = h.offMs + h.warnMs + h.activeMs;
                const phase = cyclePhase(this.time + period - (it.b.offsetMs % period), h.offMs, h.warnMs, h.activeMs);
                cue(it, phase);
                it.g.setAlpha(phase === 'live' ? 0.9 : phase === 'warn' ? (Math.floor(this.time / 80) % 2 ? 0.4 : 0.12) : 0);
                if (phase !== 'live') continue;
                const r = { x: it.b.x0, y: it.b.y - h.thickness / 2, w: it.b.x1 - it.b.x0, h: h.thickness };
                for (const pl of heroes) if (overlaps(r, heroRect(pl))) pl.takeDamage(h.damage, pl.sprite.x - (pl.facing || 1), 'hazard', 'Energy Beam');
            } else if (it.kind === 'emp') {
                const p = this.time % h.periodMs;
                const warnFrom = h.periodMs - h.jamMs - h.warnMs;
                const warn = p >= warnFrom && p < warnFrom + h.warnMs;
                const jam = p >= warnFrom + h.warnMs;
                cue(it, warn ? 'warn' : jam ? 'live' : 'off');
                jammed = jammed || jam;
                if (warn) {
                    const k = (p - warnFrom) / h.warnMs;
                    it.g.setRadius(40 + k * 560).setStrokeStyle(4, h.color, 0.25 + 0.5 * k);
                } else if (jam) {
                    it.g.setRadius(640).setStrokeStyle(10, h.color, Math.floor(this.time / 90) % 2 ? 0.35 : 0.15);
                } else {
                    it.g.setStrokeStyle(4, h.color, 0);
                }
            } else if (it.kind === 'toxic') {
                for (const pl of heroes) {
                    if (pl.isAirborne() || pl.sprite.x < it.x0 || pl.sprite.x > it.x1) continue;
                    const st = this.poison.get(pl) || { until: 0, nextTick: this.time };
                    st.until = this.time + h.lingerMs;
                    this.poison.set(pl, st);
                }
                it.g.setAlpha(0.55 + 0.2 * Math.sin(this.time / 300));
            } else if (it.kind === 'scrap') {
                // Static cover: hits come through hitRect / blocksShot.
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
        for (const [pl, t] of traction) if (pl.setTraction) pl.setTraction(t);
        this.jammed = jammed;
        // Poison (toxicPuddle): ticks on world time while it lasts, also off the puddle.
        if (this.poison) {
            const tox = this.map.hazards.find((x) => x.type === 'toxicPuddle');
            for (const [pl, st] of this.poison) {
                if (pl.downed || this.time > st.until) {
                    this.poison.delete(pl);
                    continue;
                }
                if (this.time < st.nextTick) continue;
                st.nextTick = this.time + tox.tickMs;
                if (pl.takePoison) pl.takePoison(tox.damage);
            }
        }
    }

    clear() {
        this.destroy();
        this.jammed = false;
        for (const pl of this.scene.players || []) {
            pl.setZoneGravity(1);
            if (pl.setTraction) pl.setTraction(1);
        }
    }

    /** Scene shutdown: drop the shapes only (the heroes' bodies are already gone). */
    destroy() {
        for (const it of this.items) {
            if (!it.g || !it.g.active) continue;
            this.scene.tweens.killTweensOf(it.g);
            it.g.destroy();
        }
        this.items = [];
        this.poison = null;
    }
}
