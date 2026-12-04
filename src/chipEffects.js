// Protocol Chip effects (M2): what each chip DOES in combat. One instance per run,
// created by GameScene. It listens to the HookBus (onDash, onParry, onHit, onKill,
// onWaveStart, onSheathe), reads each player's ChipManager (pl.chips) for the resolved
// behavior and calls the scene's existing services (hitEnemy, vfx, TimeController).
// Host only: a co-op Guest never creates one (the Host simulates everything).
//
// Every chip changes HOW a fight goes (zones, counters, marks, elements, refunds);
// none adds a flat stat. Damage numbers are tenths of blade damage (CHIP_DAMAGE_UNIT),
// so chips keep pace with upgrades, pacts and wave scaling.
// Time: hit-stop only (real time, clamped to MAX_HITSTOP_MS). No time scaling, ever.
import { CONFIG } from './config.js';
import {
    CHIPS, CHIP_SYNERGIES, CHIP_DAMAGE_UNIT, PERFECT_PARRY_MS, SHARDS_PER_BLOCKED, MAX_HITSTOP_MS,
} from './data/chips.js';
import { JuiceBus } from './systems/JuiceBus.js';

// ----- Elements: a small tag on hazards, shots and shooters; no reactions -----
export const ELEMENTS = Object.freeze({
    volt: { color: 0x7df9ff, css: '#7df9ff', stunMs: 450 },
    plasma: { color: 0xff6a3d, css: '#ff6a3d', ticks: 3, everyMs: 400, damage: 3 },
    toxic: { color: 0x9dff57, css: '#9dff57', ticks: 5, everyMs: 500, damage: 2 },
});
const HAZARD_ELEMENT = { laser: 'volt', surge: 'volt', beam: 'volt', plasma: 'plasma', steam: 'plasma', toxic: 'toxic' };
const ALWAYS_LIVE = new Set(['plasma', 'toxic']); // floor hazards have no off phase
const ENEMY_ELEMENT = { drone: 'volt', turret: 'volt', aegis: 'volt', gunner: 'plasma', sniper: 'plasma', boss: 'plasma', swarm: 'toxic', splitter: 'toxic' };

export function elementOfEnemy(e) {
    return (e && ENEMY_ELEMENT[e.type]) || 'volt';
}
export function elementOfBullet(b) {
    if (!b) return 'volt';
    if (b.fromBoss) return 'plasma';
    return b.owner && typeof b.owner === 'object' ? elementOfEnemy(b.owner) : 'volt';
}

const PHANTOM_COLOR = 0xb967ff;
const SKYKILLER_PULSE_GAP_MS = 1500; // the long freeze-frame pulse at most this often (the 80 ms hit always plays)
const CHAIN_FALLOFF = 0.6;          // each arc deals this share of the hit before it
const rects = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const heroRect = (pl) => ({
    x: pl.sprite.x - CONFIG.PLAYER_WIDTH / 2, y: pl.sprite.y - CONFIG.PLAYER_HEIGHT / 2,
    w: CONFIG.PLAYER_WIDTH, h: CONFIG.PLAYER_HEIGHT,
});
const enemyBox = (e) => ({ x: e.sprite.x - e.width / 2, y: e.sprite.y - e.height / 2, w: e.width, h: e.height });
const alive = (e) => e && !e.dead && e.sprite && e.sprite.active;
const SYN = Object.fromEntries(CHIP_SYNERGIES.map((x) => [x.id, x]));

