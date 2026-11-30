// Bosses on every 5th wave: the map's boss first (sovereignMaps.js mapBoss), then the cycle
// Chrono Enforcer -> Volt Behemoth -> Crimson Samurai. HP 15 * 30 * (1 + 0.4i) plus 150 * (1 + 0.3i)
// armor (i = floor(N/5) - 1). Intro: BOSS_INTRO overlay (WARNING banner + camera zoom).
// Kill: 'boss:killed', 80 ms hitstop, 25 Cyber Cores (x2 on a first clear), a High-Tier draft.
//
// Two phases (Part 2). Phase 1 runs at 100-50% HP; damage that would cross 50% stops at exactly
// half (capDamage) and starts a TRANSITION_MS invulnerable roar with a shockwave ring and the
// minion summon, so no burst skips phase 2. Each phase cycles its own telegraphed attacks (red
// shapes first, damage after; PHASE_ATTACKS). The map's hazards fire together during the fight
// (MapSystem.syncHazards at the start, re-triggered by some phase 2 attacks).
//   chrono_enforcer  P1: chrono_blink (blink behind the player + 2-hit slash), temporal_bubble (a
//                    field slowing every projectile inside), timebeam.
//                    P2: echo_clones (afterimages replay its last blink paths), temporal_bubble
//                    (now also bursts the steam vents), chrono_blink, ring.
//   volt_behemoth    P1: seismic_slam (an expanding shockwave), arc_conduit (tethered to the
//                    nearest lantern / landmark, it arcs into the player each 0.5 s until a
//                    landmark breaks the line of sight: the tether snaps and it reels), chain.
//                    P2: magnetized_charge (a charge that stuns it 1.5 s when it hits a landmark),
//                    lantern_wave (every map hazard spot fires), seismic_slam, spiral.
//   crimson_samurai  P1: iaijutsu_draw (a full-lane slash: dash through it or parry it, a parry
//                    staggers it), petal_volley (a parriable fan), cross.
//                    P2: triple_phantom_cut (3 telegraphed dashes, then a 1.5 s recovery window),
//                    crimson_domain (a ring of root eruptions around the fight), iaijutsu_draw, petal_volley.
import { SOV, bossStatsFor } from '../data/sovereign.js';
import { STATE } from './GameStateMachine.js';
import { animKey } from '../anim/Animations.js';
import { getSovMap, bossArchetypeFor, SOV_BOSS_IDS } from '../data/sovereignMaps.js';

const INTRO_MS = 2200;
const RED = 0xff3355;
export const TRANSITION_MS = 1200;
export const PHASE2_AT = 0.5;

export const PHASE_ATTACKS = [
    [['chrono_blink', 'temporal_bubble', 'timebeam'], ['echo_clones', 'temporal_bubble', 'chrono_blink', 'ring']],
    [['seismic_slam', 'arc_conduit', 'chain'], ['magnetized_charge', 'lantern_wave', 'seismic_slam', 'spiral']],
    [['iaijutsu_draw', 'petal_volley', 'cross'], ['triple_phantom_cut', 'crimson_domain', 'iaijutsu_draw', 'petal_volley']],
];
const TIMING = { tele: 850, recover: 900 };
const TELE_MS = { iaijutsu_draw: 1000, arc_conduit: 700, lantern_wave: 500, crimson_domain: 600, triple_phantom_cut: 450 };
const ART = ['boss-chrono_enforcer', 'boss-volt_behemoth', 'boss-crimson_samurai'];
// Attacks that play the boss's attack animation (then back to idle).
const ATTACK_ANIM = {
    slam: 'boss-volt_behemoth-slam', chain: 'boss-volt_behemoth-slam', seismic_slam: 'boss-volt_behemoth-slam', magnetized_charge: 'boss-volt_behemoth-slam',
    charge: 'boss-crimson_samurai-iai', cross: 'boss-crimson_samurai-iai', iaijutsu_draw: 'boss-crimson_samurai-iai', triple_phantom_cut: 'boss-crimson_samurai-iai',
};
const clampX = (v) => Math.max(60, Math.min(SOV.WORLD_W - 60, v));
const clampY = (v) => Math.max(60, Math.min(SOV.WORLD_H - 60, v));

