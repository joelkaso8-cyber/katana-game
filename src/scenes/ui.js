import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import { xpToReach } from '../xp.js';
import { audio } from '../audio.js';
import { PERKS } from '../perks.js';
import { CHIPS, CHIP_CAP } from '../data/chips.js';
import { achievementList } from '../save.js';
import { TouchControls } from '../touch.js';
import { pads } from '../gamepad.js';
import { firstKeyEvent } from '../keyonce.js';
import { settings } from '../settings.js';

// Achievement rows every end card shows (Phase M).
const END_CARD_ACHIEVEMENTS = ['phantomBlade', 'neonLegend'];

const BAR_W = 200;
const BAR_H = 12;
const MONO = { fontFamily: CONFIG.UI_FONT };
// HUD ability ring (Phase 2): radius, stroke, gap from the bars, centre height.
const ABILITY_RING = { r: 24, stroke: 4, gap: 24, y: 82 };

/** The ability icon (abilities.js icon.shape) drawn with plain shapes. */
export function drawAbilityIcon(g, shape, x, y, s, color) {
    g.lineStyle(3, color, 1);
    g.fillStyle(color, 1);
    if (shape === 'diamond') {
        g.strokePoints([{ x, y: y - s }, { x: x + s, y }, { x, y: y + s }, { x: x - s, y }], true);
    } else if (shape === 'ring') {
        g.strokeCircle(x, y, s);
        g.fillCircle(x, y, s * 0.3);
    } else if (shape === 'chevron') {
        g.strokePoints([{ x: x - s * 0.6, y: y - s }, { x: x + s * 0.4, y }, { x: x - s * 0.6, y: y + s }], false);
        g.strokePoints([{ x: x, y: y - s }, { x: x + s, y }, { x: x, y: y + s }], false);
    } else if (shape === 'dash') {
        // Void Step: a dash streak ending in a diamond.
        g.lineBetween(x - s, y - s * 0.4, x + s * 0.2, y - s * 0.4);
        g.lineBetween(x - s, y + s * 0.4, x + s * 0.2, y + s * 0.4);
        g.strokePoints([{ x: x + s * 0.2, y: y - s * 0.6 }, { x: x + s, y }, { x: x + s * 0.2, y: y + s * 0.6 }], false);
    } else if (shape === 'bolt') {
        // Thunder Strike: a lightning bolt.
        g.strokePoints([{ x: x + s * 0.3, y: y - s }, { x: x - s * 0.4, y: y + s * 0.1 }, { x: x + s * 0.3, y: y + s * 0.1 }, { x: x - s * 0.3, y: y + s }], false);
    } else if (shape === 'burst') {
        // Cluster Charge: three charges round a blast.
        g.strokeCircle(x, y, s * 0.45);
        for (let i = 0; i < 3; i++) {
            const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
            g.fillCircle(x + Math.cos(a) * s * 0.85, y + Math.sin(a) * s * 0.85, s * 0.22);
        }
    } else if (shape === 'arrow') {
        // Phase Shot: a bolt passing through a wall line.
        g.lineBetween(x - s, y, x + s, y);
        g.strokePoints([{ x: x + s * 0.4, y: y - s * 0.5 }, { x: x + s, y }, { x: x + s * 0.4, y: y + s * 0.5 }], false);
        g.lineStyle(2, color, 0.5);
        g.lineBetween(x - s * 0.1, y - s, x - s * 0.1, y + s);
    } else if (shape === 'guard') {
        // Deflect: a star burst round a core.
        g.fillCircle(x, y, s * 0.28);
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            g.lineBetween(x + Math.cos(a) * s * 0.45, y + Math.sin(a) * s * 0.45, x + Math.cos(a) * s, y + Math.sin(a) * s);
        }
    } else {
        // spiral (and any new shape until it gets its own drawing)
        const pts = [];
        for (let a = 0; a <= Math.PI * 4; a += 0.3) pts.push({ x: x + Math.cos(a) * s * (a / (Math.PI * 4)), y: y + Math.sin(a) * s * (a / (Math.PI * 4)) });
        g.strokePoints(pts, false);
    }
}
const D = CONFIG.DIALOGUE;

// Dialogue box geometry
const BOX_X = 48;
const BOX_W = CONFIG.ARENA_WIDTH - BOX_X * 2;
const BOX_Y = CONFIG.ARENA_HEIGHT - D.BOX_MARGIN_BOTTOM - D.BOX_HEIGHT;
const PORTRAIT = 148;
const TEXT_X = BOX_X + 24 + PORTRAIT + 28;
const TEXT_W = BOX_X + BOX_W - 32 - TEXT_X;

function formatTime(ms) {
    if (ms === null || ms === undefined) return '--:--.--';
    const totalSec = ms / 1000;
    const mins = Math.floor(totalSec / 60);
    const secs = (totalSec % 60).toFixed(2).padStart(5, '0');
    return `${String(mins).padStart(2, '0')}:${secs}`;
}

const TOAST_GAP_MS = 1600;
const END_CARD_KEY_ARM_MS = 250; // Space / Enter / click on the end card wait this long
const END_CARD_ARM_MS = 500; // touch CONTINUE ignores taps this long after the end card shows

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

/** End-card notes line: the run's Heat and bonus, a Heat unlock, a Mastery rank-up. '' when none apply. */
function heatSummary({ heat = 0, heatUnlocked = null, weapon = null, rankUp = null, characters = [] }) {
    const parts = [];
    if (heat > 0) parts.push(`HEAT ${heat}  ·  +${Math.round(CONFIG.HEAT_SHARD_BONUS * heat * 100)}% SHARDS`);
    if (heatUnlocked !== null && heatUnlocked !== undefined) parts.push(`★ HEAT ${heatUnlocked} UNLOCKED`);
    if (rankUp && weapon) parts.push(`★ ${weapon} MASTERY ${ROMAN[rankUp]}`);
    for (const id of characters || []) parts.push(`★ ${id.replace('_', '-')} UNLOCKED`);
    return parts.join('   ·   ');
}

function cssColor(n) {
    return `#${n.toString(16).padStart(6, '0')}`;
}

export class UIScene extends Phaser.Scene {
    constructor() {
        super({ key: 'UI' });
    }

    init(data) {
        this.player = data.player;
        this.gameScene = data.gameScene;
    }

    create() {
        // Everything in this scene is HUD: pin each object to the screen as it is
        // added, so nothing drifts if this camera ever scrolls or shakes.
        this.events.on(Phaser.Scenes.Events.ADDED_TO_SCENE, this.pinToScreen, this);

        this.add.text(36, 20, 'HP', { ...MONO, fontSize: '12px', color: '#8899aa' });
        this.add.rectangle(36, 44, BAR_W, BAR_H, 0x222831).setOrigin(0, 0.5);
        this.hpFill = this.add
            .rectangle(36, 44, BAR_W, BAR_H, 0x66e0ff)
            .setOrigin(0, 0.5);

        this.add.text(36, 70, 'DASH', { ...MONO, fontSize: '12px', color: '#8899aa' });
        this.add.rectangle(36, 94, BAR_W, BAR_H, 0x222831).setOrigin(0, 0.5);
        this.dashFill = this.add
            .rectangle(36, 94, BAR_W, BAR_H, 0x66e0ff)
            .setOrigin(0, 0.5);

        // Co-op: Player 2's HP and dash bars beside Player 1's (amber).
        this.player2 = this.gameScene && this.gameScene.player2 ? this.gameScene.player2 : null;
        if (this.player2) {
            const x2 = 36 + BAR_W + 28;
            this.add.text(x2, 20, 'P2 HP', { ...MONO, fontSize: '12px', color: '#ffb050' });
            this.add.rectangle(x2, 44, BAR_W, BAR_H, 0x222831).setOrigin(0, 0.5);
            this.p2HpFill = this.add.rectangle(x2, 44, BAR_W, BAR_H, CONFIG.COOP_P2_TINT).setOrigin(0, 0.5);
            this.add.text(x2, 70, 'P2 DASH', { ...MONO, fontSize: '12px', color: '#ffb050' });
            this.add.rectangle(x2, 94, BAR_W, BAR_H, 0x222831).setOrigin(0, 0.5);
            this.p2DashFill = this.add.rectangle(x2, 94, BAR_W, BAR_H, CONFIG.COOP_P2_TINT).setOrigin(0, 0.5);
            this.p2Status = this.add.text(x2, 108, '', { ...MONO, fontSize: '11px', fontStyle: 'bold', color: '#ff6677' });
        }

        this.buildAbilityRing();

        // Level + XP toward the next level
        this.levelText = this.add.text(36, 120, 'LV 1', { ...MONO, fontSize: '12px', color: '#8899aa' });
        this.add.rectangle(36, 144, BAR_W, 6, 0x222831).setOrigin(0, 0.5);
        this.xpFill = this.add.rectangle(36, 144, BAR_W, 6, 0xffdd66).setOrigin(0, 0.5);
        this.xpFill.scaleX = 0;

        this.fpsText = this.add.text(36, 162, 'FPS: --', {
            ...MONO,
            fontSize: '12px',
            color: '#7a8496',
        });

        // Perks picked this run, one per line.
        this.perkText = this.add.text(36, 186, '', {
            ...MONO,
            fontSize: '11px',
            color: '#8899aa',
            lineSpacing: 3,
        });
        this.perkKey = '';

        this.waveText = this.add
            .text(CONFIG.ARENA_WIDTH / 2, 24, `WAVE 1 / ${CONFIG.WAVES.length}`, {
                ...MONO,
                fontSize: '16px',
                color: '#aab0bf',
                fontStyle: 'bold',
            })
            .setOrigin(0.5, 0);

        // Enemies left this wave, or the transition cue between waves (GameScene.waveProgress).
        this.waveProgressText = this.add
            .text(CONFIG.ARENA_WIDTH / 2, 45, '', { ...MONO, fontSize: '11px', fontStyle: 'bold', color: '#8fd8ff' })
            .setOrigin(0.5, 0);

        // Phase T: the district hazard of this wave, if any.
        this.hazardText = this.add
            .text(CONFIG.ARENA_WIDTH / 2, 60, '', { ...MONO, fontSize: '11px', fontStyle: 'bold', color: '#ffb050' })
            .setOrigin(0.5, 0);

        this.buildBossBar();

        this.timerText = this.add
            .text(CONFIG.ARENA_WIDTH - 36, 24, '00:00.00', {
                ...MONO,
                fontSize: '18px',
                color: '#e0e6f0',
                fontStyle: 'bold',
            })
            .setOrigin(1, 0);

        // Combo & style rank: big letter, hit count and the decay bar under them.
        const right = CONFIG.ARENA_WIDTH - 36;
        this.rankText = this.add
            .text(right, 48, '', { ...MONO, fontSize: '40px', fontStyle: 'bold', color: '#ffdd66' })
            .setOrigin(1, 0);
        this.comboText = this.add
            .text(right - 44, 56, '', { ...MONO, fontSize: '16px', fontStyle: 'bold', color: '#ffdd66' })
            .setOrigin(1, 0);
        this.comboSub = this.add
            .text(right - 44, 76, '', { ...MONO, fontSize: '10px', color: '#7a8496' })
            .setOrigin(1, 0);
        this.comboBarBg = this.add.rectangle(right - 150, 100, 150, 4, 0x222831).setOrigin(0, 0.5);
        this.comboBar = this.add.rectangle(right - 150, 100, 150, 4, 0xffdd66).setOrigin(0, 0.5);
        this.comboParts = [this.rankText, this.comboText, this.comboSub, this.comboBarBg, this.comboBar];

        this.shardText = this.add
            .text(right, 132, '', { ...MONO, fontSize: '14px', fontStyle: 'bold', color: '#66e0ff' })
            .setOrigin(1, 0);
        this.overdriveText = this.add
            .text(right, 152, '', { ...MONO, fontSize: '13px', fontStyle: 'bold', color: '#ffaa22' })
            .setOrigin(1, 0);

        // Edge radar: one marker per off-screen enemy (red triangle) or unopened
        // chest (gold diamond), keyed by the tracked object. Rebuilt every run.
        this.radarMarkers = new Map();

        this.buildMuteIcon();
        this.buildBounty();

        this.buildStageBanner();

        this.bestTimeText = this.add
            .text(CONFIG.ARENA_WIDTH - 36, 112, '', {
                ...MONO,
                fontSize: '12px',
                color: '#7a8496',
            })
            .setOrigin(1, 0);
        this.lastRecordKey = null;
        this.refreshRecordHUD();

        // Dark strip so the hint stays readable over the steel floor tiles.
        const hintBg = this.add
            .rectangle(CONFIG.ARENA_WIDTH / 2, CONFIG.ARENA_HEIGHT - 19, 10, 22, 0x0d0f14, 0.8);
        const hint = this.add
            .text(
                CONFIG.ARENA_WIDTH / 2,
                CONFIG.ARENA_HEIGHT - 12,
                'A/D Move  ·  SPACE Jump/Wall-Jump  ·  S Drop  ·  SHIFT/RMB Dash  ·  J/LMB Slash/Parry  ·  Q Ability  ·  R Restart',
                { ...MONO, fontSize: '12px', color: '#7a8496' }
            )
            .setOrigin(0.5, 1);
        hintBg.setSize(hint.width + 28, 22);
        this.controlsHint = [hintBg, hint];

        // ----- Touch controls (phones / ?touch=1) -----
        // The keyboard hint makes no sense there, and the buttons need the floor strip.
        this.endCardShown = false;
        this.touchControls = null;
        if (this.gameScene && this.gameScene.touchMode) {
            hint.setVisible(false);
            hintBg.setVisible(false);
            this.touchControls = new TouchControls(this, this.gameScene);
            this.events.once('shutdown', () => {
                if (this.touchControls) this.touchControls.destroy();
                this.touchControls = null;
            });
        }

        // ----- Dialogue -----
        // The scene instance is reused on restart, so reset all dialogue state here.
        this.dialogueVisible = false;
        this.dialogueBound = false;
        this.isTyping = false;
        this.typeTimer = null;
        this.currentSpeakerId = null;
        this.currentText = '';
        this.wrappedText = '';
        this.typedChars = 0;
        this.currentChoices = null;
        this.lineSkippable = false;
        this.lineCallbacks = null;
        this.lastAdvanceAt = 0;
        this.choiceButtons = [];

        this.buildDialogueBox();
        // Phaser fires key handlers a frame after the native event, so preventDefault
        // inside keydown-TAB is too late on its own. Capturing TAB blocks the browser
        // focus switch at the native event.
        this.input.keyboard.addCapture('TAB');

        // ----- Skill select -----
        this.skillVisible = false;
        this.skillBound = false;
        this.skillOffers = null;
        this.skillArmedAt = 0;
        this.skillContainer = null;
        this.bindSkillEvents();

        // Phaser steps scenes top-down, so this UI scene updates BEFORE the Game scene
        // each frame. Parts of the HUD that mirror game state (touch buttons, P2 bars)
        // refresh on the game's 'poststep' instead, after every scene has updated, so
        // they always match the frame that was just simulated.
        this.game.events.on('poststep', this.syncWithGame, this);
        this.events.once('shutdown', () => this.game.events.off('poststep', this.syncWithGame, this));
        this.events.once('shutdown', this.cleanupDialogueInput, this);
        this.events.once('shutdown', this.unbindBossEvents, this);
        this.events.once('shutdown', this.unbindBountyEvents, this);
        this.events.once('shutdown', this.cleanupSkillUI, this);
        this.buildAchievementToasts();
        this.events.once('shutdown', this.unbindAchievementEvents, this);
        if (this.gameScene) {
            this.bindPauseMenu();
        }
        this.applyFooterSetting();
        this.dialogueReady = true;
        this.skillUIReady = true;
    }

