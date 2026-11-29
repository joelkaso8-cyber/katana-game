// Neon Sovereign input: keyboard + mouse, touch (TouchControls) and controllers folded into
// one move vector, one aim point and a set of actions.
//
// Combat actions (attack, dash, parry) go into a 120 ms buffer: a press during HITSTOP (or
// one frame before a cooldown ends) waits there and runs as soon as the scene can act,
// unless it is older than INPUT_BUFFER_MS by then. Menu-style actions (pause, restart,
// reroll, card picks, slow-mo) are emitted at once as 'input:<name>' scene events.
//
// Desktop: WASD / arrows move, Space or left click slash, Shift or right click dash, E parry,
// F ability, Q slow-mo (tap toggles, hold = while held), Tab reroll, Esc pause, R restart, M mute.
// Pad: A/X slash, B dash, RB parry, Y ability, triggers/LB slow-mo, Start pause, Back reroll.
import Phaser from 'phaser';
import { pads } from '../gamepad.js';
import { firstKeyEvent } from '../keyonce.js';
import { SOV } from '../data/sovereign.js';

const BUFFERED = new Set(['attack', 'dash', 'parry', 'ability']);

export class InputSystem {
    constructor(scene) {
        this.scene = scene;
        this.buffer = [];           // { action, t }
        this.touch = null;          // TouchControls (Phase 5) or null
        this.mouseAimAt = 0;        // last real time the mouse moved (aim follows it for 2 s)
        this.slowmoHeldPad = false;
        const kb = scene.input.keyboard;
        const K = Phaser.Input.Keyboard.KeyCodes;
        this.keys = kb.addKeys({
            W: K.W, A: K.A, S: K.S, D: K.D, UP: K.UP, DOWN: K.DOWN, LEFT: K.LEFT, RIGHT: K.RIGHT,
        });
        kb.addCapture([K.SPACE, K.TAB, K.UP, K.DOWN, K.LEFT, K.RIGHT]);
        kb.on('keydown', this.onKeyDown, this);
        kb.on('keyup', this.onKeyUp, this);
        scene.input.mouse?.disableContextMenu();
        scene.input.on('pointerdown', this.onPointerDown, this);
        scene.input.on('pointermove', this.onPointerMove, this);
        scene.events.once('shutdown', this.destroy, this);
    }

    destroy() {
        const kb = this.scene.input.keyboard;
        kb.off('keydown', this.onKeyDown, this);
        kb.off('keyup', this.onKeyUp, this);
        kb.removeCapture('TAB');
        this.scene.input.off('pointerdown', this.onPointerDown, this);
        this.scene.input.off('pointermove', this.onPointerMove, this);
        this.buffer.length = 0;
    }

    now() { return performance.now(); }

    /** Queues a combat action or emits a menu action. Tests call this directly. */
    press(action) {
        if (BUFFERED.has(action)) {
            this.buffer.push({ action, t: this.now() });
            if (this.buffer.length > 8) this.buffer.shift();
        } else {
            this.scene.events.emit(`input:${action}`);
        }
    }

    onKeyDown(event) {
        if (!firstKeyEvent(event, 'sov')) return;
        if (event.repeat) return;
        const K = Phaser.Input.Keyboard.KeyCodes;
        switch (event.keyCode) {
            case K.SPACE: this.press('attack'); break;
            case K.SHIFT: this.press('dash'); break;
            case K.E: this.press('parry'); break;
            case K.F: this.press('ability'); break;
            case K.Q: this.press('slowmoDown'); break;
            case K.TAB: this.press('reroll'); break;
            case K.ESC: case K.P: this.press('pause'); break;
            case K.R: this.press('restart'); break;
            case K.M: this.press('mute'); break;
            case K.ENTER: this.press('confirm'); break;
            case K.ONE: case K.NUMPAD_ONE: this.press('pick1'); break;
            case K.TWO: case K.NUMPAD_TWO: this.press('pick2'); break;
            case K.THREE: case K.NUMPAD_THREE: this.press('pick3'); break;
            default: break;
        }
    }

