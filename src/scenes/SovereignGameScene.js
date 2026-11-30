// Neon Sovereign run scene ('SovGame'). Composes the systems in src/systems and holds the
// frame order; no gameplay rules live here. The HUD and overlays draw in 'SovHud'.
//
// Frame: input -> hitstop clock -> slow-mo energy -> buffered actions -> sim step
// (player, enemies, orbs, contacts, fx, combo, directors) -> splatter flush -> camera kick.
import Phaser from 'phaser';
import { SOV, runScore } from '../data/sovereign.js';
import { GameStateMachine, STATE } from '../systems/GameStateMachine.js';
import { InputSystem } from '../systems/InputSystem.js';
import { JuiceSystem } from '../systems/JuiceSystem.js';
import { ComboSystem } from '../systems/ComboSystem.js';
import { SplatterManager } from '../systems/SplatterManager.js';
import { RestartSystem } from '../systems/RestartSystem.js';
import { AudioSystem } from '../systems/AudioSystem.js';
import { PoolManager } from '../systems/PoolManager.js';
import { FxSystem } from '../systems/FxSystem.js';
import { EnemySystem } from '../systems/EnemySystem.js';
import { ProjectileSystem } from '../systems/ProjectileSystem.js';
import { CombatSystem } from '../systems/CombatSystem.js';
import { PlayerStats } from '../systems/PlayerStats.js';
import { SovereignPlayer } from '../systems/SovereignPlayer.js';
import { XpSystem } from '../systems/XpSystem.js';
import { PerkSystem } from '../systems/PerkSystem.js';
import { WaveDirector } from '../systems/WaveDirector.js';
import { BossDirector } from '../systems/BossDirector.js';
import { ShrineSystem } from '../systems/ShrineSystem.js';
import { RainSystem } from '../systems/RainSystem.js';
import { PerfGuard } from '../systems/PerfGuard.js';
import { ArenaRenderer } from '../systems/ArenaRenderer.js';
import { SovereignAbilitySystem } from '../systems/SovereignAbilitySystem.js';
import { createRng, randomSeed } from '../systems/Rng.js';
import { defaultMeta, resolveRunLoadout } from '../systems/MetaSave.js';
import { SOV_MAPS, DEFAULT_SOV_MAP, getSovMap } from '../data/sovereignMaps.js';
import { MapSystem } from '../systems/MapSystem.js';
import { PickupSystem } from '../systems/PickupSystem.js';

export class SovereignGameScene extends Phaser.Scene {
    constructor() {
        super({ key: 'SovGame', physics: { arcade: { gravity: { x: 0, y: 0 } } } });
    }

    init(data) {
        this.mode = (data && data.mode) || 'run';
        this.requestedLoadout = (data && data.loadout) || null; // what the menu's PLAY asked for
        this.requestedSeed = data && Number.isFinite(data.seed) ? data.seed : null; // tests pin a run seed
        this.requestedCharacter = (data && data.characterId) || null; // menu PLAY / debug hook
        this.requestedMap = (data && data.mapId) || null;
    }

    get state() { return this.fsm.state; }