    update() {
        if (!this.player) return;
        this.handlePads();

        const hpPct = this.player.hp / this.player.maxHp;
        this.hpFill.scaleX = hpPct;
        this.hpFill.setFillStyle(hpPct <= 0.3 ? 0xff4466 : 0x66e0ff);
        // Low HP: the red bar pulses (alpha 1 <-> 0.55, ~1.4 Hz) until healed.
        this.hpFill.setAlpha(hpPct <= 0.3 && hpPct > 0 ? 0.775 + 0.225 * Math.cos(performance.now() / 115) : 1);

        const dashPct = 1 - Math.max(0, this.player.dashCooldownTimer / this.player.dashCooldown());
        this.dashFill.scaleX = dashPct;
        this.dashFill.setFillStyle(dashPct >= 1 ? 0x66e0ff : 0x4a5262);

        this.updateAbilityRing();

        this.fpsText.setText(
            `FPS: ${Math.round(this.game.loop.actualFps)}  ·  ${this.game.loop.delta.toFixed(1)} ms`
        );

        if (this.gameScene) {
            const g = this.gameScene;
            const stage = g.arena ? `  ·  ${g.arena.theme.name}` : '';
            const heat = g.heat > 0 ? `  ·  HEAT ${g.heat}` : '';
            const wave = typeof g.waveLabel === 'function' ? g.waveLabel() : `WAVE ${g.currentWave + 1} / ${CONFIG.WAVES.length}`;
            this.waveText.setText(`${wave}${stage}${heat}`);
            this.waveProgressText.setText(typeof g.waveProgress === 'function' ? g.waveProgress() : '');
            const hz = g.hazards && g.hazards.label;
            this.hazardText.setText(hz ? `HAZARD · ${hz}` : '');
            this.timerText.setText(formatTime(g.runTime));
            this.updateXpHUD();
            this.updateComboHUD();
            this.updateLootHUD();
            this.updateRadar();
            this.refreshRecordHUD();
        }
    }

    // ----- Active ability (Phase 2): cooldown ring, icon from abilities.js -----

    /** Ring right of the bars (past Player 2's bars in co-op). Hidden without an ability. */
    buildAbilityRing() {
        const ctl = this.player && this.player.abilityCtl;
        this.abilityRing = null;
        if (!ctl) return;
        const def = ctl.def;
        const x = 36 + BAR_W + (this.player2 ? BAR_W + 28 : 0) + ABILITY_RING.gap + ABILITY_RING.r;
        const y = ABILITY_RING.y;
        const g = this.add.graphics();
        const icon = this.add.graphics();
        drawAbilityIcon(icon, def.icon.shape, x, y, ABILITY_RING.r * 0.5, def.icon.color);
        const key = this.add.text(x + ABILITY_RING.r + 6, y, 'Q', { ...MONO, fontSize: '11px', fontStyle: 'bold', color: '#e0e6f0' })
            .setOrigin(0, 0.5);
        const name = this.add.text(x, y + ABILITY_RING.r + 8, def.name, { ...MONO, fontSize: '10px', color: '#8899aa' })
            .setOrigin(0.5, 0);
        const charges = this.add.text(x - ABILITY_RING.r + 2, y - ABILITY_RING.r + 2, '', { ...MONO, fontSize: '10px', fontStyle: 'bold', color: '#ffdd66' })
            .setOrigin(0.5);
        // Data Spire's EMP pulse: JAMMED over the ring while abilities can't fire.
        const jam = this.add.text(x, y, 'JAMMED', { ...MONO, fontSize: '10px', fontStyle: 'bold', color: '#39ff88', backgroundColor: '#04140c' })
            .setOrigin(0.5).setVisible(false);
        this.abilityRing = { g, icon, key, name, charges, jam, x, y, color: def.icon.color, def };
    }

    updateAbilityRing() {
        const r = this.abilityRing;
        if (!r) return;
        const sys = this.player.abilities;
        const pct = sys.progress('ability');
        const ready = sys.canUse('ability');
        const R = ABILITY_RING.r;
        r.g.clear();
        r.g.fillStyle(0x0d0f14, 0.75).fillCircle(r.x, r.y, R);
        r.g.lineStyle(ABILITY_RING.stroke, 0x2a3242, 1).strokeCircle(r.x, r.y, R);
        if (pct > 0) {
            r.g.lineStyle(ABILITY_RING.stroke, ready ? r.color : 0x6a7282, 1);
            r.g.beginPath();
            r.g.arc(r.x, r.y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct, false);
            r.g.strokePath();
        }
        const jammed = !!(this.player.abilityCtl && this.player.abilityCtl.jammed && this.player.abilityCtl.jammed());
        r.jam.setVisible(jammed);
        r.icon.setAlpha(jammed ? 0.15 : ready ? 1 : 0.4);
        const n = sys.charges('ability');
        r.charges.setText(sys.slots.ability && sys.slots.ability.maxCharges > 1 ? `${n}` : '');
    }

    updateComboHUD() {
        const g = this.gameScene;
        const rank = typeof g.comboRank === 'function' ? g.comboRank() : null;
        this.comboParts.forEach((o) => o.setVisible(!!rank));
        if (!rank) return;
        const color = cssColor(rank.color);
        this.rankText.setText(rank.rank).setColor(color);
        this.comboText.setText(`x${g.combo} COMBO`).setColor(color);
        const bonus = Math.round((rank.shardMult - 1) * 100);
        this.comboSub.setText(bonus > 0 ? `+${bonus}% SHARDS` : 'STYLE');
        this.comboBar.setFillStyle(rank.color);
        this.comboBar.scaleX = Math.max(0, Math.min(1, g.comboTimer / CONFIG.COMBO_DECAY_MS));
    }

