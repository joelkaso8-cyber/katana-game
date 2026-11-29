// Bosses on every 5th wave, cycling Chrono Enforcer -> Volt Behemoth -> Crimson Samurai.
// HP 15 * 30 * (1 + 0.4i) plus 150 * (1 + 0.3i) armor (i = floor(N/5) - 1).
// Each has 3 telegraphed attacks (red shapes first, damage after), cycled in order, and at
// 50% HP summons minions once. Intro: BOSS_INTRO overlay (WARNING banner + camera zoom).
// Kill: 'boss:killed', 80 ms hitstop, 25 Cyber Cores (x2 on a first clear), a High-Tier draft.
import { SOV, bossStatsFor } from '../data/sovereign.js';
import { STATE } from './GameStateMachine.js';
import { animKey } from '../anim/Animations.js';
import { getSovMap, bossArchetypeFor, SOV_BOSS_IDS } from '../data/sovereignMaps.js';

const INTRO_MS = 2200;
const RED = 0xff3355;

// Per attack: telegraph ms, recover ms after it lands.
const ATTACKS = [
    ['ring', 'timebeam', 'rewind'],     // Chrono Enforcer
    ['slam', 'chain', 'spiral'],        // Volt Behemoth
    ['charge', 'fan', 'cross'],         // Crimson Samurai
];
const TIMING = { tele: 850, recover: 900 };
const ART = ['boss-chrono_enforcer', 'boss-volt_behemoth', 'boss-crimson_samurai'];
// Attacks that play the boss's attack animation (then back to idle).
const ATTACK_ANIM = { slam: 'boss-volt_behemoth-slam', chain: 'boss-volt_behemoth-slam', charge: 'boss-crimson_samurai-iai', cross: 'boss-crimson_samurai-iai' };

export class BossDirector {
    constructor(scene) {
        this.scene = scene;
        this.boss = null;
        this.done = false;
        this.telegraphed = new Set();
        this.telegraphLog = [];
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
        this.summoned = false;
        this.attack = null;
        this.wave = wave;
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
        this.g.clear();
        s.stats.bossesKilled++;
        s.juice.hitstop(SOV.HITSTOP_BOSS_KILL, 'bossKill');
        s.juice.rumble(400, 0.012);
        s.audioSys.bossKill();
        const cores = s.awardCores(SOV.CORES.boss, true);
        for (const e of [...s.enemies.list]) s.combat.kill(e, 'bossDeath');
        s.events.emit('boss:killed', { wave: this.wave, cores });
        s.xp.requestDraft(true);
        this.done = true;
    }

    /** Telegraph shape drawn this frame. */
    tele(kind, data) {
        this.telegraphed.add(this.attack.name);
        const g = this.g;
        const k = 0.25 + 0.35 * Math.abs(Math.sin(this.scene.simNow / 90));
        g.fillStyle(RED, k * 0.5).lineStyle(2, RED, 0.9);
        if (kind === 'circle') { g.fillCircle(data.x, data.y, data.r); g.strokeCircle(data.x, data.y, data.r); }
        if (kind === 'line') {
            g.lineStyle(data.w, RED, k);
            g.lineBetween(data.x0, data.y0, data.x1, data.y1);
        }
    }

    hurtIf(cond, dmg) {
        if (cond) this.scene.player.takeDamage(dmg, this.boss.x, this.boss.y);
    }

    orb(angle, speed = 260) {
        const b = this.boss;
        this.scene.projectiles.fire(b.x + Math.cos(angle) * 40, b.y + Math.sin(angle) * 40, Math.cos(angle) * speed, Math.sin(angle) * speed, { tint: 0xff6680 });
    }

    /** dt: sim seconds; now: sim ms. */
    update(dt, now) {
        const b = this.boss;
        this.g.clear();
        if (!b || !b.alive) return;
        const s = this.scene;
        const p = s.player;
        const dx = p.x - b.x;
        const dy = p.y - b.y;
        const dist = Math.hypot(dx, dy) || 1;
        b.setFlipX(dx < 0);
        if (!this.summoned && b.hp <= b.maxHp / 2) this.summon();

        if (this.phase === 'idle') {
            // Archetype movement: hover at range / advance / circle-strafe.
            const want = [240, 160, 260][this.archetype]; // keep the boss on screen below the HUD
            const dir = dist > want ? 1 : -0.6;
            const sp = [120, 70, 150][this.archetype];
            let vx = (dx / dist) * sp * dir;
            let vy = (dy / dist) * sp * dir;
            if (this.archetype === 2) { vx += (-dy / dist) * sp; vy += (dx / dist) * sp; }
            b.x = Math.max(60, Math.min(SOV.WORLD_W - 60, b.x + vx * dt));
            b.y = Math.max(60, Math.min(SOV.WORLD_H - 60, b.y + vy * dt));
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
            if (now >= a.endAt) { this.phase = 'idle'; this.phaseUntil = now + TIMING.recover; this.attack = null; }
        }
    }

