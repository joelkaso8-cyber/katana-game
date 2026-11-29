// Shrines: after a cleared non-boss wave (when the next wave is not a boss wave), 25% chance a
// shrine appears near the player. Touching it opens the SHRINE overlay:
//   BLESS — a permanent buff for this run
//   CURSE — a 20 s debuff (HUD timer); survive it for +15 Cyber Cores and a perk draft
// A shrine never appears or opens while a BOSS_INTRO is open or queued, and a boss wave
// removes any shrine still standing.
import { SOV } from '../data/sovereign.js';
import { STATE } from './GameStateMachine.js';

const BLESSINGS = [
    { id: 'vigor', name: 'Blessing of Vigor', desc: '+20 max HP and a full heal.', apply: (s) => { s.playerStats.maxHp += 20; s.player.heal(9999); } },
    { id: 'edge', name: 'Blessing of the Edge', desc: '+12% all damage for the rest of the run.', apply: (s) => { s.playerStats.damageMult += 0.12; } },
    { id: 'fortune', name: 'Blessing of Fortune', desc: '+2 draft rerolls and +5% crit chance.', apply: (s) => { s.xp.rerolls += 2; s.playerStats.critChance += 0.05; } },
];
const CURSES = [
    { id: 'glass', name: 'GLASS CANNON', desc: 'HP drops to 1 for 20 s, but you deal double damage.' },
    { id: 'haste', name: 'HASTE HEX', desc: 'Enemies move 40% faster for 20 s.' },
];

export class ShrineSystem {
    constructor(scene) {
        this.scene = scene;
        this.shrine = null;
        this.curse = null;          // { id, name, left, ... }
        this.rng = scene.rng;     // seeded run RNG (tests may swap it)
        this.spawned = 0;
        const ev = scene.events;
        ev.on('wave:end', this.onWaveEnd, this);
        ev.on('wave:start', this.onWaveStart, this);
        ev.once('shutdown', () => {
            ev.off('wave:end', this.onWaveEnd, this);
            ev.off('wave:start', this.onWaveStart, this);
        });
    }

    bossPending() {
        const f = this.scene.fsm;
        return f.is(STATE.BOSS_INTRO) || f.hasQueued(STATE.BOSS_INTRO);
    }

    onWaveEnd(wave) {
        if (wave % SOV.BOSS_EVERY === 0 || (wave + 1) % SOV.BOSS_EVERY === 0) return;
        if (this.shrine || this.bossPending() || this.rng() >= SOV.SHRINE_CHANCE) return;
        this.spawn();
    }

    onWaveStart(wave) {
        if (wave % SOV.BOSS_EVERY === 0) this.removeShrine();
    }

    spawn() {
        const s = this.scene;
        const p = s.player;
        const a = this.rng() * Math.PI * 2;
        let x = Math.max(120, Math.min(SOV.WORLD_W - 120, p.x + Math.cos(a) * 260));
        let y = Math.max(120, Math.min(SOV.WORLD_H - 120, p.y + Math.sin(a) * 260));
        if (s.map) { const q = s.map.collide(x, y, 48); x = q.x; y = q.y; } // never inside a landmark
        this.shrine = s.add.image(x, y, 'sov_shrine').setDepth(6);
        s.tweens.add({ targets: this.shrine, scale: 1.15, yoyo: true, repeat: -1, duration: 600 });
        this.spawned++;
        s.audioSys.shrine();
        s.events.emit('shrine:spawn');
        return this.shrine;
    }

    removeShrine() {
        if (!this.shrine) return;
        this.scene.tweens.killTweensOf(this.shrine);
        this.shrine.destroy();
        this.shrine = null;
    }

    open() {
        const s = this.scene;
        if (this.bossPending()) return;
        this.removeShrine();
        const bless = BLESSINGS[Math.floor(this.rng() * BLESSINGS.length)];
        const curse = CURSES[Math.floor(this.rng() * CURSES.length)];
        s.fsm.requestOverlay(STATE.SHRINE, () => {
            s.scene.get('SovHud').showCards({
                kind: 'shrine', title: 'SHRINE', subtitle: 'Accept a blessing, or gamble on a curse', accent: 0xd97bff,
                cards: [
                    { title: bless.name, desc: `${bless.desc}\n\nPermanent.`, tag: 'BLESS', color: 0x6dffb0 },
                    { title: curse.name, desc: `${curse.desc}\n\nSurvive: +15 Cyber Cores and a perk draft.`, tag: 'CURSE', color: 0xff3355 },
                ],
                onPick: (i) => {
                    s.fsm.closeOverlay();
                    if (i === 0) this.bless(bless); else this.startCurse(curse);
                },
            });
        }, null);
    }

    bless(b) {
        b.apply(this.scene);
        this.scene.events.emit('shrine:bless', b.id);
        this.scene.scene.get('SovHud').toast(b.name.toUpperCase(), 0x6dffb0);
    }

    startCurse(c) {
        const s = this.scene;
        this.curse = { id: c.id, name: c.name, left: SOV.CURSE_MS };
        if (c.id === 'glass') {
            this.curse.prevHp = s.player.hp;
            s.player.hp = 1;
            s.playerStats.damageMult *= 2;
        } else {
            for (const e of s.enemies.list) e.speed *= 1.4;
            this.curse.onSpawn = (e) => { e.speed *= 1.4; };
        }
        s.events.emit('shrine:curse', c.id);
    }

    endCurse(survived) {
        const s = this.scene;
        const c = this.curse;
        this.curse = null;
        if (c.id === 'glass') {
            s.playerStats.damageMult /= 2;
            if (survived) s.player.hp = Math.max(1, Math.min(s.playerStats.maxHp, c.prevHp));
        } else {
            for (const e of s.enemies.list) e.speed /= 1.4;
        }
        if (survived) {
            s.awardCores(15);
            s.xp.requestDraft(false);
            s.events.emit('shrine:survived', c.id);
        }
    }

    /** dt: sim seconds. */
    update(dt) {
        const s = this.scene;
        if (this.shrine && !s.player.dead) {
            const d = Math.hypot(s.player.x - this.shrine.x, s.player.y - this.shrine.y);
            if (d < 40) this.open();
        }
        if (this.curse) {
            this.curse.left -= dt * 1000;
            if (this.curse.left <= 0) this.endCurse(!s.player.dead);
        }
    }
}