export class ChipEffects {
    constructor(scene) {
        this.scene = scene;
        this.ghosts = [];          // Afterimage Dash zones
        this.marks = new Map();    // Phantom Sheathe: enemy -> owner
        this.burns = new Map();    // plasma / toxic: enemy -> { pl, el, ticks, next }
        this.markGfx = scene.add.graphics().setDepth(14);
        this.stats = { ghostHits: 0, shockwaves: 0, absorbed: 0, chains: 0, marks: 0, detonations: 0, skyRefunds: 0, ionShards: 0, sheathes: 0 };
        this.lastSkyPulseAt = -Infinity;
        this.juice = new JuiceBus(scene); // M5: every chip's hit-stop, shake, sound and trail
        this.handlers = {
            onDash: this.onDash, onParry: this.onParry, onHit: this.onHit,
            onKill: this.onKill, onWaveStart: this.onWaveStart, onSheathe: this.onSheathe,
        };
        for (const [name, fn] of Object.entries(this.handlers)) scene.hooks.on(name, fn, this);
    }

    destroy() {
        for (const [name, fn] of Object.entries(this.handlers)) this.scene.hooks.off(name, fn, this);
        for (const g of this.ghosts) g.g.destroy();
        this.ghosts = [];
        this.marks.clear();
        this.burns.clear();
        if (this.markGfx.active) this.markGfx.destroy();
    }

    // ----- helpers -----

    /** The resolved behavior of `id` for `pl`, or null when not owned. */
    b(pl, id) { return pl && pl.chips && !pl.downed ? pl.chips.behavior(id) : null; }
    syn(pl, id) { return !!(pl && pl.chips && pl.chips.hasSynergy(id)); }
    dmg(v) { return this.scene.bladeDamage() * (v / CHIP_DAMAGE_UNIT); }
    freeze(ms) { if (ms > 0) this.scene.timeController.triggerHitstop(Math.min(ms, MAX_HITSTOP_MS)); }
    tint(pl) { return pl.slot === 2 ? CONFIG.COOP_P2_TINT : (pl.trailColor ?? CONFIG.PLAYER_COLOR); }

    /** A chip hit: through hitEnemy (spark, number, onHit 'ability', kill), never feeding the combo. */
    hit(pl, e, damage, fromX) {
        if (!alive(e)) return null;
        e.invincibleUntil = 0;
        const dir = Math.sign(e.sprite.x - fromX) || 1;
        return this.scene.hitEnemy(pl, e, damage, { source: 'ability', fromX, dir, combo: false });
    }

    /** The element the current swing carries: an absorbed charge (consumed by the swing), or volt after a parry with Overvolt. */
    swingElement(pl) {
        if (pl.chipSwing === pl.slashHits) return pl.chipSwingElement;
        const rt = this.scene.runTime;
        let el = null;
        if (pl.chipCharge && pl.chipCharge.until >= rt) el = pl.chipCharge.element;
        else if (pl.slashEmpowered && this.b(pl, 'overvolt-conduit')) el = 'volt';
        if (pl.chipCharge && el === pl.chipCharge.element) pl.chipCharge = null;
        pl.chipSwing = pl.slashHits;
        pl.chipSwingElement = el;
        return el;
    }

    charge(pl, element, ms, label) {
        pl.chipCharge = { element, until: this.scene.runTime + ms };
        const E = ELEMENTS[element];
        this.scene.vfx.sparkBurst(pl.sprite.x, pl.sprite.y, E.color, 12);
        this.scene.vfx.floatText(pl.sprite.x, pl.sprite.y - 40, `${element.toUpperCase()} ${label}`, E.css, 14);
    }

    /** Hazard Siphon ate a shot or a hazard: the charge plus its sound and an element-tinted trail. */
    absorb(pl, el, H) {
        this.charge(pl, el, H.empowermentDurationMs, 'ABSORBED');
        this.juice.play(CHIPS['hazard-siphon'].juice, { owner: pl, x: pl.sprite.x, y: pl.sprite.y, color: ELEMENTS[el].color });
    }

    applyElement(pl, e, el) {
        if (!alive(e) || !ELEMENTS[el]) return;
        const E = ELEMENTS[el];
        const rt = this.scene.runTime;
        this.scene.vfx.sparkBurst(e.sprite.x, e.sprite.y, E.color, 8);
        if (el === 'volt') {
            if (e.type !== 'boss') e.stunnedUntil = Math.max(e.stunnedUntil || 0, rt + E.stunMs);
            return;
        }
        this.burns.set(e, { pl, el, ticks: E.ticks, next: rt + E.everyMs });
    }