    create() {
        this.simNow = 0;
        // Every gameplay roll of the run flows from this seed (Rng.js); waves derive their own.
        this.runSeed = (this.requestedSeed ?? randomSeed()) >>> 0;
        this.rng = createRng(this.runSeed);
        this.stats = {
            kills: 0, elitesKilled: 0, bossesKilled: 0, miniBossesKilled: 0, waveReached: 0, maxComboKills: 0,
            hits: 0, crits: 0, dashHits: 0, parries: 0, cores: 0, bonusScore: 0, level: 1, startedAt: Date.now(),
        };
        // Map: requested (menu PLAY / debug hook), else the saved pick, else Neon Rooftops.
        const savedMap = this.registry.get('sovMeta')?.data?.selectedMap;
        this.mapId = SOV_MAPS[this.requestedMap] ? this.requestedMap : SOV_MAPS[savedMap] ? savedMap : DEFAULT_SOV_MAP;
        this.mapDef = getSovMap(this.mapId);
        const b = this.mapDef.bounds;
        this.physics.world.setBounds(b.x, b.y, b.w, b.h);
        this.cameras.main.setBackgroundColor(this.mapDef.atmosphere.bg).setBounds(b.x, b.y, b.w, b.h);

        // Arena: the map's floor and perimeter (ArenaRenderer); landmarks, hazards, motes: MapSystem below.
        this.arena = new ArenaRenderer(this, this.mapDef);

        this.fsm = new GameStateMachine(this);
        this.settings = this.registry.get('sovSettings') || null;
        this.input_ = new InputSystem(this);
        this.juice = new JuiceSystem(this);
        this.combo = new ComboSystem();
        this.splatter = new SplatterManager(this, 1);
        this.restartSys = new RestartSystem(this);
        this.rain = new RainSystem(this);
        this.rain.cap = this.mapDef.atmosphere.rain;
        this.perfGuard = new PerfGuard(this);
        this.audioSys = new AudioSystem(this);
        this.pools = new PoolManager(this);
        this.fx = new FxSystem(this, this.pools);
        this.enemies = new EnemySystem(this, this.pools);
        this.projectiles = new ProjectileSystem(this, this.pools);
        this.combat = new CombatSystem(this);
        this.meta = this.registry.get('sovMeta') || null;
        this.playerStats = new PlayerStats();
        // Character: an explicit characterId equips that character's kit for this run (resolveRunLoadout).
        if (this.meta || this.requestedCharacter) {
            const saved = this.meta ? this.meta.data : defaultMeta();
            this.playerStats.applyMeta({ ...saved, ...resolveRunLoadout(saved, { characterId: this.requestedCharacter }) });
        }
        this.characterId = this.playerStats.hero;
        this.player = new SovereignPlayer(this, SOV.WORLD_W / 2, SOV.WORLD_H / 2, this.playerStats);
        this.map = new MapSystem(this, this.mapDef);
        // Loadout (hero / weapon / ability) comes from MetaSave via PlayerStats; PLAY's request must agree.
        this.loadout = { hero: this.playerStats.hero, style: this.playerStats.style, ability: this.playerStats.ability };
        const want = this.requestedLoadout;
        this.loadoutMismatch = !!want && ['hero', 'style', 'ability'].some((k) => want[k] !== this.loadout[k]);
        if (this.loadoutMismatch) console.warn('[SovGame] loadout does not match MetaSave', want, this.loadout);
        this.abilities = new SovereignAbilitySystem(this, this.playerStats.ability);
        this.juice.drainMult = this.playerStats.slowDrainMult;
        this.splatter.density = this.playerStats.splatter;
        this.xp = new XpSystem(this, this.pools);
        this.pickups = new PickupSystem(this);
        this.perks = new PerkSystem(this);
        this.bosses = new BossDirector(this);
        this.shrines = new ShrineSystem(this);
        // Modes: run (wave 1), bosstest (straight to the wave 5 boss); feeltest/bench have no waves.
        this.waves = this.mode === 'run' || this.mode === 'bosstest' ? new WaveDirector(this, this.mode === 'bosstest' ? 5 : 1) : null;
        this.cameras.main.startFollow(this.player.sprite, true, SOV.CAMERA_LERP, SOV.CAMERA_LERP);
        this.cameras.main.setZoom(SOV.CAMERA_ZOOM).centerOn(this.player.x, this.player.y);

        this.slowmoDownAt = 0;
        const on = (name, fn) => this.events.on(name, fn, this);
        on('input:slowmoDown', this.onSlowmoDown);
        on('input:slowmoUp', this.onSlowmoUp);
        on('input:pause', this.onPause);
        on('input:restart', this.onRestart);
        on('input:mute', () => this.audioSys.toggleMute());
        on('state:change', this.onStateChange);
        on('wave:start', () => this.splatter.clear());
        on('wave:end', this.onWaveEnd);
        on('enemy:killed', (k) => { if (k.cores) this.awardCores(k.cores, false, !k.loud); });
        this.events.once('shutdown', this.shutdown, this);

        if (!this.scene.isActive('SovHud')) this.scene.launch('SovHud');
        else this.scene.get('SovHud').bind(this);
        this.events.emit('run:start', this.mode);
    }

    shutdown() {
        this.events.off('input:slowmoDown');
        this.events.off('input:slowmoUp');
        this.events.off('input:pause');
        this.events.off('input:restart');
        this.events.off('input:mute');
        this.events.off('state:change');
        this.events.off('wave:start');
        this.events.off('wave:end');
        this.events.off('enemy:killed');
        this.audioSys.stopAll();
        this.tweens.killAll();
        this.time.removeAllEvents();
    }

    // ----- Input events -----

    onSlowmoDown() {
        if (this.fsm.is(STATE.SLOWMO)) {
            this.fsm.exitSlowmo();
            return;
        }
        if (!this.fsm.acceptsInput || !this.juice.canStartSlowmo()) return;
        this.slowmoDownAt = performance.now();
        const intensity = this.settings ? this.settings.slowmoScale() : SOV.SLOWMO_SCALE;
        this.fsm.enterSlowmo(intensity);
    }

    onSlowmoUp() {
        if (this.fsm.is(STATE.SLOWMO) && performance.now() - this.slowmoDownAt > SOV.SLOWMO_HOLD_MS) this.fsm.exitSlowmo();
    }

    onPause() {
        if (this.fsm.is(STATE.PAUSED)) this.fsm.closeOverlay();
        else if (this.fsm.acceptsInput) this.fsm.requestOverlay(STATE.PAUSED);
    }

    onRestart() {
        if (this.fsm.is(STATE.RESTARTING)) return;
        this.audioSys.restart();
        this.restartSys.restart({ mode: this.mode === 'run' ? 'run' : this.mode });
    }

    onStateChange(next, prev) {
        if (next === STATE.SLOWMO && prev !== STATE.HITSTOP) { this.audioSys.slowmo(true); this.audioSys.setLowPass(true); }
        if (prev === STATE.SLOWMO && next === STATE.PLAY) { this.audioSys.slowmo(false); this.audioSys.setLowPass(false); }
    }

