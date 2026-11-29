// Endless waves. Non-boss wave N: quota 60 + 10N kills, a steady 15-30 enemies on screen
// (13 + 2N, capped 30), and once 40% of the quota is down a horde burst tops the arena up
// to 60-100 (60 + 4N, capped 100). Mix 60% rushers, 30% shooters, 10% Shielded Elites;
// HP x(1 + 0.15N), speed x(1 + 0.05N) capped 1.6. Never more than 100 active.
// Every 5th wave is a boss wave (BossDirector). Events: wave:start, wave:end.
import { SOV } from '../data/sovereign.js';

export class WaveDirector {
    constructor(scene, startWave = 1) {
        this.scene = scene;
        this.wave = startWave - 1;
        this.phase = 'break';
        this.breakLeft = 600;     // ms before the first wave
        this.quota = 0;
        this.spawned = 0;
        this.killed = 0;
        this.burstDone = false;
        this.spawnCd = 0;
        scene.events.on('enemy:killed', this.onKill, this);
        scene.events.once('shutdown', () => scene.events.off('enemy:killed', this.onKill, this));
    }

    get isBossWave() { return this.wave > 0 && this.wave % SOV.BOSS_EVERY === 0; }
    target() { return Math.min(30, 13 + this.wave * 2); }
    burstSize() { return Math.min(100, 60 + this.wave * 4); }

    statusText() {
        if (this.phase === 'break') return 'GET READY';
        if (this.isBossWave) return 'BOSS WAVE';
        return `${this.killed}/${this.quota} KILLS  ·  ${this.scene.enemies.count} ACTIVE`;
    }

    onKill({ type }) {
        if (this.phase === 'fight' && type !== 'dummy') this.killed++;
    }

    startWave() {
        this.wave++;
        this.phase = 'fight';
        this.killed = 0;
        this.spawned = 0;
        this.burstDone = false;
        this.quota = 60 + this.wave * 10;
        const s = this.scene;
        s.stats.waveReached = this.wave;
        s.events.emit('wave:start', this.wave);
        if (this.isBossWave) s.bosses.begin(this.wave);
    }

    endWave() {
        this.phase = 'break';
        this.breakLeft = SOV.WAVE_BREAK_MS;
        this.scene.events.emit('wave:end', this.wave);
    }

    spawnOne(type) {
        const s = this.scene;
        const p = s.player;
        for (let tries = 0; tries < 6; tries++) {
            const a = Math.random() * Math.PI * 2;
            const d = 620 + Math.random() * 220;
            const x = p.x + Math.cos(a) * d;
            const y = p.y + Math.sin(a) * d;
            if (x < 40 || y < 40 || x > SOV.WORLD_W - 40 || y > SOV.WORLD_H - 40) continue;
            const e = s.enemies.spawn(type, x, y, this.wave);
            if (e) this.spawned++;
            return e;
        }
        return null;
    }

    pickType() {
        const r = Math.random();
        const T = SOV.ENEMY_TYPES;
        return r < T.rusher.mix ? 'rusher' : r < T.rusher.mix + T.shooter.mix ? 'shooter' : 'elite';
    }

    /** dt: sim seconds. */
    update(dt) {
        const s = this.scene;
        if (this.phase === 'break') {
            this.breakLeft -= dt * 1000;
            if (this.breakLeft <= 0 && s.fsm.acceptsInput) this.startWave();
            return;
        }
        if (this.isBossWave) {
            if (s.bosses.done) this.endWave();
            return;
        }
        const active = s.enemies.count;
        const left = this.quota - this.spawned;
        if (!this.burstDone && this.killed >= this.quota * 0.4) {
            this.burstDone = true;
            const n = Math.min(left, this.burstSize() - active, SOV.MAX_ACTIVE_ENEMIES - active);
            for (let i = 0; i < n; i++) this.spawnOne(this.pickType());
            s.events.emit('wave:burst', n);
        }
        this.spawnCd -= dt;
        if (this.spawnCd <= 0 && active < this.target() && this.spawned < this.quota) {
            this.spawnCd = 0.25;
            for (let i = 0; i < 3 && s.enemies.count < this.target() && this.spawned < this.quota; i++) this.spawnOne(this.pickType());
        }
        if (this.killed >= this.quota || (this.spawned >= this.quota && active === 0)) {
            for (const e of [...s.enemies.list]) s.combat.kill(e, 'waveClear');
            this.endWave();
        }
    }
}