/** Distance from (px, py) to the segment (x0, y0)-(x1, y1). */
function segDist(px, py, x0, y0, x1, y1) {
    const vx = x1 - x0;
    const vy = y1 - y0;
    const l2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((px - x0) * vx + (py - y0) * vy) / l2));
    return Math.hypot(x0 + vx * t - px, y0 + vy * t - py);
}

export class BossDirector {
    constructor(scene) {
        this.scene = scene;
        this.boss = null;
        this.done = false;
        this.telegraphed = new Set();
        this.telegraphLog = [];
        this.slowZones = [];          // temporal bubbles: { x, y, r, mult, until }
        this.g = scene.add.graphics().setDepth(4);
        scene.events.on('enemy:killed', this.onKill, this);
        scene.events.once('shutdown', () => scene.events.off('enemy:killed', this.onKill, this));
    }

    /** Boss id of the current / last boss ('chrono_enforcer' | 'volt_behemoth' | 'crimson_samurai'), null before any. */
    get bossId() { return this.archetype == null ? null : SOV_BOSS_IDS[this.archetype]; }

    begin(wave) {
        const s = this.scene;
        this.done = false;
        const st = bossStatsFor(wave);
        this.archetype = bossArchetypeFor(getSovMap(s.mapId), st.index); // the map's boss first, then the cycle
        const p = s.player;
        const bx = Math.max(200, Math.min(SOV.WORLD_W - 200, p.x));
        const by = Math.max(200, Math.min(SOV.WORLD_H - 200, p.y - 240));
        const b = s.enemies.spawn('boss', bx, by, wave, {
            anim: ART[this.archetype], hp: st.hp, shield: st.armor, r: 46, isBoss: true,
        });
        b.bossName = SOV.BOSS_NAMES[this.archetype];
        b.speed = 0;
        this.boss = b;
        this.step = 0;
        this.phase = 'idle';
        this.phaseUntil = s.simNow + 1200;
        this.bossPhase = 1;
        this.transitionUntil = 0;
        this.stunUntil = 0;
        this.summoned = false;
        this.attack = null;
        this.paths = [];             // chrono_blink paths for echo_clones
        this.slowZones = [];
        this.wave = wave;
        this.centre = { x: bx, y: by };
        // Hazards fire together during the fight, starting shortly after the intro.
        if (s.map) s.map.syncHazards(s.simNow + 1500);
        s.fsm.requestOverlay(STATE.BOSS_INTRO, () => this.intro(), null);
    }

    intro() {
        const s = this.scene;
        const cam = s.cameras.main;
        s.audioSys.bossWarning();
        s.scene.get('SovHud').showBanner('WARNING', `${this.boss.bossName.toUpperCase()} APPROACHES`, INTRO_MS);
        cam.zoomTo(SOV.CAMERA_ZOOM * 0.8, 400, 'Sine.easeOut');
        s.time.delayedCall(INTRO_MS, () => {
            cam.zoomTo(SOV.CAMERA_ZOOM, 300, 'Sine.easeIn');
            if (s.fsm.is(STATE.BOSS_INTRO)) s.fsm.closeOverlay();
        });
    }

    onKill({ enemy, isBoss }) {
        if (!isBoss || enemy !== this.boss) return;
        const s = this.scene;
        this.boss = null;
        this.attack = null;
        this.slowZones = [];
        this.g.clear();
        s.stats.bossesKilled++;
        s.juice.hitstop(SOV.HITSTOP_BOSS_KILL, 'bossKill');
        s.juice.rumble(400, 0.012);
        s.audioSys.bossKill();
        const cores = s.awardCores(SOV.CORES.boss, true);
        for (const e of [...s.enemies.list]) s.combat.kill(e, 'bossDeath');
        s.events.emit('boss:killed', { wave: this.wave, cores, id: this.bossId });
        s.xp.requestDraft(true);
        this.done = true;
    }

    get transitioning() { return !!this.boss && this.scene.simNow < this.transitionUntil; }

