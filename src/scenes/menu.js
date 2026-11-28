import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import { audio } from '../audio.js';
import { preloadSprites, addBackdrop } from '../sprites.js';
import {
    UPGRADES, getShards, loadUpgrades, effectiveStats, buyUpgrade, isAutomatedBrowser,
    loadWeapons, getEquippedWeapon, equipWeapon, unlockWeapon,
} from '../upgrades.js';

const MONO = { fontFamily: CONFIG.UI_FONT };
const CX = CONFIG.ARENA_WIDTH / 2;
const ROW_W = 760;
const ROW_H = 68;
const ROW_TOP = 262;
const ROW_GAP = 14;

// Armory panel
const ARMORY_W = 980;
const ARMORY_H = 430;
const ARMORY_TOP = (CONFIG.ARENA_HEIGHT - ARMORY_H) / 2;
const CARD_W = 292;
const CARD_H = 268;
const CARD_GAP = 22;

const pct = (m) => (m === 1 ? '—' : `${m > 1 ? '+' : '-'}${Math.round(Math.abs(m - 1) * 100)}%`);

/** Short stat lines for a weapon card (relative to the katana). */
function weaponStats(w) {
    const lines = [
        `DAMAGE    x${w.damage}`,
        `REACH     x${w.reach}`,
        `COOLDOWN  x${w.cooldown}`,
    ];
    if (w.knockback !== 1) lines.push(`KNOCKBACK ${pct(w.knockback)}`);
    if (w.comboGain !== 1) lines.push(`COMBO     x${w.comboGain}`);
    if (w.moveSpeed !== 1) lines.push(`SPEED     ${pct(w.moveSpeed)}`);
    return lines.join('\n');
}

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
        this.armory = null;
        this.pointerLockUntil = 0;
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
        this.startBtn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked()) this.startMission(); });

        // Armory button: opens the weapon panel.
        const armoryY = startY + 60;
        this.armoryBtn = this.add
            .rectangle(CX, armoryY, 340, 40, 0x11151d)
            .setStrokeStyle(1, 0xffdd66)
            .setInteractive({ useHandCursor: true });
        this.armoryLabel = this.add
            .text(CX, armoryY, '', { ...MONO, fontSize: '16px', fontStyle: 'bold', color: '#ffdd66' })
            .setOrigin(0.5);
        this.armoryBtn.on('pointerover', () => this.armoryBtn.setFillStyle(0x1a2230));
        this.armoryBtn.on('pointerout', () => this.armoryBtn.setFillStyle(0x11151d));
        this.armoryBtn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked()) this.openArmory(); });

        this.message = this.add
            .text(CX, armoryY + 42, '', { ...MONO, fontSize: '14px', color: '#ff6677' })
            .setOrigin(0.5);
        this.add
            .text(CX, CONFIG.ARENA_HEIGHT - 28, '1 / 2 / 3 or click BUY to upgrade  ·  A armory  ·  M sound  ·  SPACE or click to start', {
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
        btn.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.pointerLocked()) this.buy(i); });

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
        if (this.armoryLabel) {
            this.armoryLabel.setText(`ARMORY  ·  ${CONFIG.WEAPONS[getEquippedWeapon()].name}`);
        }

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
        if (this.armory) {
            this.onArmoryKey(event, K);
            return;
        }
        if (event.keyCode === K.A) {
            this.openArmory();
            return;
        }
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

    // =====================================================================
    // Armory: unlock and equip weapons. Escape or a click outside the panel
    // closes it; everything it creates lives in one container.
    // =====================================================================

    openArmory() {
        if (this.armory || this.starting) return;
        const c = this.add.container(0, 0).setDepth(100);
        const cy = CONFIG.ARENA_HEIGHT / 2;

        // Full-screen dim: a click on it (outside the panel) closes the Armory. The
        // click stops here, so it can't fall through to a button, the scene or a slash.
        const dim = this.add
            .rectangle(CX, cy, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x05070b, 0.8)
            .setInteractive();
        dim.on('pointerdown', (_p, _x, _y, event) => {
            if (event && event.stopPropagation) event.stopPropagation();
            this.closeArmory();
        });
        // The panel itself swallows clicks so they don't reach the dim.
        const panel = this.add
            .rectangle(CX, cy, ARMORY_W, ARMORY_H, 0x0a0c11, 0.97)
            .setStrokeStyle(2, 0x66e0ff)
            .setInteractive();
        const title = this.add
            .text(CX, ARMORY_TOP + 30, 'ARMORY', { ...MONO, fontSize: '30px', fontStyle: 'bold', color: '#66e0ff' })
            .setOrigin(0.5);
        const shards = this.add
            .text(CX + ARMORY_W / 2 - 24, ARMORY_TOP + 30, '', { ...MONO, fontSize: '16px', fontStyle: 'bold', color: '#ffdd66' })
            .setOrigin(1, 0.5);
        const hint = this.add
            .text(CX, ARMORY_TOP + ARMORY_H - 22, '1 / 2 / 3 or click a card to equip or unlock  ·  ESC or click outside to close', {
                ...MONO, fontSize: '13px', color: '#7a8496',
            })
            .setOrigin(0.5);
        const msg = this.add
            .text(CX, ARMORY_TOP + ARMORY_H - 48, '', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: '#ff6677' })
            .setOrigin(0.5);
        c.add([dim, panel, title, shards, hint, msg]);

        const totalW = CONFIG.WEAPON_ORDER.length * CARD_W + (CONFIG.WEAPON_ORDER.length - 1) * CARD_GAP;
        const top = ARMORY_TOP + 64;
        const cards = CONFIG.WEAPON_ORDER.map((id, i) => {
            const w = CONFIG.WEAPONS[id];
            const x = CX - totalW / 2 + i * (CARD_W + CARD_GAP);
            const accent = w.tint ?? 0xe0e6f0;
            const bg = this.add
                .rectangle(x, top, CARD_W, CARD_H, 0x11151d)
                .setOrigin(0)
                .setStrokeStyle(2, 0x2a3242)
                .setInteractive({ useHandCursor: true });
            const stripe = this.add.rectangle(x, top, CARD_W, 4, accent).setOrigin(0);
            const key = this.add.text(x + 16, top + 16, `[${i + 1}]`, { ...MONO, fontSize: '13px', color: '#8899aa' });
            const name = this.add.text(x + 16, top + 40, w.name, {
                ...MONO, fontSize: '20px', fontStyle: 'bold', color: `#${accent.toString(16).padStart(6, '0')}`,
            });
            const blurb = this.add.text(x + 16, top + 72, w.blurb, {
                ...MONO, fontSize: '13px', color: '#aab0bf', wordWrap: { width: CARD_W - 32, useAdvancedWrap: true },
            });
            const stats = this.add.text(x + 16, top + 112, weaponStats(w), {
                ...MONO, fontSize: '13px', color: '#c8d0de', lineSpacing: 3,
            });
            const state = this.add
                .text(x + CARD_W / 2, top + CARD_H - 24, '', { ...MONO, fontSize: '15px', fontStyle: 'bold' })
                .setOrigin(0.5);
            bg.on('pointerover', () => bg.setStrokeStyle(2, accent));
            bg.on('pointerout', () => this.paintCard(this.armory && this.armory.cards[i]));
            bg.on('pointerdown', (p) => { if (!p.rightButtonDown()) this.selectWeapon(i); });
            c.add([bg, stripe, key, name, blurb, stats, state]);
            return { id, bg, state };
        });

        this.armory = { container: c, cards, shards, msg };
        c.setAlpha(0);
        this.tweens.add({ targets: c, alpha: 1, duration: 140 });
        this.refreshArmory();
    }

    paintCard(card) {
        if (!card || !card.bg.active) return;
        const equipped = getEquippedWeapon() === card.id;
        card.bg.setStrokeStyle(2, equipped ? 0x66ffaa : 0x2a3242);
    }

    refreshArmory() {
        const a = this.armory;
        if (!a) return;
        const owned = loadWeapons();
        const equipped = getEquippedWeapon();
        const shards = getShards();
        a.shards.setText(`◆ ${shards}`);
        for (const card of a.cards) {
            const w = CONFIG.WEAPONS[card.id];
            if (card.id === equipped) card.state.setText('EQUIPPED').setColor('#66ffaa');
            else if (owned[card.id]) card.state.setText('EQUIP').setColor('#e0e6f0');
            else card.state.setText(`UNLOCK  ◆ ${w.cost}`).setColor(shards >= w.cost ? '#ffdd66' : '#5a6272');
            this.paintCard(card);
        }
    }

    selectWeapon(index) {
        const a = this.armory;
        const id = CONFIG.WEAPON_ORDER[index];
        if (!a || !id) return;
        const w = CONFIG.WEAPONS[id];
        if (loadWeapons()[id]) {
            equipWeapon(id);
            audio.playSpawn();
            a.msg.setColor('#66ffaa').setText(`${w.name} equipped.`);
        } else {
            const result = unlockWeapon(id);
            if (result === 'unlocked') {
                audio.playChest();
                a.msg.setColor('#66ffaa').setText(`${w.name} unlocked and equipped.`);
            } else if (result === 'poor') {
                audio.playHurt();
                a.msg.setColor('#ff6677').setText(`NEED ${w.cost} SHARDS`);
            } else {
                a.msg.setColor('#ff6677').setText('Could not save. Is storage blocked?');
            }
        }
        this.refreshArmory();
        this.refresh();
    }

    onArmoryKey(event, K) {
        const index = {
            [K.ONE]: 0, [K.NUMPAD_ONE]: 0,
            [K.TWO]: 1, [K.NUMPAD_TWO]: 1,
            [K.THREE]: 2, [K.NUMPAD_THREE]: 2,
        }[event.keyCode];
        if (index !== undefined) this.selectWeapon(index);
        else if (event.keyCode === K.ESC) this.closeArmory();
        else if (event.keyCode === K.M) audio.toggleMute();
    }

    /** True for ARMORY_CLOSE_LOCK_MS after the Armory closes: clicks on the menu are ignored. */
    pointerLocked() {
        return performance.now() < this.pointerLockUntil;
    }

    closeArmory() {
        const a = this.armory;
        if (!a) return;
        this.armory = null;
        this.tweens.killTweensOf(a.container);
        a.container.destroy(); // also removes every card's pointer listeners
        // Attack-input lockout: the closing click (or a held button) must not reach
        // the next run as a sword slash. GameScene hands this deadline to the Player.
        this.pointerLockUntil = performance.now() + CONFIG.ARMORY_CLOSE_LOCK_MS;
        this.registry.set('attackLockUntil', this.pointerLockUntil);
    }

    // scene.start() shuts this scene down (cleanup below runs on 'shutdown').
    startMission() {
        if (this.starting) return;
        this.starting = true;
        this.scene.start('Game');
    }

    cleanup() {
        this.closeArmory();
        this.input.keyboard.off('keydown', this.onKey, this);
        this.input.off('pointerdown', this.unlockAudio, this);
        this.rows = [];
    }
}
