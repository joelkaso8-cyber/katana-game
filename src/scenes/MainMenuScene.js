// 'SovMenu': Neon Sovereign hub. PLAY, ARMORY, SETTINGS, HIGH SCORE, BACK (to the campaign menu).
// Keyboard: up/down + Enter, or the hotkeys shown on each button; mouse / touch tap.
import Phaser from 'phaser';
import { SOV } from '../data/sovereign.js';
import { audio } from '../audio.js';

const W = SOV.VIEW_W;
const F = SOV.FONT;

export class MainMenuScene extends Phaser.Scene {
    constructor() {
        super({ key: 'SovMenu' });
    }

    create() {
        this.cameras.main.setBackgroundColor(SOV.COLORS.bg);
        this.add.tileSprite(0, 0, W, SOV.VIEW_H, 'sov_grid').setOrigin(0).setAlpha(0.6);
        this.add.text(W / 2, 120, 'NEON SOVEREIGN', { fontFamily: F, fontSize: '64px', fontStyle: 'bold', color: '#ff2bd6' }).setOrigin(0.5);
        this.add.text(W / 2, 178, 'Endless top-down bullet-heaven. One life. Every run feeds the next.', {
            fontFamily: F, fontSize: '16px', color: SOV.COLORS.dim,
        }).setOrigin(0.5);
        this.info = this.add.text(W / 2, 222, '', { fontFamily: F, fontSize: '18px', fontStyle: 'bold', color: '#ffb84d' }).setOrigin(0.5);
        this.items = [
            { label: 'PLAY', key: 'SPACE', run: () => this.play() },
            { label: 'ARMORY', key: 'A', run: () => this.scene.start('SovArmory', { from: 'SovMenu' }) },
            { label: 'BACK TO CAMPAIGN', key: 'ESC', run: () => this.back() },
        ];
        this.buildButtons();
        this.refreshInfo();
        this.input.keyboard.on('keydown', this.onKey, this);
        this.events.once('shutdown', () => this.input.keyboard.off('keydown', this.onKey, this));
    }

    buildButtons() {
        this.focus = 0;
        this.buttons = this.items.map((it, i) => {
            const y = 300 + i * 66;
            const r = this.add.rectangle(W / 2, y, 380, 50, 0x11151d).setStrokeStyle(2, 0x66e0ff).setInteractive({ useHandCursor: true });
            this.add.text(W / 2, y, it.label, { fontFamily: F, fontSize: '22px', fontStyle: 'bold', color: '#66e0ff' }).setOrigin(0.5);
            this.add.text(W / 2 + 175, y, it.key, { fontFamily: F, fontSize: '11px', color: SOV.COLORS.dim }).setOrigin(1, 0.5);
            r.on('pointerover', () => this.setFocus(i));
            r.on('pointerdown', (p) => { if (!p.rightButtonDown()) it.run(); });
            return r;
        });
        this.setFocus(0);
    }

    setFocus(i) {
        this.focus = (i + this.buttons.length) % this.buttons.length;
        this.buttons.forEach((b, k) => b.setFillStyle(k === this.focus ? 0x1a2a40 : 0x11151d));
    }

    refreshInfo() {
        const meta = this.registry.get('sovMeta');
        this.info.setText(meta ? `HIGH SCORE ${meta.data.highScore}   ·   CYBER CORES ${meta.data.cores}` : '');
    }

    onKey(event) {
        const K = Phaser.Input.Keyboard.KeyCodes;
        audio.unlock();
        if (event.keyCode === K.UP || event.keyCode === K.W) this.setFocus(this.focus - 1);
        else if (event.keyCode === K.DOWN || event.keyCode === K.S) this.setFocus(this.focus + 1);
        else if (event.keyCode === K.ENTER) this.items[this.focus].run();
        else {
            const it = this.items.find((x) => K[x.key] === event.keyCode);
            if (it) it.run();
        }
    }

    play() {
        this.scene.start('SovGame', { mode: 'run' });
    }

    back() {
        this.scene.start('MenuScene');
    }
}