    updateLootHUD() {
        const g = this.gameScene;
        this.shardText.setText(`◆ ${g.runShards ?? 0} SHARDS`);
        const left = (g.overdriveUntil ?? 0) - g.runTime;
        this.overdriveText.setText(left > 0 ? `OVERDRIVE +50%  ${Math.ceil(left / 1000)}s` : '');

        if (!g.perks) return;
        const owned = PERKS.filter((p) => g.perks[p.id]);
        // Protocol Chips: this phone's build (a co-op Guest is Player 2; its build comes with each snapshot).
        const me = g.netRole === 'guest' && g.players && g.players[1] ? g.players[1] : this.player;
        const chips = me && me.chips ? me.chips : null;
        const chipIds = chips ? chips.ids() : [];
        const key = owned.map((p) => p.id).join(',') + '|' + chipIds.map((id) => `${id}:${chips.stacks(id)}`).join(',');
        if (key === this.perkKey) return;
        this.perkKey = key;
        const lines = owned.length ? ['PERKS', ...owned.map((p) => `· ${p.name}`)] : [];
        if (chipIds.length) {
            lines.push(`CHIPS ${chipIds.length}/${CHIP_CAP}`);
            for (const id of chipIds) {
                const n = chips.stacks(id);
                lines.push(`· ${CHIPS[id].name.toUpperCase()}${n > 1 ? ` x${n}` : ''}`);
            }
            for (const syn of chips.synergies()) lines.push(`◆ ${syn.name.toUpperCase()}`);
        }
        this.perkText.setText(lines.join('\n'));
    }

    // =====================================================================
    // Off-screen edge radar
    // =====================================================================

    /**
     * Markers live only while a wave is being fought; between waves, on game
     * over / victory and on shutdown they are all destroyed. Screen coordinates:
     * x hugs the left or right edge, y follows the target's height, clamped.
     */
    updateRadar() {
        const g = this.gameScene;
        const cam = g.cameras && g.cameras.main;
        const live = cam && g.enemies && !g.gameOver && !g.victory
            && (g.waveState === 'active' || g.waveState === 'spawning');
        if (!live) {
            this.clearRadar();
            return;
        }
        const left = cam.scrollX;
        const right = cam.scrollX + CONFIG.ARENA_WIDTH;
        const seen = new Set();
        const place = (key, x, y, kind) => {
            if (x >= left && x <= right) return;
            seen.add(key);
            let m = this.radarMarkers.get(key);
            if (!m || !m.active) {
                m = this.makeRadarMarker(kind);
                this.radarMarkers.set(key, m);
            }
            const onLeft = x < left;
            m.x = onLeft ? CONFIG.RADAR_EDGE_X : CONFIG.ARENA_WIDTH - CONFIG.RADAR_EDGE_X;
            m.y = Phaser.Math.Clamp(y - cam.scrollY, CONFIG.RADAR_EDGE_Y, CONFIG.ARENA_HEIGHT - CONFIG.RADAR_EDGE_Y);
            if (kind === 'enemy') m.setAngle(onLeft ? 180 : 0);
        };
        for (const e of g.enemies) {
            if (e.dead || !e.sprite || !e.sprite.active) continue;
            place(e, e.sprite.x, e.sprite.y, 'enemy');
        }
        const chests = (g.props && g.props.chests) || [];
        for (const c of chests) place(c, c.x, c.y, 'chest');

        for (const [key, m] of this.radarMarkers) {
            if (seen.has(key)) continue;
            if (m.active) m.destroy();
            this.radarMarkers.delete(key);
        }
    }

    makeRadarMarker(kind) {
        const m = kind === 'enemy'
            // 12x12 triangle pointing right (+x); turned 180 degrees on the left edge.
            ? this.add.triangle(0, 0, 0, 0, 12, 6, 0, 12, CONFIG.RADAR_ENEMY_COLOR)
            // 10x10 diamond: a 7x7 square turned 45 degrees.
            : this.add.rectangle(0, 0, 7, 7, CONFIG.RADAR_CHEST_COLOR).setAngle(45);
        return m.setScrollFactor(0).setDepth(CONFIG.RADAR_DEPTH).setStrokeStyle(1, 0x000000, 0.6);
    }

    clearRadar() {
        if (!this.radarMarkers || this.radarMarkers.size === 0) return;
        for (const m of this.radarMarkers.values()) if (m.active) m.destroy();
        this.radarMarkers.clear();
    }

    // =====================================================================
    // Mute icon (top-right). Display only: no input handler, so it never
    // takes a click. The M key in the Game scene toggles the sound.
    // =====================================================================

    buildMuteIcon() {
        const x = CONFIG.ARENA_WIDTH - 18;
        const y = 22;
        this.muteBg = this.add.rectangle(x, y, 24, 24, 0x11151d, 0.85)
            .setStrokeStyle(1, 0x3b4456).setDepth(150);
        this.muteGlyph = this.add.text(x, y, '\u266A', { ...MONO, fontSize: '16px', fontStyle: 'bold', color: '#66e0ff' })
            .setOrigin(0.5).setDepth(151);
        this.muteSlash = this.add.rectangle(x, y, 26, 2, 0xff4466).setAngle(-45).setDepth(152);
        this.muteShown = null;
        this.refreshMuteIcon();
    }

    refreshMuteIcon() {
        if (!this.muteGlyph || !this.muteGlyph.active) return;
        const muted = audio.muted;
        if (muted === this.muteShown) return;
        this.muteShown = muted;
        this.muteGlyph.setColor(muted ? '#5a6272' : '#66e0ff');
        this.muteSlash.setVisible(muted);
    }

    // =====================================================================
    // Bounty banner (top-centre, wave 2+). Non-interactive.
    // =====================================================================

    buildBounty() {
        this.bountyText = null;
        this.bountySub = null;
        this.bountyTimer = null;
        const events = this.gameScene && this.gameScene.events;
        if (!events) return;
        events.on('bounty-start', this.onBountyStart, this);
        events.on('bounty-progress', this.onBountyProgress, this);
        events.on('bounty-complete', this.onBountyComplete, this);
        events.on('bounty-clear', this.destroyBounty, this);
        events.on('mute-changed', this.refreshMuteIcon, this);
        // Mid-run mini-events (src/miniEvents.js): one line under the bounty banner.
        this.eventText = null;
        this.eventTimer = null;
        events.on('mini-event-start', this.onMiniEventStart, this);
        events.on('mini-event-update', this.onMiniEventUpdate, this);
        events.on('mini-event-end', this.destroyMiniEvent, this);
    }

    unbindBountyEvents() {
        const events = this.gameScene && this.gameScene.events;
        if (events) {
            events.off('bounty-start', this.onBountyStart, this);
            events.off('bounty-progress', this.onBountyProgress, this);
            events.off('bounty-complete', this.onBountyComplete, this);
            events.off('bounty-clear', this.destroyBounty, this);
            events.off('mute-changed', this.refreshMuteIcon, this);
            events.off('mini-event-start', this.onMiniEventStart, this);
            events.off('mini-event-update', this.onMiniEventUpdate, this);
            events.off('mini-event-end', this.destroyMiniEvent, this);
        }
        this.destroyBounty();
        this.destroyMiniEvent();
        this.clearRadar();
    }

    bountyDetail(b) {
        if (b.failed) return 'FAILED';
        return b.goal > 1 ? `${b.desc}  ${b.progress}/${b.goal}` : b.desc;
    }

    onBountyStart(b) {
        this.destroyBounty();
        const cx = CONFIG.ARENA_WIDTH / 2;
        this.bountyText = this.add
            .text(cx, 88, `BOUNTY: ${b.title}`, { ...MONO, fontSize: '14px', fontStyle: 'bold', color: '#ffdd66' })
            .setOrigin(0.5, 0).setDepth(940);
        this.bountySub = this.add
            .text(cx, 106, this.bountyDetail(b), { ...MONO, fontSize: '11px', color: '#aab0bf' })
            .setOrigin(0.5, 0).setDepth(940);
    }

    onBountyProgress(b) {
        if (!this.bountySub || !this.bountySub.active) return;
        this.bountySub.setText(this.bountyDetail(b)).setColor(b.failed ? '#5a6272' : '#aab0bf');
        if (b.failed && this.bountyText && this.bountyText.active) this.bountyText.setColor('#5a6272');
    }

    onBountyComplete() {
        if (!this.bountyText || !this.bountyText.active) return;
        this.bountyText.setText('BOUNTY COMPLETE!').setColor('#66ffaa');
        if (this.bountySub && this.bountySub.active) {
            this.bountySub.setText(`+${CONFIG.BOUNTY_REWARD} SHARDS`).setColor('#66e0ff');
        }
        if (this.bountyTimer) this.bountyTimer.remove(false);
        this.bountyTimer = this.time.delayedCall(CONFIG.BOUNTY_COMPLETE_MS, () => this.destroyBounty());
    }

    destroyBounty() {
        if (this.bountyTimer) {
            this.bountyTimer.remove(false);
            this.bountyTimer = null;
        }
        for (const o of [this.bountyText, this.bountySub]) if (o && o.active) o.destroy();
        this.bountyText = null;
        this.bountySub = null;
    }

    onMiniEventStart(ev) {
        this.destroyMiniEvent();
        this.eventText = this.add
            .text(CONFIG.ARENA_WIDTH / 2, 124, `${ev.title}  ${ev.detail}`, { ...MONO, fontSize: '13px', fontStyle: 'bold', color: ev.color })
            .setOrigin(0.5, 0).setDepth(940);
        this.eventTitle = ev.title;
    }

    onMiniEventUpdate(ev) {
        if (!this.eventText || !this.eventText.active) return;
        this.eventText.setText(`${this.eventTitle}  ${ev.detail}`);
        if (!ev.done) return;
        if (this.eventTimer) this.eventTimer.remove(false);
        this.eventTimer = this.time.delayedCall(CONFIG.BOUNTY_COMPLETE_MS, () => this.destroyMiniEvent());
    }

    destroyMiniEvent() {
        if (this.eventTimer) {
            this.eventTimer.remove(false);
            this.eventTimer = null;
        }
        if (this.eventText && this.eventText.active) this.eventText.destroy();
        this.eventText = null;
    }

    // Big centred "STAGE n / NAME" title when a new stage begins.
    buildStageBanner() {
        const cx = CONFIG.ARENA_WIDTH / 2;
        this.stageTitle = this.add
            .text(cx, 230, '', { ...MONO, fontSize: '18px', fontStyle: 'bold', color: '#8899aa' })
            .setOrigin(0.5)
            .setAlpha(0);
        this.stageName = this.add
            .text(cx, 268, '', { ...MONO, fontSize: '44px', fontStyle: 'bold', color: '#e0e6f0' })
            .setOrigin(0.5)
            .setAlpha(0);
        const events = this.gameScene && this.gameScene.events;
        if (events) events.on('stage-start', this.showStageBanner, this);
    }

    showStageBanner({ index, name, title }) {
        if (!this.stageName || !this.stageName.active) return;
        const parts = [this.stageTitle, this.stageName];
        this.tweens.killTweensOf(parts);
        // Biome runs pass their own title (BIOME / CYCLE n); the campaign counts stages.
        this.stageTitle.setText(title ?? `STAGE ${index + 1} / ${CONFIG.THEMES.length}`);
        this.stageName.setText(name);
        parts.forEach((o) => o.setAlpha(0));
        this.tweens.add({ targets: parts, alpha: 1, duration: 260, hold: 1300, yoyo: true });
    }

    pinToScreen(gameObject) {
        if (gameObject && gameObject.setScrollFactor) gameObject.setScrollFactor(0);
    }