    /**
     * CombatSystem asks before a hit lands on the boss: in phase 1, damage stops at exactly half
     * HP and the phase transition starts. Returns the damage to apply.
     */
    capDamage(e, dmg) {
        if (e !== this.boss || this.bossPhase !== 1) return dmg;
        const half = e.maxHp * PHASE2_AT;
        if (e.hp - dmg > half) return dmg;
        const capped = Math.max(0, e.hp - half);
        this.startTransition();
        return capped;
    }

    startTransition() {
        const s = this.scene;
        const b = this.boss;
        const now = s.simNow;
        this.bossPhase = 'transition';
        this.transitionUntil = now + TRANSITION_MS;
        b.immuneFrom = now;
        b.immuneUntil = now + TRANSITION_MS;
        this.attack = null;
        this.phase = 'idle';
        this.phaseUntil = now + TRANSITION_MS;
        // Roar + shockwave: an expanding ring that shoves the player off.
        s.enemies.hazards.push({ kind: 'slam', x: b.x, y: b.y, r: 0, prevR: 0, maxR: 360, t: 0, ms: 500, damage: 10, knockback: 320, hit: false, owner: b.uid });
        s.audioSys.roar && s.audioSys.roar();
        s.juice.rumble(400, 0.012);
        s.fx.ring(b.x, b.y, RED, 8);
        const hud = s.scene.get('SovHud');
        if (hud && hud.showBanner) hud.showBanner('PHASE 2', `${b.bossName.toUpperCase()} UNLEASHED`, 1200);
        if (!this.summoned) this.summon();
        s.events.emit('boss:phase', { phase: 2, id: this.bossId });
    }

    /** Telegraph shape drawn this frame. */
    tele(kind, data) {
        this.telegraphed.add(this.attack.name);
        const g = this.g;
        const k = 0.25 + 0.35 * Math.abs(Math.sin(this.scene.simNow / 90));
        g.fillStyle(RED, k * 0.5).lineStyle(2, RED, 0.9);
        if (kind === 'circle') { g.fillCircle(data.x, data.y, data.r); g.strokeCircle(data.x, data.y, data.r); }
        if (kind === 'ring') g.strokeCircle(data.x, data.y, data.r);
        if (kind === 'line') {
            g.lineStyle(data.w, RED, k);
            g.lineBetween(data.x0, data.y0, data.x1, data.y1);
        }
    }

    hurtIf(cond, dmg) {
        if (cond) return this.scene.player.takeDamage(dmg, this.boss.x, this.boss.y);
        return false;
    }

    orb(angle, speed = 260, tint = 0xff6680) {
        const b = this.boss;
        this.scene.projectiles.fire(b.x + Math.cos(angle) * 40, b.y + Math.sin(angle) * 40, Math.cos(angle) * speed, Math.sin(angle) * speed, { tint });
    }

    /** Projectile speed factor at (x, y): temporal bubbles slow everything inside them. */
    projectileTimeScale(x, y) {
        for (const z of this.slowZones) if ((x - z.x) ** 2 + (y - z.y) ** 2 <= z.r * z.r) return z.mult;
        return 1;
    }

    /** dt: sim seconds; now: sim ms. */
    update(dt, now) {
        const b = this.boss;
        this.g.clear();
        if (this.slowZones.length) this.slowZones = this.slowZones.filter((z) => now < z.until);
        if (!b || !b.alive) return;
        const s = this.scene;
        const p = s.player;
        const dx = p.x - b.x;
        const dy = p.y - b.y;
        const dist = Math.hypot(dx, dy) || 1;
        b.setFlipX(dx < 0);
        this.drawZones(now);

        if (this.bossPhase === 'transition') {
            const t = 1 - (this.transitionUntil - now) / TRANSITION_MS;
            this.g.lineStyle(4, RED, 0.8 * (1 - t)).strokeCircle(b.x, b.y, 60 + 300 * t);
            if (now < this.transitionUntil) return;
            this.bossPhase = 2;
            this.step = 0;
            this.phaseUntil = now + 500;
        }
        if (now < this.stunUntil) {
            // Punish window: no movement, no attacks.
            this.g.lineStyle(2, 0xffe14a, 0.8).strokeCircle(b.x, b.y - 60, 10 + 4 * Math.sin(now / 60));
            return;
        }
        if (this.phase === 'idle') {
            // Archetype movement: hover at range / advance / circle-strafe.
            const want = [240, 160, 260][this.archetype]; // keep the boss on screen below the HUD
            const dir = dist > want ? 1 : -0.6;
            const sp = [120, 70, 150][this.archetype] * (this.bossPhase === 2 ? 1.15 : 1);
            let vx = (dx / dist) * sp * dir;
            let vy = (dy / dist) * sp * dir;
            if (this.archetype === 2) { vx += (-dy / dist) * sp; vy += (dx / dist) * sp; }
            b.x = clampX(b.x + vx * dt);
            b.y = clampY(b.y + vy * dt);
            if (now >= this.phaseUntil) this.startAttack(now);
            return;
        }
        const a = this.attack;
        if (this.phase === 'tele') {
            this.telegraph(a, now);
            if (now >= a.fireAt) { this.phase = 'exec'; this.execute(a, now); }
            return;
        }
        if (this.phase === 'exec') {
            this.executing(a, dt, now);
            if (this.attack && now >= a.endAt) this.endAttack(now);
        }
    }

