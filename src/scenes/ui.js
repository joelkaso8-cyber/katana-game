import Phaser from 'phaser';
import { CONFIG } from '../config.js';

const BAR_W = 200;
const BAR_H = 10;

export class UIScene extends Phaser.Scene {
    constructor() {
        super({ key: 'UI' });
    }

    init(data) {
        this.player = data.player;
        this.timeController = data.timeController;
    }

    create() {
        const text = { fontFamily: 'monospace', fontSize: '14px', color: '#d9d4c7' };

        // HP pips
        this.add.text(24, 20, 'HP', text);
        this.hpPips = [];
        for (let i = 0; i < this.player.maxHp; i++) {
            this.hpPips.push(this.add.rectangle(64 + i * 22, 29, 16, 12, CONFIG.PLAYER_COLOR));
        }

        // Slow-mo energy
        this.add.text(24, 46, 'FOCUS', text);
        this.add.rectangle(84, 55, BAR_W, BAR_H, 0x2a2e36).setOrigin(0, 0.5);
        this.energyBar = this.add.rectangle(84, 55, BAR_W, BAR_H, 0x8fb3c9).setOrigin(0, 0.5);

        this.add.text(
            CONFIG.ARENA_WIDTH / 2,
            CONFIG.ARENA_HEIGHT - 12,
            'A/D move   SPACE/W jump   SHIFT/RMB dash   J/LMB slash   hold E slow-mo   R restart',
            { ...text, fontSize: '12px', color: '#7d8290' }
        ).setOrigin(0.5, 1);

        // Slow-mo screen tint
        this.tint = this.add
            .rectangle(0, 0, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x8fb3c9, 0.06)
            .setOrigin(0, 0)
            .setVisible(false);
    }

    update() {
        const tc = this.timeController;
        this.hpPips.forEach((pip, i) => pip.setAlpha(i < this.player.hp ? 1 : 0.2));
        this.energyBar.width = (BAR_W * tc.slowmoEnergy) / 100;
        this.energyBar.setFillStyle(
            tc.slowmoEnergy >= CONFIG.SLOWMO_MIN_ACTIVATE || tc.slowmoActive ? 0x8fb3c9 : 0x55606e
        );
        this.tint.setVisible(tc.slowmoActive);
    }
}