    refreshRecordHUD() {
        if (!this.gameScene || !this.gameScene.records) return;
        const rec = this.gameScene.records;
        const key = `${rec.bestTime}|${rec.maxCombo}`;
        if (key === this.lastRecordKey) return;
        this.lastRecordKey = key;

        const bestTimeStr = formatTime(rec.bestTime);
        const maxComboStr = rec.maxCombo !== null ? `x${rec.maxCombo}` : '--';
        this.bestTimeText.setText(`BEST ${bestTimeStr}  ·  MAX ${maxComboStr}`);
    }

    // =====================================================================
    // Controllers (Phase O): any pad can drive the screens. Dialogue: A advances,
    // Y skips, D-pad + A picks a choice. Cards: D-pad + A. End card: A or Start
    // (after END_CARD_ARM_MS). In a fight the pads feed the Players directly.
    // =====================================================================

    handlePads() {
        if (!pads.count() || !this.gameScene) return;
        const any = (key) => pads.anyPressed(key) >= 0;
        if (this.dialogueVisible) {
            if (any('y')) {
                this.onSkipKey(null);
                this.holdPadButtons();
                return;
            }
            if (this.currentChoices && this.choiceButtons.length && !this.isTyping) {
                if (any('left') || any('up')) this.moveChoiceFocus(-1);
                if (any('right') || any('down')) this.moveChoiceFocus(1);
                if (any('a')) {
                    this.selectChoice(this.choiceFocus);
                    this.holdPadButtons();
                }
                return;
            }
            if (any('a')) {
                this.handleDialogueAdvance();
                this.holdPadButtons();
            }
            return;
        }
        if (this.skillVisible) {
            if (any('left') || any('up')) this.moveCardFocus(-1);
            if (any('right') || any('down')) this.moveCardFocus(1);
            if (any('a')) {
                this.pickSkill(this.cardFocus);
                this.holdPadButtons();
            }
            return;
        }
        if (this.handlePausePads(any)) return;
        if (this.endCardShown && (any('a') || any('start')) && performance.now() >= (this.endCardAt || 0) + END_CARD_ARM_MS) {
            this.gameScene.handleRestart();
        }
    }

    // ----- Pause menu (ESC / Start) -----
    // Resume, restart, main menu, and the saved toggles from src/settings.js.

    bindPauseMenu() {
        this.pausePanel = null;
        this.onPauseMenu = (on) => (on ? this.openPausePanel() : this.closePausePanel());
        this.gameScene.events.on('pause-menu', this.onPauseMenu);
        this.input.keyboard.on('keydown', this.onPauseKeyDown, this);
        this.input.keyboard.on('keydown-H', this.onFooterKey, this);
        this.offSettings = settings.onChange((key) => {
            if (key === 'controlsFooter') this.applyFooterSetting();
            if (this.pausePanel) this.refreshPausePanel();
        });
        this.events.once('shutdown', () => {
            if (this.gameScene) this.gameScene.events.off('pause-menu', this.onPauseMenu);
            this.input.keyboard.off('keydown', this.onPauseKeyDown, this);
            this.input.keyboard.off('keydown-H', this.onFooterKey, this);
            if (this.offSettings) this.offSettings();
            this.closePausePanel();
        });
    }

    pauseItems() {
        const g = this.gameScene;
        const on = (k) => (settings.get(k) ? 'ON' : 'OFF');
        return [
            { label: 'RESUME', act: () => g.togglePause(false) },
            { label: 'RESTART RUN', act: () => g.handleRestart() },
            { label: 'MAIN MENU', act: () => g.quitToMenu() },
            { label: `MUSIC  ${on('music')}`, act: () => settings.toggle('music'), setting: 'music' },
            { label: `SFX  ${on('sfx')}`, act: () => settings.toggle('sfx'), setting: 'sfx' },
            { label: `SCREEN SHAKE  ${on('shake')}`, act: () => settings.toggle('shake'), setting: 'shake' },
            { label: `CONTROLS FOOTER  ${on('controlsFooter')}`, act: () => settings.toggle('controlsFooter'), setting: 'controlsFooter' },
        ];
    }

    openPausePanel() {
        if (this.pausePanel) return;
        const W = 460;
        const H = 420;
        const cx = CONFIG.ARENA_WIDTH / 2;
        const cy = CONFIG.ARENA_HEIGHT / 2;
        const c = this.add.container(0, 0).setDepth(90);
        const shade = this.add.rectangle(cx, cy, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x05060a, 0.62).setInteractive();
        const box = this.add.rectangle(cx, cy, W, H, 0x0d1118, 0.96).setStrokeStyle(2, 0x66e0ff);
        const title = this.add.text(cx, cy - H / 2 + 34, 'PAUSED', { ...MONO, fontSize: '28px', fontStyle: 'bold', color: '#66e0ff' }).setOrigin(0.5);
        const hint = this.add.text(cx, cy + H / 2 - 22, 'ESC / Start resume  ·  ↑ ↓ + ENTER or 1-7  ·  H footer  ·  M mute', {
            ...MONO, fontSize: '11px', color: '#7a8496',
        }).setOrigin(0.5);
        c.add([shade, box, title, hint]);
        const rows = this.pauseItems().map((item, i) => {
            const y = cy - H / 2 + 86 + i * 40;
            const bg = this.add.rectangle(cx, y, W - 60, 32, 0x11151d).setStrokeStyle(1, 0x2a3242).setInteractive({ useHandCursor: true });
            const text = this.add.text(cx, y, '', { ...MONO, fontSize: '16px', fontStyle: 'bold', color: '#e0e6f0' }).setOrigin(0.5);
            bg.on('pointerover', () => { this.pausePanel.focus = i; this.refreshPausePanel(); });
            bg.on('pointerdown', (p) => { if (!p.rightButtonDown()) this.activatePauseItem(i); });
            c.add([bg, text]);
            return { bg, text };
        });
        // Phaser replays queued key events: an older Enter (e.g. the one that closed the shop)
        // can reach this panel in the same dispatch as the ESC that opened it. Ignore those.
        this.pausePanel = { container: c, rows, focus: 0, openedAt: performance.now() };
        this.refreshPausePanel();
    }

    refreshPausePanel() {
        const pp = this.pausePanel;
        if (!pp) return;
        this.pauseItems().forEach((item, i) => {
            const r = pp.rows[i];
            const focused = i === pp.focus;
            r.text.setText(`${i + 1}  ${item.label}`).setColor(item.setting && !settings.get(item.setting) ? '#7a8496' : '#e0e6f0');
            r.bg.setStrokeStyle(focused ? 2 : 1, focused ? 0x66e0ff : 0x2a3242).setFillStyle(focused ? 0x1a2230 : 0x11151d);
        });
    }

    closePausePanel() {
        const pp = this.pausePanel;
        if (!pp) return;
        this.pausePanel = null;
        pp.container.destroy();
    }

    activatePauseItem(i) {
        const item = this.pauseItems()[i];
        if (!item) return;
        audio.playUiClick();
        item.act();
        if (this.pausePanel) this.refreshPausePanel();
    }

    onPauseKeyDown(event) {
        const pp = this.pausePanel;
        if (!pp || event.timeStamp < pp.openedAt || !firstKeyEvent(event, 'pause-menu')) return;
        const K = Phaser.Input.Keyboard.KeyCodes;
        const n = pp.rows.length;
        const digit = event.keyCode >= K.ONE && event.keyCode <= K.SEVEN ? event.keyCode - K.ONE : null;
        if (digit !== null && digit < n) this.activatePauseItem(digit);
        else if (event.keyCode === K.UP) { pp.focus = (pp.focus + n - 1) % n; this.refreshPausePanel(); }
        else if (event.keyCode === K.DOWN) { pp.focus = (pp.focus + 1) % n; this.refreshPausePanel(); }
        else if (event.keyCode === K.ENTER || event.keyCode === K.SPACE) this.activatePauseItem(pp.focus);
    }

    /** H in a run: show / hide the key hints along the bottom (saved). */
    onFooterKey(event) {
        if (!firstKeyEvent(event, 'footer') || !this.gameScene || this.gameScene.touchMode) return;
        settings.toggle('controlsFooter');
    }

    applyFooterSetting() {
        if (!this.controlsHint || (this.gameScene && this.gameScene.touchMode)) return;
        const on = settings.get('controlsFooter');
        for (const o of this.controlsHint) o.setVisible(on);
    }

    /** Pads while the pause menu is open (and Start to open it). True when it took the input. */
    handlePausePads(any) {
        const g = this.gameScene;
        const pp = this.pausePanel;
        if (pp) {
            const n = pp.rows.length;
            if (any('start') || any('b')) g.togglePause(false);
            else if (any('up')) { pp.focus = (pp.focus + n - 1) % n; this.refreshPausePanel(); }
            else if (any('down')) { pp.focus = (pp.focus + 1) % n; this.refreshPausePanel(); }
            else if (any('a')) this.activatePauseItem(pp.focus);
            this.holdPadButtons();
            return true;
        }
        if (any('start') && !this.endCardShown && g.canPause && g.canPause()) {
            g.togglePause(true);
            this.holdPadButtons();
            return true;
        }
        return false;
    }

    /** The button that closed a screen must not also jump, slash or dash when the run resumes. */
    holdPadButtons() {
        for (const p of this.gameScene.players || []) {
            p.prevSpace = true;
            p.prevJ = true;
            p.prevShift = true;
        }
    }

    moveChoiceFocus(step) {
        const n = this.choiceButtons.length / 2;
        if (!n) return;
        this.choiceFocus = (this.choiceFocus + step + n) % n;
        this.paintChoiceFocus();
    }

    paintChoiceFocus() {
        if (!pads.count()) return;
        for (let i = 0; i < this.choiceButtons.length; i += 2) {
            const on = i / 2 === this.choiceFocus;
            this.choiceButtons[i].setStrokeStyle(on ? 2 : 1, on ? 0xffdd66 : 0x3b4456);
        }
    }

    moveCardFocus(step) {
        const n = (this.cardBgs || []).length;
        if (!n) return;
        this.cardFocus = (this.cardFocus + step + n) % n;
        this.paintCardFocus();
    }

    paintCardFocus() {
        if (!pads.count() || !this.cardBgs) return;
        this.cardBgs.forEach(({ bg, color }, i) => {
            if (bg.active) bg.setStrokeStyle(i === this.cardFocus ? 3 : 2, i === this.cardFocus ? color : 0x2a3242);
        });
    }

    syncWithGame() {
        if (!this.sys.isActive() || !this.player) return;
        if (this.touchControls) this.touchControls.update();
        if (this.player2) this.updatePlayer2HUD();
    }

    /** Co-op HUD for Player 2 (amber bars; DOWN until the next wave). */
    updatePlayer2HUD() {
        const p2 = this.player2;
        const hpPct = Math.max(0, p2.hp / p2.maxHp);
        this.p2HpFill.scaleX = hpPct;
        this.p2HpFill.setFillStyle(hpPct <= 0.3 ? 0xff4466 : CONFIG.COOP_P2_TINT);
        const dashPct = 1 - Math.max(0, p2.dashCooldownTimer / p2.dashCooldown());
        this.p2DashFill.scaleX = p2.downed ? 0 : dashPct;
        this.p2Status.setText(!p2.downed ? '' : p2.eliminated ? 'OUT FOR THIS RUN' : `DOWN · revive ${Math.ceil((p2.reviveLeft || 0) / 1000)}s`);
    }