    endAttack(now) {
        this.phase = 'idle';
        this.phaseUntil = now + TIMING.recover;
        this.attack = null;
    }

    drawZones(now) {
        for (const z of this.slowZones) {
            this.g.fillStyle(0x5ef2ff, 0.08).fillCircle(z.x, z.y, z.r);
            this.g.lineStyle(2, 0x5ef2ff, 0.5 + 0.3 * Math.sin(now / 120)).strokeCircle(z.x, z.y, z.r);
        }
    }

    get attackList() { return PHASE_ATTACKS[this.archetype][this.bossPhase === 2 ? 1 : 0]; }

    startAttack(now) {
        const s = this.scene;
        const p = s.player;
        const b = this.boss;
        const list = this.attackList;
        const name = list[this.step % list.length];
        this.step++;
        const ang = Math.atan2(p.y - b.y, p.x - b.x);
        const tele = TELE_MS[name] || TIMING.tele;
        this.attack = { name, start: now, fireAt: now + tele, endAt: now + tele + 150, ang, tx: p.x, ty: p.y, phase: this.bossPhase };
        const a = this.attack;
        if (name === 'chain') a.points = [0, 1, 2].map((i) => ({ x: p.x + Math.cos(i * 2.1) * 90 * i, y: p.y + Math.sin(i * 2.1) * 90 * i }));
        if (name === 'rewind') { a.tx = p.x + Math.cos(ang) * 120; a.ty = p.y + Math.sin(ang) * 120; }
        if (name === 'charge') { a.tx = b.x + Math.cos(ang) * 620; a.ty = b.y + Math.sin(ang) * 620; a.endAt = a.fireAt + 450; }
        if (name === 'spiral') a.endAt = a.fireAt + 1000;
        if (name === 'chrono_blink') { a.tx = clampX(p.x + Math.cos(ang) * 110); a.ty = clampY(p.y + Math.sin(ang) * 110); a.endAt = a.fireAt + 450; }
        if (name === 'echo_clones') a.paths = this.paths.length ? this.paths.slice(-2) : [{ x0: b.x, y0: b.y, x1: p.x, y1: p.y }];
        if (name === 'magnetized_charge') { a.tx = clampX(b.x + Math.cos(ang) * 700); a.ty = clampY(b.y + Math.sin(ang) * 700); a.endAt = a.fireAt + 520; }
        if (name === 'arc_conduit') {
            a.anchor = this.conduitAnchor();
            if (!a.anchor) { a.name = 'chain'; a.points = [0, 1, 2].map((i) => ({ x: p.x + Math.cos(i * 2.1) * 90 * i, y: p.y + Math.sin(i * 2.1) * 90 * i })); }
        }
        if (name === 'iaijutsu_draw') { a.dx = Math.cos(ang); a.dy = Math.sin(ang); }
        if (name === 'triple_phantom_cut') { a.cut = 0; a.endAt = Infinity; }
        if (name === 'crimson_domain') a.centre = { x: b.x, y: b.y };
        this.phase = 'tele';
        this.telegraphLog.push({ name: a.name, at: now, phase: this.bossPhase });
        s.audioSys.telegraph();
        s.events.emit('boss:telegraph', a.name);
    }

