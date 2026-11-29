// Neon Sovereign touch controls, drawn in the HUD scene: a floating virtual thumbstick on the
// left half of the screen and SLASH / DASH / PARRY / SLOW / ABILITY buttons on the right, plus a small
// pause button. Positions keep clear of the phone's safe-area insets (notch, home bar).
// On by Settings 'Touch Controls': On, Off, or Auto (= touch-first device or ?touch=1, the
// campaign's touchControlsEnabled()). Several fingers work at once (input.activePointers 4).
import { touchControlsEnabled } from '../touch.js';
import { SOV } from '../data/sovereign.js';

const W = SOV.VIEW_W;
const H = SOV.VIEW_H;
const STICK_R = 70;

/** Safe-area insets in game pixels (FIT scale), read from CSS env() via a probe element. */
export function safeAreaInsets(scale = 1) {
    try {
        const d = document.createElement('div');
        d.style.cssText = 'position:fixed;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);visibility:hidden';
        document.body.appendChild(d);
        const cs = getComputedStyle(d);
        const r = { top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0, bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0 };
        d.remove();
        for (const k of Object.keys(r)) r[k] /= scale || 1;
        return r;
    } catch (_) {
        return { top: 0, right: 0, bottom: 0, left: 0 };
    }
}

export function touchWanted(settings) {
    const v = settings ? settings.get('touch') : 'Auto';
    return v === 'On' || (v === 'Auto' && touchControlsEnabled());
}

export class TouchControls {
    constructor(hud, game) {
        this.hud = hud;
        this.game = game;
        this.active = true;
        this.stick = null;          // { id, bx, by, x, y }
        const scale = hud.scale.displayScale ? 1 / hud.scale.displayScale.x : 1;
        const inset = safeAreaInsets(scale);
        const pad = 24;
        const rx = W - pad - inset.right;
        const by = H - pad - inset.bottom;
        this.buttons = [
            { id: 'attack', label: 'SLASH', x: rx - 70, y: by - 70, r: 62, color: 0xffdd66 },
            { id: 'dash', label: 'DASH', x: rx - 200, y: by - 52, r: 50, color: 0xb46aff },
            { id: 'parry', label: 'PARRY', x: rx - 60, y: by - 200, r: 46, color: 0x66e0ff },
            { id: 'slowmo', label: 'SLOW', x: rx - 180, y: by - 170, r: 42, color: 0x66ff88 },
            { id: 'ability', label: 'ABILITY', x: rx - 300, y: by - 150, r: 40, color: 0xff2a6d },
            { id: 'pause', label: 'II', x: rx - 24, y: 150 + inset.top, r: 24, color: 0x7a8496 },
        ];
        this.leftLimit = W / 2;
        this.held = new Map();      // pointer id -> button id
        this.g = hud.add.graphics().setDepth(70);
        this.labels = this.buttons.map((b) => hud.add.text(b.x, b.y, b.label, {
            fontFamily: SOV.FONT, fontSize: b.r > 30 ? '15px' : '13px', fontStyle: 'bold', color: '#ffffff',
        }).setOrigin(0.5).setDepth(71).setAlpha(0.85));
        hud.input.on('pointerdown', this.onDown, this);
        hud.input.on('pointermove', this.onMove, this);
        hud.input.on('pointerup', this.onUp, this);
        hud.input.on('pointerupoutside', this.onUp, this);
    }

    destroy() {
        const i = this.hud.input;
        i.off('pointerdown', this.onDown, this);
        i.off('pointermove', this.onMove, this);
        i.off('pointerup', this.onUp, this);
        i.off('pointerupoutside', this.onUp, this);
        this.g.destroy();
        for (const l of this.labels) l.destroy();
        this.active = false;
    }

    buttonAt(x, y) {
        return this.buttons.find((b) => (x - b.x) ** 2 + (y - b.y) ** 2 <= (b.r * 1.15) ** 2) || null;
    }

    onDown(p) {
        if (this.hud.overlay) return; // cards and pause take taps themselves
        const b = this.buttonAt(p.x, p.y);
        const input = this.game.input_;
        if (b) {
            this.held.set(p.id, b.id);
            if (b.id === 'slowmo') input.press('slowmoDown');
            else input.press(b.id);
            return;
        }
        if (p.x < this.leftLimit && !this.stick) this.stick = { id: p.id, bx: p.x, by: p.y, x: p.x, y: p.y };
    }

    onMove(p) {
        if (this.stick && p.id === this.stick.id) { this.stick.x = p.x; this.stick.y = p.y; }
    }

    onUp(p) {
        if (this.stick && p.id === this.stick.id) this.stick = null;
        const id = this.held.get(p.id);
        if (id === 'slowmo') this.game.input_.press('slowmoUp');
        this.held.delete(p.id);
    }

    /** Thumbstick vector, length 0..1. */
    vector() {
        const s = this.stick;
        if (!s) return { x: 0, y: 0 };
        const dx = s.x - s.bx;
        const dy = s.y - s.by;
        const d = Math.hypot(dx, dy);
        if (d < 8) return { x: 0, y: 0 };
        const k = Math.min(1, d / STICK_R) / d;
        return { x: dx * k, y: dy * k };
    }

    draw() {
        const g = this.g;
        g.clear();
        const hide = !!this.hud.overlay;
        for (const l of this.labels) l.setVisible(!hide);
        if (hide) return;
        for (const b of this.buttons) {
            const down = [...this.held.values()].includes(b.id);
            g.fillStyle(b.color, down ? 0.45 : 0.16).fillCircle(b.x, b.y, b.r);
            g.lineStyle(3, b.color, 0.85).strokeCircle(b.x, b.y, b.r);
        }
        if (this.stick) {
            const v = this.vector();
            g.lineStyle(3, 0x66e0ff, 0.6).strokeCircle(this.stick.bx, this.stick.by, STICK_R);
            g.fillStyle(0x66e0ff, 0.5).fillCircle(this.stick.bx + v.x * STICK_R, this.stick.by + v.y * STICK_R, 28);
        }
    }
}
