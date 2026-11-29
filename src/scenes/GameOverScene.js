// 'SovGameOver': run summary (score, wave, kills, combo, Cyber Cores earned), RETRY (R / Enter),
// ARMORY (A) and MENU (Esc).
import Phaser from 'phaser';
import { SOV, runScore } from '../data/sovereign.js';

const W = SOV.VIEW_W;
const F = SOV.FONT;

export class GameOverScene extends Phaser.Scene {
    constructor() {
        super({ key: 'SovGameOver' });
    }

    create(summary) {
        const s = summary || {};
        const score = runScore({ kills: 0, elitesKilled: 0, bossesKilled: 0, waveReached: 0, maxComboKills: 0, ...s });
        const meta = this.registry.get('sovMeta');
        const best = meta ? meta.data.highScore : score;
        this.cameras.main.setBackgroundColor(SOV.COLORS.bg);
        this.add.tileSprite(0, 0, W, SOV.VIEW_H, 'sov_grid').setOrigin(0).setAlpha(0.4);
        this.add.text(W / 2, 100, 'SIGNAL LOST', { fontFamily: F, fontSize: '58px', fontStyle: 'bold', color: '#ff3355' }).setOrigin(0.5);
        this.add.text(W / 2, 168, `SCORE ${score}${score >= best && score > 0 ? '   ★ NEW HIGH SCORE' : `   ·   BEST ${best}`}`, {
            fontFamily: F, fontSize: '24px', fontStyle: 'bold', color: '#ffffff',
        }).setOrigin(0.5);
        const rows = [
            ['WAVE REACHED', s.waveReached || 0],
            ['KILLS', s.kills || 0],
            ['ELITES', s.elitesKilled || 0],
            ['BOSSES', s.bossesKilled || 0],
            ['LONGEST CHAIN', s.maxComboKills || 0],
            ['LEVEL', s.level || 1],
            ['CYBER CORES EARNED', s.cores || 0],
        ];
        rows.forEach(([k, v], i) => {
            const y = 230 + i * 32;
            this.add.text(W / 2 - 200, y, k, { fontFamily: F, fontSize: '18px', color: SOV.COLORS.dim });
            this.add.text(W / 2 + 200, y, String(v), {
                fontFamily: F, fontSize: '18px', fontStyle: 'bold', color: k.startsWith('CYBER') ? '#ffb84d' : '#ffffff',
            }).setOrigin(1, 0);
        });
        this.actions = [
            { label: 'RETRY  (R)', run: () => this.scene.start('SovGame', { mode: 'run' }) },
            { label: 'ARMORY  (A)', run: () => this.scene.start(this.scene.get('SovArmory') ? 'SovArmory' : 'SovMenu') },
            { label: 'MENU  (ESC)', run: () => this.scene.start('SovMenu') },
        ];
        this.actions.forEach((a, i) => {
            const x = W / 2 + (i - 1) * 250;
            const r = this.add.rectangle(x, 560, 230, 50, 0x11151d).setStrokeStyle(2, 0x66e0ff).setInteractive({ useHandCursor: true });
            r.on('pointerdown', (p) => { if (!p.rightButtonDown() && this.ready()) a.run(); });
            this.add.text(x, 560, a.label, { fontFamily: F, fontSize: '18px', fontStyle: 'bold', color: '#66e0ff' }).setOrigin(0.5);
        });
        this.openedAt = performance.now();
        this.input.keyboard.on('keydown', this.onKey, this);
        this.events.once('shutdown', () => this.input.keyboard.off('keydown', this.onKey, this));
    }

    ready() { return performance.now() - this.openedAt > 350; } // a key mashed at death can't skip the summary

    onKey(event) {
        if (!this.ready()) return;
        const K = Phaser.Input.Keyboard.KeyCodes;
        if (event.keyCode === K.R || event.keyCode === K.ENTER || event.keyCode === K.SPACE) this.actions[0].run();
        else if (event.keyCode === K.A) this.actions[1].run();
        else if (event.keyCode === K.ESC) this.actions[2].run();
    }
}
