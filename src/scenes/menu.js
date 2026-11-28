import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import { audio } from '../audio.js';
import { preloadSprites, addBackdrop } from '../sprites.js';
import {
    UPGRADES, getShards, loadUpgrades, effectiveStats, buyUpgrade, isAutomatedBrowser,
} from '../upgrades.js';

const MONO = { fontFamily: CONFIG.UI_FONT };
const CX = CONFIG.ARENA_WIDTH / 2;
const ROW_W = 760;
const ROW_H = 68;
const ROW_TOP = 262;
const ROW_GAP = 14;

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
        this.starting = false;
        if (isAutomatedBrowser()) {
            this.startMission();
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

        const startY = ROW_TOP + UPGRADES.length * (ROW_H + ROW_GAP) + 46;
        this.startBtn = this.add
            .rectangle(CX, startY, 340, 52, 0x11151d)
            .setStrokeStyle(2, 0x66e0ff)
            .setInteractive({ useHandCursor: true });
        this.add
            .text(CX, startY, 'START MISSION', { ...MONO, fontSize: '22px', fontStyle: 'bold', color: '#66e0ff' })
            .setOrigin(0.5);
        this.startBtn.on('pointerover', () => this.startBtn.setFillStyle(0x1a2230));
        this.startBtn.on('pointerout', () => this.startBtn.setFillStyle(0x11151d));
        this.startBtn.on('pointerdown', (p) => { if (!p.rightButtonDown()) this.startMission(); });

        this.message = this.add
            .text(CX, startY + 50, '', { ...MONO, fontSize: '14px', color: '#ff6677' })
            .setOrigin(0.5);
        this.add
            .text(CX, CONFIG.ARENA_HEIGHT - 28, '1 / 2 / 3 or click BUY to upgrade  ·  SPACE or click to start', {
                ...MONO, fontSize: '13px', color: '#7a8496',
            })
            .setOrigin(0.5);

        this.input.keyboard.on('keydown', this.onKey, this);
        this.input.on('pointerdown', this.unlockAudio, this);
        this.events.once('shutdown', this.cleanup, this);
        this.refresh();
    }

    buildRow(upgrade, i) {
        const y = ROW_TOP + i * (ROW_H + ROW_GAP);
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
        btn.on('pointerdown', (p) => { if (!p.rightButtonDown()) this.buy(i); });

        return { upgrade, detail, pips, btn, label };
    }

    refresh() {
        const shards = getShards();
        const levels = loadUpgrades();
        const stats = effectiveStats(levels);
        const now = {
            maxHp: `${stats.maxHp} HP`,
            damage: `${stats.damage} per hit`,
            slowmoCapacity: `${Math.round(stats.slowmoMax)}% focus`,
        };
        this.shardText.setText(`CHRONOS SHARDS  ${shards}`);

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
        this.unlockAudio();
        const K = Phaser.Input.Keyboard.KeyCodes;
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
    }

    unlockAudio() {
        audio.unlock();
    }

    // scene.start() shuts this scene down (cleanup below runs on 'shutdown').
    startMission() {
        if (this.starting) return;
        this.starting = true;
        this.scene.start('Game');
    }

    cleanup() {
        this.input.keyboard.off('keydown', this.onKey, this);
        this.input.off('pointerdown', this.unlockAudio, this);
        this.rows = [];
    }
}
