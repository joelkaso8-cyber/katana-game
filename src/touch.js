// Touch controls (Phase N): on-screen buttons for phones and tablets, drawn with
// Phaser shapes in the UI scene. They only appear on touch devices (or with
// ?touch=1), and only while the run is live: dialogue, cards and end cards hide
// them. Every frame, each held pointer is matched against the button circles, so
// several fingers work at once (move + jump + slash) and a finger can slide from
// one button to the next. The result goes to Player.touch, which the Player reads
// next to the keyboard; in touch mode the Player ignores mouse-style pointer input,
// so pressing a button never also slashes or turns the hero.
import { CONFIG } from './config.js';

const MONO = { fontFamily: CONFIG.UI_FONT };
const HIT_SCALE = 1.15; // a little forgiving around each circle
const DEPTH = 900;
export const TOUCH_IDLE_MS = 4000; // no touch this long: the buttons fade
export const TOUCH_IDLE_ALPHA = 0.35;      // over the arena and HUD, under the radar (950) and toasts (1000)

// Game-space layout (1280 x 720): movement on the left, actions on the right.
export const TOUCH_BUTTONS = [
    { id: 'left',   label: '◀',     x: 110,  y: 610, r: 62, color: 0x66e0ff },
    { id: 'right',  label: '▶',     x: 260,  y: 610, r: 62, color: 0x66e0ff },
    { id: 'down',   label: '▼',     x: 185,  y: 486, r: 40, color: 0x66e0ff },
    { id: 'jump',   label: 'JUMP',  x: 1172, y: 604, r: 66, color: 0x66e0ff },
    { id: 'slash',  label: 'SLASH', x: 1018, y: 640, r: 58, color: 0xffdd66 },
    { id: 'dash',   label: 'DASH',  x: 1036, y: 500, r: 46, color: 0xb46aff },
    { id: 'slowmo', label: 'SLOW',  x: 1170, y: 448, r: 44, color: 0x66ff88 },
    { id: 'ability', label: 'ABILITY', x: 880, y: 560, r: 44, color: 0xff66d2 },
];

/** An all-false input state (what the Player sees with no finger down). */
export function emptyTouchState() {
    return { left: false, right: false, down: false, jump: false, slash: false, dash: false, slowmo: false, ability: false };
}

function urlFlag() {
    try {
        return new URLSearchParams(window.location.search).get('touch');
    } catch (_) {
        return null;
    }
}

/** True on a touch-first device (coarse pointer + touch points). */
export function touchDeviceDetected() {
    try {
        return navigator.maxTouchPoints > 0 && window.matchMedia('(pointer: coarse)').matches;
    } catch (_) {
        return false;
    }
}

/** ?touch=1 forces the controls on (desktop testing), ?touch=0 off; otherwise auto-detect. */
export function touchControlsEnabled() {
    const flag = urlFlag();
    if (flag === '1') return true;
    if (flag === '0') return false;
    return touchDeviceDetected();
}

/**
 * Best effort on a real phone: fullscreen, then lock to landscape. Must run inside
 * a tap's pointerup (browsers only allow it from a user gesture). Every failure is
 * swallowed: browsers without the API just keep the normal page.
 */
export function requestLandscapeFullscreen() {
    try {
        const el = document.documentElement;
        if (document.fullscreenElement || !el.requestFullscreen) return;
        el.requestFullscreen({ navigationUI: 'hide' })
            .then(() => (screen.orientation && screen.orientation.lock ? screen.orientation.lock('landscape') : null))
            .catch(() => {});
    } catch (_) { /* not supported */ }
}