    // =====================================================================
    // Boss health bar (final wave only)
    // =====================================================================

    buildBossBar() {
        const cx = CONFIG.ARENA_WIDTH / 2;
        this.bossBarWidth = 360;
        this.bossName = this.add
            .text(cx, 60, '', { ...MONO, fontSize: '11px', color: '#ff8a8a', fontStyle: 'bold' })
            .setOrigin(0.5, 0);
        this.bossBarBg = this.add
            .rectangle(cx - this.bossBarWidth / 2, 79, this.bossBarWidth, 6, 0x2a1a1f)
            .setOrigin(0, 0.5)
            .setStrokeStyle(1, 0x5a2a33);
        this.bossBarFill = this.add
            .rectangle(cx - this.bossBarWidth / 2, 79, this.bossBarWidth, 6, 0xff3344)
            .setOrigin(0, 0.5);
        this.bossBarParts = [this.bossName, this.bossBarBg, this.bossBarFill];
        this.hideBossBar();

        // The Game scene's emitter outlives this UI scene across restarts, so the
        // listeners are removed again on shutdown (unbindBossEvents).
        const events = this.gameScene && this.gameScene.events;
        if (events) {
            events.on('boss-spawn', this.onBossSpawn, this);
            events.on('boss-hp', this.onBossHp, this);
            events.on('boss-defeated', this.hideBossBar, this);
            events.on('boss-enrage', this.onBossEnrage, this);
        }
    }

    // Dr. Vance below half HP: the bar and name take his enrage colour.
    onBossEnrage({ color }) {
        if (!this.bossBarFill || !this.bossBarFill.active) return;
        this.bossBarFill.setFillStyle(color);
        this.bossName.setColor(cssColor(color));
    }

    onBossSpawn({ name, hp, maxHp, color = null }) {
        if (!this.bossBarFill || !this.bossBarFill.active) return;
        this.bossName.setText(name).setColor(color ? cssColor(color) : '#ff8a8a');
        this.bossBarFill.setFillStyle(color ?? 0xff3344);
        this.bossBarParts.forEach((o) => o.setVisible(true));
        this.onBossHp(hp, maxHp);
    }

    onBossHp(hp, maxHp) {
        if (!this.bossBarFill || !this.bossBarFill.active) return;
        const pct = Math.max(0, Math.min(1, hp / maxHp));
        this.bossBarFill.scaleX = pct;
        this.bossHpShown = hp;
    }

    hideBossBar() {
        if (!this.bossBarParts) return;
        this.bossBarParts.forEach((o) => o.active && o.setVisible(false));
    }

    unbindBossEvents() {
        const events = this.gameScene && this.gameScene.events;
        if (!events) return;
        events.off('boss-spawn', this.onBossSpawn, this);
        events.off('boss-hp', this.onBossHp, this);
        events.off('boss-defeated', this.hideBossBar, this);
        events.off('boss-enrage', this.onBossEnrage, this);
    }

    // Level L runs from xpToReach(L) to xpToReach(L + 1) total XP (src/xp.js); full at the cap.
    updateXpHUD() {
        const g = this.gameScene;
        if (typeof g.level !== 'number') return;
        const floor = xpToReach(g.level);
        const next = g.xpForNextLevel();
        const maxed = !Number.isFinite(next);
        this.xpFill.scaleX = maxed ? 1 : Math.max(0, Math.min(1, (g.xp - floor) / (next - floor)));
        this.levelText.setText(maxed ? `LV ${g.level}   MAX` : `LV ${g.level}   XP ${g.xp} / ${next}`);
    }

    // =====================================================================
    // Skill select (level-up)
    // =====================================================================

    // Like the boss bar, this listener sits on the Game scene's emitter, which
    // outlives this scene across restarts, so cleanupSkillUI removes it.
    bindSkillEvents() {
        const events = this.gameScene && this.gameScene.events;
        if (!events) return;
        events.on('skill-select', this.showSkillSelect, this);
        events.on('perk-select', this.showPerkSelect, this);
        events.on('tactical-select', this.showTacticalSelect, this);
        events.on('pact-select', this.showPactSelect, this);
        events.on('market-select', this.showMarketSelect, this);
    }

    showSkillSelect({ level, offers, owner = 0, wave = 0 }) {
        const chips = offers.some((o) => o.chip || o.salvage);
        const spent = chips && !offers.some((o) => o.chip); // only Salvage left (M4)
        let subtitle = 'Chronos adapts. Choose one.';
        if (spent) subtitle = 'Every unlocked chip is installed. Salvage instead, or unlock more in the CHIP LAB.';
        else if (chips) subtitle = 'Install one. Chips change how you fight, and pairs unlock synergies.';
        this.showCardSelect({
            title: wave ? `WAVE ${wave} CLEARED  ·  PROTOCOL CHIP` : `LEVEL ${level}${chips ? '  ·  PROTOCOL CHIP' : ''}${owner ? `  ·  PLAYER ${owner}` : ''}`,
            titleColor: chips ? '#7df9ff' : '#ffdd66',
            subtitle,
            offers,
            chosenEvent: 'skill-chosen',
        });
    }

    // Post-wave roguelite boons: same cards, picked with 1-3 or a click.
    showPerkSelect({ wave, offers }) {
        this.showCardSelect({
            title: `FLOOR ${wave} CLEARED`,
            titleColor: '#66e0ff',
            subtitle: 'Choose a boon for this run.',
            offers,
            chosenEvent: 'perk-chosen',
        });
    }

    // Glitch Market (src/market.js) after the chip draft on waves 5/10/15/20/25.
    showMarketSelect({ wave, offers, shards }) {
        this.showCardSelect({
            title: `GLITCH MARKET  ·  WAVE ${wave}`,
            titleColor: '#ffb050',
            subtitle: `${shards} Shards this run. Spend them, or walk away.`,
            offers,
            chosenEvent: 'market-chosen',
        });
    }

    // Endless Rotation: a Warden fell; one edge before the next biome.
    showTacticalSelect({ offers }) {
        this.showCardSelect({
            title: 'WARDEN DOWN',
            titleColor: '#ffe600',
            subtitle: 'Choose your edge before the next biome.',
            offers,
            chosenEvent: 'tactical-chosen',
        });
    }

    // Campaign Risk Pact (src/pacts.js) after the W10 Warden and the W20 boss.
    showPactSelect({ wave, offers }) {
        this.showCardSelect({
            title: `RISK PACT  ·  WAVE ${wave}`,
            titleColor: '#ff5ad2',
            subtitle: 'More shards and power, faster enemies. Once per gate.',
            offers,
            chosenEvent: 'pact-chosen',
        });
    }

    showCardSelect({ title: titleText, titleColor, subtitle, offers, chosenEvent }) {
        if (!this.skillUIReady) return;
        this.hideSkillSelect();
        this.skillOffers = offers;
        this.cardChosenEvent = chosenEvent;
        this.cardBgs = [];
        this.cardFocus = 0;
        this.skillArmedAt = performance.now() + CONFIG.SKILL_ARM_MS;

        const cx = CONFIG.ARENA_WIDTH / 2;
        const c = this.add.container(0, 0).setDepth(300);
        this.skillContainer = c;

        const dim = this.add.rectangle(
            cx, CONFIG.ARENA_HEIGHT / 2, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x05070b, 0.72
        );
        const title = this.add
            .text(cx, 168, titleText, { ...MONO, fontSize: '40px', fontStyle: 'bold', color: titleColor })
            .setOrigin(0.5);
        const sub = this.add
            .text(cx, 212, subtitle, { ...MONO, fontSize: '16px', color: '#aab0bf' })
            .setOrigin(0.5);
        const nums = offers.map((_, i) => String(i + 1));
        const keys = nums.length > 1 ? `${nums.slice(0, -1).join(', ')} or ${nums[nums.length - 1]}` : nums[0];
        // Chip cards carry a rarity tag and a synergy line, so they stand taller.
        const tall = offers.some((o) => o.tag);
        const cardH = tall ? 196 : 150;
        const top = tall ? 248 : 260;
        const hint = this.add
            .text(cx, top + cardH + 38, `Press ${keys} or click a card${pads.count() ? '  ·  controller: D-pad + A' : ''}`, {
                ...MONO, fontSize: '14px', color: '#8899aa',
            })
            .setOrigin(0.5);
        c.add([dim, title, sub, hint]);

        const cardW = 300;
        const gap = 28;
        const totalW = offers.length * cardW + (offers.length - 1) * gap;
        offers.forEach((skill, i) => {
            const x = cx - totalW / 2 + i * (cardW + gap);
            const color = cssColor(skill.color);
            const bg = this.add
                .rectangle(x, top, cardW, cardH, 0x0a0c11, 0.96)
                .setOrigin(0)
                .setStrokeStyle(2, 0x2a3242)
                .setInteractive({ useHandCursor: true });
            const accent = this.add.rectangle(x, top, cardW, 4, skill.color).setOrigin(0);
            const key = this.add.text(x + 20, top + 22, `[${i + 1}]`, { ...MONO, fontSize: '14px', color: '#8899aa' });
            const name = this.add.text(x + 20, top + (tall ? 46 : 56), skill.name, {
                ...MONO, fontSize: '20px', fontStyle: 'bold', color,
            });
            const desc = this.add.text(x + 20, top + (tall ? 80 : 100), skill.description, {
                ...MONO,
                fontSize: tall ? '13px' : '16px',
                color: '#e0e6f0',
                lineSpacing: tall ? 3 : 4,
                wordWrap: { width: cardW - 40, useAdvancedWrap: true },
            });
            const extras = [];
            if (skill.tag) {
                extras.push(this.add.text(x + cardW - 16, top + 22, skill.tag, { ...MONO, fontSize: '11px', fontStyle: 'bold', color }).setOrigin(1, 0));
            }
            if (skill.synergy) {
                extras.push(this.add.text(x + 20, top + cardH - 26, skill.synergy, { ...MONO, fontSize: '11px', fontStyle: 'bold', color: '#ffe600' }));
            }

            bg.on('pointerover', () => bg.setStrokeStyle(2, skill.color));
            bg.on('pointerout', () => bg.setStrokeStyle(2, 0x2a3242));
            bg.on('pointerdown', (pointer) => {
                if (pointer.rightButtonDown()) return;
                this.pickSkill(i);
            });
            c.add([bg, accent, key, name, desc, ...extras]);
            this.cardBgs.push({ bg, color: skill.color });
        });
        this.paintCardFocus();

        // Fades in over the arm delay, so the cards visibly wake up before they take input.
        c.setAlpha(0);
        this.tweens.add({ targets: c, alpha: 1, duration: CONFIG.SKILL_ARM_MS });

        this.skillVisible = true;
        this.bindSkillInput();
    }

    pickSkill(index) {
        if (!this.skillVisible || !this.skillOffers) return;
        if (performance.now() < this.skillArmedAt) return;
        const skill = this.skillOffers[index];
        if (!skill) return;
        const event = this.cardChosenEvent || 'skill-chosen';
        this.hideSkillSelect();
        this.gameScene.events.emit(event, skill.id);
    }