    /** Overvolt / Storm Echo: arcs from `from` to the nearest unhit enemies in range. Returns arcs made. */
    chain(pl, from, targets, range, damage, { selfDamage = 0 } = {}) {
        const s = this.scene;
        const hit = new Set([from]);
        let src = from;
        let dealt = damage;
        let arcs = 0;
        for (let n = 0; n < targets; n++) {
            let next = null;
            let best = range;
            for (const e of s.enemies) {
                if (!alive(e) || hit.has(e)) continue;
                const d = Math.hypot(e.sprite.x - src.sprite.x, e.sprite.y - src.sprite.y);
                if (d <= best) { best = d; next = e; }
            }
            if (!next) break;
            dealt *= CHAIN_FALLOFF;
            const g = s.add.graphics().setDepth(15);
            g.lineStyle(3, ELEMENTS.volt.color, 1).lineBetween(src.sprite.x, src.sprite.y, next.sprite.x, next.sprite.y);
            s.tweens.add({ targets: g, alpha: 0, duration: 180, onComplete: () => g.destroy() });
            hit.add(next);
            this.hit(pl, next, dealt, src.sprite.x);
            src = next;
            arcs++;
        }
        if (arcs && selfDamage > 0) pl.hp = Math.max(1, pl.hp - selfDamage * arcs); // the arc never kills you
        this.stats.chains += arcs;
        return arcs;
    }

    /** Phantom Sheathe: detonates every mark `pl` owns. Returns marks destroyed. */
    detonate(pl, reason) {
        const B = this.b(pl, 'phantom-sheathe');
        if (!B) return 0;
        const s = this.scene;
        const mine = [...this.marks].filter(([e, owner]) => owner === pl && alive(e)).map(([e]) => e);
        for (const e of mine) this.marks.delete(e);
        if (!mine.length) return 0;
        const g = s.add.graphics().setDepth(15);
        g.lineStyle(4, PHANTOM_COLOR, 1);
        for (const e of mine) g.lineBetween(pl.sprite.x, pl.sprite.y, e.sprite.x, e.sprite.y);
        s.tweens.add({ targets: g, alpha: 0, duration: 260, onComplete: () => g.destroy() });
        s.cameras.main.flash(90, 185, 103, 255, false);
        this.juice.play(CHIPS['phantom-sheathe'].juice, { owner: pl, x: pl.sprite.x, y: pl.sprite.y, pulse: true });
        for (const e of mine) this.hit(pl, e, this.dmg(B.markDamage), pl.sprite.x);
        this.stats.detonations++;
        this.lastDetonation = { reason, marks: mine.length, at: s.runTime };
        return mine.length;
    }

    // ----- hooks -----

    onDash({ player: pl }) {
        if (!pl || pl.downed) return;
        const A = this.b(pl, 'afterimage-dash');
        if (A) pl.chipGhostPlan = { total: Math.max(1, Math.round(A.afterimageCount)), spawned: 0, startAt: this.scene.runTime };
    }

