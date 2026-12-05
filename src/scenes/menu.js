import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import { audio } from '../audio.js';
import { preloadSprites, createAnimations, addBackdrop, heroPreview } from '../sprites.js';
import { drawBestiary } from '../bestiary.js';
import {
    UPGRADES, getShards, loadUpgrades, effectiveStats, buyUpgrade, isAutomatedBrowser,
    loadWeapons, getEquippedWeapon, equipWeapon, unlockWeapon,
} from '../upgrades.js';
import {
    getHeatState, setSelectedHeat, achievementList, getArchive, getCareer, getMastery,
    getAssist, setAssist, getHeroMastery, getDaily,
} from '../save.js';
import { getLoadout, resolveRunConfig } from '../loadout.js';
import { startNewRun, discardRun, queueSharedCode } from '../runState.js';
import { dayId, MASTERY_NAMES, assistActive } from '../retention.js';
import { heatModifiers } from '../heat.js';
import { touchControlsEnabled, touchDeviceDetected, requestLandscapeFullscreen } from '../touch.js';
import { pads } from '../gamepad.js';
import { firstKeyEvent } from '../keyonce.js';
import { CHARACTERS, CHARACTER_ORDER, characterStatLines } from '../characters.js';
import { getCharacterState, ownsCharacter, acquireCharacter, selectCharacter, syncCharacterUnlocks, characterEarned, unlockLabel } from '../save.js';
import { coopNet } from '../net/coopNet.js';
const MONO = { fontFamily: CONFIG.UI_FONT };

/** Stops a Phaser pointer event from reaching anything under it. */
// Audio unlock gate: decided on the first menu of the page session only, so R and the
// Loadout's ESC never bring it back (module scope lives as long as the page).
let startGateDecided = false;
const START_GATE_PROMPT = 'PRESS ANY KEY OR CLICK TO START';

// Test Chromium also holds audio until a gesture, but Playwright's evaluate() calls count
// as one, so whether a test meets the gate would depend on timing. Under the test server
// (__TEST__) it stays off unless a test opts in; production builds compile this to `true`.
function startGateAllowed() {
    return __TEST__ ? window.__forceStartGate === true : true;
}

function stopEvent(event) {
    if (event && event.stopPropagation) event.stopPropagation();
}

// Bottom button row: HEAT · ARMORY · RECORDS · GUIDE (compact)
const BTN_W = 220;
const BTN_GAP = 12;
const GUIDE_BTN_W = 100;
const ROW_SPAN = 3 * BTN_W + GUIDE_BTN_W + 3 * BTN_GAP;
const btnX = (i) => CX - ROW_SPAN / 2 + i * (BTN_W + BTN_GAP) + BTN_W / 2; // i = 0..2
const guideBtnX = () => CX + ROW_SPAN / 2 - GUIDE_BTN_W / 2;

// Panel fade-in; the modal state machine ignores new open requests until it ends.
const MODAL_FADE_MS = 140;

// Guide panel (Phase M)
const GUIDE_W = 980;
const GUIDE_H = 540;
const GUIDE_TOP = (CONFIG.ARENA_HEIGHT - GUIDE_H) / 2;
const GUIDE_ACCENT = 0xa066ff;
const GUIDE_CONTROLS = [
    ['Move', 'A / D  or  ← / →'],
    ['Jump · wall-jump', 'SPACE / W'],
    ['Drop through', 'S / ↓'],
    ['Dash', 'SHIFT / right click'],
    ['Slash · parry', 'J / left click'],
    ['Ability', 'Q  ·  controller Y'],
    ['Restart', 'R'],
    ['Mute', 'M'],
];
const GUIDE_MENU_KEYS = [
    ['Heat', 'H'], ['Armory', 'A'], ['Records', 'T'], ['Guide', 'I / ?'], ['Close a panel', 'ESC'],
];
const GUIDE_LOOP = [
    `${CONFIG.WAVES.length} waves in ${CONFIG.THEMES.length} districts, a boss every ${CONFIG.WAVES_PER_THEME}th`,
    'Pick a perk card after each cleared wave',
    'Chronos Shards buy permanent upgrades here and weapons in the Armory',
    `Heat 0-${CONFIG.HEAT_MAX}: harder runs, +${Math.round(CONFIG.HEAT_SHARD_BONUS * 100)}% shards per Heat level`,
    'Weapon Mastery ranks I-V from kills with each weapon',
    'Beat Dr. Vance on wave 30 for the True Ending',
];
const MODAL_KEYS = { armory: 'A', heat: 'H', records: 'T', coop: 'C', characters: 'K' };

// Characters panel (Phase S)
// Four cards per row; with more than four heroes the cards get shorter and a second
// row opens (8 heroes: 2 x 4). Past eight, five per row on narrower cards (10: 2 x 5).
const CHAR_PER_ROW = CHARACTER_ORDER.length > 8 ? 5 : 4;
const CHAR_ROWS = Math.ceil(CHARACTER_ORDER.length / CHAR_PER_ROW);
const CHAR_W = CHAR_PER_ROW > 4 ? 1250 : 1040;
const CHAR_CARD_W = CHAR_PER_ROW > 4 ? 230 : 232;
const CHAR_CARD_H = CHAR_ROWS > 1 ? 280 : 330;
const CHAR_GAP = CHAR_PER_ROW > 4 ? 12 : 16;
const CHAR_H = CHAR_ROWS > 1 ? 62 + CHAR_ROWS * CHAR_CARD_H + (CHAR_ROWS - 1) * 12 + 62 : 470;
const CHAR_TOP = (CONFIG.ARENA_HEIGHT - CHAR_H) / 2;
const CHAR_ACCENT = 0x9fffe0;

// Co-op lobby (Phase O)
const COOP_W = 860;
const COOP_H = 440;
const COOP_TOP = (CONFIG.ARENA_HEIGHT - COOP_H) / 2;
const COOP_ACCENT = 0xffb050;

// Heat panel
const HEAT_W = 860;
const HEAT_H = 500;
const HEAT_TOP = (CONFIG.ARENA_HEIGHT - HEAT_H) / 2;
const HEAT_ROW_W = 780;
const HEAT_ROW_H = 50;
const HEAT_ROW_GAP = 8;

// Records panel (Phase L): Achievements, Run Archive and Bestiary (Order C) tabs
const REC_W = 1040;
const REC_H = 600;
const REC_TOP = (CONFIG.ARENA_HEIGHT - REC_H) / 2;
const REC_ACCENT = 0x22e0ff;
const REC_TABS = ['ACHIEVEMENTS', 'RUN ARCHIVE', 'BESTIARY'];
const ROMAN = ['—', 'I', 'II', 'III', 'IV', 'V'];

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const pad2 = (n) => String(n).padStart(2, '0');