    /** The volt conduit's anchor: the nearest stone lantern, else the nearest landmark solid. */
    conduitAnchor() {
        const s = this.scene;
        const b = this.boss;
        if (!s.map || !s.map.solids.length) return null;
        const by = (list) => list.slice().sort((u, v) => Math.hypot(u.x - b.x, u.y - b.y) - Math.hypot(v.x - b.x, v.y - b.y))[0];
        return by(s.map.solids.filter((o) => o.kind === 'stone_lantern')) || by(s.map.solids);
    }

    /** True when a landmark (other than `skip`) stands between (x0, y0) and (x1, y1). */
    blocked(x0, y0, x1, y1, skip = null) {
        const map = this.scene.map;
        if (!map) return false;
        for (const o of map.solids) if (o !== skip && segDist(o.x, o.y, x0, y0, x1, y1) < o.r) return true;
        return false;
    }

    telegraph(a, now) {
        const b = this.boss;
        const far = (ang, len = 1400) => ({ x0: b.x, y0: b.y, x1: b.x + Math.cos(ang) * len, y1: b.y + Math.sin(ang) * len });
        switch (a.name) {
            case 'ring': this.tele('circle', { x: b.x, y: b.y, r: 70 + 30 * Math.sin(now / 80) }); break;
            case 'timebeam': this.tele('line', { ...far(a.ang), w: 30 }); break;
            case 'rewind': this.tele('circle', { x: a.tx, y: a.ty, r: 140 }); break;
            case 'slam': this.tele('circle', { x: b.x, y: b.y, r: 190 }); break;
            case 'chain': for (const pt of a.points) this.tele('circle', { x: pt.x, y: pt.y, r: 75 }); break;
            case 'spiral': this.tele('circle', { x: b.x, y: b.y, r: 60 }); break;
            case 'charge': this.tele('line', { x0: b.x, y0: b.y, x1: a.tx, y1: a.ty, w: 60 }); break;
            case 'fan': for (let i = -2; i <= 2; i++) this.tele('line', { ...far(a.ang + i * 0.22, 380), w: 6 }); break;
            case 'cross':
                this.tele('line', { x0: a.tx - 500, y0: a.ty - 500, x1: a.tx + 500, y1: a.ty + 500, w: 34 });
                this.tele('line', { x0: a.tx - 500, y0: a.ty + 500, x1: a.tx + 500, y1: a.ty - 500, w: 34 });
                break;
            case 'chrono_blink': this.tele('circle', { x: a.tx, y: a.ty, r: 110 }); break;
            case 'temporal_bubble': this.tele('circle', { x: b.x, y: b.y, r: 220 }); break;
            case 'echo_clones': for (const q of a.paths) this.tele('line', { x0: q.x0, y0: q.y0, x1: q.x1, y1: q.y1, w: 50 }); break;
            case 'seismic_slam': this.tele('circle', { x: b.x, y: b.y, r: 300 }); break;
            case 'arc_conduit': this.tele('line', { x0: b.x, y0: b.y, x1: a.anchor.x, y1: a.anchor.y, w: 10 }); break;
            case 'magnetized_charge': this.tele('line', { x0: b.x, y0: b.y, x1: a.tx, y1: a.ty, w: 70 }); break;
            case 'lantern_wave':
                for (const h of this.scene.map ? this.scene.map.hazards : []) if (!h.temp) this.tele('ring', { x: h.x, y: h.y, r: h.radius });
                break;
            case 'iaijutsu_draw':
                this.tele('line', { x0: b.x - a.dx * 2400, y0: b.y - a.dy * 2400, x1: b.x + a.dx * 2400, y1: b.y + a.dy * 2400, w: 70 });
                break;
            case 'petal_volley': for (let i = -4; i <= 4; i++) this.tele('line', { ...far(a.ang + i * 0.16, 380), w: 5 }); break;
            case 'triple_phantom_cut': this.tele('line', { x0: b.x, y0: b.y, x1: a.tx, y1: a.ty, w: 60 }); break;
            case 'crimson_domain': this.tele('ring', { x: a.centre.x, y: a.centre.y, r: 460 }); break;
            default: break;
        }
    }