export class TouchControls {
    /** @param {Phaser.Scene} ui the UI scene (pinned HUD); @param gameScene the Game scene */
    constructor(ui, gameScene) {
        this.ui = ui;
        this.game = gameScene;
        this.state = emptyTouchState();
        this.buttons = TOUCH_BUTTONS.map((def) => {
            const ring = ui.add
                .circle(def.x, def.y, def.r, 0x0d0f14, 0.35)
                .setStrokeStyle(2, def.color, 0.6)
                .setDepth(DEPTH);
            const label = ui.add
                .text(def.x, def.y, def.label, {
                    ...MONO, fontSize: def.label.length > 1 ? '15px' : '26px', fontStyle: 'bold', color: '#e0e6f0',
                })
                .setOrigin(0.5)
                .setAlpha(0.8)
                .setDepth(DEPTH + 1);
            return { ...def, ring, label, pressed: false };
        });

        // SKIP for skippable dialogue (the keyboard uses TAB). It is interactive, so the
        // dialogue's own tap-to-advance ignores taps on it.
        this.skipBtn = ui.add
            .rectangle(1160, 458, 132, 44, 0x0d0f14, 0.8)
            .setStrokeStyle(2, 0x66e0ff, 0.8)
            .setDepth(DEPTH + 60)
            .setInteractive();
        this.skipLabel = ui.add
            .text(1160, 458, 'SKIP ▸▸', { ...MONO, fontSize: '16px', fontStyle: 'bold', color: '#66e0ff' })
            .setOrigin(0.5)
            .setDepth(DEPTH + 61);
        this.skipBtn.on('pointerdown', () => {
            if (ui.dialogueVisible && ui.lineSkippable) ui.onSkipKey(null);
        });
        // Taps shorter than a frame: pointerdown positions are latched until the next update.
        this.taps = [];
        this.lastTouchAt = performance.now();
        this.faded = false;
        ui.input.on('pointerdown', this.onPointerDown, this);
        this.visible = true;
        this.setVisible(false);
        this.setSkipVisible(false);
    }

    setVisible(on) {
        if (this.visible === on) return;
        this.visible = on;
        for (const b of this.buttons) {
            b.ring.setVisible(on);
            b.label.setVisible(on);
        }
    }

    setSkipVisible(on) {
        this.skipBtn.setVisible(on);
        this.skipLabel.setVisible(on);
        if (this.skipBtn.input) this.skipBtn.input.enabled = on;
    }

    onPointerDown(ptr) {
        if (ptr) this.taps.push({ x: ptr.x, y: ptr.y });
        this.lastTouchAt = performance.now(); // any touch wakes the faded buttons
    }

    /** True while the run is live (not dialogue, cards, game over or victory). */
    live() {
        const g = this.game;
        return !!(g && g.player && !g.isRunPaused() && !g.gameOver && !g.victory);
    }

    /** Runs every UI frame: reads every held pointer and hands the result to the Player. */
    update() {
        const live = this.live();
        this.setVisible(live);
        this.setSkipVisible(!!(this.ui.dialogueVisible && this.ui.lineSkippable));

        const next = emptyTouchState();
        if (live) {
            const points = this.taps.slice();
            for (const ptr of this.ui.input.manager.pointers) {
                if (ptr && ptr.isDown) points.push({ x: ptr.x, y: ptr.y });
            }
            for (const pt of points) {
                for (const b of this.buttons) {
                    if (Math.hypot(pt.x - b.x, pt.y - b.y) <= b.r * HIT_SCALE) next[b.id] = true;
                }
            }
        }
        this.taps.length = 0;
        if (Object.values(next).some(Boolean)) {
            this.lastTouchAt = performance.now();
        }
        const faded = live && performance.now() - this.lastTouchAt > TOUCH_IDLE_MS;
        if (faded !== this.faded) {
            this.faded = faded;
            for (const b of this.buttons) {
                b.ring.setAlpha(faded ? TOUCH_IDLE_ALPHA : 1);
                b.label.setAlpha((faded ? TOUCH_IDLE_ALPHA : 1) * (b.pressed ? 1 : 0.8));
            }
        }
        for (const b of this.buttons) {
            const on = next[b.id];
            if (on === b.pressed) continue;
            b.pressed = on;
            b.ring.setFillStyle(on ? b.color : 0x0d0f14, on ? 0.45 : 0.35).setStrokeStyle(on ? 3 : 2, b.color, on ? 1 : 0.6);
            b.label.setAlpha(on ? 1 : 0.8);
        }
        this.state = next;
        if (this.game && this.game.player) Object.assign(this.game.player.touch, next);
    }

    destroy() {
        this.ui.input.off('pointerdown', this.onPointerDown, this);
        if (this.game && this.game.player) Object.assign(this.game.player.touch, emptyTouchState());
        for (const b of this.buttons) {
            b.ring.destroy();
            b.label.destroy();
        }
        this.skipBtn.destroy();
        this.skipLabel.destroy();
        this.buttons = [];
    }
}