    onKeyUp(event) {
        if (event.keyCode === Phaser.Input.Keyboard.KeyCodes.Q) this.press('slowmoUp');
    }

    onPointerDown(pointer) {
        if (this.touch && this.touch.active) return; // touch buttons own the screen
        if (pointer.wasTouch) return;
        if (pointer.rightButtonDown()) this.press('dash');
        else if (pointer.leftButtonDown()) this.press('attack');
        this.mouseAimAt = this.now();
    }

    onPointerMove(pointer) {
        if (!pointer.wasTouch) this.mouseAimAt = this.now();
    }

    /**
     * Runs buffered actions through `handler(action) -> bool` (true = done). Expired presses
     * are dropped; ones the handler refuses stay until they expire.
     */
    consume(handler) {
        if (!this.buffer.length) return;
        const now = this.now();
        const keep = [];
        for (const entry of this.buffer) {
            if (now - entry.t > SOV.INPUT_BUFFER_MS) continue;
            if (!handler(entry.action)) keep.push(entry);
        }
        this.buffer = keep;
    }

    clearBuffer() { this.buffer.length = 0; }

    /** Polls controllers once per frame: edges become actions, the stick a move vector. */
    pollPads() {
        if (!pads.count()) return;
        for (const i of pads.indices()) {
            if (pads.pressed(i, 'x') || pads.pressed(i, 'a')) this.press('attack');
            if (pads.pressed(i, 'b')) this.press('dash');
            if (pads.pressed(i, 'rb')) this.press('parry');
            if (pads.pressed(i, 'y')) this.press('ability');
            if (pads.pressed(i, 'start')) this.press('pause');
            if (pads.pressed(i, 'back')) this.press('reroll');
        }
        const held = pads.indices().some((i) => pads.held(i, 'lt') || pads.held(i, 'rt') || pads.held(i, 'lb'));
        if (held && !this.slowmoHeldPad) { this.press('slowmoDown'); this.slowmoPadAt = this.now(); }
        if (!held && this.slowmoHeldPad) this.press('slowmoUp');
        this.slowmoHeldPad = held;
    }

    /** Normalised move vector {x, y} (length 0..1). */
    moveVector() {
        const k = this.keys;
        let x = 0;
        let y = 0;
        if (k.A.isDown || k.LEFT.isDown) x -= 1;
        if (k.D.isDown || k.RIGHT.isDown) x += 1;
        if (k.W.isDown || k.UP.isDown) y -= 1;
        if (k.S.isDown || k.DOWN.isDown) y += 1;
        if (pads.count()) {
            for (const i of pads.indices()) {
                const raw = pads.pads.get(i)?.raw;
                const ax = Number(raw?.axes?.[0]) || 0;
                const ay = Number(raw?.axes?.[1]) || 0;
                if (Math.hypot(ax, ay) > 0.25) { x += ax; y += ay; } else {
                    if (pads.held(i, 'left')) x -= 1;
                    if (pads.held(i, 'right')) x += 1;
                    if (pads.held(i, 'up')) y -= 1;
                    if (pads.held(i, 'down')) y += 1;
                }
            }
        }
        if (this.touch && this.touch.active) {
            const v = this.touch.vector();
            x += v.x;
            y += v.y;
        }
        const len = Math.hypot(x, y);
        if (len > 1) { x /= len; y /= len; }
        return { x, y };
    }

    /** True while the mouse is the aim source (moved or clicked in the last 2 s). */
    mouseAiming() {
        return !(this.touch && this.touch.active) && this.now() - this.mouseAimAt < 2000;
    }

    /** Mouse position in world space. */
    mouseWorld() {
        const p = this.scene.input.activePointer;
        const cam = this.scene.cameras.main;
        const pt = cam.getWorldPoint(p.x, p.y);
        return { x: pt.x, y: pt.y };
    }
}