    execute(a, now) {
        const s = this.scene;
        const p = s.player;
        const b = this.boss;
        const near = (x, y, r) => (p.x - x) ** 2 + (p.y - y) ** 2 <= (r + p.r) ** 2;
        const onLine = (x0, y0, x1, y1, w) => segDist(p.x, p.y, x0, y0, x1, y1) <= w / 2 + p.r;
        s.juice.shake(Math.cos(a.ang), Math.sin(a.ang), 10);
        if (ATTACK_ANIM[a.name]) b.play(animKey(ATTACK_ANIM[a.name])).chain(animKey(ART[this.archetype]));
        switch (a.name) {
            case 'ring': for (let i = 0; i < 16; i++) this.orb((i / 16) * Math.PI * 2, 230); break;
            case 'timebeam':
                this.hurtIf(onLine(b.x, b.y, b.x + Math.cos(a.ang) * 1400, b.y + Math.sin(a.ang) * 1400, 30), 20);
                s.fx.spawn('sov_spark', b.x + Math.cos(a.ang) * 700, b.y + Math.sin(a.ang) * 700, { rot: a.ang, scale: 120, tint: 0x5ef2ff, life: 220, add: true });
                break;
            case 'rewind':
                b.x = clampX(a.tx);
                b.y = clampY(a.ty);
                this.hurtIf(near(b.x, b.y, 140), 18);
                s.fx.ring(b.x, b.y, 0x5ef2ff, 4);
                break;
            case 'slam': this.hurtIf(near(b.x, b.y, 190), 22); s.fx.ring(b.x, b.y, 0xfff04d, 6); s.juice.rumble(200, 0.008); break;
            case 'chain':
                for (const pt of a.points) { s.fx.burst(pt.x, pt.y, 0xfff04d, 12, 300); }
                this.hurtIf(a.points.some((pt) => near(pt.x, pt.y, 75)), 16);
                break;
            case 'fan': for (let i = -2; i <= 2; i++) this.orb(a.ang + i * 0.22, 300); break;
            case 'cross':
                this.hurtIf(onLine(a.tx - 500, a.ty - 500, a.tx + 500, a.ty + 500, 34) || onLine(a.tx - 500, a.ty + 500, a.tx + 500, a.ty - 500, 34), 20);
                s.fx.burst(a.tx, a.ty, RED, 20, 420);
                break;
            case 'chrono_blink':
                this.paths.push({ x0: b.x, y0: b.y, x1: a.tx, y1: a.ty });
                if (this.paths.length > 4) this.paths.shift();
                s.fx.afterimage(b.x, b.y, b, 0x5ef2ff);
                b.x = a.tx;
                b.y = a.ty;
                this.hurtIf(near(b.x, b.y, 110), 16);
                s.fx.ring(b.x, b.y, 0x5ef2ff, 3);
                break;
            case 'temporal_bubble':
                this.slowZones.push({ x: b.x, y: b.y, r: 240, mult: 0.35, until: now + 4000 });
                for (let i = 0; i < 12; i++) this.orb((i / 12) * Math.PI * 2, 220, 0x5ef2ff);
                if (a.phase === 2 && s.map) a.hazards = s.map.triggerHazards(now); // vents burst in step with the bubble
                break;
            case 'echo_clones':
                for (const q of a.paths) {
                    for (let k = 0; k <= 4; k++) s.fx.afterimage(q.x0 + (q.x1 - q.x0) * (k / 4), q.y0 + (q.y1 - q.y0) * (k / 4), b, 0x5ef2ff);
                }
                this.hurtIf(a.paths.some((q) => onLine(q.x0, q.y0, q.x1, q.y1, 50)), 18);
                break;
            case 'seismic_slam':
                s.enemies.hazards.push({ kind: 'slam', x: b.x, y: b.y, r: 0, prevR: 0, maxR: 320, t: 0, ms: 450, damage: 20, knockback: 260, hit: false, owner: b.uid });
                s.juice.rumble(250, 0.01);
                break;
            case 'arc_conduit': a.endAt = now + 3000; a.nextZap = now; break;
            case 'magnetized_charge': a.sx = b.x; a.sy = b.y; a.hit = false; break;
            case 'lantern_wave': a.hazards = s.map ? s.map.triggerHazards(now) : 0; break;
            case 'iaijutsu_draw': {
                const lane = [b.x - a.dx * 2400, b.y - a.dy * 2400, b.x + a.dx * 2400, b.y + a.dy * 2400];
                if (onLine(...lane, 70)) {
                    if (p.parrying) {
                        // A clean parry turns the draw: the samurai staggers.
                        p.onParry();
                        this.stunUntil = now + 900;
                        a.parried = true;
                        s.events.emit('boss:parried', a.name);
                    } else this.hurtIf(true, 26);
                }
                const reach = Math.min(700, Math.hypot(p.x - b.x, p.y - b.y) + 200);
                s.fx.afterimage(b.x, b.y, b, RED);
                b.x = clampX(b.x + a.dx * reach);
                b.y = clampY(b.y + a.dy * reach);
                s.fx.burst(b.x, b.y, RED, 18, 420);
                break;
            }
            case 'petal_volley': for (let i = -4; i <= 4; i++) this.orb(a.ang + i * 0.16, 300, 0xff7fb0); break;
            case 'triple_phantom_cut': a.sub = 'dash'; a.sx = b.x; a.sy = b.y; a.subUntil = now + 260; a.hit = false; break;
            case 'crimson_domain':
                if (s.map) {
                    for (let i = 0; i < 12; i++) {
                        const ang = (i / 12) * Math.PI * 2;
                        s.map.addTempHazard({
                            kind: 'root_eruption', label: 'Crimson Domain', x: clampX(a.centre.x + Math.cos(ang) * 460), y: clampY(a.centre.y + Math.sin(ang) * 460),
                            radius: 75, telegraphMs: 1200, activeMs: 1800, damage: 10, slow: 0.4, slowMs: 2000,
                        }, now);
                    }
                }
                break;
            default: break;
        }
        s.audioSys.shoot();
    }

