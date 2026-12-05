// Chip Lab (Protocol Chips, M4): spend banked Shards to open prototype and legendary chips
// for every future chip draft and Glitch Market. Opened from Loadout (C, controller Y, the
// CHIP LAB button); BACK returns there. The four starter commons are always open. An
// unlock is permanent (save.chips.unlocked) and never refunded. Every card is read from
// src/data/chips.js, so the screen can't drift from the data.
// Collection (M8): a row of sigils under the cards, one per chip synergy, lit once that pair
// was completed in any run (save.chips.sigils), and a count of chips seen + sigils earned.
//
// Controls  keyboard: arrows / WASD move, U / ENTER / SPACE unlock, ESC back, M mute
//           controller: D-pad move, A unlock, B back
//           mouse / touch: a card focuses it, a focused card (or UNLOCK) buys it, BACK
import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import { audio } from '../audio.js';
import { addBackdrop } from '../sprites.js';
import { pads } from '../gamepad.js';
import { firstKeyEvent } from '../keyonce.js';
import { CHIPS, CHIP_ORDER, CHIP_SYNERGIES, chipUnlockPrice, chipMasteryRank, chipMilestoneWave } from '../data/chips.js';
import { buyChipUnlock, getShards, loadSave } from '../save.js';
import { addBloom } from '../vfx/glow.js';

const MONO = { fontFamily: CONFIG.UI_FONT };
const W = CONFIG.ARENA_WIDTH;
const CX = W / 2;
const BASE = 0x0a0b14;
const RARITY_COLOR = { common: 0x7df9ff, prototype: 0xffb050, legendary: 0xb967ff };
const COLS = 4;
const CARD_W = 290;
const CARD_H = 214;
const GAP = 16;
const TOP = 74;
const LEFT = (W - (COLS * CARD_W + (COLS - 1) * GAP)) / 2;
const TOUCH = 88;
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

/** "PAIRS: OVERVOLT CONDUIT → STORM ECHO" lines for a chip (data-driven). */
function pairLines(id) {
    return CHIP_SYNERGIES.filter((s) => s.requires.includes(id)).map((s) => {
        const other = s.requires.filter((r) => r !== id).map((r) => CHIPS[r].name).join(' + ');
        return `+ ${other} = ${s.name.toUpperCase()}`;
    });
}

/** Where a chip stands for this save: 'starter', 'unlocked' or 'locked' (with its price). */
export function chipLabState(id, save = loadSave()) {
    const price = chipUnlockPrice(id);
    if (price === null) return { status: 'starter', price: null };
    return { status: save.chips.unlocked.includes(id) ? 'unlocked' : 'locked', price };
}

export class ChipLabScene extends Phaser.Scene {
    constructor() {
        super({ key: 'ChipLab' });
    }

    create(data) {
        this.from = data?.from || 'Loadout'; // M10: the main menu opens it too
        this.focus = 0;
        this.leaving = false;
        this.armedAt = performance.now() + CONFIG.ARMORY_CLOSE_LOCK_MS;
        const ptr = this.input.activePointer;
        this.pointerHeld = !!(ptr && ptr.isDown);

        this.cameras.main.setBackgroundColor(BASE);
        addBackdrop(this);
        this.add.rectangle(CX, CONFIG.ARENA_HEIGHT / 2, W, CONFIG.ARENA_HEIGHT, BASE, 0.86);
        this.add.text(CX, 30, 'CHIP LAB', { ...MONO, fontSize: '26px', fontStyle: 'bold', color: '#7df9ff' }).setOrigin(0.5);
        this.add.text(LEFT, 30, 'Unlocks join every future chip draft and Glitch Market.', { ...MONO, fontSize: '12px', color: '#8899aa' }).setOrigin(0, 0.5);
        this.balance = this.add.text(W - LEFT, 30, '', { ...MONO, fontSize: '16px', fontStyle: 'bold', color: '#ffdd66' }).setOrigin(1, 0.5);

        this.cards = CHIP_ORDER.map((id, i) => this.buildCard(id, i));
        this.sigils = CHIP_SYNERGIES.map((syn, i) => this.buildSigil(syn, i));
        this.message = this.add.text(CX, 600, '', { ...MONO, fontSize: '14px', fontStyle: 'bold', color: '#ff6677' }).setOrigin(0.5);
        this.backBtn = this.button(110, 660, 150, 'BACK  [ESC]', 0x8899aa, () => this.back());
        this.buyBtn = this.button(CX, 660, 280, 'UNLOCK  [U]', 0xffb050, () => this.buyFocused());
        this.add.text(CX, 702, '← → ↑ ↓ choose   ·   U / ENTER unlock   ·   ESC back   ·   controller: D-pad, A unlock, B back', {
            ...MONO, fontSize: '12px', color: '#7a8496',
        }).setOrigin(0.5);
        this.bloomFX = addBloom(this);

        this.input.keyboard.on('keydown', this.onKey, this);
        this.input.on('pointerup', this.onPointerUp, this);
        this.events.once('shutdown', () => {
            this.input.keyboard.off('keydown', this.onKey, this);
            this.input.off('pointerup', this.onPointerUp, this);
        });
        this.refresh();
    }