    onSkillKey(event) {
        if (!event || event.repeat) return;
        if (!firstKeyEvent(event, 'skill')) return;
        const K = Phaser.Input.Keyboard.KeyCodes;
        const index = {
            [K.ONE]: 0, [K.NUMPAD_ONE]: 0,
            [K.TWO]: 1, [K.NUMPAD_TWO]: 1,
            [K.THREE]: 2, [K.NUMPAD_THREE]: 2,
        }[event.keyCode];
        if (index !== undefined) this.pickSkill(index);
    }

    bindSkillInput() {
        if (this.skillBound) return;
        this.skillBound = true;
        this.input.keyboard.on('keydown', this.onSkillKey, this);
    }

    unbindSkillInput() {
        if (!this.skillBound) return;
        this.skillBound = false;
        this.input.keyboard.off('keydown', this.onSkillKey, this);
    }

    hideSkillSelect() {
        this.unbindSkillInput();
        this.skillVisible = false;
        this.skillOffers = null;
        if (this.skillContainer) {
            this.skillContainer.destroy();
            this.skillContainer = null;
        }
    }

    cleanupSkillUI() {
        this.hideSkillSelect();
        this.skillUIReady = false;
        const events = this.gameScene && this.gameScene.events;
        if (events) {
            events.off('skill-select', this.showSkillSelect, this);
            events.off('perk-select', this.showPerkSelect, this);
        events.off('market-select', this.showMarketSelect, this);
            events.off('tactical-select', this.showTacticalSelect, this);
            events.off('pact-select', this.showPactSelect, this);
            events.off('stage-start', this.showStageBanner, this);
        }
        this.events.off(Phaser.Scenes.Events.ADDED_TO_SCENE, this.pinToScreen, this);
    }

    // =====================================================================
    // Dialogue
    // =====================================================================

    buildDialogueBox() {
        const c = this.add.container(0, 0).setDepth(300).setVisible(false);
        this.dialogueContainer = c;

        const bg = this.add
            .rectangle(BOX_X, BOX_Y, BOX_W, D.BOX_HEIGHT, 0x0a0c11, 0.94)
            .setOrigin(0)
            .setStrokeStyle(2, 0x2a3242);
        this.dialogueAccent = this.add
            .rectangle(BOX_X, BOX_Y, 4, D.BOX_HEIGHT, 0x66e0ff)
            .setOrigin(0);

        // Portrait square with the speaker's initial
        this.portraitFrame = this.add
            .rectangle(BOX_X + 24, BOX_Y + 24, PORTRAIT, PORTRAIT, 0x11151d)
            .setOrigin(0)
            .setStrokeStyle(2, 0x66e0ff);
        this.portraitInitial = this.add
            .text(BOX_X + 24 + PORTRAIT / 2, BOX_Y + 24 + PORTRAIT / 2 - 8, '', {
                ...MONO,
                fontSize: '64px',
                fontStyle: 'bold',
                color: '#66e0ff',
            })
            .setOrigin(0.5);
        this.portraitTag = this.add
            .text(BOX_X + 24 + PORTRAIT / 2, BOX_Y + 24 + PORTRAIT - 14, '', {
                ...MONO,
                fontSize: '11px',
                color: '#7a8496',
            })
            .setOrigin(0.5);

        this.speakerName = this.add.text(TEXT_X, BOX_Y + 22, '', {
            ...MONO,
            fontSize: '18px',
            fontStyle: 'bold',
            color: '#66e0ff',
        });
        this.speakerTag = this.add.text(TEXT_X, BOX_Y + 27, '', {
            ...MONO,
            fontSize: '12px',
            color: '#7a8496',
        });

        this.bodyText = this.add.text(TEXT_X, BOX_Y + 58, '', {
            ...MONO,
            fontSize: '18px',
            color: '#e0e6f0',
            lineSpacing: 6,
            wordWrap: { width: TEXT_W, useAdvancedWrap: true },
        });

        const hintStyle = { ...MONO, fontSize: '12px', color: '#8899aa' };
        this.continueHint = this.add
            .text(BOX_X + BOX_W - 24, BOX_Y + D.BOX_HEIGHT - 16, 'SPACE ▸ continue', hintStyle)
            .setOrigin(1, 1)
            .setVisible(false);
        this.continueBlink = this.tweens.add({
            targets: this.continueHint,
            alpha: 0.3,
            yoyo: true,
            repeat: -1,
            duration: 500,
        });
        this.choiceHint = this.add
            .text(BOX_X + BOX_W - 24, BOX_Y + D.BOX_HEIGHT - 16, 'Press 1 or 2 to answer', {
                ...hintStyle,
                color: '#ffdd66',
            })
            .setOrigin(1, 1)
            .setVisible(false);
        this.skipHint = this.add
            .text(BOX_X + BOX_W - 24, BOX_Y + 18, 'TAB skip', { ...hintStyle, color: '#556070' })
            .setOrigin(1, 0)
            .setVisible(false);

        c.add([
            bg, this.dialogueAccent, this.portraitFrame, this.portraitInitial,
            this.portraitTag, this.speakerName, this.speakerTag, this.bodyText,
            this.continueHint, this.choiceHint, this.skipHint,
        ]);
    }

    showDialogueLine({ speaker, text, choices, skippable, onContinue, onChoice, onSkip }) {
        if (!this.dialogueContainer) return;

        this.lineCallbacks = { onContinue, onChoice, onSkip };
        this.currentSpeakerId = speaker.id;
        this.currentSpeaker = speaker;
        this.currentText = text || '';
        this.currentChoices = choices && choices.length ? choices : null;
        this.lineSkippable = !!skippable;
        this.clearChoices();

        const color = cssColor(speaker.color);
        this.dialogueAccent.setFillStyle(speaker.color);
        this.portraitFrame.setStrokeStyle(2, speaker.color);
        this.portraitInitial.setText(speaker.name.replace(/^DR\.\s*/, '').charAt(0)).setColor(color);
        this.portraitTag.setText(speaker.tag);
        this.speakerName.setText(speaker.name).setColor(color);
        this.speakerTag.setText(`// ${speaker.tag}`);
        this.speakerTag.x = this.speakerName.x + this.speakerName.width + 12;

        this.continueHint.setVisible(false);
        this.choiceHint.setVisible(false);
        this.skipHint.setVisible(this.lineSkippable);

        this.dialogueContainer.setVisible(true);
        this.dialogueVisible = true;
        this.bindDialogueInput();
        this.startTypewriter();
    }

    startTypewriter() {
        this.stopTypewriter();
        // Pre-wrap the full line so words don't jump to the next row mid-typing.
        this.wrappedText = this.bodyText.getWrappedText(this.currentText).join('\n');
        this.typedChars = 0;
        this.bodyText.setText('');

        if (this.wrappedText.length === 0) {
            this.onLineTyped();
            return;
        }

        this.isTyping = true;
        this.typeTimer = this.time.addEvent({
            delay: D.TYPEWRITER_MS,
            loop: true,
            callback: this.typeTick,
            callbackScope: this,
        });
    }

    typeTick() {
        this.typedChars++;
        this.bodyText.setText(this.wrappedText.slice(0, this.typedChars));

        const ch = this.wrappedText.charAt(this.typedChars - 1);
        if (this.typedChars % 2 === 0 && ch.trim() !== '') {
            if (this.currentSpeaker.id === 'guard') audio.playGuardBlip();
            else audio.playBlip(this.currentSpeaker.pitch, this.currentSpeaker.waveType);
        }

        if (this.typedChars >= this.wrappedText.length) this.onLineTyped();
    }

    stopTypewriter() {
        if (this.typeTimer) {
            this.typeTimer.remove(false);
            this.typeTimer = null;
        }
    }

    onLineTyped() {
        this.stopTypewriter();
        this.isTyping = false;
        this.bodyText.setText(this.wrappedText);

        if (this.currentChoices) {
            this.renderChoices(this.currentChoices);
            this.choiceHint.setVisible(true);
        } else {
            this.continueHint.setVisible(true);
        }
    }

    renderChoices(choices) {
        this.clearChoices();
        const btnW = (TEXT_W - 16) / 2;
        const btnH = 36;
        const y = BOX_Y + 122;

        choices.forEach((choice, i) => {
            const x = TEXT_X + i * (btnW + 16);
            const bg = this.add
                .rectangle(x, y, btnW, btnH, 0x161b25)
                .setOrigin(0)
                .setStrokeStyle(1, 0x3b4456)
                .setInteractive({ useHandCursor: true });
            const label = this.add
                .text(x + 14, y + btnH / 2, `[${choice.key}] ${choice.label}`, {
                    ...MONO,
                    fontSize: '15px',
                    color: '#e0e6f0',
                })
                .setOrigin(0, 0.5);

            bg.on('pointerover', () => bg.setFillStyle(0x1f2633).setStrokeStyle(1, 0xffdd66));
            bg.on('pointerout', () => bg.setFillStyle(0x161b25).setStrokeStyle(1, 0x3b4456));
            bg.on('pointerdown', () => this.selectChoice(i));

            this.dialogueContainer.add([bg, label]);
            this.choiceButtons.push(bg, label);
        });
        this.choiceFocus = 0;
        this.paintChoiceFocus();
    }

    clearChoices() {
        for (const obj of this.choiceButtons) obj.destroy();
        this.choiceButtons = [];
    }

    passDebounce() {
        const now = performance.now();
        if (now - this.lastAdvanceAt < D.ADVANCE_DEBOUNCE_MS) return false;
        this.lastAdvanceAt = now;
        return true;
    }

    selectChoice(index) {
        if (!this.dialogueVisible || !this.currentChoices) return;
        const choice = this.currentChoices[index];
        if (!choice || !this.passDebounce()) return;
        if (this.isTyping) this.onLineTyped();
        this.clearChoices();
        this.currentChoices = null;
        this.lineCallbacks.onChoice(choice);
    }

    handleDialogueAdvance() {
        if (!this.dialogueVisible || !this.passDebounce()) return;
        if (this.isTyping) {
            this.onLineTyped();
            return;
        }
        if (this.currentChoices) return; // must pick an answer
        this.lineCallbacks.onContinue();
    }

    // ----- Input -----

    onAdvanceKey(event) {
        if (event && event.repeat) return;
        if (!firstKeyEvent(event, 'advance')) return; // a replay would skip a line
        this.handleDialogueAdvance();
    }

    onChoiceOneKey(event) {
        if (event && event.repeat) return;
        if (!firstKeyEvent(event, 'choice')) return;
        this.selectChoice(0);
    }

    onChoiceTwoKey(event) {
        if (event && event.repeat) return;
        if (!firstKeyEvent(event, 'choice')) return;
        this.selectChoice(1);
    }

    onSkipKey(event) {
        if (event) event.preventDefault();
        if (!firstKeyEvent(event, 'skip')) return;
        if (!this.dialogueVisible || !this.lineSkippable) return;
        this.lineCallbacks.onSkip();
    }

