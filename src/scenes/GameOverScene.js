// 'SovGameOver': run summary (score, wave, kills, combo, Cyber Cores earned), the "next unlock"
// line, RETRY (R / Enter), ARMORY (A) and MENU (Esc).
import Phaser from 'phaser';
import { firstKeyEvent } from '../keyonce.js';
import { SOV, runScore } from '../data/sovereign.js';
import { nextUnlock, nextUnlockText } from '../systems/Armory.js';

// The retention line lives in systems/Armory.js (no Phaser, so Node tests can import it).
export { ALL_UNLOCKED_TEXT, nextUnlock, nextUnlockText } from '../systems/Armory.js';

const W = SOV.VIEW_W;
const F = SOV.FONT;

export class GameOverScene extends Phaser.Scene {
    constructor() {
        super({ key: 'SovGameOver' });
    }

    create(summary) {
        const s = summary || {};
        const score = runScore({ kills: 0, elitesKilled: 0, bossesKilled: 0, waveReached: 0, maxComboKills: 0, ...s });
        const best = s.prevHigh || 0;
        this.cameras.main.setBackgroundColor(SOV.COLORS.bg);
        this.add.tileSprite(0, SOV.VIEW_H - 256, W, 256, 'bg-skyline').setOrigin(0).setTileScale(2).setAlpha(0.55);
        this.add.text(W / 2, 100, 'SIGNAL LOST', { fontFamily: F, fontSize: '58px', fontStyle: 'bold', color: '#ff3355' }).setOrigin(0.5);
        this.add.text(W / 2, 168, `SCORE ${score}${score > best ? '   ★ NEW HIGH SCORE' : `   ·   BEST ${best}`}`, {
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
        // One more run: the cheapest next unlock, above the buttons.
        const meta = this.registry.get('sovMeta');
        const next = nextUnlock(meta ? meta.data : null);
        this.nextLine = this.add.text(W / 2, 498, nextUnlockText(meta ? meta.data : null), {
            fontFamily: F, fontSize: '18px', fontStyle: 'bold', color: next && next.cores >= next.cost ? '#6dffb0' : '#ffb84d',
        }).setOrigin(0.5);
        this.tweens.add({ targets: this.nextLine, alpha: 0.55, yoyo: true, repeat: -1, duration: 700 });
        this.actions = [
            { label: 'RETRY  (R)', run: () => this.scene.start('SovGame', { mode: 'run' }) },
            { label: 'ARMORY  (A)', run: () => this.scene.start('SovArmory', { from: 'SovMenu' }) },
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
        if (!firstKeyEvent(event, 'sovgameover')) return; // Phaser replayed this press in a slow frame
        if (!this.ready()) return;
        const K = Phaser.Input.Keyboard.KeyCodes;
        if (event.keyCode === K.R || event.keyCode === K.ENTER || event.keyCode === K.SPACE) this.actions[0].run();
        else if (event.keyCode === K.A) this.actions[1].run();
        else if (event.keyCode === K.ESC) this.actions[2].run();
    }
}