    buildCard(id, i) {
        const c = CHIPS[id];
        const color = RARITY_COLOR[c.rarity];
        const x = LEFT + (i % COLS) * (CARD_W + GAP);
        const y = TOP + Math.floor(i / COLS) * (CARD_H + GAP);
        const bg = this.add.rectangle(x, y, CARD_W, CARD_H, 0x0d0f1a, 0.94).setOrigin(0).setStrokeStyle(2, color, 0.4);
        bg.setInteractive({ useHandCursor: true });
        bg.on('pointerdown', (p) => {
            if (!this.pointerOk(p)) return;
            if (this.focus === i) this.buyFocused();
            else this.setFocus(i);
        });
        const accent = this.add.rectangle(x, y, CARD_W, 4, color).setOrigin(0);
        const name = this.add.text(x + 14, y + 16, c.name.toUpperCase(), { ...MONO, fontSize: '16px', fontStyle: 'bold', color: hex(color) });
        const rarity = this.add.text(x + 14, y + 38, c.rarity.toUpperCase(), { ...MONO, fontSize: '11px', fontStyle: 'bold', color: '#8899aa' });
        const desc = this.add.text(x + 14, y + 58, c.description, {
            ...MONO, fontSize: '12px', color: '#c8d0de', lineSpacing: 2, wordWrap: { width: CARD_W - 28, useAdvancedWrap: true },
        });
        const pairs = this.add.text(x + 14, y + CARD_H - 62, pairLines(id).join('\n'), {
            ...MONO, fontSize: '11px', color: '#ffe066', lineSpacing: 2, wordWrap: { width: CARD_W - 28, useAdvancedWrap: true },
        });
        const status = this.add.text(x + 14, y + CARD_H - 24, '', { ...MONO, fontSize: '13px', fontStyle: 'bold', color: '#66ff88' });
        return { id, bg, accent, name, rarity, desc, pairs, status, color };
    }

    /** One sigil slot of the collection row, in the card columns. */
    buildSigil(syn, i) {
        const x = LEFT + (i % COLS) * (CARD_W + GAP);
        const y = TOP + 2 * (CARD_H + GAP);
        const bg = this.add.rectangle(x, y, CARD_W, 46, 0x0d0f1a, 0.94).setOrigin(0).setStrokeStyle(1, 0x3a4252, 1);
        const name = this.add.text(x + 14, y + 7, '', { ...MONO, fontSize: '13px', fontStyle: 'bold', color: '#ffe066' });
        const hint = this.add.text(x + 14, y + 26, syn.requires.map((r) => CHIPS[r].name).join(' + '), { ...MONO, fontSize: '11px', color: '#8899aa' });
        return { id: syn.id, syn, bg, name, hint };
    }

    button(x, y, w, label, color, act) {
        const bg = this.add.rectangle(x, y, w, 46, 0x0d1118, 0.95).setStrokeStyle(2, color);
        bg.setInteractive({
            hitArea: new Phaser.Geom.Rectangle(0, (46 - TOUCH) / 2, w, TOUCH), hitAreaCallback: Phaser.Geom.Rectangle.Contains, useHandCursor: true,
        });
        const text = this.add.text(x, y, label, { ...MONO, fontSize: '16px', fontStyle: 'bold', color: hex(color) }).setOrigin(0.5);
        bg.on('pointerdown', (p) => { if (this.pointerOk(p)) act(); });
        return { bg, text };
    }