    onParry({ player: pl, kind, bullet, enemy, amount }) {
        if (!pl || pl.downed) return;
        const perfect = !!pl.lastParryPerfect; // GameScene.parryIsPerfect, set just before onParry
        const s = this.scene;
        const R = this.b(pl, 'riposte-cascade');
        if (R) {
            const radius = R.shockwaveRadius * (perfect ? 1.5 : 1);
            const x = pl.sprite.x;
            const y = pl.sprite.y;
            s.vfx.landShock(x, y + CONFIG.PLAYER_HEIGHT / 2, radius, this.tint(pl));
            this.juice.play(CHIPS['riposte-cascade'].juice, { owner: pl, x, y });
            let caught = 0;
            for (const e of s.enemies.slice()) {
                if (!alive(e) || Math.hypot(e.sprite.x - x, e.sprite.y - y) > radius + e.width / 2) continue;
                const res = this.hit(pl, e, this.dmg(R.shockwaveDamage), x);
                if (res && alive(e) && !e.hovers && e.sprite.body) e.sprite.body.setVelocity((Math.sign(e.sprite.x - x) || 1) * 420, -120);
                if (res) caught++;
            }
            if (perfect) this.freeze(R.perfectParryHitstopBonusMs || 0);
            this.stats.shockwaves++;
            this.lastShockwave = { radius, caught, perfect: !!perfect, at: s.runTime };
            // Aegis Drain: a shockwave that catches anyone heals.
            if (caught && this.syn(pl, 'aegis-drain')) {
                const heal = perfect ? 10 : 5;
                pl.hp = Math.min(pl.maxHp, pl.hp + heal);
                s.vfx.floatText(x, y - 46, `+${heal} HP`, '#7dffb0', 14);
                this.juice.play(SYN['aegis-drain'].juice, { owner: pl, x, y, hitstop: false });
            }
        }
        const I = this.b(pl, 'ion-siphon');
        if (I && (perfect || !I.perfectParryOnly)) {
            const shards = Math.max(1, Math.round((amount || 0) * I.convertBlockedToFlux * SHARDS_PER_BLOCKED));
            s.addRunShards(shards);
            this.stats.ionShards += shards;
            const el = kind === 'bullet' ? elementOfBullet(bullet) : elementOfEnemy(enemy);
            this.juice.play(CHIPS['ion-siphon'].juice, { owner: pl, x: pl.sprite.x, y: pl.sprite.y });
            this.charge(pl, el, 4000, 'SIPHONED');
        }
    }

    onHit({ player: pl, enemy, source, damage, result }) {
        if (!pl || source !== 'slash' || pl.downed) return;
        const el = this.swingElement(pl);
        if (!el) return;
        if (result !== 'kill') this.applyElement(pl, enemy, el);
        const O = this.b(pl, 'overvolt-conduit');
        if (O && enemy) {
            const arcs = this.chain(pl, enemy, Math.round(O.chainTargets), O.chainRange, damage, { selfDamage: CHIPS['overvolt-conduit'].risk.selfDamagePerArc });
            if (arcs) this.juice.play(CHIPS['overvolt-conduit'].juice, { owner: pl, x: enemy.sprite.x, y: enemy.sprite.y });
        }
    }

    onKill({ player: pl, enemy, airborne }) {
        if (enemy) { this.marks.delete(enemy); this.burns.delete(enemy); }
        if (!pl || !airborne || pl.downed) return;
        const S = this.b(pl, 'skykiller-protocol');
        if (!S) return;
        const s = this.scene;
        pl.dashCooldownTimer = 0;
        pl.airDashesLeft = Math.max(pl.airDashesLeft, pl.airDashMax);
        this.stats.skyRefunds++;
        const pulse = s.runTime - this.lastSkyPulseAt >= SKYKILLER_PULSE_GAP_MS;
        if (pulse) this.lastSkyPulseAt = s.runTime;
        // The pulse length grows with stacks (behavior), so it overrides the profile's.
        this.juice.play({ ...CHIPS['skykiller-protocol'].juice, hitstopPulseMs: S.hitstopPulseMs }, { owner: pl, x: pl.sprite.x, y: pl.sprite.y, pulse });
        s.vfx.jumpRing(pl.sprite.x, pl.sprite.y, this.tint(pl));
        // Skyfall Verdict: the air kill sets off every mark, one extra air dash per mark (up to 2).
        if (this.syn(pl, 'skyfall-verdict')) {
            const n = this.detonate(pl, 'skyfall');
            if (n) pl.airDashesLeft = Math.min(pl.airDashMax + 2, pl.airDashesLeft + n);
        }
    }