    onDialoguePointer(pointer, currentlyOver) {
        if (currentlyOver && currentlyOver.length > 0) return; // a choice button handles it
        if (pointer.rightButtonDown()) return;
        this.handleDialogueAdvance();
    }

    bindDialogueInput() {
        if (this.dialogueBound) return;
        this.dialogueBound = true;
        const kb = this.input.keyboard;
        kb.on('keydown-SPACE', this.onAdvanceKey, this);
        kb.on('keydown-ENTER', this.onAdvanceKey, this);
        kb.on('keydown-ONE', this.onChoiceOneKey, this);
        kb.on('keydown-NUMPAD_ONE', this.onChoiceOneKey, this);
        kb.on('keydown-TWO', this.onChoiceTwoKey, this);
        kb.on('keydown-NUMPAD_TWO', this.onChoiceTwoKey, this);
        kb.on('keydown-TAB', this.onSkipKey, this);
        this.input.on('pointerdown', this.onDialoguePointer, this);
    }

    unbindDialogueInput() {
        if (!this.dialogueBound) return;
        this.dialogueBound = false;
        const kb = this.input.keyboard;
        kb.off('keydown-SPACE', this.onAdvanceKey, this);
        kb.off('keydown-ENTER', this.onAdvanceKey, this);
        kb.off('keydown-ONE', this.onChoiceOneKey, this);
        kb.off('keydown-NUMPAD_ONE', this.onChoiceOneKey, this);
        kb.off('keydown-TWO', this.onChoiceTwoKey, this);
        kb.off('keydown-NUMPAD_TWO', this.onChoiceTwoKey, this);
        kb.off('keydown-TAB', this.onSkipKey, this);
        this.input.off('pointerdown', this.onDialoguePointer, this);
    }

    hideDialogue() {
        this.stopTypewriter();
        this.isTyping = false;
        this.dialogueVisible = false;
        this.currentChoices = null;
        this.lineCallbacks = null;
        this.currentSpeakerId = null;
        this.unbindDialogueInput();
        if (!this.dialogueContainer) return; // UI already shut down
        this.clearChoices();
        this.dialogueContainer.setVisible(false);
    }

    cleanupDialogueInput() {
        this.hideDialogue();
        this.dialogueContainer = null;
        this.dialogueReady = false;
    }

    // =====================================================================
    // Achievement toasts (Phase J): top-right, non-interactive, queued
    // =====================================================================

    buildAchievementToasts() {
        this.toastQueue = [];
        this.toastActive = null;
        this.toastLog = [];          // titles shown this run (read by tests)
        this.trueEndingShown = false;
        const events = this.gameScene && this.gameScene.events;
        if (events) events.on('achievement-unlocked', this.queueAchievementToast, this);
        if (events) events.on('synergy-activated', this.queueSynergyToast, this);
    }

    /** Upgrade synergies (src/synergies.js) share the achievement toast, magenta stripe. */
    queueSynergyToast(s) {
        if (!s || !s.title) return;
        this.queueAchievementToast({ title: s.title, label: 'SYNERGY', detail: s.desc, stripe: 0xff5ad2 });
    }

    unbindAchievementEvents() {
        const events = this.gameScene && this.gameScene.events;
        if (events) events.off('achievement-unlocked', this.queueAchievementToast, this);
        if (events) events.off('synergy-activated', this.queueSynergyToast, this);
        this.toastQueue = [];
        this.toastActive = null;
    }

    queueAchievementToast(def) {
        if (!def || !def.title) return;
        this.toastQueue.push(def);
        if (!this.toastActive) this.showNextToast();
    }

    /**
     * 320x48 panel (#111a2e at 0.92) with a 4 px #22e0ff stripe on the left edge and
     * "ACHIEVEMENT UNLOCKED: TITLE" in 14 px monospace. Slides in for 200 ms
     * (Quad.easeOut), holds 2600 ms, slides out for 200 ms, then destroys itself.
     * The next queued toast starts TOAST_GAP_MS after the slide-out ends.
     */
    showNextToast() {
        const def = this.toastQueue.shift();
        if (!def) {
            this.toastActive = null;
            return;
        }
        const W = 320;
        const H = 48;
        const restX = CONFIG.ARENA_WIDTH - 16 - W;
        const outX = CONFIG.ARENA_WIDTH + 8;
        const y = 176;               // under the timer, rank meter and shard counter
        const bg = this.add.rectangle(0, 0, W, H, 0x111a2e, 0.92).setOrigin(0);
        const stripe = this.add.rectangle(0, 0, 4, H, def.stripe ?? 0x22e0ff).setOrigin(0);
        const line = def.label ? `${def.label}: ${def.title}${def.detail ? `
${def.detail}` : ''}` : `ACHIEVEMENT UNLOCKED: ${def.title}`;
        const text = this.add
            .text(16, H / 2, line, { ...MONO, fontSize: def.detail ? '13px' : '14px', color: '#ffffff' })
            .setOrigin(0, 0.5);
        const toast = this.add.container(outX, y, [bg, stripe, text]).setScrollFactor(0).setDepth(1000);
        this.toastActive = { def, toast };
        this.toastLog.push(def.title);

        this.tweens.chain({
            targets: toast,
            tweens: [
                { x: restX, duration: 200, ease: 'Quad.easeOut' },
                { x: outX, duration: 200, ease: 'Quad.easeIn', delay: 2600 },
            ],
            onComplete: () => {
                toast.destroy();
                if (!this.toastActive || this.toastActive.toast !== toast) return;
                if (this.toastQueue.length === 0) {
                    this.toastActive = null;
                    return;
                }
                this.toastActive = { def: null, toast: null, waiting: true };
                this.time.delayedCall(TOAST_GAP_MS, () => this.showNextToast());
            },
        });
    }

    // =====================================================================
    // End cards
    // =====================================================================

    showGameOver(stats) {
        this.renderEndCard('PREDICTION FAILED', '#ff4466', stats, {
            subtitle: '"No... that won\'t work."',
            prompt: 'Press R to Rewind  ·  spend Shards  ·  hold J to rerun',
        });
    }

    showVictory(stats) {
        if (stats.trueEnding) {
            this.renderEndCard('TRUE ENDING', '#66e0ff', stats, {
                subtitle: 'The tape stops. Forty-two was the last.',
                prompt: 'Press R to begin again  ·  spend Shards',
            });
            this.trueEndingShown = true;
            return;
        }
        if (stats.biomeClear) {
            this.renderEndCard('BIOME CLEAR', '#66ffcc', stats, {
                subtitle: `${stats.biomeClear} is secured. The exit portal held.`,
                prompt: 'Press R to Restart  ·  spend Shards',
            });
            return;
        }
        this.renderEndCard('STAGE CLEAR', '#66ffaa', stats, {
            subtitle: 'Vance will run it again tomorrow.',
            prompt: 'Press R to Restart  ·  spend Shards',
        });
    }

    renderEndCard(title, titleColor, stats, { subtitle, prompt }) {
        this.destroyBounty();
        this.clearRadar();
        this.hideDialogue();
        this.hideSkillSelect();
        this.hideBossBar();
        if (this.perkText) this.perkText.setVisible(false); // the run's chip list would bleed under the Run Summary panel
        const cx = CONFIG.ARENA_WIDTH / 2;
        const cy = CONFIG.ARENA_HEIGHT / 2;
        // Defeat only (showGameOver passes lastDamageBy): lift the title and subtitle to fit "Eliminated by".
        const eliminated = 'lastDamageBy' in stats;
        const lift = eliminated ? 12 : 0;

        this.add
            .rectangle(cx, cy, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x000000, 0.72)
            .setDepth(200);

        this.add
            .text(cx, cy - 214 - lift, title, {
                ...MONO,
                fontSize: '58px',
                color: titleColor,
                fontStyle: 'bold',
            })
            .setOrigin(0.5)
            .setDepth(201);

        this.add
            .text(cx, cy - 166 - lift, subtitle, {
                ...MONO,
                fontSize: '18px',
                color: '#aab0bf',
                fontStyle: 'italic',
            })
            .setOrigin(0.5)
            .setDepth(201);

        // What landed the final hit.
        if (eliminated) {
            this.eliminatedText = this.add
                .text(cx, cy - 151, `Eliminated by: ${stats.lastDamageBy || 'Unknown'}`, { ...MONO, fontSize: '14px', color: '#ff8899' })
                .setOrigin(0.5)
                .setDepth(201);
        }

        this.add
            .text(
                cx,
                cy - 128,
                `Time: ${formatTime(stats.time)}   ·   Kills: ${stats.kills}   ·   Combo: x${stats.runMaxCombo}`,
                { ...MONO, fontSize: '18px', color: '#c8d0de' }
            )
            .setOrigin(0.5)
            .setDepth(201);

        const bestTimeLine = stats.isNewBestTime
            ? `Best Time: ${formatTime(stats.bestTime)}   ★ NEW BEST!`
            : `Best Time: ${formatTime(stats.bestTime)}`;
        this.add
            .text(cx, cy - 102, bestTimeLine, {
                ...MONO,
                fontSize: '16px',
                color: stats.isNewBestTime ? '#ffdd66' : '#aab0bf',
                fontStyle: stats.isNewBestTime ? 'bold' : 'normal',
            })
            .setOrigin(0.5)
            .setDepth(201);

        const bestComboStr = stats.maxCombo !== null ? `x${stats.maxCombo}` : '--';
        const bestComboLine = stats.isNewMaxCombo
            ? `Best Combo: ${bestComboStr}   ★ NEW BEST!`
            : `Best Combo: ${bestComboStr}`;
        this.add
            .text(cx, cy - 80, bestComboLine, {
                ...MONO,
                fontSize: '16px',
                color: stats.isNewMaxCombo ? '#ffdd66' : '#aab0bf',
                fontStyle: stats.isNewMaxCombo ? 'bold' : 'normal',
            })
            .setOrigin(0.5)
            .setDepth(201);

        // Heat line (Phase K): the run's Heat and shard bonus, plus a new unlock.
        const heatLine = heatSummary(stats);
        if (heatLine) {
            this.heatEndText = this.add
                .text(cx, cy - 30, heatLine, {
                    ...MONO,
                    fontSize: '15px',
                    color: stats.heatUnlocked || stats.rankUp || (stats.characters && stats.characters.length) ? '#ffdd66' : cssColor(CONFIG.HEAT_COLOR),
                    fontStyle: 'bold',
                })
                .setOrigin(0.5)
                .setDepth(201);
        }

        if (typeof stats.shardsEarned === 'number') {
            this.add
                .text(cx, cy - 54, `+${stats.shardsEarned} CHRONOS SHARDS   ·   total ${stats.shardsTotal}`, {
                    ...MONO,
                    fontSize: '16px',
                    color: '#66e0ff',
                    fontStyle: 'bold',
                })
                .setOrigin(0.5)
                .setDepth(201);
        }

        // Retention: the run recap (with its CLOSEST CALL) and the NEXT UNLOCK line.
        this.recapTexts = (stats.recap || []).map((line, i) => this.add
            .text(cx, cy + 2 + i * 22, line, { ...MONO, fontSize: '15px', color: i === 2 ? '#ff007f' : '#c8d0de' })
            .setOrigin(0.5)
            .setDepth(201));
        if (stats.retentionLine) {
            this.retentionText = this.add
                .text(cx, cy + 104, stats.retentionLine, { ...MONO, fontSize: '17px', color: '#ffe600', fontStyle: 'bold' })
                .setOrigin(0.5)
                .setDepth(201);
        }

        // Phase M rows: PHANTOM BLADE and NEON LEGEND, text straight from ACHIEVEMENTS.
        const list = achievementList();
        this.endAchievementRows = END_CARD_ACHIEVEMENTS.map((id, i) => {
            const a = list.find((x) => x.def.id === id);
            const count = id === 'neonLegend' && !a.unlocked ? `  (${a.progress} / ${a.goal})` : '';
            return this.add
                .text(cx, cy + 140 + i * 22, `${a.unlocked ? '✓' : '·'} ${a.def.title}  ·  ${a.def.desc}${count}`, {
                    ...MONO,
                    fontSize: '13px',
                    color: a.unlocked ? cssColor(0x22e0ff) : '#7a8496',
                    fontStyle: a.unlocked ? 'bold' : 'normal',
                })
                .setOrigin(0.5)
                .setDepth(201);
        });

        this.add
            .text(cx, cy + 222, this.touchControls ? 'TAP TO CONTINUE  ·  spend Shards' : prompt, {
                ...MONO,
                fontSize: '20px',
                color: '#ffffff',
            })
            .setOrigin(0.5)
            .setDepth(201);
        if (stats.summary) {
            this.drawRunSummary(stats.summary);
            if (stats.summary.autopsy) this.drawAutopsy(stats.summary.autopsy);
        }
        this.endCardShown = true;
        this.endCardAt = performance.now();
        if (this.touchControls) this.buildContinueButton(cx, cy + 222);
        else this.bindEndCardRestart();
    }