    refresh() {
        const save = loadSave();
        const sigils = save.chips.sigils || [];
        const seen = new Set([...save.chips.seen, ...Object.keys(save.chips.mastery)]);
        this.collected = seen.size + sigils.length;
        this.balance.setText(`COLLECTION ${this.collected}/${CHIP_ORDER.length + CHIP_SYNERGIES.length}   ◆ ${getShards(save)} SHARDS`);
        for (const s of this.sigils) {
            const on = sigils.includes(s.id);
            s.name.setText(on ? `◆ SIGIL · ${s.syn.name.toUpperCase()}` : '◇ SIGIL · ???').setColor(on ? '#ffe066' : '#5a6272');
            s.bg.setStrokeStyle(1, on ? 0xffe066 : 0x3a4252, on ? 0.8 : 1);
        }
        this.cards.forEach((card, i) => {
            const st = chipLabState(card.id, save);
            const focused = i === this.focus;
            const open = st.status !== 'locked';
            card.bg.setStrokeStyle(focused ? 3 : 2, card.color, focused ? 1 : 0.35);
            for (const o of [card.name, card.desc, card.pairs, card.accent]) o.setAlpha(open ? 1 : 0.55);
            const picks = save.chips.mastery[card.id] || 0;
            const rank = chipMasteryRank(picks);
            const used = `${picks} picks${rank ? ` · MASTERY ${'I'.repeat(rank)}` : ''}`;
            if (st.status === 'starter') card.status.setColor('#66ff88').setText(`STARTER · ${used}`);
            else if (st.status === 'unlocked') card.status.setColor('#66ff88').setText(`UNLOCKED · ${used}`);
            else card.status.setColor(getShards(save) >= st.price ? '#ffdd66' : '#ff6677').setText(`LOCKED · ◆ ${st.price} / WAVE ${chipMilestoneWave(card.id)}${focused ? '  [U]' : ''}`);
        });
        const st = chipLabState(CHIP_ORDER[this.focus], save);
        const can = st.status === 'locked';
        this.buyBtn.bg.setAlpha(can ? 1 : 0.4);
        this.buyBtn.text.setAlpha(can ? 1 : 0.4).setText(can ? `UNLOCK ◆ ${st.price}  [U]` : 'UNLOCKED');
    }

    setFocus(i) {
        const n = this.cards.length;
        this.focus = ((i % n) + n) % n;
        this.message.setText('');
        audio.playBlip(440);
        this.refresh();
    }

    /** Spends banked Shards on the focused chip. Returns the save result ('bought', 'poor', 'owned'). */
    buyFocused() {
        if (this.leaving) return null;
        const id = CHIP_ORDER[this.focus];
        const name = CHIPS[id].name;
        const result = buyChipUnlock(id);
        if (result === 'bought') {
            this.message.setColor('#66ff88').setText(`${name} unlocked: it can show up in drafts and the market.  ◆ ${getShards()} left`);
            audio.playChest();
        } else if (result === 'poor') {
            this.message.setColor('#ff6677').setText(`${name} needs ◆ ${chipUnlockPrice(id)} (you have ◆ ${getShards()}), or reach wave ${chipMilestoneWave(id)}.`);
            audio.playHurt();
        } else {
            this.message.setColor('#8899aa').setText(`${name} is already in your draft pool.`);
        }
        this.refresh();
        return result;
    }

    back() {
        if (this.leaving) return;
        this.leaving = true;
        this.scene.start(this.from);
    }

    armed() {
        return performance.now() >= this.armedAt;
    }

    pointerOk(p) {
        return this.armed() && !this.pointerHeld && !(p && p.rightButtonDown && p.rightButtonDown());
    }

    onPointerUp() {
        this.pointerHeld = false;
    }

    onKey(event) {
        if (!event || event.repeat || !this.armed() || this.leaving) return;
        if (!firstKeyEvent(event, 'chiplab')) return;
        if (!this.scene.isActive()) return;
        audio.unlock();
        const K = Phaser.Input.Keyboard.KeyCodes;
        const k = event.keyCode;
        if (k === K.LEFT || k === K.A) this.setFocus(this.focus - 1);
        else if (k === K.RIGHT || k === K.D) this.setFocus(this.focus + 1);
        else if (k === K.UP || k === K.W) this.setFocus(this.focus - COLS);
        else if (k === K.DOWN || k === K.S) this.setFocus(this.focus + COLS);
        else if (k === K.U || k === K.ENTER || k === K.SPACE) this.buyFocused();
        else if (k === K.ESC) this.back();
        else if (k === K.M) audio.toggleMute();
    }

    update() {
        if (!pads.count() || this.leaving || !this.armed()) return;
        if (pads.navPressed('left')) this.setFocus(this.focus - 1);
        else if (pads.navPressed('right')) this.setFocus(this.focus + 1);
        else if (pads.navPressed('up')) this.setFocus(this.focus - COLS);
        else if (pads.navPressed('down')) this.setFocus(this.focus + COLS);
        else if (pads.anyPressed('a') >= 0) this.buyFocused();
        else if (pads.anyPressed('b') >= 0) this.back();
    }
}