    onWaveStart() {
        // A new wave: marks and burns on enemies that are gone are dropped; Glass Ronin
        // keeps HP under its halved cap (heals between waves read maxHp).
        for (const e of [...this.marks.keys()]) if (!alive(e)) this.marks.delete(e);
        for (const e of [...this.burns.keys()]) if (!alive(e)) this.burns.delete(e);
        for (const pl of this.scene.players) if (pl.chips && pl.chips.has('glass-ronin')) pl.hp = Math.min(pl.hp, pl.maxHp);
    }

    onSheathe({ player: pl }) {
        if (!this.b(pl, 'phantom-sheathe')) return;
        this.stats.sheathes++;
        this.detonate(pl, 'sheathe');
    }

    /** A chip was just picked: one-time effects (Glass Ronin's HP cut) and the synergy sting. */
    onPicked(pl, id, result) {
        const s = this.scene;
        if (id === 'glass-ronin' && result.first) {
            pl.maxHp = Math.max(1, Math.round(pl.maxHp * CHIPS['glass-ronin'].risk.maxHpMult));
            pl.hp = Math.min(pl.hp, pl.maxHp);
            this.juice.play(CHIPS['glass-ronin'].juice, { owner: pl, x: pl.sprite.x, y: pl.sprite.y });
        }
        for (const syn of result.synergies) {
            this.juice.sting(syn, pl);
            s.vfx.floatText(pl.sprite.x, pl.sprite.y - 56, `SYNERGY · ${syn.name.toUpperCase()}`, '#7df9ff', 18);
        }
    }

    // ----- per frame (GameScene.update, after the players moved) -----

    update() {
        const s = this.scene;
        const rt = s.runTime;
        for (const pl of s.livePlayers()) {
            if (!pl.chips || !pl.chips.size) continue;
            const dashing = pl.dashActiveTimer > 0;
            this.spawnGhosts(pl, dashing);
            if (!dashing) continue;
            const pr = heroRect(pl);
            if (this.b(pl, 'phantom-sheathe')) {
                for (const e of s.enemies) {
                    if (!alive(e) || this.marks.has(e) || !rects(pr, enemyBox(e))) continue;
                    this.marks.set(e, pl);
                    this.stats.marks++;
                }
            }
            const H = this.b(pl, 'hazard-siphon');
            if (H) this.siphon(pl, pr, H);
        }
        this.updateGhosts(rt);
        this.updateBurns(rt);
        this.drawMarks();
    }

    /** Afterimage Dash: ghosts spread over the dash (all of them by its end). */
    spawnGhosts(pl, dashing) {
        const plan = pl.chipGhostPlan;
        if (!plan) return;
        const A = this.b(pl, 'afterimage-dash');
        if (!A) { pl.chipGhostPlan = null; return; }
        const step = CONFIG.DASH_DURATION / plan.total;
        const due = dashing ? Math.min(plan.total, Math.floor((this.scene.runTime - plan.startAt) / step) + 1) : plan.total;
        while (plan.spawned < due) {
            plan.spawned++;
            const prism = this.syn(pl, 'prism-wake') && pl.chipCharge && pl.chipCharge.until >= this.scene.runTime ? pl.chipCharge.element : null;
            const color = prism ? ELEMENTS[prism].color : this.tint(pl);
            const w = CONFIG.PLAYER_WIDTH + 10;
            const h = CONFIG.PLAYER_HEIGHT;
            const g = this.scene.add.rectangle(pl.sprite.x, pl.sprite.y, w, h, color, 0.4).setStrokeStyle(2, color, 0.9).setDepth(8);
            this.juice.play(prism ? SYN['prism-wake'].juice : CHIPS['afterimage-dash'].juice, { owner: pl, x: pl.sprite.x, y: pl.sprite.y, color, hitstop: false });
            this.ghosts.push({
                pl, g, rect: { x: pl.sprite.x - w / 2, y: pl.sprite.y - h / 2, w, h },
                born: this.scene.runTime, life: A.lifetimeMs, damage: this.dmg(A.afterimageDamage), hit: new Set(), element: prism,
            });
        }
        if (plan.spawned >= plan.total) pl.chipGhostPlan = null;
    }