    /**
     * Run Summary (Order C): a panel on the end card's left edge with the run's wave,
     * time, Perfect Parries, max combo, Shards earned and upgrade icons, then the Shard
     * progress bar toward the cheapest locked item (src/runSummary.js shardProgress).
     */
    drawRunSummary(s) {
        const x = 24;
        const W = 244;
        const top = CONFIG.ARENA_HEIGHT / 2 - 150;
        const inner = W - 28;
        const parts = [];
        const text = (tx, ty, str, style, origin = 0) => {
            const t = this.add.text(tx, ty, str, { ...MONO, ...style }).setOrigin(origin, 0);
            parts.push(t);
            return t;
        };
        const iconRows = Math.max(1, Math.ceil(s.upgrades.length / 8));
        const H = 224 + iconRows * 26;
        parts.push(
            this.add.rectangle(x, top, W, H, 0x0a0c11, 0.92).setOrigin(0).setStrokeStyle(1, 0x2a3242),
            this.add.rectangle(x, top, W, 3, 0x22e0ff).setOrigin(0),
        );
        text(x + 14, top + 12, 'RUN SUMMARY', { fontSize: '15px', fontStyle: 'bold', color: '#22e0ff' });
        const rows = [
            ['WAVE', `${s.wave}`],
            ['TIME', formatTime(s.timeMs)],
            ['PERFECT PARRIES', `${s.perfectParries}`],
            ['MAX COMBO', `x${s.maxCombo}`],
            ['SHARDS EARNED', `+${s.shardsEarned}`],
        ];
        const values = {};
        rows.forEach(([label, value], i) => {
            const y = top + 40 + i * 22;
            text(x + 14, y, label, { fontSize: '13px', color: '#8899aa' });
            values[label] = text(x + 14 + inner, y, value, { fontSize: '13px', fontStyle: 'bold', color: '#e0e6f0' }, 1);
        });
        let y = top + 40 + rows.length * 22 + 6;
        text(x + 14, y, 'UPGRADES', { fontSize: '12px', color: '#8899aa' });
        y += 18;
        const icons = s.upgrades.map((u, i) => {
            const ix = x + 14 + (i % 8) * 27;
            const iy = y + Math.floor(i / 8) * 26;
            const box = this.add.rectangle(ix, iy, 23, 23, 0x11151d).setOrigin(0).setStrokeStyle(2, u.color);
            const label = this.add.text(ix + 11.5, iy + 11.5, u.label, { ...MONO, fontSize: '10px', fontStyle: 'bold', color: cssColor(u.color) }).setOrigin(0.5);
            parts.push(box, label);
            return { id: u.id, box, label };
        });
        if (!icons.length) text(x + 14, y + 4, 'none this run', { fontSize: '12px', color: '#5a6272' });
        y += iconRows * 26 + 8;
        const p = s.progress;
        text(x + 14, y, p.target ? `NEXT: ${p.target.name}` : 'EVERYTHING UNLOCKED', { fontSize: '12px', fontStyle: 'bold', color: '#ffdd66' });
        const count = text(x + 14 + inner, y, p.target ? `${Math.min(p.shards, p.target.cost)} / ${p.target.cost}` : '', { fontSize: '12px', color: '#c8d0de' }, 1);
        y += 20;
        parts.push(this.add.rectangle(x + 14, y, inner, 8, 0x222831).setOrigin(0));
        const fill = this.add.rectangle(x + 14, y, Math.max(1, inner * p.frac), 8, p.frac >= 1 ? 0x66ffaa : 0x66e0ff).setOrigin(0);
        parts.push(fill);
        for (const o of parts) o.setDepth(201);
        this.runSummaryPanel = { parts, values, icons, count, fill, frac: p.frac, target: p.target, width: inner };
    }

    /**
     * Autopsy (M3): the right-hand panel of the end card: damage taken by source, parry rate,
     * and the chip build with its synergies. Data comes from GameScene.autopsyCard().
     */
    drawAutopsy(a) {
        const W = 244;
        const x = CONFIG.ARENA_WIDTH - 24 - W;
        const top = CONFIG.ARENA_HEIGHT / 2 - 150;
        const inner = W - 28;
        const parts = [];
        const text = (tx, ty, str, style, origin = 0) => {
            const t = this.add.text(tx, ty, str, { ...MONO, ...style }).setOrigin(origin, 0);
            parts.push(t);
            return t;
        };
        const sources = Object.entries(a.damageBySource).sort((p, q) => q[1] - p[1]);
        const lines = Math.max(1, sources.length) + Math.max(1, a.chips.length) + a.synergies.length + (a.code ? 3 : 0);
        const H = 150 + lines * 18;
        parts.push(
            this.add.rectangle(x, top, W, H, 0x0a0c11, 0.92).setOrigin(0).setStrokeStyle(1, 0x2a3242),
            this.add.rectangle(x, top, W, 3, 0xff5566).setOrigin(0),
        );
        text(x + 14, top + 12, 'AUTOPSY', { fontSize: '15px', fontStyle: 'bold', color: '#ff5566' });
        let y = top + 40;
        text(x + 14, y, 'DAMAGE TAKEN', { fontSize: '12px', color: '#8899aa' });
        y += 18;
        if (!sources.length) { text(x + 14, y, 'none. Untouched', { fontSize: '12px', color: '#5a6272' }); y += 18; }
        for (const [src, n] of sources) {
            text(x + 14, y, src.toUpperCase(), { fontSize: '12px', color: '#c8d0de' });
            text(x + 14 + inner, y, String(n), { fontSize: '12px', fontStyle: 'bold', color: '#e0e6f0' }, 1);
            y += 18;
        }
        y += 6;
        text(x + 14, y, 'PARRY RATE', { fontSize: '12px', color: '#8899aa' });
        text(x + 14 + inner, y, `${a.parryRate}%  (${a.parries}/${a.parries + a.hitsTaken})`, { fontSize: '12px', fontStyle: 'bold', color: '#e0e6f0' }, 1);
        y += 28;
        text(x + 14, y, 'CHIP BUILD', { fontSize: '12px', color: '#8899aa' });
        y += 18;
        if (!a.chips.length) { text(x + 14, y, 'no chips this run', { fontSize: '12px', color: '#5a6272' }); y += 18; }
        for (const c of a.chips) {
            text(x + 14, y, `${c.name.toUpperCase()}${c.stacks > 1 ? ` x${c.stacks}` : ''}`, { fontSize: '12px', color: '#7df9ff' });
            y += 18;
        }
        for (const s of a.synergies) { text(x + 14, y, `◆ ${s.toUpperCase()}`, { fontSize: '12px', fontStyle: 'bold', color: '#ffe600' }); y += 18; }
        let copyHint = null;
        if (a.code) {
            // M7 share code: the run's seed and build; a link with ?run=<code> replays the seed.
            y += 10;
            text(x + 14, y, 'SHARE CODE', { fontSize: '12px', color: '#8899aa' });
            y += 18;
            text(x + 14, y, a.code, { fontSize: '13px', fontStyle: 'bold', color: '#e0e6f0' });
            y += 18;
            copyHint = text(x + 14, y, '[C] copy link', { fontSize: '11px', color: '#7a8496' });
            this.input.keyboard.on('keydown-C', () => this.copyShareLink(a.code, copyHint));
        }
        for (const o of parts) o.setDepth(201);
        this.autopsyPanel = { parts, code: a.code, copyHint };
    }

    /** Copies a link that replays this run's seed (?run=<code>). */
    copyShareLink(code, hint) {
        const url = `${window.location.origin}${window.location.pathname}?run=${code}`;
        const done = (msg) => { if (hint && hint.active) hint.setText(msg); };
        const clip = navigator.clipboard;
        if (!clip || !clip.writeText) { done('copy not available: write the code down'); return; }
        clip.writeText(url).then(() => done('link copied'), () => done('copy blocked: write the code down'));
    }

    /**
     * Space, Enter or a click restarts like R. Armed after END_CARD_KEY_ARM_MS so a
     * press from the fight that just ended can't skip the card unseen.
     */
    bindEndCardRestart() {
        const armedAt = performance.now() + END_CARD_KEY_ARM_MS;
        const go = (event) => {
            if (performance.now() < armedAt || !this.gameScene) return;
            if (event && event.code && event.code !== 'Space' && event.code !== 'Enter') return;
            this.gameScene.handleRestart(event);
        };
        this.input.keyboard.on('keydown', go);
        this.input.on('pointerdown', go);
        this.events.once('shutdown', () => {
            this.input.keyboard.off('keydown', go);
            this.input.off('pointerdown', go);
        });
    }

    /**
     * Touch only: the end card's CONTINUE button does what R does. It ignores taps for
     * END_CARD_ARM_MS, so the tap that was mid-fight can't skip the card unseen.
     */
    buildContinueButton(x, y) {
        const armedAt = performance.now() + END_CARD_ARM_MS;
        this.continueBtn = this.add
            .rectangle(x, y, 470, 52, 0xffffff, 0.06)
            .setStrokeStyle(2, 0xffffff, 0.7)
            .setDepth(202)
            .setInteractive();
        this.continueBtn.on('pointerdown', () => {
            if (performance.now() < armedAt || !this.gameScene) return;
            this.gameScene.handleRestart();
        });
    }
}
