// 'SovArmory': spend Cyber Cores on 8 permanent upgrades (keys 1-8 or click) and the Katana
// styles (Z / X / C / V or click: unlock, then select). ESC goes back. Reachable from the Sovereign
// menu and the Game Over screen. Purchases save at once (Armory -> MetaSave).
import Phaser from 'phaser';
import { firstKeyEvent } from '../keyonce.js';
import { SOV } from '../data/sovereign.js';
import { ARMORY_UPGRADES, ARMORY_MAX_LEVEL } from '../data/armory.js';
import { KATANA_STYLES, STYLE_ORDER } from '../data/katanaStyles.js';
import { Armory } from '../systems/Armory.js';
import { audio } from '../audio.js';

const W = SOV.VIEW_W;
const F = SOV.FONT;
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const STYLE_KEYS = ['Z', 'X', 'C', 'V'];

export class ArmoryScene extends Phaser.Scene {
    constructor() {
        super({ key: 'SovArmory' });
    }

    create(data) {
        this.from = (data && data.from) || 'SovMenu';
        this.armory = new Armory(this.registry.get('sovMeta'));
        const meta = this.armory.meta.data;
        this.cameras.main.setBackgroundColor(SOV.COLORS.bg);
        this.add.tileSprite(0, SOV.VIEW_H - 256, W, 256, 'bg-skyline').setOrigin(0).setTileScale(2).setAlpha(0.55);
        this.add.text(W / 2, 40, 'ARMORY', { fontFamily: F, fontSize: '40px', fontStyle: 'bold', color: '#ffb84d' }).setOrigin(0.5);
        this.add.text(W / 2, 82, `CYBER CORES ${meta.cores}`, { fontFamily: F, fontSize: '20px', fontStyle: 'bold', color: hex(SOV.COLORS.core) }).setOrigin(0.5);
        this.msg = this.add.text(W / 2, 108, '', { fontFamily: F, fontSize: '14px', color: '#ff6677' }).setOrigin(0.5);

        ARMORY_UPGRADES.forEach((u, i) => {
            const x = i < 4 ? 40 : 660;
            const y = 132 + (i % 4) * 76;
            const lvl = this.armory.level(u.id);
            const cost = this.armory.cost(u.id);
            const box = this.add.rectangle(x, y, 580, 64, 0x0d111b).setOrigin(0).setStrokeStyle(1, 0x2f3f7a)
                .setInteractive({ useHandCursor: true });
            box.on('pointerdown', (p) => { if (!p.rightButtonDown()) this.buy(u.id); });
            this.add.text(x + 14, y + 10, `${i + 1}  ${u.name}`, { fontFamily: F, fontSize: '17px', fontStyle: 'bold', color: '#ffffff' });
            this.add.text(x + 14, y + 36, lvl ? u.fmt(lvl) : `next: ${u.fmt(1)}`, { fontFamily: F, fontSize: '13px', color: SOV.COLORS.dim });
            for (let k = 0; k < ARMORY_MAX_LEVEL; k++) {
                this.add.rectangle(x + 330 + k * 18, y + 20, 12, 12, k < lvl ? SOV.COLORS.core : 0x1c2236).setOrigin(0);
            }
            this.add.text(x + 566, y + 32, cost === null ? 'MAX' : `${cost} ◆`, {
                fontFamily: F, fontSize: '16px', fontStyle: 'bold', color: cost !== null && cost <= meta.cores ? hex(SOV.COLORS.core) : '#55607a',
            }).setOrigin(1, 0.5);
        });

        this.cards = [];
        STYLE_ORDER.forEach((id, i) => {
            const s = KATANA_STYLES[id];
            const x = 160 + i * 320;
            const y = 560;
            const owned = this.armory.owns(id);
            const equipped = meta.selectedStyle === id;
            const card = this.add.rectangle(x, y, 300, 160, 0x0d111b).setStrokeStyle(equipped ? 3 : 1, s.color)
                .setInteractive({ useHandCursor: true });
            card.on('pointerdown', (p) => { if (!p.rightButtonDown()) this.style(id); });
            this.cards.push(card);
            this.add.image(x - 112, y - 44, `weapon-${id}`).setAlpha(owned ? 1 : 0.45);
            this.add.text(x + 30, y - 60, `${STYLE_KEYS[i]}  ${s.name}`, {
                fontFamily: F, fontSize: '14px', fontStyle: 'bold', color: hex(s.color), align: 'center', wordWrap: { width: 200 },
            }).setOrigin(0.5, 0);
            this.add.text(x, y + 2, s.desc, { fontFamily: F, fontSize: '11px', color: '#c8d0de', align: 'center', wordWrap: { width: 276 } }).setOrigin(0.5, 0);
            const status = equipped ? 'EQUIPPED' : owned ? 'SELECT' : `${s.cost} ◆`;
            const st = this.add.text(x, y + 62, status, { fontFamily: F, fontSize: '14px', fontStyle: 'bold', color: equipped ? '#6dffb0' : '#ffffff' }).setOrigin(0.5);
            if (!owned) this.padlock(x - st.width / 2 - 14, y + 62);
        });
        this.add.text(W / 2, 700, 'ESC back  ·  1-8 buy upgrade  ·  Z / X / C / V weapon', { fontFamily: F, fontSize: '13px', color: SOV.COLORS.dim }).setOrigin(0.5);
        if (data && data.msg) this.msg.setText(data.msg);
        this.input.keyboard.on('keydown', this.onKey, this);
        this.events.once('shutdown', () => this.input.keyboard.off('keydown', this.onKey, this));
    }

    /** Small padlock glyph centred at x, y (locked weapon). */
    padlock(x, y) {
        const g = this.add.graphics();
        g.lineStyle(2, 0xffffff, 0.9).beginPath();
        g.arc(x, y - 3, 4, Math.PI, 0, false).strokePath();
        g.fillStyle(0xffffff, 0.9).fillRect(x - 6, y - 2, 12, 9);
        g.fillStyle(0x0d111b, 1).fillRect(x - 1, y + 1, 2, 3);
        return g;
    }

    buy(id) {
        const ok = this.armory.buyUpgrade(id);
        audio.playBlip(ok ? 880 : 180, ok ? 'triangle' : 'square');
        this.scene.restart({ from: this.from, msg: ok ? '' : 'Not enough Cyber Cores (or maxed).' });
    }

    style(id) {
        const ok = this.armory.chooseStyle(id);
        audio.playBlip(ok ? 880 : 180, ok ? 'triangle' : 'square');
        this.scene.restart({ from: this.from, msg: ok ? '' : 'Not enough Cyber Cores.' });
    }

    onKey(event) {
        if (!firstKeyEvent(event, 'sovarmory')) return; // Phaser replayed this press in a slow frame
        const K = Phaser.Input.Keyboard.KeyCodes;
        if (event.keyCode === K.ESC) { this.scene.start(this.from === 'SovGameOver' ? 'SovMenu' : this.from); return; }
        const n = event.keyCode - K.ONE;
        if (n >= 0 && n < ARMORY_UPGRADES.length) { this.buy(ARMORY_UPGRADES[n].id); return; }
        const s = STYLE_KEYS.findIndex((k) => K[k] === event.keyCode);
        if (s >= 0) this.style(STYLE_ORDER[s]);
    }
}