    executing(a, dt, now) {
        const s = this.scene;
        const b = this.boss;
        const p = s.player;
        if (a.name === 'spiral' && Math.floor((now - a.fireAt) / 60) > (a.shots || 0)) {
            a.shots = (a.shots || 0) + 1;
            this.orb(a.shots * 0.55, 240);
            this.orb(a.shots * 0.55 + Math.PI, 240);
        }
        if (a.name === 'charge') {
            const t = Math.min(1, (now - a.fireAt) / 450);
            const sx = a.sx ?? (a.sx = b.x);
            const sy = a.sy ?? (a.sy = b.y);
            b.x = clampX(sx + (a.tx - sx) * t);
            b.y = clampY(sy + (a.ty - sy) * t);
            s.fx.afterimage(b.x, b.y, b, RED);
        }
        if (a.name === 'chrono_blink' && !a.second && now >= a.fireAt + 250) {
            a.second = true; // the follow-up cut of the 2-hit slash
            this.hurtIf((p.x - b.x) ** 2 + (p.y - b.y) ** 2 <= (110 + p.r) ** 2, 16);
            s.fx.ring(b.x, b.y, 0x5ef2ff, 3);
        }
        if (a.name === 'arc_conduit') {
            const an = a.anchor;
            this.g.lineStyle(3, 0x5ef2ff, 0.8).lineBetween(b.x, b.y, an.x, an.y);
            const cut = this.blocked(b.x, b.y, p.x, p.y, an);
            if (cut) {
                // Line of sight broken behind a landmark: the tether snaps, the Behemoth reels.
                a.severed = true;
                this.stunUntil = now + 700;
                s.fx.burst(an.x, an.y, 0x5ef2ff, 16, 300);
                s.events.emit('boss:tetherSevered');
                this.endAttack(now);
                return;
            }
            this.g.lineStyle(2, 0xe8fdff, 0.6 + 0.4 * Math.abs(Math.sin(now / 37))).lineBetween(b.x, b.y, p.x, p.y);
            if (now >= a.nextZap) {
                a.nextZap = now + 500;
                a.zaps = (a.zaps || 0) + 1;
                p.takeDamage(8, b.x, b.y);
            }
        }
        if (a.name === 'magnetized_charge') {
            const t = Math.min(1, (now - a.fireAt) / 520);
            b.x = clampX(a.sx + (a.tx - a.sx) * t);
            b.y = clampY(a.sy + (a.ty - a.sy) * t);
            s.fx.afterimage(b.x, b.y, b, 0xfff04d);
            if (!a.hit && (p.x - b.x) ** 2 + (p.y - b.y) ** 2 <= (b.r + p.r) ** 2) { a.hit = true; p.takeDamage(22, b.x, b.y); }
            if (s.map && s.map.collide(b.x, b.y, b.r).hit) {
                // Slammed into a landmark: 1.5 s punish window.
                a.stunned = true;
                this.stunUntil = now + 1500;
                s.juice.rumble(300, 0.012);
                s.fx.burst(b.x, b.y, 0xfff04d, 24, 380);
                s.events.emit('boss:stunned', 'landmark');
                this.endAttack(now);
            }
        }
        if (a.name === 'triple_phantom_cut') this.phantomCut(a, now);
    }