    updateGhosts(rt) {
        for (let i = this.ghosts.length - 1; i >= 0; i--) {
            const gh = this.ghosts[i];
            const age = rt - gh.born;
            if (age >= gh.life || gh.pl.downed) {
                gh.g.destroy();
                this.ghosts.splice(i, 1);
                continue;
            }
            gh.g.setAlpha(1 - age / gh.life);
            for (const e of this.scene.enemies.slice()) {
                if (!alive(e) || gh.hit.has(e) || !rects(gh.rect, enemyBox(e))) continue;
                gh.hit.add(e);
                this.stats.ghostHits++;
                const res = this.hit(gh.pl, e, gh.damage, gh.rect.x + gh.rect.w / 2);
                if (!res) continue;
                this.freeze(CHIPS['afterimage-dash'].juice.hitstopMs);
                if (gh.element && res !== 'kill') this.applyElement(gh.pl, e, gh.element); // Prism Wake
                if (this.syn(gh.pl, 'storm-echo')) {
                    const O = this.b(gh.pl, 'overvolt-conduit');
                    if (this.chain(gh.pl, e, 1, O ? O.chainRange : 140, gh.damage)) { // the echo's arc costs no HP
                        this.juice.play(SYN['storm-echo'].juice, { owner: gh.pl, x: e.sprite.x, y: e.sprite.y, hitstop: false });
                    }
                }
            }
        }
    }

    /** Hazard Siphon: during the dash, an enemy shot or a live elemental hazard touching the hero is eaten. */
    siphon(pl, pr, H) {
        const s = this.scene;
        for (const b of s.bullets) {
            if (b.deflected || !b.sprite.active) continue;
            if (!rects(pr, { x: b.sprite.x - b.size / 2, y: b.sprite.y - b.size / 2, w: b.size, h: b.size })) continue;
            b.sprite.setActive(false).setVisible(false); // the bullet loop drops inactive shots
            this.stats.absorbed++;
            this.absorb(pl, elementOfBullet(b), H);
            return;
        }
        const bh = s.biomeHazards;
        if (!bh || !bh.active) return;
        for (const it of bh.items) {
            const el = HAZARD_ELEMENT[it.kind];
            if (!el || !it.g || !it.g.active) continue;
            if (!ALWAYS_LIVE.has(it.kind) && it.lastPhase !== 'live') continue;
            const r = it.g.getBounds();
            if (!rects(pr, { x: r.x, y: r.y - 8, w: r.width, h: r.height + 16 })) continue;
            if (pl.chipCharge && pl.chipCharge.element === el && pl.chipCharge.until >= s.runTime) return; // already holding it
            this.stats.absorbed++;
            this.absorb(pl, el, H);
            return;
        }
    }

    updateBurns(rt) {
        for (const [e, burn] of [...this.burns]) {
            if (!alive(e)) { this.burns.delete(e); continue; }
            if (rt < burn.next) continue;
            const E = ELEMENTS[burn.el];
            burn.ticks--;
            burn.next = rt + E.everyMs;
            if (burn.ticks <= 0) this.burns.delete(e);
            this.hit(burn.pl, e, this.dmg(E.damage), e.sprite.x);
        }
    }

    drawMarks() {
        const g = this.markGfx;
        g.clear();
        if (!this.marks.size) return;
        g.lineStyle(2, PHANTOM_COLOR, 1);
        for (const [e] of this.marks) {
            if (!alive(e)) continue;
            const x = e.sprite.x;
            const y = e.sprite.y - e.height / 2 - 12;
            g.strokePoints([{ x, y: y - 6 }, { x: x + 5, y }, { x, y: y + 6 }, { x: x - 5, y }], true);
        }
    }
}