function fmtDate(ms) {
    if (!ms) return '--';
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function fmtClock(ms) {
    const s = Math.floor((ms || 0) / 1000);
    return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
}

/** One fixed-width archive line (Courier New keeps the columns aligned). */
function archiveLine(cols) {
    const widths = [18, 10, 6, 6, 9, 7, 7, 8, 0];
    return cols.map((c, i) => (widths[i] ? String(c).padEnd(widths[i]) : String(c))).join('');
}
const CX = CONFIG.ARENA_WIDTH / 2;
const ROW_W = 760;
const ROW_H = 68;
const ROW_TOP = 262;
const ROW_GAP = 14;
// The upgrade block keeps its three-row height (START MISSION and the buttons below
// never move); fewer upgrades sit centred in it.
const UPGRADE_SLOTS = 3;
const rowY = (i) => ROW_TOP + ((UPGRADE_SLOTS - UPGRADES.length) * (ROW_H + ROW_GAP)) / 2 + i * (ROW_H + ROW_GAP);

// Armory panel
// Up to four weapon cards (weapons.js WEAPON_ORDER) fit across the 1280 px view in
// one row; more open a second row of compact cards (7 weapons: 4 + 3, no blurb line).
// The two-row panel sits near the top so it ends above the menu's ARMORY button
// (y 614): a click there is "outside" and closes it (phase-hotfix-armory test).
const ARMORY_PER_ROW = 4;
const ARMORY_ROWS = Math.ceil(CONFIG.WEAPON_ORDER.length / ARMORY_PER_ROW);
const ARMORY_COMPACT = ARMORY_ROWS > 1;
const CARD_W = 262;
const CARD_H = ARMORY_COMPACT ? 210 : 268;
const CARD_GAP = 16;
const ARMORY_W = 1160;
const ARMORY_H = ARMORY_COMPACT ? 64 + ARMORY_ROWS * CARD_H + (ARMORY_ROWS - 1) * 12 + 62 : 430;
const ARMORY_TOP = ARMORY_COMPACT ? 20 : (CONFIG.ARENA_HEIGHT - ARMORY_H) / 2;

const pct = (m) => (m === 1 ? '—' : `${m > 1 ? '+' : '-'}${Math.round(Math.abs(m - 1) * 100)}%`);

/** Short stat lines for a weapon card (relative to the katana). */
function weaponStats(w) {
    const lines = [
        `DAMAGE    x${w.damage}`,
        `REACH     x${w.reach}`,
        `COOLDOWN  x${w.cooldown}`,
    ];
    if (w.knockback !== 1) lines.push(`KNOCKBACK ${pct(w.knockback)}`);
    if (w.comboGain !== 1) lines.push(`COMBO     x${w.comboGain}`);
    if (w.moveSpeed !== 1) lines.push(`SPEED     ${pct(w.moveSpeed)}`);
    return lines.join('\n');
}

/**
 * Pre-run menu: title, shard total, three permanent upgrades and Start Mission.
 * Loads the shared art (backdrop, sprites) so the Game scene finds it cached.
 * Under Playwright (navigator.webdriver) it starts the Game at once.
 */
export class MenuScene extends Phaser.Scene {
    constructor() {
        super({ key: 'MenuScene' });
    }

    preload() {
        // Same loader keys as GameScene.preload, which then skips them.
        // Missing files only log a loader warning; addBackdrop skips absent textures.
        preloadSprites(this);
    }

    create() {
        discardRun(); // back at the menu: the last run's seed is gone (src/runState.js)
        createAnimations(this); // the Characters panel previews play the heroes' idle loops
        this.starting = false;
        this.armory = null;
        this.heatPanel = null;
        this.records = null;
        this.guide = null;
        this.coopPanel = null;
        this.charPanel = null;
        this.coopP2 = null;   // controller index that joined as Player 2
        // Controller focus (input foundation): a ring the D-pad moves; A presses.
        this.focusCtx = null;
        this.focusIndex = 0;
        this.mainFocus = null;
        this.focusMoves = 0;
        // Modal state machine (Phase M): one source of truth for every menu panel.
        this.activeModal = null;          // null | 'guide' | 'armory' | 'heat' | 'records'
        this.modalTransitioning = false;  // true while a panel fades in
        this.pointerReleasedSinceOpen = true;
        this.pointerLockUntil = 0;
        // Under Playwright the menu and the Loadout screen are skipped: the Game runs
        // the saved loadout (tests that need the screens report webdriver = false).
        if (isAutomatedBrowser()) {
            this.starting = true;
            this.registry.remove('coop');
            startNewRun();
            this.scene.start('Game');
            return;
        }

        this.cameras.main.setBackgroundColor(CONFIG.BG_COLOR);
        addBackdrop(this);
        this.add
            .rectangle(CX, CONFIG.ARENA_HEIGHT / 2, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x0a0c11, 0.55);

        this.add
            .text(CX, 104, 'CHRONOS PROTOCOL', {
                ...MONO, fontSize: '56px', fontStyle: 'bold', color: '#66e0ff',
            })
            .setOrigin(0.5);
        this.add
            .text(CX, 156, 'Every rewind leaves something behind.', {
                ...MONO, fontSize: '16px', fontStyle: 'italic', color: '#aab0bf',
            })
            .setOrigin(0.5);
        this.shardText = this.add
            .text(CX, 208, '', { ...MONO, fontSize: '22px', fontStyle: 'bold', color: '#ffdd66' })
            .setOrigin(0.5);

        this.rows = UPGRADES.map((u, i) => this.buildRow(u, i));

        const startY = ROW_TOP + UPGRADE_SLOTS * (ROW_H + ROW_GAP) + 46;
        this.startBtn = this.add
            .rectangle(CX, startY, 340, 52, 0x11151d)
            .setStrokeStyle(2, 0x66e0ff)
            .setInteractive({ useHandCursor: true });
        this.add
            .text(CX, startY, 'START MISSION', { ...MONO, fontSize: '22px', fontStyle: 'bold', color: '#66e0ff' })
            .setOrigin(0.5);
        this.startBtn.on('pointerover', () => this.startBtn.setFillStyle(0x1a2230));
        this.startBtn.on('pointerout', () => this.startBtn.setFillStyle(0x11151d));
        this.startBtn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked()) this.startMission(); });

        // CO-OP (Phase O): opens the lobby where a controller joins as Player 2.
        const coopX = CX + 170 + 12 + 80;
        this.coopBtn = this.add
            .rectangle(coopX, startY, 160, 52, 0x11151d)
            .setStrokeStyle(2, COOP_ACCENT)
            .setInteractive({ useHandCursor: true });
        this.add
            .text(coopX, startY, 'CO-OP', { ...MONO, fontSize: '20px', fontStyle: 'bold', color: hex(COOP_ACCENT) })
            .setOrigin(0.5);
        this.coopBtn.on('pointerover', () => this.coopBtn.setFillStyle(0x1a2230));
        this.coopBtn.on('pointerout', () => this.coopBtn.setFillStyle(0x11151d));
        this.coopBtn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked()) this.openCoop(); });
        // HERO (Phase S): the Characters panel. Progress may have earned someone already.
        syncCharacterUnlocks();
        const heroX = CX - 170 - 12 - 80;
        this.heroBtn = this.add
            .rectangle(heroX, startY, 160, 52, 0x11151d)
            .setStrokeStyle(2, CHAR_ACCENT)
            .setInteractive({ useHandCursor: true });
        this.heroLabel = this.add
            .text(heroX, startY, '', { ...MONO, fontSize: '17px', fontStyle: 'bold', color: hex(CHAR_ACCENT) })
            .setOrigin(0.5);
        this.heroBtn.on('pointerover', () => this.heroBtn.setFillStyle(0x1a2230));
        this.heroBtn.on('pointerout', () => this.heroBtn.setFillStyle(0x11151d));
        this.heroBtn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked()) this.openCharacters(); });

        // Controller hint, shown while a pad is connected.
        this.padHint = this.add
            .text(CX, CONFIG.ARENA_HEIGHT - 50, 'CONTROLLER:  D-pad choose  ·  A select  ·  START play  ·  Y co-op  ·  BACK hero  ·  B close', {
                ...MONO, fontSize: '13px', fontStyle: 'bold', color: '#ffb050',
            })
            .setOrigin(0.5)
            .setVisible(false);

        // Button row: HEAT · ARMORY · RECORDS · GUIDE.
        const armoryY = startY + 60;
        this.armoryBtn = this.add
            .rectangle(btnX(1), armoryY, BTN_W, 40, 0x11151d)
            .setStrokeStyle(1, 0xffdd66)
            .setInteractive({ useHandCursor: true });
        this.armoryLabel = this.add
            .text(btnX(1), armoryY, '', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: '#ffdd66' })
            .setOrigin(0.5);
        this.armoryBtn.on('pointerover', () => this.armoryBtn.setFillStyle(0x1a2230));
        this.armoryBtn.on('pointerout', () => this.armoryBtn.setFillStyle(0x11151d));
        this.armoryBtn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked()) this.openArmory(); });

        this.heatBtn = this.add
            .rectangle(btnX(0), armoryY, BTN_W, 40, 0x11151d)
            .setStrokeStyle(1, CONFIG.HEAT_COLOR)
            .setInteractive({ useHandCursor: true });
        this.heatLabel = this.add
            .text(btnX(0), armoryY, '', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: hex(CONFIG.HEAT_COLOR) })
            .setOrigin(0.5);
        this.heatBtn.on('pointerover', () => this.heatBtn.setFillStyle(0x1a2230));
        this.heatBtn.on('pointerout', () => this.heatBtn.setFillStyle(0x11151d));
        this.heatBtn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked()) this.openHeat(); });

        this.recordsBtn = this.add
            .rectangle(btnX(2), armoryY, BTN_W, 40, 0x11151d)
            .setStrokeStyle(1, REC_ACCENT)
            .setInteractive({ useHandCursor: true });
        this.recordsLabel = this.add
            .text(btnX(2), armoryY, '', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: hex(REC_ACCENT) })
            .setOrigin(0.5);
        this.recordsBtn.on('pointerover', () => this.recordsBtn.setFillStyle(0x1a2230));
        this.recordsBtn.on('pointerout', () => this.recordsBtn.setFillStyle(0x11151d));
        this.recordsBtn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked()) this.openRecords(); });

        this.guideBtn = this.add
            .rectangle(guideBtnX(), armoryY, GUIDE_BTN_W, 40, 0x11151d)
            .setStrokeStyle(1, GUIDE_ACCENT)
            .setInteractive({ useHandCursor: true });
        this.add
            .text(guideBtnX(), armoryY, 'GUIDE', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: hex(GUIDE_ACCENT) })
            .setOrigin(0.5);
        this.guideBtn.on('pointerover', () => this.guideBtn.setFillStyle(0x1a2230));
        this.guideBtn.on('pointerout', () => this.guideBtn.setFillStyle(0x11151d));
        this.guideBtn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked()) this.openGuide(); });

        // DAILY RUN (key D), below y 70 so the top-left corner stays empty (phase-m clicks there): today's seed (YYYYMMDD) with the saved loadout, ranked per hero.
        this.dailyBtn = this.add
            .rectangle(130, 96, 230, 40, 0x11151d)
            .setStrokeStyle(2, 0xffe600)
            .setInteractive({ useHandCursor: true });
        this.add
            .text(130, 96, 'DAILY RUN  D', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: '#ffe600' })
            .setOrigin(0.5);
        this.dailyBtn.on('pointerover', () => this.dailyBtn.setFillStyle(0x1a2230));
        this.dailyBtn.on('pointerout', () => this.dailyBtn.setFillStyle(0x11151d));
        this.dailyBtn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked() && !this.activeModal) this.startDaily(); });
        this.dailyInfo = this.add.text(130, 126, '', { ...MONO, fontSize: '12px', color: '#aab0bf' }).setOrigin(0.5);
        this.buildAssist();
        // M10: CHIP LAB (key L) from the menu; BACK returns here.
        this.chipLabBtn = this.add
            .rectangle(130, 300, 230, 36, 0x11151d)
            .setStrokeStyle(2, 0x7df9ff)
            .setInteractive({ useHandCursor: true });
        this.add.text(130, 300, 'CHIP LAB  L', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: '#7df9ff' }).setOrigin(0.5);
        this.chipLabBtn.on('pointerover', () => this.chipLabBtn.setFillStyle(0x1a2230));
        this.chipLabBtn.on('pointerout', () => this.chipLabBtn.setFillStyle(0x11151d));
        this.chipLabBtn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked() && !this.activeModal) this.openChipLab(); });

        this.message = this.add
            .text(CX, armoryY + 42, '', { ...MONO, fontSize: '14px', color: '#ff6677' })
            .setOrigin(0.5);
        const touch = touchControlsEnabled();
        this.add
            .text(CX, CONFIG.ARENA_HEIGHT - 28, touch
                ? 'Tap a button  ·  in a run: ◀ ▶ move, JUMP, SLASH, DASH, ABILITY  ·  tap START MISSION'
                : `${UPGRADES.map((_, i) => i + 1).join(' / ')} BUY  ·  H heat  ·  A armory  ·  T records  ·  I guide  ·  C co-op  ·  K hero  ·  M sound  ·  D daily  ·  L chip lab  ·  V paste code  ·  SPACE start`, {
                ...MONO, fontSize: '13px', color: '#7a8496',
            })
            .setOrigin(0.5);

        // Phones: ask for landscape while held upright, and go fullscreen + landscape on
        // the first tap (browsers only allow that from a tap's pointerup).
        this.rotateHint = null;
        if (touch) {
            this.rotateHint = this.add
                .text(CX, 48, '↻  Turn your phone sideways for the best view', {
                    ...MONO, fontSize: '18px', fontStyle: 'bold', color: '#ffdd66',
                    backgroundColor: '#0a0c11', padding: { x: 14, y: 8 },
                })
                .setOrigin(0.5)
                .setDepth(150)
                .setVisible(false);
            if (touchDeviceDetected() && !isAutomatedBrowser()) this.input.once('pointerup', requestLandscapeFullscreen);
        }

        // Controller focus ring (above every panel).
        this.focusRing = this.add.rectangle(0, 0, 10, 10).setStrokeStyle(3, 0xffffff, 0.95).setDepth(160).setVisible(false);
        this.focusRing.setFillStyle();

        this.input.keyboard.on('keydown', this.onKey, this);
        this.input.on('pointerdown', this.unlockAudio, this);
        this.input.on('pointerup', this.onPointerUp, this);
        this.events.once('shutdown', this.cleanup, this);
        this.refresh();
        this.resumeCoopLobby();
        this.startGate = null;
        if (!startGateDecided) {
            startGateDecided = true;
            if (startGateAllowed() && audio.isLocked()) this.showStartGate();
        }
    }

    /**
     * Start gate: browsers keep Web Audio silent until a key, click or tap, and a
     * controller press does not count. While audio is still locked on the first menu,
     * this prompt covers it; the first key / click / tap resumes audio (audio.js
     * listens on window in the capture phase, inside the gesture) and closes it.
     * That input is used up here, so it does not also press a menu button.
     */
    showStartGate() {
        const cy = CONFIG.ARENA_HEIGHT / 2;
        const c = this.add.container(0, 0).setDepth(200);
        // Full-screen and interactive: a click lands here, never on a button below.
        const dim = this.add
            .rectangle(CX, cy, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x05070b, 0.9)
            .setInteractive({ useHandCursor: true });
        dim.on('pointerdown', (_p, _x, _y, event) => {
            stopEvent(event);
            this.dismissStartGate();
        });
        const touch = touchControlsEnabled();
        const prompt = this.add
            .text(CX, cy - 10, touch ? 'TAP TO START' : START_GATE_PROMPT, {
                ...MONO, fontSize: '30px', fontStyle: 'bold', color: '#66e0ff',
            })
            .setOrigin(0.5);
        const sub = this.add
            .text(CX, cy + 34, 'Sound starts with your first key, click or tap. Playing on a controller? Press any key once.', {
                ...MONO, fontSize: '14px', color: '#8899aa',
            })
            .setOrigin(0.5);
        c.add([dim, prompt, sub]);
        this.tweens.add({ targets: prompt, alpha: 0.45, yoyo: true, repeat: -1, duration: 700 });
        this.startGate = { container: c, prompt };
    }

    dismissStartGate() {
        const gate = this.startGate;
        if (!gate) return;
        this.startGate = null;
        audio.unlock(); // the window listener already resumed it inside the gesture; harmless again
        this.tweens.killTweensOf(gate.prompt);
        gate.container.destroy();
        this.armCloseLock(); // same guard as a closing panel: the click can't reach a button
    }

    /**
     * Back from a finished co-op run (R or the end card): registry 'coop' is still set,
     * so reopen the lobby with Player 2 joined on the same controller and SPACE / Start
     * begins co-op again. A solo start clears 'coop', so solo runs return to the plain menu.
     */
    resumeCoopLobby() {
        const coop = this.registry.get('coop');
        if (!coop || !Number.isInteger(coop.p2Pad)) return;
        if (!this.openCoop()) return;
        this.coopP2 = coop.p2Pad;
        this.coopP2Hero = coop.p2Character || null;
        this.refreshCoop(); // drops Player 2 again if that controller was unplugged
    }

    buildRow(upgrade, i) {
        const y = rowY(i);
        const left = CX - ROW_W / 2;
        this.add.rectangle(left, y, ROW_W, ROW_H, 0x0a0c11, 0.92).setOrigin(0).setStrokeStyle(1, 0x2a3242);

        this.add.text(left + 20, y + 14, `[${i + 1}]`, { ...MONO, fontSize: '14px', color: '#8899aa' });
        this.add.text(left + 68, y + 12, upgrade.name, { ...MONO, fontSize: '18px', fontStyle: 'bold', color: '#e0e6f0' });
        const detail = this.add.text(left + 68, y + 40, '', { ...MONO, fontSize: '13px', color: '#8899aa' });
        const pips = this.add.text(left + 470, y + ROW_H / 2, '', { ...MONO, fontSize: '16px', color: '#66e0ff' })
            .setOrigin(0, 0.5);

        const bx = left + ROW_W - 86;
        const by = y + ROW_H / 2;
        const btn = this.add
            .rectangle(bx, by, 140, 40, 0x161b25)
            .setStrokeStyle(1, 0x3b4456)
            .setInteractive({ useHandCursor: true });
        const label = this.add.text(bx, by, '', { ...MONO, fontSize: '15px', fontStyle: 'bold' }).setOrigin(0.5);
        btn.on('pointerover', () => btn.setStrokeStyle(1, 0xffdd66));
        btn.on('pointerout', () => btn.setStrokeStyle(1, 0x3b4456));
        btn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked()) this.buy(i); });

        return { upgrade, detail, pips, btn, label };
    }

    refresh() {
        const shards = getShards();
        const levels = loadUpgrades();
        const stats = effectiveStats(levels);
        const now = {
            maxHp: `${stats.maxHp} HP`,
            damage: `${stats.damage} per hit`,
        };
        this.shardText.setText(`CHRONOS SHARDS  ${shards}`);
        if (this.armoryLabel) {
            this.armoryLabel.setText(`ARMORY · ${CONFIG.WEAPONS[getEquippedWeapon()].name}`);
        }
        if (this.heatLabel) {
            const heat = getHeatState();
            this.heatLabel.setText(`HEAT  ${heat.selected} / ${heat.unlocked}`);
        }
        if (this.heroLabel) {
            const hero = getCharacterState().selected;
            const rank = getHeroMastery()[hero];
            this.heroLabel.setText(`HERO · ${CHARACTERS[hero].name}${rank ? ` ${MASTERY_NAMES[rank]}` : ''}`);
            const best = (getDaily().boards[hero] || []).find((e) => e.day === dayId());
            if (this.dailyInfo) this.dailyInfo.setText(best ? `TODAY'S BEST  WAVE ${best.wave}` : `SEED ${dayId()}`);
        }
        if (this.recordsLabel) {
            // Intentional "N / 6", not "/ 8": the optional Phase M pair (PHANTOM BLADE,
            // NEON LEGEND) is left out because tests/phase-l.spec.js asserts the exact
            // label 'RECORDS · 2 / 6'. NEON LEGEND's own "/ 7" (save.js LEGEND_OTHERS)
            // is a different total on purpose. Don't "fix" either denominator.
            const main = achievementList().filter((a) => !a.def.optional);
            this.recordsLabel.setText(`RECORDS · ${main.filter((a) => a.unlocked).length} / ${main.length}`);
        }

        for (const row of this.rows) {
            const { upgrade: u } = row;
            const lvl = levels[u.id];
            const maxed = lvl >= CONFIG.UPGRADE_MAX_LEVEL;
            row.detail.setText(`${u.perLevel} per level  ·  now ${now[u.id]}`);
            row.pips.setText('■'.repeat(lvl) + '□'.repeat(CONFIG.UPGRADE_MAX_LEVEL - lvl));
            if (maxed) {
                row.label.setText('MAXED').setColor('#66ffaa');
            } else {
                row.label.setText(`BUY  ${u.cost}`).setColor(shards >= u.cost ? '#ffdd66' : '#5a6272');
            }
        }
    }

    buy(index) {
        const row = this.rows[index];
        if (!row || this.starting) return;
        this.unlockAudio();
        const result = buyUpgrade(row.upgrade.id);
        if (result === 'bought') {
            audio.playSpawn();
            this.message.setColor('#66ffaa').setText(`${row.upgrade.name} upgraded.`);
            this.tweens.add({ targets: row.btn, scaleX: 1.08, scaleY: 1.08, yoyo: true, duration: 70 });
        } else if (result === 'poor') {
            audio.playHurt();
            this.message.setColor('#ff6677').setText(`Not enough Chronos Shards (${row.upgrade.cost} needed).`);
        } else if (result === 'maxed') {
            this.message.setColor('#8899aa').setText(`${row.upgrade.name} is already maxed.`);
        }
        this.refresh();
    }

    onKey(event) {
        if (!event || event.repeat) return;
        if (!firstKeyEvent(event, 'menu')) return; // Phaser replayed it: toggle once, not twice
        if (!this.scene.isActive()) return; // H / A / T / I are menu-only hotkeys
        this.unlockAudio();
        if (this.startGate) { // the key that unlocks audio only closes the gate
            this.dismissStartGate();
            return;
        }
        const K = Phaser.Input.Keyboard.KeyCodes;
        // Panel hotkeys toggle through the modal state machine; ESC closes whatever is open.
        const target = this.modalForKey(event, K);
        if (target) {
            this.openModal(target);
            return;
        }
        if (event.keyCode === K.ESC) {
            this.closeModal();
            return;
        }
        if (this.armory) {
            this.onArmoryKey(event, K);
            return;
        }
        if (this.heatPanel) {
            this.onHeatKey(event, K);
            return;
        }
        if (this.records) {
            this.onRecordsKey(event, K);
            return;
        }
        if (this.guide) {
            if (event.keyCode === K.M) audio.toggleMute();
            return;
        }
        if (this.charPanel) {
            // 1-9 then 0 for the tenth hero.
            const idx = { [K.ONE]: 0, [K.TWO]: 1, [K.THREE]: 2, [K.FOUR]: 3, [K.FIVE]: 4, [K.SIX]: 5, [K.SEVEN]: 6, [K.EIGHT]: 7,
                [K.NINE]: 8, [K.ZERO]: 9,
                [K.NUMPAD_ONE]: 0, [K.NUMPAD_TWO]: 1, [K.NUMPAD_THREE]: 2, [K.NUMPAD_FOUR]: 3,
                [K.NUMPAD_FIVE]: 4, [K.NUMPAD_SIX]: 5, [K.NUMPAD_SEVEN]: 6, [K.NUMPAD_EIGHT]: 7,
                [K.NUMPAD_NINE]: 8, [K.NUMPAD_ZERO]: 9 }[event.keyCode];
            if (idx !== undefined) this.pickCharacter(idx);
            else if (event.keyCode === K.M) audio.toggleMute();
            return;
        }
        if (this.coopPanel) {
            if (event.keyCode === K.SPACE || event.keyCode === K.ENTER) this.startCoop();
            else if (event.keyCode === K.M) audio.toggleMute();
            return;
        }
        const buyIndex = {
            [K.ONE]: 0, [K.NUMPAD_ONE]: 0,
            [K.TWO]: 1, [K.NUMPAD_TWO]: 1,
            [K.THREE]: 2, [K.NUMPAD_THREE]: 2,
        }[event.keyCode];
        if (buyIndex !== undefined) this.buy(buyIndex);
        else if (event.keyCode === K.M) {
            const muted = audio.toggleMute();
            this.message.setColor('#8899aa').setText(muted ? 'Sound off (M).' : 'Sound on (M).');
        } else if (event.keyCode === K.SPACE || event.keyCode === K.ENTER) this.startMission();
        else if (event.keyCode === K.D) this.startDaily();
        else if (event.keyCode === K.L) this.openChipLab();
        else if (event.keyCode === K.V) this.pasteBuildCode();
    }

    openChipLab() {
        if (this.starting) return;
        this.starting = true;
        this.scene.start('ChipLab', { from: 'MenuScene' });
    }

    /** M10: V reads a share code (or link) from the clipboard and starts a run on its seed. */
    async pasteBuildCode() {
        if (this.starting) return;
        let text = '';
        try {
            text = await navigator.clipboard.readText();
        } catch (_) {
            this.message.setColor('#ff6677').setText('Clipboard blocked: open the shared link instead.');
            return;
        }
        if (!this.scene.isActive()) return;
        if (queueSharedCode(text) === null) {
            this.message.setColor('#ff6677').setText('No build code (NK1-...) on the clipboard.');
            return;
        }
        this.message.setColor('#66ff88').setText('Build code loaded: starting its run.');
        this.startMission();
    }

    /** Today's Daily Run: the saved loadout on seed YYYYMMDD (GameScene reads data.daily). */
    startDaily() {
        if (this.starting) return;
        this.starting = true;
        this.registry.remove('coop');
        const l = getLoadout();
        this.scene.start('Game', {
            runConfig: { characterId: l.character, weaponId: l.weapon, abilityId: l.ability, biomeId: l.biome },
            daily: true,
        });
    }

    /**
     * ASSIST (Celeste-style, never shamed): three rows under DAILY RUN, each click
     * steps to the next value. Any change from the default flags runs as unranked.
     */
    buildAssist() {
        const rows = [
            ['parryWindowDeltaMs', 'PARRY WINDOW', [0, 20, 40, 60, 80, -40, -20], (v) => `${v > 0 ? '+' : ''}${v} ms`],
            ['damageTakenMult', 'DAMAGE TAKEN', [1, 0.75, 0.5], (v) => `${Math.round(v * 100)}%`],
            ['autoAimStrength', 'AUTO-AIM', [0, 0.25, 0.5, 0.75, 1], (v) => `${Math.round(v * 100)}%`],
        ];
        this.assistTitle = this.add.text(20, 150, '', { ...MONO, fontSize: '13px', fontStyle: 'bold', color: '#00f0ff' });
        this.assistRows = rows.map(([key, label, values, fmt], i) => {
            const y = 186 + i * 32;
            const bg = this.add.rectangle(130, y, 230, 28, 0x11151d).setStrokeStyle(1, 0x2a3242).setInteractive({ useHandCursor: true });
            const text = this.add.text(28, y, '', { ...MONO, fontSize: '13px', color: '#c8d0de' }).setOrigin(0, 0.5);
            bg.on('pointerover', () => bg.setFillStyle(0x1a2230));
            bg.on('pointerout', () => bg.setFillStyle(0x11151d));
            bg.on('pointerdown', (p) => {
                if (p.rightButtonDown() || this.pointerLocked() || this.activeModal) return;
                const cur = values.indexOf(getAssist()[key]);
                setAssist({ [key]: values[(cur + 1) % values.length] });
                this.refreshAssist();
            });
            return { key, fmt, label, text };
        });
        this.refreshAssist();
    }

    refreshAssist() {
        const a = getAssist();
        this.assistTitle.setText(`ASSIST  ${assistActive(a) ? 'ON · unranked' : 'OFF'}`);
        for (const r of this.assistRows) r.text.setText(`${r.label}  ${r.fmt(a[r.key])}`);
    }

    /** Touch only: show the "turn sideways" hint while the screen is taller than wide. */
    update() {
        if (this.rotateHint) this.rotateHint.setVisible(window.innerHeight > window.innerWidth);
        if (this.padHint) this.padHint.setVisible(pads.count() > 0);
        if (this.startGate) return; // controllers wait: a pad press cannot unlock audio
        this.handlePads();
        if (this.coopPanel) this.refreshCoop();
    }

    /**
     * Controllers in the menu: A / Start start a solo run, Y opens CO-OP, B closes a
     * panel. In the lobby, A on a controller joins it as Player 2, B (that pad) leaves,
     * and Start (or A again once joined) begins the co-op run.
     */
    handlePads() {
        if (!pads.count() || this.starting) {
            if (this.focusRing) this.focusRing.setVisible(false);
            return;
        }
        if (this.activeModal === 'coop') {
            this.focusRing.setVisible(false);
            const joinPad = pads.anyPressed('a');
            if (this.coopP2 === null) {
                if (joinPad >= 0) {
                    this.coopP2 = joinPad;
                    audio.playSpawn();
                } else if (pads.anyPressed('b') >= 0) this.closeModal();
                return;
            }
            if (pads.pressed(this.coopP2, 'b')) {
                this.coopP2 = null;
                this.coopP2Hero = null;
                return;
            }
            const step = pads.pressed(this.coopP2, 'right') ? 1 : pads.pressed(this.coopP2, 'left') ? -1 : 0;
            if (step) this.cycleCoopHero(step);
            if (pads.anyPressed('start') >= 0 || joinPad >= 0) this.startCoop();
            return;
        }
        if (this.activeModal && pads.anyPressed('b') >= 0) {
            this.closeModal();
            return;
        }
        if (!this.activeModal) {
            if (pads.anyPressed('y') >= 0) {
                this.openCoop();
                return;
            }
            if (pads.anyPressed('start') >= 0) {
                this.startMission();
                return;
            }
            if (pads.anyPressed('back') >= 0) {
                this.openCharacters();
                return;
            }
        }
        this.navigateFocus();
    }

    /** What the controller can focus on this screen, in D-pad order. */
    focusItems() {
        switch (this.activeModal) {
            case null: return [
                ...this.rows.map((r, i) => ({ obj: r.btn, act: () => this.buy(i) })),
                { obj: this.startBtn, act: () => this.startMission() },
                { obj: this.coopBtn, act: () => this.openCoop() },
                { obj: this.heatBtn, act: () => this.openHeat() },
                { obj: this.armoryBtn, act: () => this.openArmory() },
                { obj: this.recordsBtn, act: () => this.openRecords() },
                { obj: this.guideBtn, act: () => this.openGuide() },
                { obj: this.heroBtn, act: () => this.openCharacters() }, // last: START stays index 3
            ];
            case 'heat': return this.heatPanel ? this.heatPanel.rows.map((r) => ({ obj: r.bg, act: () => this.selectHeat(r.level) })) : [];
            case 'armory': return this.armory ? this.armory.cards.map((c, i) => ({ obj: c.bg, act: () => this.selectWeapon(i) })) : [];
            case 'records': return this.records ? this.records.tabs.map((t, i) => ({ obj: t.bg, act: () => this.showRecordsTab(i) })) : [];
            case 'guide': return this.guide ? [{ obj: this.guide.closeBtn, act: () => this.closeGuide() }] : [];
            case 'characters': return this.charPanel ? this.charPanel.cards.map((c, i) => ({ obj: c.bg, act: () => this.pickCharacter(i) })) : [];
            default: return [];
        }
    }

    /** Where focus starts on each screen: START, the chosen Heat, the equipped weapon, the open tab. */
    defaultFocus(ctx) {
        if (ctx === 'main') return this.mainFocus ?? this.rows.length; // START MISSION
        if (ctx === 'characters') return Math.max(0, CHARACTER_ORDER.indexOf(getCharacterState().selected));
        if (ctx === 'heat') return getHeatState().selected;
        if (ctx === 'armory') return Math.max(0, CONFIG.WEAPON_ORDER.indexOf(getEquippedWeapon()));
        if (ctx === 'records') return this.records ? this.records.tab : 0;
        return 0;
    }

    /**
     * D-pad / stick moves the ring (one step per press, repeating while held: see
     * gamepad.js NAV_REPEAT_*), A presses the focused item. A respects the same
     * 150 ms close lock as clicks, so the press that closed a panel can't reopen one.
     */
    navigateFocus() {
        const ctx = this.activeModal || 'main';
        const items = this.focusItems().filter((it) => it.obj && it.obj.active);
        if (!items.length) {
            this.focusRing.setVisible(false);
            return;
        }
        if (ctx !== this.focusCtx) {
            this.focusCtx = ctx;
            this.focusIndex = this.defaultFocus(ctx);
        }
        let step = 0;
        if (pads.navPressed('up') || pads.navPressed('left')) step -= 1;
        if (pads.navPressed('down') || pads.navPressed('right')) step += 1;
        this.focusIndex = Phaser.Math.Clamp(this.focusIndex, 0, items.length - 1);
        if (step) {
            this.focusIndex = (this.focusIndex + step + items.length) % items.length;
            this.focusMoves++;
        }
        if (ctx === 'main') this.mainFocus = this.focusIndex;
        const b = items[this.focusIndex].obj.getBounds();
        this.focusRing.setPosition(b.centerX, b.centerY).setSize(b.width + 10, b.height + 10).setVisible(true);
        if (pads.anyPressed('a') >= 0 && !this.pointerLocked() && !this.modalTransitioning) items[this.focusIndex].act();
    }

    unlockAudio() {
        audio.unlock();
    }

    // =====================================================================
    // Armory: unlock and equip weapons. Escape or a click outside the panel
    // closes it; everything it creates lives in one container.
    // =====================================================================

    /** True while any menu panel (Armory, Heat, Records, Guide) is open. */
    overlayOpen() {
        return this.activeModal !== null;
    }

    // =====================================================================
    // Modal state machine (Phase M). Every panel opens and closes through here:
    // the same target toggles it shut, another target closes the open one first
    // (same frame, closing is instant), and a request during a fade-in is ignored.
    // So two panels are never on screen together and a switch never leaves none.
    // =====================================================================

    /** 'armory' | 'heat' | 'records' | 'guide' for a panel hotkey, else null. ? uses event.key (any layout). */
    modalForKey(event, K) {
        if (event.key === '?' || event.keyCode === K.I) return 'guide';
        for (const [target, letter] of Object.entries(MODAL_KEYS)) {
            if (event.keyCode === K[letter]) return target;
        }
        return null;
    }

    openModal(target) {
        if (this.starting || this.modalTransitioning) return false;
        if (this.activeModal === target) {
            this.closeModal();
            return false;
        }
        if (this.activeModal !== null) this.closeModal();
        const ptr = this.input.activePointer;
        this.pointerReleasedSinceOpen = !(ptr && ptr.isDown);
        this.activeModal = target;
        this.modalTransitioning = true;
        const build = {
            armory: () => this.buildArmory(),
            heat: () => this.buildHeat(),
            records: () => this.buildRecords(),
            guide: () => this.buildGuide(),
            coop: () => this.buildCoop(),
            characters: () => this.buildCharacters(),
        }[target];
        build();
        return true;
    }

    /** Closes whichever panel is open (a no-op when none is). */
    closeModal() {
        const close = {
            armory: () => this.closeArmory(),
            heat: () => this.closeHeat(),
            records: () => this.closeRecords(),
            guide: () => this.closeGuide(),
            coop: () => this.closeCoop(),
            characters: () => this.closeCharacters(),
        }[this.activeModal];
        if (close) close();
    }

    /** Fades a new panel in; new open requests wait until it is fully shown. */
    fadeIn(c) {
        c.setAlpha(0);
        this.tweens.add({
            targets: c, alpha: 1, duration: MODAL_FADE_MS,
            onComplete: () => { if (c.active) this.modalTransitioning = false; },
        });
    }

    /** Every close path ends here: the state machine is free again. */
    modalClosed() {
        this.activeModal = null;
        this.modalTransitioning = false;
    }

    onPointerUp() {
        this.pointerReleasedSinceOpen = true;
    }

    openArmory() { return this.openModal('armory'); }
    openHeat() { return this.openModal('heat'); }
    openRecords() { return this.openModal('records'); }
    openGuide() { return this.openModal('guide'); }
    openCoop() { return this.openModal('coop'); }
    openCharacters() { return this.openModal('characters'); }

    buildArmory() {
        const c = this.add.container(0, 0).setDepth(100);
        const cy = CONFIG.ARENA_HEIGHT / 2;

        // Full-screen dim: a click on it (outside the panel) closes the Armory. The
        // click stops here, so it can't fall through to a button, the scene or a slash.
        const dim = this.add
            .rectangle(CX, cy, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x05070b, 0.8)
            .setInteractive();
        dim.on('pointerdown', (_p, _x, _y, event) => {
            if (event && event.stopPropagation) event.stopPropagation();
            this.closeArmory();
        });
        // The panel itself swallows clicks so they don't reach the dim.
        const panel = this.add
            .rectangle(CX, ARMORY_TOP + ARMORY_H / 2, ARMORY_W, ARMORY_H, 0x0a0c11, 0.97)
            .setStrokeStyle(2, 0x66e0ff)
            .setInteractive();
        const title = this.add
            .text(CX, ARMORY_TOP + 30, 'ARMORY', { ...MONO, fontSize: '30px', fontStyle: 'bold', color: '#66e0ff' })
            .setOrigin(0.5);
        const shards = this.add
            .text(CX + ARMORY_W / 2 - 24, ARMORY_TOP + 30, '', { ...MONO, fontSize: '16px', fontStyle: 'bold', color: '#ffdd66' })
            .setOrigin(1, 0.5);
        const hint = this.add
            .text(CX, ARMORY_TOP + ARMORY_H - 22, `1-${CONFIG.WEAPON_ORDER.length} or click a card to equip or unlock  ·  ESC or click outside to close`, {
                ...MONO, fontSize: '13px', color: '#7a8496',
            })
            .setOrigin(0.5);
        const msg = this.add
            .text(CX, ARMORY_TOP + ARMORY_H - 48, '', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: '#ff6677' })
            .setOrigin(0.5);
        c.add([dim, panel, title, shards, hint, msg]);

        const perRow = Math.min(ARMORY_PER_ROW, CONFIG.WEAPON_ORDER.length);
        const cards = CONFIG.WEAPON_ORDER.map((id, i) => {
            const w = CONFIG.WEAPONS[id];
            // Each row is centred on its own (the last row may be shorter).
            const row = Math.floor(i / perRow);
            const inRow = Math.min(perRow, CONFIG.WEAPON_ORDER.length - row * perRow);
            const rowW = inRow * CARD_W + (inRow - 1) * CARD_GAP;
            const x = CX - rowW / 2 + (i % perRow) * (CARD_W + CARD_GAP);
            const top = ARMORY_TOP + 64 + row * (CARD_H + 12);
            const accent = w.tint ?? 0xe0e6f0;
            const bg = this.add
                .rectangle(x, top, CARD_W, CARD_H, 0x11151d)
                .setOrigin(0)
                .setStrokeStyle(2, 0x2a3242)
                .setInteractive({ useHandCursor: true });
            const stripe = this.add.rectangle(x, top, CARD_W, 4, accent).setOrigin(0);
            const key = this.add.text(x + 16, top + 16, `[${i + 1}]`, { ...MONO, fontSize: '13px', color: '#8899aa' });
            const name = this.add.text(x + 16, top + (ARMORY_COMPACT ? 36 : 40), w.name, {
                ...MONO, fontSize: '20px', fontStyle: 'bold', color: `#${accent.toString(16).padStart(6, '0')}`,
            });
            const blurb = this.add.text(x + 16, top + 72, ARMORY_COMPACT ? '' : w.blurb, {
                ...MONO, fontSize: '13px', color: '#aab0bf', wordWrap: { width: CARD_W - 32, useAdvancedWrap: true },
            });
            const stats = this.add.text(x + 16, top + (ARMORY_COMPACT ? 64 : 112), weaponStats(w), {
                ...MONO, fontSize: ARMORY_COMPACT ? '12px' : '13px', color: '#c8d0de', lineSpacing: ARMORY_COMPACT ? 1 : 3,
            });
            const state = this.add
                .text(x + CARD_W / 2, top + CARD_H - 24, '', { ...MONO, fontSize: '15px', fontStyle: 'bold' })
                .setOrigin(0.5);
            const m = getMastery(id);
            const mastery = this.add.text(x + 16, top + CARD_H - 56, `MASTERY ${ROMAN[m.rank]}  ·  ${m.kills} kills`, {
                ...MONO, fontSize: '12px', color: '#8899aa',
            });
            bg.on('pointerover', () => bg.setStrokeStyle(2, accent));
            bg.on('pointerout', () => this.paintCard(this.armory && this.armory.cards[i]));
            bg.on('pointerdown', (p) => { if (!p.rightButtonDown()) this.selectWeapon(i); });
            c.add([bg, stripe, key, name, blurb, stats, mastery, state]);
            return { id, bg, state };
        });

        this.armory = { container: c, cards, shards, msg };
        this.fadeIn(c);
        this.refreshArmory();
    }

    paintCard(card) {
        if (!card || !card.bg.active) return;
        const equipped = getEquippedWeapon() === card.id;
        card.bg.setStrokeStyle(2, equipped ? 0x66ffaa : 0x2a3242);
    }

    refreshArmory() {
        const a = this.armory;
        if (!a) return;
        const owned = loadWeapons();
        const equipped = getEquippedWeapon();
        const shards = getShards();
        a.shards.setText(`◆ ${shards}`);
        for (const card of a.cards) {
            const w = CONFIG.WEAPONS[card.id];
            if (card.id === equipped) card.state.setText('EQUIPPED').setColor('#66ffaa');
            else if (owned[card.id]) card.state.setText('EQUIP').setColor('#e0e6f0');
            else card.state.setText(`UNLOCK  ◆ ${w.cost}`).setColor(shards >= w.cost ? '#ffdd66' : '#5a6272');
            this.paintCard(card);
        }
    }

    selectWeapon(index) {
        const a = this.armory;
        const id = CONFIG.WEAPON_ORDER[index];
        if (!a || !id) return;
        const w = CONFIG.WEAPONS[id];
        if (loadWeapons()[id]) {
            equipWeapon(id);
            audio.playSpawn();
            a.msg.setColor('#66ffaa').setText(`${w.name} equipped.`);
        } else {
            const result = unlockWeapon(id);
            if (result === 'unlocked') {
                audio.playChest();
                a.msg.setColor('#66ffaa').setText(`${w.name} unlocked and equipped.`);
            } else if (result === 'poor') {
                audio.playHurt();
                a.msg.setColor('#ff6677').setText(`${w.name}: ${unlockLabel('weapons', id)}`);
            } else {
                a.msg.setColor('#ff6677').setText('Could not save. Is storage blocked?');
            }
        }
        this.refreshArmory();
        this.refresh();
    }

    onArmoryKey(event, K) {
        const index = {
            [K.ONE]: 0, [K.NUMPAD_ONE]: 0,
            [K.TWO]: 1, [K.NUMPAD_TWO]: 1,
            [K.THREE]: 2, [K.NUMPAD_THREE]: 2,
            [K.FOUR]: 3, [K.NUMPAD_FOUR]: 3,
            [K.FIVE]: 4, [K.NUMPAD_FIVE]: 4,
            [K.SIX]: 5, [K.NUMPAD_SIX]: 5,
            [K.SEVEN]: 6, [K.NUMPAD_SEVEN]: 6,
        }[event.keyCode];
        if (index !== undefined) this.selectWeapon(index);
        else if (event.keyCode === K.ESC) this.closeArmory();
        else if (event.keyCode === K.M) audio.toggleMute();
    }

    /** True for ARMORY_CLOSE_LOCK_MS after the Armory closes: clicks on the menu are ignored. */
    pointerLocked() {
        return performance.now() < this.pointerLockUntil;
    }

    closeArmory() {
        const a = this.armory;
        if (!a) return;
        this.armory = null;
        this.tweens.killTweensOf(a.container);
        a.container.destroy(); // also removes every card's pointer listeners
        this.modalClosed();
        this.armCloseLock();
    }

    // =====================================================================
    // Shared panel guard (the Armory pattern). Every panel: (1) its dim and its
    // controls stop the pointer event, so a click never falls through to a menu
    // button, the scene or a slash; (2) closing arms a 150 ms lock on menu clicks
    // and on slash input (handed to the Player through the registry); (3) the
    // Player ignores a button still held from the menu until it is released.
    // =====================================================================

    /** Attack-input lockout: the closing click (or a held button) must not reach the next run as a slash. */
    armCloseLock() {
        this.pointerLockUntil = performance.now() + CONFIG.ARMORY_CLOSE_LOCK_MS;
        this.registry.set('attackLockUntil', this.pointerLockUntil);
        // Release-before-slash: a button held since the panel opened must come up first.
        if (!this.pointerReleasedSinceOpen) this.registry.set('requireRelease', true);
    }

    /** Dim + panel in one depth-100 container. A click on the dim closes; the panel swallows clicks. */
    buildPanel(w, h, accent, onClose) {
        const c = this.add.container(0, 0).setDepth(100);
        const cy = CONFIG.ARENA_HEIGHT / 2;
        const dim = this.add
            .rectangle(CX, cy, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x05070b, 0.8)
            .setInteractive();
        dim.on('pointerdown', (_p, _x, _y, event) => {
            stopEvent(event);
            onClose();
        });
        const panel = this.add
            .rectangle(CX, cy, w, h, 0x0a0c11, 0.97)
            .setStrokeStyle(2, accent)
            .setInteractive();
        panel.on('pointerdown', (_p, _x, _y, event) => stopEvent(event));
        c.add([dim, panel]);
        this.fadeIn(c);
        return c;
    }

    // =====================================================================
    // Heat (Phase K): pick 0-5 for the next run. Locked levels can't be picked.
    // =====================================================================

    buildHeat() {
        const accent = CONFIG.HEAT_COLOR;
        const c = this.buildPanel(HEAT_W, HEAT_H, accent, () => this.closeHeat());
        const left = CX - HEAT_ROW_W / 2;
        const title = this.add
            .text(CX, HEAT_TOP + 30, 'HEAT', { ...MONO, fontSize: '30px', fontStyle: 'bold', color: hex(accent) })
            .setOrigin(0.5);
        const sub = this.add
            .text(CX, HEAT_TOP + 62, 'Each level stacks every modifier below it. Clear wave 30 to unlock the next.', {
                ...MONO, fontSize: '13px', color: '#aab0bf',
            })
            .setOrigin(0.5);
        const msg = this.add
            .text(CX, HEAT_TOP + HEAT_H - 50, '', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: '#ff6677' })
            .setOrigin(0.5);
        const hint = this.add
            .text(CX, HEAT_TOP + HEAT_H - 22, '0-5 or click a level to select  ·  ESC or click outside to close', {
                ...MONO, fontSize: '13px', color: '#7a8496',
            })
            .setOrigin(0.5);
        c.add([title, sub, msg, hint]);

        const rows = [];
        for (let level = 0; level <= CONFIG.HEAT_MAX; level++) {
            const y = HEAT_TOP + 90 + level * (HEAT_ROW_H + HEAT_ROW_GAP);
            const def = CONFIG.HEAT_LEVELS.find((l) => l.level === level);
            const bg = this.add
                .rectangle(left, y, HEAT_ROW_W, HEAT_ROW_H, 0x11151d)
                .setOrigin(0)
                .setStrokeStyle(1, 0x2a3242)
                .setInteractive({ useHandCursor: true });
            const name = this.add.text(left + 16, y + 8, `[${level}]  HEAT ${level}  ·  ${def ? def.name : 'STANDARD'}`, {
                ...MONO, fontSize: '16px', fontStyle: 'bold', color: '#e0e6f0',
            });
            const desc = this.add.text(left + 16, y + 30, def ? def.desc : 'No modifiers', {
                ...MONO, fontSize: '12px', color: '#8899aa',
            });
            const bonus = this.add
                .text(left + HEAT_ROW_W - 150, y + HEAT_ROW_H / 2, `+${Math.round(CONFIG.HEAT_SHARD_BONUS * level * 100)}% SHARDS`, {
                    ...MONO, fontSize: '12px', color: '#66e0ff',
                })
                .setOrigin(1, 0.5);
            const state = this.add
                .text(left + HEAT_ROW_W - 16, y + HEAT_ROW_H / 2, '', { ...MONO, fontSize: '14px', fontStyle: 'bold' })
                .setOrigin(1, 0.5);
            bg.on('pointerover', () => bg.setStrokeStyle(1, accent));
            bg.on('pointerout', () => this.paintHeatRows());
            bg.on('pointerdown', (p, _x, _y, event) => {
                stopEvent(event);
                if (!p.rightButtonDown()) this.selectHeat(level);
            });
            c.add([bg, name, desc, bonus, state]);
            rows.push({ level, bg, name, state });
        }

        this.heatPanel = { container: c, rows, msg };
        this.paintHeatRows();
    }

    paintHeatRows() {
        const hp = this.heatPanel;
        if (!hp) return;
        const heat = getHeatState();
        for (const row of hp.rows) {
            if (!row.bg.active) continue;
            const locked = row.level > heat.unlocked;
            const selected = row.level === heat.selected;
            row.bg.setStrokeStyle(selected ? 2 : 1, selected ? CONFIG.HEAT_COLOR : 0x2a3242);
            row.bg.setFillStyle(selected ? 0x1d1610 : 0x11151d);
            row.name.setColor(locked ? '#5a6272' : '#e0e6f0');
            if (selected) row.state.setText('SELECTED').setColor(hex(CONFIG.HEAT_COLOR));
            else if (locked) row.state.setText('LOCKED').setColor('#5a6272');
            else row.state.setText('SELECT').setColor('#e0e6f0');
        }
    }

    /** Selects a Heat level. Returns the level, or null when it is locked. */
    selectHeat(level) {
        const hp = this.heatPanel;
        this.unlockAudio();
        const result = setSelectedHeat(level);
        if (hp) {
            if (result === null) {
                audio.playHurt();
                hp.msg.setColor('#ff6677').setText(`HEAT ${level} IS LOCKED  ·  clear wave 30 at Heat ${level - 1}`);
            } else {
                audio.playSpawn();
                const names = heatModifiers(result).active.map((l) => l.name).join(' + ');
                hp.msg.setColor(hex(CONFIG.HEAT_COLOR)).setText(result === 0 ? 'HEAT 0  ·  standard run' : `HEAT ${result}  ·  ${names}`);
            }
        }
        this.paintHeatRows();
        this.refresh();
        return result;
    }

    onHeatKey(event, K) {
        const digits = {
            [K.ZERO]: 0, [K.NUMPAD_ZERO]: 0, [K.ONE]: 1, [K.NUMPAD_ONE]: 1, [K.TWO]: 2, [K.NUMPAD_TWO]: 2,
            [K.THREE]: 3, [K.NUMPAD_THREE]: 3, [K.FOUR]: 4, [K.NUMPAD_FOUR]: 4, [K.FIVE]: 5, [K.NUMPAD_FIVE]: 5,
        };
        const level = digits[event.keyCode];
        if (level !== undefined) this.selectHeat(level);
        else if (event.keyCode === K.LEFT || event.keyCode === K.RIGHT) {
            const next = getHeatState().selected + (event.keyCode === K.RIGHT ? 1 : -1);
            if (next >= 0 && next <= CONFIG.HEAT_MAX) this.selectHeat(next);
        } else if (event.keyCode === K.ESC || event.keyCode === K.H) this.closeHeat();
        else if (event.keyCode === K.M) audio.toggleMute();
    }

    closeHeat() {
        const hp = this.heatPanel;
        if (!hp) return;
        this.heatPanel = null;
        this.tweens.killTweensOf(hp.container);
        hp.container.destroy();
        this.modalClosed();
        this.armCloseLock();
    }

    // =====================================================================
    // Records (Phase L): Achievements and Run Archive tabs. Same panel guard.
    // Each tab draws into its own child container, rebuilt on every switch.
    // =====================================================================

    buildRecords(tab = 0) {
        const c = this.buildPanel(REC_W, REC_H, REC_ACCENT, () => this.closeRecords());
        const left = CX - REC_W / 2;
        const title = this.add
            .text(CX, REC_TOP + 30, 'RECORDS', { ...MONO, fontSize: '30px', fontStyle: 'bold', color: hex(REC_ACCENT) })
            .setOrigin(0.5);
        const count = this.add
            .text(left + REC_W - 24, REC_TOP + 30, '', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: '#ffdd66' })
            .setOrigin(1, 0.5);
        const hint = this.add
            .text(CX, REC_TOP + REC_H - 22, '1 / 2 / 3 or TAB to switch tabs  ·  ESC or click outside to close', {
                ...MONO, fontSize: '13px', color: '#7a8496',
            })
            .setOrigin(0.5);
        c.add([title, count, hint]);

        const tabs = REC_TABS.map((label, i) => {
            const x = CX + (i - (REC_TABS.length - 1) / 2) * 280;
            const bg = this.add
                .rectangle(x, REC_TOP + 72, 264, 34, 0x11151d)
                .setStrokeStyle(1, 0x2a3242)
                .setInteractive({ useHandCursor: true });
            const text = this.add
                .text(x, REC_TOP + 72, `[${i + 1}] ${label}`, { ...MONO, fontSize: '14px', fontStyle: 'bold' })
                .setOrigin(0.5);
            bg.on('pointerdown', (p, _x, _y, event) => {
                stopEvent(event);
                if (!p.rightButtonDown()) this.showRecordsTab(i);
            });
            c.add([bg, text]);
            return { bg, text };
        });

        this.records = { container: c, tabs, count, body: null, tab: -1 };
        this.showRecordsTab(tab);
    }

    showRecordsTab(index) {
        const r = this.records;
        if (!r) return;
        this.unlockAudio();
        r.tab = index;
        if (r.body) r.body.destroy();
        r.body = this.add.container(0, 0);
        r.container.add(r.body);
        r.tabs.forEach((t, i) => {
            const on = i === index;
            t.bg.setStrokeStyle(on ? 2 : 1, on ? REC_ACCENT : 0x2a3242).setFillStyle(on ? 0x0f1d26 : 0x11151d);
            t.text.setColor(on ? hex(REC_ACCENT) : '#8899aa');
        });
        const list = achievementList();
        // Same intentional "/ 6" as the RECORDS button (see refresh()): optional
        // achievements are excluded to match the Phase L suite. The list below still shows all 8.
        const main = list.filter((a) => !a.def.optional);
        r.count.setText(`★ ${main.filter((a) => a.unlocked).length} / ${main.length}`);
        if (index === 0) this.drawAchievements(r.body, list);
        else if (index === 1) this.drawArchive(r.body);
        else {
            const left = CX - REC_W / 2 + 50;
            r.bestiary = drawBestiary(this, r.body, { left, top: REC_TOP + 100, width: REC_W - 100 });
            r.count.setText(`${r.bestiary.found} / ${r.bestiary.total} FOUND`);
        }
    }

    drawAchievements(body, list) {
        const left = CX - REC_W / 2 + 50;
        const w = REC_W - 100;
        const rowH = 52;
        list.forEach(({ def, unlocked, progress, goal }, i) => {
            const y = REC_TOP + 100 + i * (rowH + 4);
            const bg = this.add.rectangle(left, y, w, rowH, unlocked ? 0x0f1d26 : 0x11151d).setOrigin(0).setStrokeStyle(1, 0x2a3242);
            const stripe = this.add.rectangle(left, y, 4, rowH, unlocked ? REC_ACCENT : 0x2a3242).setOrigin(0);
            const name = this.add.text(left + 20, y + 7, def.title, {
                ...MONO, fontSize: '17px', fontStyle: 'bold', color: unlocked ? '#ffffff' : '#8899aa',
            });
            const desc = this.add.text(left + 20, y + 30, def.desc, { ...MONO, fontSize: '12px', color: '#8899aa' });
            const parts = [bg, stripe, name, desc];
            const rx = left + w - 20;
            if (unlocked) {
                parts.push(this.add.text(rx, y + rowH / 2, 'UNLOCKED', {
                    ...MONO, fontSize: '14px', fontStyle: 'bold', color: hex(REC_ACCENT),
                }).setOrigin(1, 0.5));
            } else if (progress !== null) {
                const barW = 180;
                parts.push(
                    this.add.text(rx, y + 15, `${progress} / ${goal}`, { ...MONO, fontSize: '13px', color: '#c8d0de' }).setOrigin(1, 0.5),
                    this.add.rectangle(rx - barW, y + 36, barW, 6, 0x222831).setOrigin(0, 0.5),
                    this.add.rectangle(rx - barW, y + 36, Math.max(1, barW * (progress / goal)), 6, REC_ACCENT).setOrigin(0, 0.5),
                );
            } else {
                parts.push(this.add.text(rx, y + rowH / 2, 'LOCKED', { ...MONO, fontSize: '14px', fontStyle: 'bold', color: '#5a6272' }).setOrigin(1, 0.5));
            }
            body.add(parts);
        });
    }

    drawArchive(body) {
        const left = CX - REC_W / 2 + 50;
        const career = getCareer();
        const heat = getHeatState();
        body.add(this.add.text(left, REC_TOP + 104, [
            `RUNS ${career.runs}`, `CLEARS ${career.victories}`, `TRUE ENDINGS ${career.trueEndings}`,
            `KILLS ${career.kills}`, `BEST HEAT CLEARED ${heat.bestCleared < 0 ? '—' : heat.bestCleared}`,
        ].join('   ·   '), { ...MONO, fontSize: '14px', fontStyle: 'bold', color: '#e0e6f0' }));

        // Weapon Mastery: one block per weapon.
        CONFIG.WEAPON_ORDER.forEach((id, i) => {
            const w = CONFIG.WEAPONS[id];
            const m = getMastery(id);
            const x = left + i * 316;
            const y = REC_TOP + 134;
            const accent = w.tint ?? 0xe0e6f0;
            body.add([
                this.add.rectangle(x, y, 300, 76, 0x11151d).setOrigin(0).setStrokeStyle(1, 0x2a3242),
                this.add.rectangle(x, y, 300, 3, accent).setOrigin(0),
                this.add.text(x + 14, y + 12, `${w.name}  ·  MASTERY ${ROMAN[m.rank]}`, {
                    ...MONO, fontSize: '14px', fontStyle: 'bold', color: hex(accent),
                }),
                this.add.text(x + 14, y + 34, `${m.kills} kills${m.next !== null ? `  ·  next at ${m.next}` : '  ·  maxed'}`, {
                    ...MONO, fontSize: '12px', color: '#c8d0de',
                }),
                this.add.text(x + 14, y + 52, `${m.clears} ${m.clears === 1 ? 'clear' : 'clears'}  ·  best Heat ${m.bestHeat < 0 ? '—' : m.bestHeat}`, {
                    ...MONO, fontSize: '12px', color: '#8899aa',
                }),
            ]);
        });

        const runs = getArchive();
        const top = REC_TOP + 232;
        body.add(this.add.text(left, top, archiveLine(['DATE', 'RESULT', 'WAVE', 'HEAT', 'TIME', 'KILLS', 'COMBO', 'SHARDS', 'WEAPON']), {
            ...MONO, fontSize: '14px', fontStyle: 'bold', color: '#7a8496',
        }));
        if (runs.length === 0) {
            body.add(this.add.text(left, top + 34, 'No runs archived yet. Finish a run and it is logged here.', {
                ...MONO, fontSize: '14px', color: '#8899aa',
            }));
            return;
        }
        runs.forEach((run, i) => {
            const result = run.trueEnding ? 'TRUE END' : run.result === 'victory' ? 'CLEAR' : 'DEFEAT';
            const color = run.trueEnding ? hex(REC_ACCENT) : run.result === 'victory' ? '#66ffaa' : '#c8d0de';
            body.add(this.add.text(left, top + 28 + i * 26, archiveLine([
                fmtDate(run.at), result, `${run.wave}/${CONFIG.WAVES.length}`, run.heat, fmtClock(run.timeMs),
                run.kills, `x${run.maxCombo}`, run.shards, CONFIG.WEAPONS[run.weapon].name,
            ]), { ...MONO, fontSize: '14px', color }));
        });
    }

    onRecordsKey(event, K) {
        if (event.keyCode === K.ONE || event.keyCode === K.NUMPAD_ONE) this.showRecordsTab(0);
        else if (event.keyCode === K.TWO || event.keyCode === K.NUMPAD_TWO) this.showRecordsTab(1);
        else if (event.keyCode === K.THREE || event.keyCode === K.NUMPAD_THREE) this.showRecordsTab(2);
        else if (event.keyCode === K.TAB) this.showRecordsTab((this.records.tab + 1) % REC_TABS.length);
        else if (event.keyCode === K.ESC || event.keyCode === K.T) this.closeRecords();
        else if (event.keyCode === K.M) audio.toggleMute();
    }

    closeRecords() {
        const r = this.records;
        if (!r) return;
        this.records = null;
        this.tweens.killTweensOf(r.container);
        r.container.destroy();
        this.modalClosed();
        this.armCloseLock();
    }

    // =====================================================================
    // Guide (Phase M): controls and the core loop. Same panel guard, plus a
    // close button that stops its click like every other control.
    // =====================================================================

    buildGuide() {
        const c = this.buildPanel(GUIDE_W, GUIDE_H, GUIDE_ACCENT, () => this.closeGuide());
        const left = CX - GUIDE_W / 2;
        const accent = hex(GUIDE_ACCENT);
        const parts = [
            this.add.text(CX, GUIDE_TOP + 32, 'GUIDE', { ...MONO, fontSize: '30px', fontStyle: 'bold', color: accent }).setOrigin(0.5),
            this.add.text(CX, GUIDE_TOP + GUIDE_H - 22, 'I / ? or ESC or click outside to close', {
                ...MONO, fontSize: '13px', color: '#7a8496',
            }).setOrigin(0.5),
        ];

        const closeBtn = this.add
            .rectangle(left + GUIDE_W - 30, GUIDE_TOP + 30, 36, 36, 0x11151d)
            .setStrokeStyle(1, GUIDE_ACCENT)
            .setInteractive({ useHandCursor: true });
        const closeX = this.add.text(left + GUIDE_W - 30, GUIDE_TOP + 30, '✕', { ...MONO, fontSize: '18px', color: accent }).setOrigin(0.5);
        closeBtn.on('pointerover', () => closeBtn.setFillStyle(0x1a2230));
        closeBtn.on('pointerout', () => closeBtn.setFillStyle(0x11151d));
        closeBtn.on('pointerdown', (_p, _x, _y, event) => {
            stopEvent(event);
            this.closeGuide();
        });
        parts.push(closeBtn, closeX);

        // Left column: controls in game and in the menu.
        const colL = left + 48;
        const head = (x, y, text) => this.add.text(x, y, text, { ...MONO, fontSize: '15px', fontStyle: 'bold', color: accent });
        parts.push(head(colL, GUIDE_TOP + 74, 'CONTROLS'));
        GUIDE_CONTROLS.forEach(([action, keys], i) => {
            const y = GUIDE_TOP + 104 + i * 26;
            parts.push(
                this.add.text(colL, y, action, { ...MONO, fontSize: '14px', color: '#aab0bf' }),
                this.add.text(colL + 200, y, keys, { ...MONO, fontSize: '14px', fontStyle: 'bold', color: '#e0e6f0' }),
            );
        });
        const menuTop = GUIDE_TOP + 104 + GUIDE_CONTROLS.length * 26 + 18;
        parts.push(head(colL, menuTop, 'MENU'));
        GUIDE_MENU_KEYS.forEach(([action, keys], i) => {
            const y = menuTop + 28 + i * 24;
            parts.push(
                this.add.text(colL, y, action, { ...MONO, fontSize: '14px', color: '#aab0bf' }),
                this.add.text(colL + 200, y, keys, { ...MONO, fontSize: '14px', fontStyle: 'bold', color: '#e0e6f0' }),
            );
        });

        // Right column: the core loop.
        const colR = CX + 30;
        parts.push(head(colR, GUIDE_TOP + 74, 'CORE LOOP'));
        let loopY = GUIDE_TOP + 104;
        for (const line of GUIDE_LOOP) {
            const t = this.add.text(colR, loopY, `·  ${line}`, {
                ...MONO, fontSize: '14px', color: '#c8d0de', wordWrap: { width: GUIDE_W / 2 - 80, useAdvancedWrap: true }, lineSpacing: 3,
            });
            parts.push(t);
            loopY += t.height + 12; // wrapped lines push the next item down
        }

        c.add(parts);
        this.guide = { container: c, closeBtn };
    }

    closeGuide() {
        const g = this.guide;
        if (!g) return;
        this.guide = null;
        this.tweens.killTweensOf(g.container);
        g.container.destroy();
        this.modalClosed();
        this.armCloseLock();
    }

    // =====================================================================
    // Characters (Phase S): pick who runs. Locked ones show how to earn them, or a
    // shard price. Stats and passives come straight from characters.js.
    // =====================================================================

    buildCharacters() {
        const c = this.buildPanel(CHAR_W, CHAR_H, CHAR_ACCENT, () => this.closeCharacters());
        const left = CX - CHAR_W / 2;
        const parts = [
            this.add.text(CX, CHAR_TOP + 30, 'CHARACTERS', { ...MONO, fontSize: '30px', fontStyle: 'bold', color: hex(CHAR_ACCENT) }).setOrigin(0.5),
            this.add.text(CX, CHAR_TOP + CHAR_H - 22, `${CHARACTER_ORDER.length > 9 ? '1-9, 0' : `1-${CHARACTER_ORDER.length}`} or click to pick, unlock or buy  ·  ESC, B or click outside to close`, {
                ...MONO, fontSize: '13px', color: '#7a8496',
            }).setOrigin(0.5),
        ];
        const shards = this.add.text(left + CHAR_W - 24, CHAR_TOP + 30, '', { ...MONO, fontSize: '16px', fontStyle: 'bold', color: '#ffdd66' }).setOrigin(1, 0.5);
        const msg = this.add.text(CX, CHAR_TOP + CHAR_H - 48, '', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: '#ff6677' }).setOrigin(0.5);
        parts.push(shards, msg);
        const perRow = Math.min(CHAR_PER_ROW, CHARACTER_ORDER.length);
        const totalW = perRow * CHAR_CARD_W + (perRow - 1) * CHAR_GAP;
        const compact = CHAR_ROWS > 1;
        const cards = CHARACTER_ORDER.map((id, i) => {
            const ch = CHARACTERS[id];
            const x = CX - totalW / 2 + (i % perRow) * (CHAR_CARD_W + CHAR_GAP);
            const top = CHAR_TOP + 62 + Math.floor(i / perRow) * (CHAR_CARD_H + 12);
            const bg = this.add.rectangle(x, top, CHAR_CARD_W, CHAR_CARD_H, 0x11151d).setOrigin(0).setStrokeStyle(2, 0x2a3242)
                .setInteractive({ useHandCursor: true });
            const stripe = this.add.rectangle(x, top, CHAR_CARD_W, 4, ch.color).setOrigin(0);
            const name = this.add.text(x + 14, top + (compact ? 12 : 16), `[${i + 1}] ${ch.name}`, { ...MONO, fontSize: compact ? '17px' : '19px', fontStyle: 'bold', color: hex(ch.color) });
            // Every hero has a preview (top right): its own sheet, or the tinted kit strip.
            const look = heroPreview(id);
            const hasArt = !!(look && this.anims.exists(look.anim));
            const blurb = this.add.text(x + 14, top + (compact ? 38 : 48), ch.blurb, {
                ...MONO, fontSize: compact ? '11px' : '12px', color: '#aab0bf', wordWrap: { width: CHAR_CARD_W - 28 - (hasArt ? 44 : 0), useAdvancedWrap: true },
            });
            const stats = this.add.text(x + 14, top + (compact ? 90 : 96), characterStatLines(id).join('\n'), { ...MONO, fontSize: compact ? '10px' : '12px', color: '#c8d0de', lineSpacing: compact ? 1 : 3 });
            const passive = this.add.text(x + 14, top + (compact ? 182 : 186), ch.passiveText, {
                ...MONO, fontSize: compact ? '10px' : '11px', color: '#9fffe0', wordWrap: { width: CHAR_CARD_W - 28, useAdvancedWrap: true }, lineSpacing: compact ? 1 : 2,
            });
            // The hero's idle animation in the card's corner (the preview).
            const preview = hasArt
                ? this.add.sprite(x + CHAR_CARD_W - 30, top + (compact ? 64 : 78), look.texture).setOrigin(0.5, 1).setScale(2).play(look.anim)
                : null;
            if (preview && look.tint !== null) preview.setTint(look.tint);
            const how = this.add.text(x + CHAR_CARD_W / 2, top + CHAR_CARD_H - 52, '', { ...MONO, fontSize: '11px', color: '#7a8496', align: 'center' }).setOrigin(0.5);
            const state = this.add.text(x + CHAR_CARD_W / 2, top + CHAR_CARD_H - 24, '', { ...MONO, fontSize: '15px', fontStyle: 'bold' }).setOrigin(0.5);
            bg.on('pointerdown', (p, _x, _y, event) => {
                stopEvent(event);
                if (!p.rightButtonDown()) this.pickCharacter(i);
            });
            parts.push(bg, stripe, name, blurb, stats, passive, how, state);
            if (preview) parts.push(preview);
            return { id, bg, how, state, preview };
        });
        c.add(parts);
        this.charPanel = { container: c, cards, shards, msg };
        this.refreshCharacters();
    }

    refreshCharacters() {
        const cp = this.charPanel;
        if (!cp) return;
        const st = getCharacterState();
        cp.shards.setText(`◆ ${st.shards}`);
        for (const card of cp.cards) {
            const ch = CHARACTERS[card.id];
            const owned = ownsCharacter(card.id, st);
            const selected = st.selected === card.id;
            card.bg.setStrokeStyle(2, selected ? 0x66ffaa : 0x2a3242);
            if (selected) card.state.setText('SELECTED').setColor('#66ffaa');
            else if (owned) card.state.setText('SELECT').setColor('#e0e6f0');
            else if (characterEarned(card.id, st)) card.state.setText('UNLOCK').setColor('#ffdd66');
            else card.state.setText(`BUY  ◆ ${ch.unlock.shards}`).setColor(st.shards >= ch.unlock.shards ? '#ffdd66' : '#5a6272');
            card.how.setText(owned ? '' : unlockLabel('characters', card.id));
        }
    }

    /** Select an owned character, or unlock / buy a locked one (then select it). */
    pickCharacter(index) {
        const cp = this.charPanel;
        const id = CHARACTER_ORDER[index];
        if (!cp || !id) return;
        this.unlockAudio();
        const ch = CHARACTERS[id];
        const got = acquireCharacter(id);
        if (got === 'poor') {
            audio.playHurt();
            cp.msg.setColor('#ff6677').setText(`${ch.name}: ${unlockLabel('characters', id)}`);
        } else {
            selectCharacter(id);
            if (got === 'bought') {
                audio.playChest();
                cp.msg.setColor('#66ffaa').setText(`${ch.name} unlocked for ◆ ${ch.unlock.shards}.`);
            } else if (got === 'earned') {
                audio.playChest();
                cp.msg.setColor('#66ffaa').setText(`${ch.name} unlocked.`);
            } else {
                audio.playSpawn();
                cp.msg.setColor('#66ffaa').setText(`${ch.name} selected.`);
            }
        }
        this.refreshCharacters();
        this.refresh();
    }

    closeCharacters() {
        const cp = this.charPanel;
        if (!cp) return;
        this.charPanel = null;
        this.tweens.killTweensOf(cp.container);
        cp.container.destroy();
        this.modalClosed();
        this.armCloseLock();
    }

    // =====================================================================
    // Co-op lobby (Phase O). Player 1: keyboard + mouse (+ any other controller).
    // Player 2: the controller that presses A here. Same panel guard as the others.
    // =====================================================================

   buildCoop() {
        this.coopP2 = null;
        this.coopP2Hero = null;
        this.coopNetStatus = '';
        const accent = hex(COOP_ACCENT);
        const c = this.buildPanel(COOP_W, COOP_H + 56, COOP_ACCENT, () => this.closeCoop());
        const top = COOP_TOP - 28;

        const parts = [
            this.add.text(CX, top + 30, 'CO-OP LOBBY', { ...MONO, fontSize: '30px', fontStyle: 'bold', color: accent }).setOrigin(0.5),
            this.add.text(CX, top + 62, 'Controller (same screen) OR 2 Phones (same Wi-Fi / Online).', {
                ...MONO, fontSize: '13px', color: '#aab0bf',
            }).setOrigin(0.5),
            this.add.text(CX, top + COOP_H + 34, 'A on controller joins  ·  or HOST / JOIN with 2 phones  ·  ESC closes', {
                ...MONO, fontSize: '13px', color: '#7a8496',
            }).setOrigin(0.5),
        ];

        const slot = (x, color, title) => {
            const bg = this.add.rectangle(x, top + 92, 360, 160, 0x11151d).setOrigin(0).setStrokeStyle(2, color);
            const head = this.add.text(x + 20, top + 108, title, { ...MONO, fontSize: '20px', fontStyle: 'bold', color: hex(color) });
            const line = this.add.text(x + 20, top + 146, '', {
                ...MONO, fontSize: '15px', color: '#e0e6f0', wordWrap: { width: 320, useAdvancedWrap: true },
            });
            const sub = this.add.text(x + 20, top + 208, '', { ...MONO, fontSize: '13px', color: '#8899aa' });
            parts.push(bg, head, line, sub);
            return { bg, line, sub };
        };
        const p1 = slot(CX - 380, 0x66e0ff, 'PLAYER 1');
        const p2 = slot(CX + 20, COOP_ACCENT, 'PLAYER 2');

        // 2-Phone Wi-Fi / Online buttons
        const netY = top + 286;
        const hostBtn = this.add.rectangle(CX - 170, netY, 300, 42, 0x11151d)
            .setStrokeStyle(2, 0x66e0ff).setInteractive({ useHandCursor: true });
        const hostLbl = this.add.text(CX - 170, netY, 'HOST ROOM (2 PHONES)', {
            ...MONO, fontSize: '15px', fontStyle: 'bold', color: '#66e0ff',
        }).setOrigin(0.5);
        hostBtn.on('pointerdown', (ptr, _x, _y, event) => {
            stopEvent(event);
            if (ptr.rightButtonDown()) return;
            coopNet.host();
            this.coopNetStatus = "Opening room...";
            this.refreshCoop();
        });

        const joinBtn = this.add.rectangle(CX + 170, netY, 300, 42, 0x11151d)
            .setStrokeStyle(2, 0x66ffaa).setInteractive({ useHandCursor: true });
        const joinLbl = this.add.text(CX + 170, netY, 'JOIN ROOM (2 PHONES)', {
            ...MONO, fontSize: '15px', fontStyle: 'bold', color: '#66ffaa',
        }).setOrigin(0.5);
        joinBtn.on('pointerdown', (ptr, _x, _y, event) => {
            stopEvent(event);
            if (ptr.rightButtonDown()) return;
            const code = window.prompt('Enter 4-character Room Code:');
            if (!code) return;
            this.coopNetStatus = `Joining ${code.toUpperCase()}...`;
            coopNet.join(code);
            this.refreshCoop();
        });

        const netInfo = this.add.text(CX, netY + 38, '', {
            ...MONO, fontSize: '16px', fontStyle: 'bold', color: '#ffdd66',
        }).setOrigin(0.5);

        // PeerJS events
        coopNet.on('ready', ({ code }) => {
            this.coopNetStatus = `ROOM CODE: ${code}  ·  Enter this on Phone 2`;
            this.refreshCoop();
        });
        coopNet.on('connected', ({ role, code }) => {
            audio.playSpawn();
            this.coopNetStatus = role === 'host'
                ? `PHONE 2 CONNECTED (${code}) ✓  ·  Press START CO-OP`
                : `CONNECTED TO HOST (${code}) ✓  ·  Waiting for Host to start...`;
            this.refreshCoop();
        });
        coopNet.on('start', (d) => {
            if (coopNet.role === 'guest' && !this.starting) {
                // The Host's loadout and P2 hero, so both phones build the same run.
                this.registry.set('coop', { remote: 'guest', roomCode: coopNet.roomCode, runConfig: d.runConfig, p2Character: d.p2Character });
                this.startMission(true);
            }
        });
        coopNet.on('error', (msg) => {
            this.coopNetStatus = `Error: ${msg}`;
            this.refreshCoop();
        });
        coopNet.on('disconnected', () => {
            this.coopNetStatus = 'Phone disconnected.';
            this.refreshCoop();
        });

        const startBtn = this.add
            .rectangle(CX, top + 384, 300, 48, 0x11151d)
            .setStrokeStyle(2, COOP_ACCENT)
            .setInteractive({ useHandCursor: true });
        const startLabel = this.add.text(CX, top + 384, 'START CO-OP', { ...MONO, fontSize: '20px', fontStyle: 'bold' }).setOrigin(0.5);
        startBtn.on('pointerdown', (ptr, _x, _y, event) => {
            stopEvent(event);
            if (!ptr.rightButtonDown()) this.startCoop();
        });
        parts.push(hostBtn, hostLbl, joinBtn, joinLbl, netInfo, startBtn, startLabel);

        c.add(parts);
        this.coopPanel = { container: c, p1, p2, netInfo, startBtn, startLabel };
        this.refreshCoop();
    }

    /** Redraws the lobby from live controllers or 2-phone WebRTC connection. */
    refreshCoop() {
        const cp = this.coopPanel;
        if (!cp) return;
        if (this.coopP2 !== null && !pads.indices().includes(this.coopP2)) this.coopP2 = null;
        const others = pads.indices().filter((i) => i !== this.coopP2).map((i) => pads.label(i));
        cp.p1.line.setText(coopNet.role === 'host' ? 'Host (This Device)' : 'Keyboard / Touch');
        cp.p1.sub.setText(others.length ? `+ ${others.join(', ')}` : 'or a controller');

        const remoteReady = coopNet.connected && coopNet.role === 'host';
        const joined = this.coopP2 !== null || remoteReady;

        if (remoteReady) {
            cp.p2.line.setText('PHONE 2 (Wi-Fi / Online)  ✓').setColor('#66ffaa');
            cp.p2.sub.setText(`ROOM ${coopNet.roomCode}  ·  Ready`);
        } else if (this.coopP2 !== null) {
            cp.p2.line.setText(`${pads.label(this.coopP2)}  ✓`).setColor('#66ffaa');
            const hero = this.coopP2Hero ? CHARACTERS[this.coopP2Hero].name : `${CHARACTERS[getCharacterState().selected].name} (same as P1)`;
            cp.p2.sub.setText(`HERO  ◀ ${hero} ▶   ·   B on it to leave`);
        } else if (coopNet.connected && coopNet.role === 'guest') {
            cp.p2.line.setText('THIS PHONE (Guest)  ✓').setColor('#66ffaa');
            cp.p2.sub.setText('Waiting for Host to press START');
        } else if (pads.count() === 0) {
            cp.p2.line.setText('Tap HOST or JOIN below for 2 phones, or plug a controller.').setColor('#aab0bf');
            cp.p2.sub.setText('');
        } else {
            const blink = Math.floor(performance.now() / 450) % 2 === 0;
            cp.p2.line.setText('Press A on controller, or use 2-Phone buttons below').setColor(blink ? '#ffdd66' : '#aab0bf');
            cp.p2.sub.setText('');
        }

        if (cp.netInfo) cp.netInfo.setText(this.coopNetStatus || '');
        cp.startLabel.setColor(joined ? hex(COOP_ACCENT) : '#5a6272');
        cp.startBtn.setStrokeStyle(2, joined ? COOP_ACCENT : 0x2a3242);
    }

    /** Player 2's hero in the lobby: steps through the owned heroes (and back to "same as P1"). */
    cycleCoopHero(step) {
        const st = getCharacterState();
        const owned = CHARACTER_ORDER.filter((id) => ownsCharacter(id, st));
        const list = [null, ...owned];
        const i = list.indexOf(this.coopP2Hero);
        this.coopP2Hero = list[(i + step + list.length) % list.length];
        audio.playSpawn();
        this.refreshCoop();
    }

    /** Starts the co-op run once Player 2 has joined (controller or 2nd phone). */
    startCoop() {
        if (this.starting) return false;
        if (coopNet.connected && coopNet.role === 'host') {
            this.registry.set('coop', { remote: 'host', roomCode: coopNet.roomCode, p2Character: this.coopP2Hero || undefined });
            coopNet.sendStart({ runConfig: resolveRunConfig(getLoadout()), p2Character: this.coopP2Hero || undefined });
            this.startMission(true);
            return true;
        }
        if (this.coopP2 === null) return false;
        this.registry.set('coop', this.coopP2Hero ? { p2Pad: this.coopP2, p2Character: this.coopP2Hero } : { p2Pad: this.coopP2 });
        this.startMission(true);
        return true;
    }

    closeCoop() {
        const cp = this.coopPanel;
        if (!cp) return;
        if (!this.starting) coopNet.disconnect();
        this.coopPanel = null;
        this.tweens.killTweensOf(cp.container);
        cp.container.destroy();
        this.modalClosed();
        this.armCloseLock();
    }

    // scene.start() shuts this scene down (cleanup below runs on 'shutdown').
    // A solo start clears any co-op setup left from an earlier run and opens the
    // Loadout screen (Phase 2), which starts the Game. Co-op goes straight in with
    // the saved loadout (the lobby already is its pre-run screen).
    startMission(coop = false) {
        if (this.starting) return;
        this.starting = true;
        if (!coop) this.registry.remove('coop');
        this.registry.remove('runConfig'); // the next run is built fresh from the picks
        if (coop) startNewRun(); // a fresh runSeed (src/runState.js); solo: Loadout's deploy starts it, so a shared seed isn't spent twice
        this.scene.start(coop ? 'Game' : 'Loadout');
    }

    cleanup() {
        this.closeArmory();
        this.closeHeat();
        this.closeRecords();
        this.closeGuide();
        this.closeCoop();
        this.closeCharacters();
        this.input.keyboard.off('keydown', this.onKey, this);
        this.input.off('pointerdown', this.unlockAudio, this);
        this.input.off('pointerup', this.onPointerUp, this);
        this.rows = [];
    }
}