    /** Three telegraphed dash cuts, then a recovery window (the boss stands stunned). */
    phantomCut(a, now) {
        const s = this.scene;
        const b = this.boss;
        const p = s.player;
        if (a.sub === 'dash') {
            const t = Math.min(1, 1 - (a.subUntil - now) / 260);
            const px0 = b.x;
            const py0 = b.y;
            b.x = clampX(a.sx + (a.tx - a.sx) * t);
            b.y = clampY(a.sy + (a.ty - a.sy) * t);
            s.fx.afterimage(b.x, b.y, b, RED);
            if (!a.hit && segDist(p.x, p.y, px0, py0, b.x, b.y) <= b.r + p.r) { a.hit = true; p.takeDamage(16, b.x, b.y); }
            if (t < 1) return;
            a.cut++;
            if (a.cut >= 3) {
                this.stunUntil = now + 1500;
                a.recovered = true;
                s.events.emit('boss:stunned', 'recovery');
                this.endAttack(now);
                return;
            }
            a.sub = 'tele';
            a.subUntil = now + TELE_MS.triple_phantom_cut;
            a.tx = clampX(p.x);
            a.ty = clampY(p.y);
            s.audioSys.telegraph();
            return;
        }
        this.tele('line', { x0: b.x, y0: b.y, x1: a.tx, y1: a.ty, w: 60 });
        if (now < a.subUntil) return;
        a.sub = 'dash';
        a.sx = b.x;
        a.sy = b.y;
        a.subUntil = now + 260;
        a.hit = false;
    }

    summon() {
        this.summoned = true;
        const s = this.scene;
        const b = this.boss;
        for (let i = 0; i < 8; i++) {
            const ang = (i / 8) * Math.PI * 2;
            s.enemies.spawn(i % 4 === 3 ? 'shooter' : 'rusher', b.x + Math.cos(ang) * 120, b.y + Math.sin(ang) * 120, this.wave);
        }
        s.fx.ring(b.x, b.y, RED, 5);
        s.events.emit('boss:summon');
    }

    /** Debug-hook view of the boss fight. */
    snapshot() {
        const b = this.boss;
        const now = this.scene.simNow;
        return {
            id: this.bossId, alive: !!(b && b.alive), done: this.done, name: b ? b.bossName : null,
            phase: this.bossPhase ?? null, // the last phase reached stays readable after the kill
            transitioning: this.transitioning,
            mapId: this.scene.mapId || null,
            hp: b ? Math.max(0, b.hp) : 0, maxHp: b ? b.maxHp : 0,
            invulnerable: !!b && b.alive && now >= (b.immuneFrom || 0) && now < (b.immuneUntil || 0),
            phaseTransitionRemainingMs: b && this.transitioning ? Math.round(this.transitionUntil - now) : 0,
            attack: this.attack ? this.attack.name : null, state: this.phase, stunned: !!b && now < this.stunUntil,
            telegraphed: [...this.telegraphed], log: this.telegraphLog.slice(-12), slowZones: this.slowZones.length,
        };
    }
}
