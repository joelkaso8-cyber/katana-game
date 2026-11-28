import Phaser from 'phaser';
import { CONFIG } from '../config.js';

const BAR_W = 200;
const BAR_H = 12;
const MONO = { fontFamily: CONFIG.UI_FONT };

function formatTime(ms) {
    if (ms === null || ms === undefined) return '--:--.--';
    const totalSec = ms / 1000;
    const mins = Math.floor(totalSec / 60);
    const secs = (totalSec % 60).toFixed(2).padStart(5, '0');
    return `${String(mins).padStart(2, '0')}:${secs}`;
}

export class UIScene extends Phaser.Scene {
    constructor() {
        super({ key: 'UI' });
    }

    init(data) {
        this.player = data.player;
        this.timeController = data.timeController;
        this.gameScene = data.gameScene;
    }

    create() {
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

        this.add.text(36, 120, 'FOCUS', { ...MONO, fontSize: '12px', color: '#8899aa' });
        this.add.rectangle(36, 144, BAR_W, BAR_H, 0x222831).setOrigin(0, 0.5);
        this.focusFill = this.add
            .rectangle(36, 144, BAR_W, BAR_H, 0x66ff88)
            .setOrigin(0, 0.5);

        this.fpsText = this.add.text(36, 168, 'FPS: --', {
            ...MONO,
            fontSize: '12px',
            color: '#7a8496',
        });

        this.waveText = this.add
            .text(CONFIG.ARENA_WIDTH / 2, 24, 'WAVE 1 / 3', {
                ...MONO,
                fontSize: '16px',
                color: '#aab0bf',
                fontStyle: 'bold',
            })
            .setOrigin(0.5, 0);

        this.timerText = this.add
            .text(CONFIG.ARENA_WIDTH - 36, 24, '00:00.00', {
                ...MONO,
                fontSize: '18px',
                color: '#e0e6f0',
                fontStyle: 'bold',
            })
            .setOrigin(1, 0);

        this.comboText = this.add
            .text(CONFIG.ARENA_WIDTH - 36, 52, '', {
                ...MONO,
                fontSize: '20px',
                color: '#ffdd66',
                fontStyle: 'bold',
            })
            .setOrigin(1, 0);

        this.bestTimeText = this.add
            .text(CONFIG.ARENA_WIDTH - 36, 80, '', {
                ...MONO,
                fontSize: '12px',
                color: '#7a8496',
            })
            .setOrigin(1, 0);
        this.lastRecordKey = null;
        this.refreshRecordHUD();

        this.add
            .text(
                CONFIG.ARENA_WIDTH / 2,
                CONFIG.ARENA_HEIGHT - 12,
                'A/D Move  ·  SPACE Jump/Wall-Jump  ·  S Drop  ·  SHIFT/RMB Dash  ·  J/LMB Slash/Parry  ·  E Slow-Mo  ·  R Restart',
                { ...MONO, fontSize: '12px', color: '#556070' }
            )
            .setOrigin(0.5, 1);
    }

    update() {
        if (!this.player) return;

        const hpPct = this.player.hp / this.player.maxHp;
        this.hpFill.scaleX = hpPct;
        this.hpFill.setFillStyle(hpPct <= 0.3 ? 0xff4466 : 0x66e0ff);

        const dashPct = 1 - Math.max(0, this.player.dashCooldownTimer / CONFIG.DASH_COOLDOWN);
        this.dashFill.scaleX = dashPct;
        this.dashFill.setFillStyle(dashPct >= 1 ? 0x66e0ff : 0x4a5262);

        const focusPct = this.timeController.slowmoEnergy / 100;
        this.focusFill.scaleX = focusPct;
        this.focusFill.setFillStyle(
            this.timeController.slowmoActive ? 0xaaffcc : 0x66ff88
        );

        this.fpsText.setText(
            `FPS: ${Math.round(this.game.loop.actualFps)}  ·  ${this.game.loop.delta.toFixed(1)} ms`
        );

        if (this.gameScene) {
            this.waveText.setText(
                `WAVE ${this.gameScene.currentWave + 1} / ${CONFIG.WAVES.length}`
            );
            this.timerText.setText(formatTime(this.gameScene.runTime));
            this.comboText.setText(
                this.gameScene.combo > 1 ? `x${this.gameScene.combo} COMBO` : ''
            );
            this.refreshRecordHUD();
        }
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

    showGameOver(stats) {
        this.renderEndCard('GAME OVER', '#ff4466', stats);
    }

    showVictory(stats) {
        this.renderEndCard('STAGE CLEAR', '#66ffaa', stats);
    }

    renderEndCard(title, titleColor, stats) {
        const cx = CONFIG.ARENA_WIDTH / 2;
        const cy = CONFIG.ARENA_HEIGHT / 2;

        this.add
            .rectangle(cx, cy, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x000000, 0.72)
            .setDepth(200);

        this.add
            .text(cx, cy - 75, title, {
                ...MONO,
                fontSize: '58px',
                color: titleColor,
                fontStyle: 'bold',
            })
            .setOrigin(0.5)
            .setDepth(201);

        this.add
            .text(
                cx,
                cy - 5,
                `Time: ${formatTime(stats.time)}   ·   Kills: ${stats.kills}   ·   Combo: x${stats.runMaxCombo}`,
                { ...MONO, fontSize: '18px', color: '#c8d0de' }
            )
            .setOrigin(0.5)
            .setDepth(201);

        const bestTimeLine = stats.isNewBestTime
            ? `Best Time: ${formatTime(stats.bestTime)}   ★ NEW BEST!`
            : `Best Time: ${formatTime(stats.bestTime)}`;
        this.add
            .text(cx, cy + 35, bestTimeLine, {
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
            .text(cx, cy + 67, bestComboLine, {
                ...MONO,
                fontSize: '16px',
                color: stats.isNewMaxCombo ? '#ffdd66' : '#aab0bf',
                fontStyle: stats.isNewMaxCombo ? 'bold' : 'normal',
            })
            .setOrigin(0.5)
            .setDepth(201);

        this.add
            .text(cx, cy + 120, 'Press R to Restart', {
                ...MONO,
                fontSize: '20px',
                color: '#ffffff',
            })
            .setOrigin(0.5)
            .setDepth(201);
    }
}