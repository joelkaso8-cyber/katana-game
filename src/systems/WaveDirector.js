// Endless waves. Non-boss wave N: quota 60 + 10N kills, a steady 15-30 enemies on screen
// (13 + 2N, capped 30), and once 40% of the quota is down a horde burst tops the arena up
// to 60-100 (60 + 4N, capped 100). HP x(1 + 0.15N), speed x(1 + 0.05N) capped 1.6.
// Never more than MAX_ACTIVE_ENEMIES pool slots (mini-bosses cost 3). Every 5th wave is a boss
// wave (BossDirector). Events: wave:start, wave:end, wave:burst, wave:miniboss.
//
// Composition (getWaveComposition, seeded): who may spawn, the mini-boss and the full spawn plan
// with its elite rolls, all from createRng(runSeed + wave * 7919), so the same seed always gives
// the same wave.
// Per map (src/data/sovereignMaps.js: waveTable, miniBosses). The default map, Neon Rooftops:
//   1-2   rusher / shooter only (the Shielded Elite joins from wave 3)
//   3     + swarm packs (4-6)
//   4     + splitter mini-boss at 60% of the quota
//   5     full boss (no mini-boss)
//   6     + stalker, brute mini-boss
//   7     + sniper, splitter mini-boss
//   8+    full mix; mini-boss alternates brute (even) / splitter (odd); never on a boss wave
// Spawn points skip the map's solids (landmarks).
// Elite modifiers: getEliteChance(wave) = wave < 5 ? 0 : min(0.30, 0.10 + (wave - 5) * 0.03).
//
// A wave resolves only when its quota is met AND its mini-boss and every clone it split into are
// dead (tracked by handle + uid, so a recycled pool object never counts twice or stalls the wave).
// Clean transition (lastTransition): no live enemies or pending spawns from the old wave, every
// enemy pool slot released, no projectiles or ground hazards left.
import { SOV } from '../data/sovereign.js';
import { createRng, waveSeed, rngPick, rngInt } from './Rng.js';
import { getSovMap, DEFAULT_SOV_MAP, pushOutOfSolids, NAMED_MINI_PROGRESS } from '../data/sovereignMaps.js';

const ELITE_IDS = Object.keys(SOV.ELITES);

/** Spawn weights of wave N on a map ({} on a boss wave). A swarm pick spawns a whole pack, so its weight is low. */
export function waveWeights(n, mapId = DEFAULT_SOV_MAP) {
    if (isBossWave(n)) return {};
    return { ...getSovMap(mapId).waveTable.find(([max]) => n <= max)[1] };
}

export const isBossWave = (n) => n > 0 && n % SOV.BOSS_EVERY === 0;

/** Mini-boss of wave N on a map, or null: wave 3 the map's named one, wave 4 / 6+ the generic ones, never with a boss. */
export function miniBossFor(n, mapId = DEFAULT_SOV_MAP) {
    if (isBossWave(n)) return null;
    const map = getSovMap(mapId);
    if (n === 3) return map.namedMiniBoss || null;
    const list = map.miniBosses;
    if (n === 4) return list[0];
    if (n >= 6) return list.length > 1 && n % 2 === 0 ? list[1] : list[0];
    return null;
}

/** Elite-modifier chance of wave N. */
export const getEliteChance = (wave) => (wave < SOV.ELITE_START_WAVE ? 0
    : Math.min(SOV.ELITE_CAP, SOV.ELITE_BASE_CHANCE + (wave - SOV.ELITE_START_WAVE) * SOV.ELITE_STEP));

export class WaveDirector {
    static getEliteChance(wave) { return getEliteChance(wave); }