    handleAction(action) {
        const p = this.player;
        if (action === 'attack') return p.tryAttack();
        if (action === 'dash') {
            const m = this.input_.moveVector();
            return p.tryDash(m.x, m.y);
        }
        if (action === 'parry') return p.tryParry();
        if (action === 'ability') {
            // About to come off cooldown: keep the press buffered (no deny). Otherwise cast or
            // deny once (red flash + soft sound) and consume the press.
            const left = this.abilities.remaining();
            if (left > 0 && left <= SOV.INPUT_BUFFER_MS) return false;
            this.abilities.cast();
            return true;
        }
        return true;
    }

    // ----- Economy -----

    score() { return runScore(this.stats); }

    /**
     * Adds Cyber Cores to the run (and the save, Phase 4). firstClear: x2 when this wave index
     * has never been cleared before. Returns the cores actually given.
     */
    awardCores(n, firstClear = false, quiet = false) {
        const wave = this.waves ? this.waves.wave : 0;
        const mult = firstClear && this.meta && this.meta.isFirstClear(wave) ? SOV.FIRST_CLEAR_MULT : 1;
        const cores = n * mult;
        this.stats.cores += cores;
        if (this.meta) this.meta.addCores(cores);
        if (quiet) return cores; // small per-kill payouts (swarm, stalker...): no chime or toast spam
        this.audioSys.core();
        const hud = this.scene.get('SovHud');
        if (hud && hud.toast) hud.toast(`+${cores} CYBER CORES${mult > 1 ? '  ·  FIRST CLEAR x2' : ''}`, SOV.COLORS.core);
        return cores;
    }

    onWaveEnd(wave) {
        if (wave % SOV.BOSS_EVERY !== 0) this.awardCores(SOV.CORES.waveClear, true);
        if (this.meta) {
            this.meta.markCleared(wave);
            this.meta.recordMapWave(this.mapId, wave);
        }
    }

    // ----- Death -----

    onPlayerDeath() {
        this.stats.maxComboKills = this.combo.maxChain;
        this.fsm.die();
        this.audioSys.stopAll();
        this.audioSys.death();
        this.juice.rumble(300, 0.01);
        this.fx.burst(this.player.x, this.player.y, SOV.COLORS.player, 40, 480, 700);
        const summary = { ...this.summary(), score: this.score(), prevHigh: this.meta ? this.meta.data.highScore : 0 };
        if (this.meta && this.mode === 'run') this.meta.recordRun(this.summary(), summary.score);
        this.restartSys.death(summary);
    }

    summary() {
        return { ...this.stats, mode: this.mode };
    }

    // ----- Frame -----

    update(_time, delta) {
        const realDt = Math.min(delta, 50) / 1000;
        const now = performance.now();
        const fsm = this.fsm;
        this.input_.pollPads();

        if (fsm.is(STATE.HITSTOP)) {
            this.juice.logHitstopFrame(now);
            fsm.updateHitstop(now);
        }
        if (fsm.is(STATE.SLOWMO)) {
            if (!this.juice.updateEnergy(realDt, true)) fsm.exitSlowmo();
        } else if (fsm.is(STATE.PLAY)) {
            this.juice.updateEnergy(realDt, false);
        }
        if (fsm.acceptsInput) this.input_.consume((a) => this.handleAction(a));

        if (fsm.simulating) {
            const simDt = realDt * fsm.timeScale;
            // Kept on a 1/1024 ms grid (drift < 0.0005 ms a frame) so `simNow + ms` and the difference
            // back are exact: a free float clock made a 2000 ms stun read 1999.9999999999998 ms.
            this.simNow = Math.round((this.simNow + simDt * 1000) * 1024) / 1024;
            const pScale = fsm.is(STATE.SLOWMO) ? SOV.SLOWMO_PLAYER : fsm.is(STATE.DEAD) ? 0 : 1;
            this.player.update(realDt, pScale, this.input_);
            this.enemies.update(simDt, this.simNow, this.abilities.target(this.player));
            this.map.update(this.simNow);
            this.abilities.update(simDt);
            this.projectiles.update(simDt);
            this.combat.update();
            this.fx.update(simDt);
            this.combo.update(this.simNow, simDt);
            this.stats.maxComboKills = this.combo.maxChain;
            this.xp.update(simDt);
            this.pickups.update(simDt);
            this.bosses.update(simDt, this.simNow);
            this.perks.update();
            this.shrines.update(simDt);
            if (this.waves) this.waves.update(simDt);
        }
        this.splatter.flush();
        this.arena.update();
        this.rain.update(realDt, fsm.simulating ? fsm.timeScale : 0);
        if (fsm.acceptsInput) this.perfGuard.sample(delta);
        this.juice.updateCamera(realDt);
        if (!this.audioSys.music && this.audioSys.ready && !fsm.is(STATE.DEAD) && !fsm.is(STATE.RESTARTING)) this.audioSys.startMusic();
        this.audioSys.setIntensity(this.combo.rankLevel());
        this.audioSys.setBoss(!!(this.bosses.boss && this.bosses.boss.alive));
    }
}
