// Neon Sovereign run scene ('SovGame'). Composes the systems in src/systems and holds the
// frame order; no gameplay rules live here. The HUD and overlays draw in 'SovHud'.
//
// Frame: input -> hitstop clock -> slow-mo energy -> buffered actions -> sim step
// (player, enemies, orbs, contacts, fx, combo, directors) -> splatter flush -> camera kick.
import Phaser from 'phaser';
import { SOV } from '../data/sovereign.js';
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

export class SovereignGameScene extends Phaser.Scene {
    constructor() {
        super({ key: 'SovGame', physics: { arcade: { gravity: { x: 0, y: 0 } } } });
    }

    init(data) {
        this.mode = (data && data.mode) || 'run';
    }

    get state() { return this.fsm.state; }

    create() {
        this.simNow = 0;
        this.stats = {
            kills: 0, elitesKilled: 0, bossesKilled: 0, waveReached: 0, maxComboKills: 0,
            hits: 0, crits: 0, dashHits: 0, parries: 0, cores: 0, level: 1, startedAt: Date.now(),
        };
        this.physics.world.setBounds(0, 0, SOV.WORLD_W, SOV.WORLD_H);
        this.cameras.main.setBackgroundColor(SOV.COLORS.bg).setBounds(0, 0, SOV.WORLD_W, SOV.WORLD_H);

        // Arena: neon grid floor and a glowing boundary.
        this.add.tileSprite(0, 0, SOV.WORLD_W, SOV.WORLD_H, 'sov_grid').setOrigin(0).setDepth(0);
        const wall = this.add.graphics().setDepth(2);
        for (let i = 0; i < 4; i++) {
            wall.lineStyle(12 - i * 3, SOV.COLORS.wall, 0.15 + i * 0.25);
            wall.strokeRect(4, 4, SOV.WORLD_W - 8, SOV.WORLD_H - 8);
        }

        this.fsm = new GameStateMachine(this);
        this.settings = this.registry.get('sovSettings') || null;
        this.input_ = new InputSystem(this);
        this.juice = new JuiceSystem(this);
        this.combo = new ComboSystem();
        this.splatter = new SplatterManager(this, 1);
        this.restartSys = new RestartSystem(this);
        this.audioSys = new AudioSystem(this);
        this.pools = new PoolManager(this);
        this.fx = new FxSystem(this, this.pools);
        this.enemies = new EnemySystem(this, this.pools);
        this.projectiles = new ProjectileSystem(this, this.pools);
        this.combat = new CombatSystem(this);
        this.playerStats = new PlayerStats();
        this.player = new SovereignPlayer(this, SOV.WORLD_W / 2, SOV.WORLD_H / 2, this.playerStats);
        this.juice.drainMult = this.playerStats.slowDrainMult;
        this.splatter.density = this.playerStats.splatter;
        this.cameras.main.startFollow(this.player.sprite, true, SOV.CAMERA_LERP, SOV.CAMERA_LERP);
        this.cameras.main.centerOn(this.player.x, this.player.y);

        this.slowmoDownAt = 0;
        const on = (name, fn) => this.events.on(name, fn, this);
        on('input:slowmoDown', this.onSlowmoDown);
        on('input:slowmoUp', this.onSlowmoUp);
        on('input:pause', this.onPause);
        on('input:restart', this.onRestart);
        on('input:mute', () => this.audioSys.toggleMute());
        on('state:change', this.onStateChange);
        this.events.once('shutdown', this.shutdown, this);

        this.spawnTimer = 0;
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
        if (next === STATE.SLOWMO && prev !== STATE.HITSTOP) this.audioSys.slowmo(true);
        if (prev === STATE.SLOWMO && next === STATE.PLAY) this.audioSys.slowmo(false);
    }

    handleAction(action) {
        const p = this.player;
        if (action === 'attack') return p.tryAttack();
        if (action === 'dash') {
            const m = this.input_.moveVector();
            return p.tryDash(m.x, m.y);
        }
        if (action === 'parry') return p.tryParry();
        return true;
    }

    // ----- Death -----

    onPlayerDeath() {
        this.stats.maxComboKills = this.combo.maxChain;
        this.fsm.die();
        this.audioSys.stopAll();
        this.audioSys.death();
        this.juice.rumble(300, 0.01);
        this.fx.burst(this.player.x, this.player.y, SOV.COLORS.player, 40, 480, 700);
        this.restartSys.death(this.summary());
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
            this.simNow += simDt * 1000;
            const pScale = fsm.is(STATE.SLOWMO) ? SOV.SLOWMO_PLAYER : fsm.is(STATE.DEAD) ? 0 : 1;
            this.player.update(realDt, pScale, this.input_);
            this.enemies.update(simDt, this.simNow, this.player);
            this.projectiles.update(simDt);
            this.combat.update();
            this.fx.update(simDt);
            this.combo.update(this.simNow, simDt);
            this.stats.maxComboKills = this.combo.maxChain;
            if (this.mode === 'run') this.trickleSpawn(simDt);
        }
        this.splatter.flush();
        this.juice.updateCamera(realDt);
    }

    // shortcut: Phase 1 placeholder spawner, replaced by WaveDirector in Phase 2.
    trickleSpawn(dt) {
        this.spawnTimer -= dt;
        if (this.spawnTimer > 0 || this.enemies.count >= 15) return;
        this.spawnTimer = 1.2;
        const a = Math.random() * Math.PI * 2;
        this.enemies.spawn(Math.random() < 0.7 ? 'rusher' : 'shooter',
            this.player.x + Math.cos(a) * 700, this.player.y + Math.sin(a) * 700, 1);
    }
}