    startAttack(now) {
        const s = this.scene;
        const p = s.player;
        const b = this.boss;
        const name = ATTACKS[this.archetype][this.step % 3];
        this.step++;
        const ang = Math.atan2(p.y - b.y, p.x - b.x);
        this.attack = { name, start: now, fireAt: now + TIMING.tele, endAt: now + TIMING.tele + 150, ang, tx: p.x, ty: p.y };
        const a = this.attack;
        if (name === 'chain') a.points = [0, 1, 2].map((i) => ({ x: p.x + Math.cos(i * 2.1) * 90 * i, y: p.y + Math.sin(i * 2.1) * 90 * i }));
        if (name === 'rewind') { a.tx = p.x + Math.cos(ang) * 120; a.ty = p.y + Math.sin(ang) * 120; }
        if (name === 'charge') { a.tx = b.x + Math.cos(ang) * 620; a.ty = b.y + Math.sin(ang) * 620; a.endAt = a.fireAt + 450; }
        if (name === 'spiral') a.endAt = a.fireAt + 1000;
        this.phase = 'tele';
        this.telegraphLog.push({ name, at: now });
        s.audioSys.telegraph();
        s.events.emit('boss:telegraph', name);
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
            default: break;
        }
    }

    execute(a) {
        const s = this.scene;
        const p = s.player;
        const b = this.boss;
        const near = (x, y, r) => (p.x - x) ** 2 + (p.y - y) ** 2 <= (r + p.r) ** 2;
        const onLine = (x0, y0, x1, y1, w) => {
            const vx = x1 - x0; const vy = y1 - y0;
            const t = Math.max(0, Math.min(1, ((p.x - x0) * vx + (p.y - y0) * vy) / (vx * vx + vy * vy)));
            return Math.hypot(x0 + vx * t - p.x, y0 + vy * t - p.y) <= w / 2 + p.r;
        };
        s.juice.shake(Math.cos(a.ang), Math.sin(a.ang), 10);
        if (ATTACK_ANIM[a.name]) b.play(animKey(ATTACK_ANIM[a.name])).chain(animKey(ART[this.archetype]));
        switch (a.name) {
            case 'ring': for (let i = 0; i < 16; i++) this.orb((i / 16) * Math.PI * 2, 230); break;
            case 'timebeam':
                this.hurtIf(onLine(b.x, b.y, b.x + Math.cos(a.ang) * 1400, b.y + Math.sin(a.ang) * 1400, 30), 20);
                s.fx.spawn('sov_spark', b.x + Math.cos(a.ang) * 700, b.y + Math.sin(a.ang) * 700, { rot: a.ang, scale: 120, tint: 0x5ef2ff, life: 220, add: true });
                break;
            case 'rewind':
                b.x = Math.max(60, Math.min(SOV.WORLD_W - 60, a.tx));
                b.y = Math.max(60, Math.min(SOV.WORLD_H - 60, a.ty));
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
            default: break;
        }
        s.audioSys.shoot();
    }

    executing(a, dt, now) {
        const b = this.boss;
        if (a.name === 'spiral' && Math.floor((now - a.fireAt) / 60) > (a.shots || 0)) {
            a.shots = (a.shots || 0) + 1;
            this.orb(a.shots * 0.55, 240);
            this.orb(a.shots * 0.55 + Math.PI, 240);
        }
        if (a.name === 'charge') {
            const t = Math.min(1, (now - a.fireAt) / 450);
            const sx = a.sx ?? (a.sx = b.x);
            const sy = a.sy ?? (a.sy = b.y);
            b.x = Math.max(60, Math.min(SOV.WORLD_W - 60, sx + (a.tx - sx) * t));
            b.y = Math.max(60, Math.min(SOV.WORLD_H - 60, sy + (a.ty - sy) * t));
            this.scene.fx.afterimage(b.x, b.y, b, RED);
        }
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
}