    /**
     * Pure and seeded: { wave, seed, isBossWave, enemies, weights, miniBoss, midWaveProgress, quota,
     * eliteChance, plan }. plan is the spawn order: [{ type, count, elites: [mod | null per member] }].
     */
    static getWaveComposition(wave, { seed = 0, mapId = DEFAULT_SOV_MAP } = {}) {
        const boss = isBossWave(wave);
        const weights = waveWeights(wave, mapId);
        const quota = 60 + wave * 10;
        const s = waveSeed(seed, wave);
        const rng = createRng(s);
        const eliteChance = getEliteChance(wave);
        const plan = [];
        for (let n = 0; !boss && n < quota;) {
            const type = rngPick(rng, weights);
            const def = SOV.ENEMIES[type];
            const count = def && def.packMin ? rngInt(rng, def.packMin, def.packMax) : 1;
            const elites = [];
            for (let i = 0; i < count; i++) elites.push(rng() < eliteChance ? ELITE_IDS[Math.floor(rng() * ELITE_IDS.length)] : null);
            plan.push({ type, count, elites });
            n += count;
        }
        const miniBoss = miniBossFor(wave, mapId);
        const map = getSovMap(mapId);
        const named = !!miniBoss && miniBoss === map.namedMiniBoss;
        return {
            mapId, wave, seed: s, isBossWave: boss, enemies: Object.keys(weights), weights, miniBoss,
            midWaveProgress: miniBoss ? (named ? NAMED_MINI_PROGRESS : SOV.MINIBOSS_PROGRESS) : null,
            escorts: named ? map.miniEscorts.map(([type, count]) => ({ type, count })) : [],
            pattern: (map.wavePatterns && map.wavePatterns[wave]) || 'ring',
            quota, eliteChance, plan,
        };
    }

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
        this.runSeed = (scene.runSeed || 0) >>> 0;
        this.mapId = scene.mapId || DEFAULT_SOV_MAP;
        this.seedStreams(startWave);
        this.comp = null;
        this.planIdx = 0;
        this.mini = null;         // { type, at, spawned, handles: Map(enemy -> uid) }
        this.lastTransition = null;
        this.log = [];            // [{ wave, miniBoss } | { wave, boss }] what each wave fielded (debug hook)
        this.hazardCycles = {};   // wave -> map hazard cycles (telegraph + active) finished during it
        this.cyclesAt = 0;
        scene.events.on('enemy:killed', this.onKill, this);
        scene.events.once('shutdown', () => scene.events.off('enemy:killed', this.onKill, this));
    }

    get isBossWave() { return isBossWave(this.wave); }
    get cyclesThisWave() { return this.scene.map ? this.scene.map.cyclesDone - this.cyclesAt : 0; }
    target() { return Math.min(30, 13 + this.wave * 2); }
    burstSize() { return Math.min(100, 60 + this.wave * 4); }

    /** Wave-local streams: picks beyond the plan, and spawn points (kept apart from composition). */
    seedStreams(wave) {
        const s = waveSeed(this.runSeed, wave);
        this.rng = createRng(s ^ 0x2545f491);
        this.posRng = createRng(s ^ 0x9e3779b9);
    }

    statusText() {
        if (this.phase === 'break') return 'GET READY';
        if (this.isBossWave) return 'BOSS WAVE';
        const mini = this.mini && this.mini.handles.size ? '  ·  MINI-BOSS' : '';
        return `${this.killed}/${this.quota} KILLS  ·  ${this.scene.enemies.count} ACTIVE${mini}`;
    }

    onKill({ enemy, type }) {
        if (this.phase === 'fight' && type !== 'dummy') this.killed++;
        const m = this.mini;
        if (!m || !m.handles.has(enemy)) return;
        m.handles.delete(enemy);
        // A splitter's clones exist by now (EnemySystem.onKilled runs before the event).
        for (const c of enemy.clones || []) if (c.alive && c.parentUid === enemy.uid) m.handles.set(c, c.uid);
    }

    /** Drops handles whose enemy is gone or whose pool object was reused. */
    pruneMini() {
        const m = this.mini;
        if (!m) return;
        for (const [e, uid] of m.handles) if (!e.alive || e.uid !== uid) m.handles.delete(e);
    }

    get miniPending() { return !!this.mini && (!this.mini.spawned || this.mini.handles.size > 0); }

    startWave() {
        this.wave++;
        this.phase = 'fight';
        this.killed = 0;
        this.spawned = 0;
        this.burstDone = false;
        this.comp = WaveDirector.getWaveComposition(this.wave, { seed: this.runSeed, mapId: this.mapId });
        this.planIdx = 0;
        this.seedStreams(this.wave);
        this.quota = this.comp.quota;
        this.mini = this.comp.miniBoss ? { type: this.comp.miniBoss, at: this.comp.midWaveProgress, escorts: this.comp.escorts, spawned: false, handles: new Map(), uid: 0 } : null;
        const s = this.scene;
        this.cyclesAt = s.map ? s.map.cyclesDone : 0;
        s.stats.waveReached = this.wave;
        s.events.emit('wave:start', this.wave);
        if (this.isBossWave) {
            s.bosses.begin(this.wave);
            this.log.push({ wave: this.wave, boss: s.bosses.bossId });
        }
    }

    /** Ends the wave with a clean slate (see the leak definition above) and records it. */
    endWave() {
        const s = this.scene;
        const cancelled = this.mini && !this.mini.spawned ? 1 : 0;
        this.hazardCycles[this.wave] = this.cyclesThisWave;
        for (const e of [...s.enemies.list]) s.combat.kill(e, 'waveClear');
        s.projectiles.clear();
        s.enemies.clearHazards();
        if (s.map) s.map.clearTemp(); // boss / mini-boss one-shot hazards
        this.mini = null;
        const t = {
            wave: this.wave, liveEnemies: s.enemies.count, slots: s.enemies.slots,
            poolActive: s.pools.count ? s.pools.count('enemies') : 0, pendingSpawns: 0, cancelledSpawns: cancelled,
            projectiles: s.projectiles.list.length, hazards: s.enemies.hazards.length,
        };
        t.clean = !t.liveEnemies && !t.slots && !t.poolActive && !t.projectiles && !t.hazards;
        this.lastTransition = t;
        this.phase = 'break';
        this.breakLeft = SOV.WAVE_BREAK_MS;
        s.events.emit('wave:end', this.wave);
    }

    /**
     * Flank spawn (wave pattern 'flank'): behind a landmark 300-1000 px from the player, on its far
     * side, so enemies round the cover. Seeded; null when no landmark fits (ring spawn instead).
     */
    flankPoint() {
        const s = this.scene;
        const p = s.player;
        if (!s.map) return null;
        const near = s.map.solids.filter((o) => { const d = Math.hypot(o.x - p.x, o.y - p.y); return d >= 300 && d <= 1000; });
        if (!near.length) return null;
        const o = near[Math.floor(this.posRng() * near.length)];
        const d = Math.hypot(o.x - p.x, o.y - p.y);
        const x = o.x + ((o.x - p.x) / d) * (o.r + 50);
        const y = o.y + ((o.y - p.y) / d) * (o.r + 50);
        if (x < 40 || y < 40 || x > SOV.WORLD_W - 40 || y > SOV.WORLD_H - 40) return null;
        if (pushOutOfSolids(s.map.solids, x, y, 30).hit) return null;
        return { x, y };
    }

    /** A spawn point 620-840 px from the player inside the arena (or behind cover on a flank wave), or null. */
    spawnPoint() {
        if (this.comp && this.comp.pattern === 'flank') {
            const f = this.flankPoint();
            if (f) return f;
        }
        const p = this.scene.player;
        for (let tries = 0; tries < 6; tries++) {
            const a = this.posRng() * Math.PI * 2;
            const d = 620 + this.posRng() * 220;
            const x = p.x + Math.cos(a) * d;
            const y = p.y + Math.sin(a) * d;
            if (x < 40 || y < 40 || x > SOV.WORLD_W - 40 || y > SOV.WORLD_H - 40) continue;
            if (this.scene.map && pushOutOfSolids(this.scene.map.solids, x, y, 40).hit) continue; // not inside a landmark
            return { x, y };
        }
        return null;
    }

    /** Free room under MAX_ACTIVE_ENEMIES, in pool slots. */
    room() { return SOV.MAX_ACTIVE_ENEMIES - this.scene.enemies.slots; }

    /** Spawns one enemy of `type` (legacy helper; the plan path is nextSpawn). */
    spawnOne(type, elite = null) {
        const pt = this.spawnPoint();
        if (!pt || this.room() < 1) return null;
        const e = this.scene.enemies.spawn(type, pt.x, pt.y, this.wave, elite ? { elite } : {});
        if (e) this.spawned++;
        return e;
    }

    /** Weighted pick for the current wave (seeded wave stream). */
    pickType() {
        return rngPick(this.rng, waveWeights(this.wave, this.mapId));
    }

    /** Spawns the next plan entry (a single or a pack). Returns how many enemies appeared. */
    nextSpawn() {
        const entry = (this.comp && this.comp.plan[this.planIdx]) || { type: this.pickType(), count: 1, elites: [null] };
        let n = 0;
        if (entry.count > 1) {
            const pt = this.spawnPoint();
            if (!pt || this.room() < entry.count) return 0;
            n = this.scene.enemies.spawnPack(entry.type, pt.x, pt.y, this.wave, entry.count, entry.elites).length;
            this.spawned += n;
        } else if (this.spawnOne(entry.type, entry.elites[0])) n = 1;
        if (n > 0) this.planIdx++;
        return n;
    }

    /** The wave's mini-boss joins once its progress mark is passed and 3 slots are free. */
    spawnMini() {
        const m = this.mini;
        const cost = SOV.ENEMIES[m.type].poolCost;
        if (this.room() < cost) return;
        const pt = this.spawnPoint();
        if (!pt) return;
        const e = this.scene.enemies.spawn(m.type, pt.x, pt.y, this.wave);
        if (!e) return;
        m.spawned = true;
        m.uid = e.uid;
        this.log.push({ wave: this.wave, miniBoss: m.type });
        m.handles.set(e, e.uid);
        const s = this.scene;
        // Escorts ring the mini-boss (they count as wave enemies, the wave does not wait on them).
        m.escortUids = [];
        (m.escorts || []).forEach(({ type, count }, i) => {
            const a = (i / Math.max(1, m.escorts.length)) * Math.PI * 2;
            const x = pt.x + Math.cos(a) * 90;
            const y = pt.y + Math.sin(a) * 90;
            const got = SOV.ENEMIES[type] && SOV.ENEMIES[type].packMin ? s.enemies.spawnPack(type, x, y, this.wave, count)
                : Array.from({ length: count }, (_, k) => s.enemies.spawn(type, x + k * 26, y, this.wave)).filter(Boolean);
            for (const g of got) m.escortUids.push(g.uid);
        });
        s.events.emit('wave:miniboss', { type: m.type, wave: this.wave, enemy: e, escorts: m.escortUids.length });
        const hud = s.scene && s.scene.get ? s.scene.get('SovHud') : null;
        const name = SOV.ENEMIES[m.type].name || m.type.toUpperCase();
        if (hud && hud.toast) hud.toast(`MINI-BOSS  ·  ${name} INBOUND`, 0xff3355);
    }

    /** Debug-hook view of the wave: number, phase, progress, pattern and mini-boss state. */
    snapshot() {
        const m = this.mini;
        return {
            wave: this.wave, phase: this.phase, isBossWave: this.isBossWave, quota: this.quota, killed: this.killed, spawned: this.spawned,
            pattern: this.comp ? this.comp.pattern : null,
            miniBoss: this.comp && this.comp.miniBoss ? {
                type: this.comp.miniBoss, spawned: !!(m && m.spawned), alive: !!(m && m.handles.size), escorts: m && m.escortUids ? m.escortUids.length : 0,
            } : null,
            lastTransition: this.lastTransition,
            log: this.log.map((x) => ({ ...x })),
            hazardCycles: { ...this.hazardCycles, ...(this.phase === 'fight' ? { [this.wave]: this.cyclesThisWave } : {}) },
        };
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
        this.pruneMini();
        if (this.mini && !this.mini.spawned && this.killed >= this.quota * this.mini.at) this.spawnMini();
        const active = s.enemies.slots;
        if (!this.burstDone && this.killed >= this.quota * 0.4) {
            this.burstDone = true;
            const want = Math.min(this.quota - this.spawned, this.burstSize() - active, SOV.MAX_ACTIVE_ENEMIES - active);
            let n = 0;
            while (n < want) {
                const got = this.nextSpawn();
                if (!got) break;
                n += got;
            }
            s.events.emit('wave:burst', n);
        }
        this.spawnCd -= dt;
        if (this.spawnCd <= 0 && s.enemies.slots < this.target() && this.spawned < this.quota) {
            this.spawnCd = 0.25;
            for (let i = 0; i < 3 && s.enemies.slots < this.target() && this.spawned < this.quota; i++) if (!this.nextSpawn()) break;
        }
        if (this.miniPending) return;
        if (this.killed >= this.quota || (this.spawned >= this.quota && s.enemies.count === 0)) this.endWave();
    }
}
