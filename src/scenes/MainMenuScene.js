// 'SovMenu': Neon Sovereign hub. PLAY, ARMORY, SETTINGS, HIGH SCORE, BACK (to the campaign menu).
// Keyboard: up/down + Enter, or the hotkeys shown on each button; mouse / touch tap.
// SETTINGS and HIGH SCORE open a panel on top (ESC closes; settings rows cycle with 1-5 or a tap).
import Phaser from 'phaser';
import { SOV } from '../data/sovereign.js';
import { audio } from '../audio.js';
import { SETTING_OPTIONS, SETTING_LABELS } from '../systems/SettingsSystem.js';

const W = SOV.VIEW_W;
const F = SOV.FONT;

export class MainMenuScene extends Phaser.Scene {
    constructor() {
        super({ key: 'SovMenu' });
    }

    create() {
        this.panel = null;
        this.cameras.main.setBackgroundColor(SOV.COLORS.bg);
        this.add.tileSprite(0, SOV.VIEW_H - 256, W, 256, 'bg-skyline').setOrigin(0).setTileScale(2).setAlpha(0.55);
        this.add.text(W / 2, 120, 'NEON SOVEREIGN', { fontFamily: F, fontSize: '64px', fontStyle: 'bold', color: '#ff2bd6' }).setOrigin(0.5);
        this.add.text(W / 2, 178, 'Endless top-down bullet-heaven. One life. Every run feeds the next.', {
            fontFamily: F, fontSize: '16px', color: SOV.COLORS.dim,
        }).setOrigin(0.5);
        this.info = this.add.text(W / 2, 222, '', { fontFamily: F, fontSize: '18px', fontStyle: 'bold', color: '#ffb84d' }).setOrigin(0.5);
        this.items = [
            { label: 'PLAY', key: 'SPACE', run: () => this.play() },
            { label: 'ARMORY', key: 'A', run: () => this.scene.start('SovArmory', { from: 'SovMenu' }) },
            { label: 'SETTINGS', key: 'S', run: () => this.openSettings() },
            { label: 'HIGH SCORE', key: 'H', run: () => this.openScores() },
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
            r.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.panel) it.run(); });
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

    closePanel() {
        if (this.panel) this.panel.container.destroy();
        this.panel = null;
    }

    makePanel(title) {
        this.closePanel();
        const c = this.add.container(0, 0).setDepth(50);
        c.add(this.add.rectangle(0, 0, W, SOV.VIEW_H, 0x05070b, 0.85).setOrigin(0).setInteractive());
        c.add(this.add.rectangle(W / 2, 380, 720, 440, 0x0d111b).setStrokeStyle(2, 0x66e0ff));
        c.add(this.add.text(W / 2, 196, title, { fontFamily: F, fontSize: '30px', fontStyle: 'bold', color: '#66e0ff' }).setOrigin(0.5));
        c.add(this.add.text(W / 2, 574, 'ESC close', { fontFamily: F, fontSize: '13px', color: SOV.COLORS.dim }).setOrigin(0.5));
        const close = this.add.text(W / 2 + 340, 176, 'X', { fontFamily: F, fontSize: '22px', fontStyle: 'bold', color: '#ff6677' }).setOrigin(0.5).setInteractive({ useHandCursor: true });
        close.on('pointerdown', () => this.closePanel());
        c.add(close);
        return c;
    }

    openSettings() {
        const settings = this.registry.get('sovSettings');
        const c = this.makePanel('SETTINGS');
        const keys = Object.keys(SETTING_OPTIONS);
        const rows = keys.map((k, i) => {
            const y = 260 + i * 56;
            const r = this.add.rectangle(W / 2, y, 620, 46, 0x11151d).setStrokeStyle(1, 0x2f3f7a).setInteractive({ useHandCursor: true });
            const v = this.add.text(W / 2 + 290, y, '', { fontFamily: F, fontSize: '18px', fontStyle: 'bold', color: '#ffb84d' }).setOrigin(1, 0.5);
            r.on('pointerdown', () => this.cycleSetting(k));
            c.add([r, this.add.text(W / 2 - 290, y, `${i + 1}  ${SETTING_LABELS[k]}`, { fontFamily: F, fontSize: '18px', color: '#ffffff' }).setOrigin(0, 0.5), v]);
            return { k, v };
        });
        this.panel = { kind: 'settings', container: c, rows, keys, settings };
        this.refreshSettings();
    }

    cycleSetting(k) {
        if (!this.panel || this.panel.kind !== 'settings') return;
        this.panel.settings.cycle(k);
        audio.playBlip(660, 'triangle');
        this.refreshSettings();
    }

    refreshSettings() {
        for (const r of this.panel.rows) r.v.setText(this.panel.settings.get(r.k));
    }

    openScores() {
        const meta = this.registry.get('sovMeta');
        const c = this.makePanel('HIGH SCORE');
        const d = meta ? meta.data : { highScore: 0, lastRunSummary: null, clearedWaves: [] };
        const last = d.lastRunSummary;
        const lines = [
            `BEST SCORE        ${d.highScore}`,
            `WAVES CLEARED     ${d.clearedWaves.length ? Math.max(...d.clearedWaves) : 0}`,
            '',
            'LAST RUN',
            last ? `  score ${last.score}  ·  wave ${last.waveReached}  ·  kills ${last.kills}` : '  none yet',
            last ? `  bosses ${last.bossesKilled}  ·  chain ${last.maxComboKills}  ·  cores ${last.cores}` : '',
        ];
        c.add(this.add.text(W / 2 - 300, 250, lines.join('\n'), { fontFamily: F, fontSize: '19px', color: '#ffffff', lineSpacing: 10 }));
        this.panel = { kind: 'scores', container: c };
    }

    onKey(event) {
        const K = Phaser.Input.Keyboard.KeyCodes;
        audio.unlock();
        if (this.panel) {
            if (event.keyCode === K.ESC) this.closePanel();
            else if (this.panel.kind === 'settings') {
                const n = event.keyCode - K.ONE;
                if (n >= 0 && n < this.panel.keys.length) this.cycleSetting(this.panel.keys[n]);
            }
            return;
        }
        if (event.keyCode === K.UP) this.setFocus(this.focus - 1);
        else if (event.keyCode === K.DOWN) this.setFocus(this.focus + 1);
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
