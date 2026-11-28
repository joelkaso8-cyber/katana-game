import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import { audio } from '../audio.js';

const BAR_W = 200;
const BAR_H = 12;
const MONO = { fontFamily: CONFIG.UI_FONT };
const D = CONFIG.DIALOGUE;

// Dialogue box geometry
const BOX_X = 48;
const BOX_W = CONFIG.ARENA_WIDTH - BOX_X * 2;
const BOX_Y = CONFIG.ARENA_HEIGHT - D.BOX_MARGIN_BOTTOM - D.BOX_HEIGHT;
const PORTRAIT = 148;
const TEXT_X = BOX_X + 24 + PORTRAIT + 28;
const TEXT_W = BOX_X + BOX_W - 32 - TEXT_X;

function formatTime(ms) {
    if (ms === null || ms === undefined) return '--:--.--';
    const totalSec = ms / 1000;
    const mins = Math.floor(totalSec / 60);
    const secs = (totalSec % 60).toFixed(2).padStart(5, '0');
    return `${String(mins).padStart(2, '0')}:${secs}`;
}

function cssColor(n) {
    return `#${n.toString(16).padStart(6, '0')}`;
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

        // Level + XP toward the next level
        this.levelText = this.add.text(36, 170, 'LV 1', { ...MONO, fontSize: '12px', color: '#8899aa' });
        this.add.rectangle(36, 194, BAR_W, 6, 0x222831).setOrigin(0, 0.5);
        this.xpFill = this.add.rectangle(36, 194, BAR_W, 6, 0xffdd66).setOrigin(0, 0.5);
        this.xpFill.scaleX = 0;

        this.fpsText = this.add.text(36, 212, 'FPS: --', {
            ...MONO,
            fontSize: '12px',
            color: '#7a8496',
        });

        this.waveText = this.add
            .text(CONFIG.ARENA_WIDTH / 2, 24, `WAVE 1 / ${CONFIG.WAVES.length}`, {
                ...MONO,
                fontSize: '16px',
                color: '#aab0bf',
                fontStyle: 'bold',
            })
            .setOrigin(0.5, 0);

        this.buildBossBar();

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

        // Dark strip so the hint stays readable over the steel floor tiles.
        const hintBg = this.add
            .rectangle(CONFIG.ARENA_WIDTH / 2, CONFIG.ARENA_HEIGHT - 19, 10, 22, 0x0d0f14, 0.8);
        const hint = this.add
            .text(
                CONFIG.ARENA_WIDTH / 2,
                CONFIG.ARENA_HEIGHT - 12,
                'A/D Move  ·  SPACE Jump/Wall-Jump  ·  S Drop  ·  SHIFT/RMB Dash  ·  J/LMB Slash/Parry  ·  E Slow-Mo  ·  R Restart',
                { ...MONO, fontSize: '12px', color: '#7a8496' }
            )
            .setOrigin(0.5, 1);
        hintBg.setSize(hint.width + 28, 22);

        // ----- Dialogue -----
        // The scene instance is reused on restart, so reset all dialogue state here.
        this.dialogueVisible = false;
        this.dialogueBound = false;
        this.isTyping = false;
        this.typeTimer = null;
        this.currentSpeakerId = null;
        this.currentText = '';
        this.wrappedText = '';
        this.typedChars = 0;
        this.currentChoices = null;
        this.lineSkippable = false;
        this.lineCallbacks = null;
        this.lastAdvanceAt = 0;
        this.choiceButtons = [];

        this.buildDialogueBox();
        // Phaser fires key handlers a frame after the native event, so preventDefault
        // inside keydown-TAB is too late on its own. Capturing TAB blocks the browser
        // focus switch at the native event.
        this.input.keyboard.addCapture('TAB');

        // ----- Skill select -----
        this.skillVisible = false;
        this.skillBound = false;
        this.skillOffers = null;
        this.skillArmedAt = 0;
        this.skillContainer = null;
        this.bindSkillEvents();

        this.events.once('shutdown', this.cleanupDialogueInput, this);
        this.events.once('shutdown', this.unbindBossEvents, this);
        this.events.once('shutdown', this.cleanupSkillUI, this);
        this.dialogueReady = true;
        this.skillUIReady = true;
    }

    update() {
        if (!this.player) return;

        const hpPct = this.player.hp / this.player.maxHp;
        this.hpFill.scaleX = hpPct;
        this.hpFill.setFillStyle(hpPct <= 0.3 ? 0xff4466 : 0x66e0ff);

        const dashPct = 1 - Math.max(0, this.player.dashCooldownTimer / this.player.dashCooldown());
        this.dashFill.scaleX = dashPct;
        this.dashFill.setFillStyle(dashPct >= 1 ? 0x66e0ff : 0x4a5262);

        const focusPct = this.timeController.slowmoEnergy / (this.timeController.maxEnergy || 100);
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
            this.updateXpHUD();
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

    // =====================================================================
    // Boss health bar (final wave only)
    // =====================================================================

    buildBossBar() {
        const cx = CONFIG.ARENA_WIDTH / 2;
        this.bossBarWidth = 360;
        this.bossName = this.add
            .text(cx, 52, '', { ...MONO, fontSize: '11px', color: '#ff8a8a', fontStyle: 'bold' })
            .setOrigin(0.5, 0);
        this.bossBarBg = this.add
            .rectangle(cx - this.bossBarWidth / 2, 72, this.bossBarWidth, 6, 0x2a1a1f)
            .setOrigin(0, 0.5)
            .setStrokeStyle(1, 0x5a2a33);
        this.bossBarFill = this.add
            .rectangle(cx - this.bossBarWidth / 2, 72, this.bossBarWidth, 6, 0xff3344)
            .setOrigin(0, 0.5);
        this.bossBarParts = [this.bossName, this.bossBarBg, this.bossBarFill];
        this.hideBossBar();

        // The Game scene's emitter outlives this UI scene across restarts, so the
        // listeners are removed again on shutdown (unbindBossEvents).
        const events = this.gameScene && this.gameScene.events;
        if (events) {
            events.on('boss-spawn', this.onBossSpawn, this);
            events.on('boss-hp', this.onBossHp, this);
            events.on('boss-defeated', this.hideBossBar, this);
        }
    }

    onBossSpawn({ name, hp, maxHp }) {
        if (!this.bossBarFill || !this.bossBarFill.active) return;
        this.bossName.setText(name);
        this.bossBarParts.forEach((o) => o.setVisible(true));
        this.onBossHp(hp, maxHp);
    }

    onBossHp(hp, maxHp) {
        if (!this.bossBarFill || !this.bossBarFill.active) return;
        const pct = Math.max(0, Math.min(1, hp / maxHp));
        this.bossBarFill.scaleX = pct;
        this.bossHpShown = hp;
    }

    hideBossBar() {
        if (!this.bossBarParts) return;
        this.bossBarParts.forEach((o) => o.active && o.setVisible(false));
    }

    unbindBossEvents() {
        const events = this.gameScene && this.gameScene.events;
        if (!events) return;
        events.off('boss-spawn', this.onBossSpawn, this);
        events.off('boss-hp', this.onBossHp, this);
        events.off('boss-defeated', this.hideBossBar, this);
    }

    // Level L runs from XP_PER_LEVEL * (L - 1) to XP_PER_LEVEL * L total XP.
    updateXpHUD() {
        const g = this.gameScene;
        if (typeof g.level !== 'number') return;
        const floor = CONFIG.XP_PER_LEVEL * (g.level - 1);
        const next = CONFIG.XP_PER_LEVEL * g.level;
        this.xpFill.scaleX = Math.max(0, Math.min(1, (g.xp - floor) / (next - floor)));
        this.levelText.setText(`LV ${g.level}   XP ${g.xp} / ${next}`);
    }

    // =====================================================================
    // Skill select (level-up)
    // =====================================================================

    // Like the boss bar, this listener sits on the Game scene's emitter, which
    // outlives this scene across restarts, so cleanupSkillUI removes it.
    bindSkillEvents() {
        const events = this.gameScene && this.gameScene.events;
        if (!events) return;
        events.on('skill-select', this.showSkillSelect, this);
    }

    showSkillSelect({ level, offers }) {
        if (!this.skillUIReady) return;
        this.hideSkillSelect();
        this.skillOffers = offers;
        this.skillArmedAt = performance.now() + CONFIG.SKILL_ARM_MS;

        const cx = CONFIG.ARENA_WIDTH / 2;
        const c = this.add.container(0, 0).setDepth(300);
        this.skillContainer = c;

        const dim = this.add.rectangle(
            cx, CONFIG.ARENA_HEIGHT / 2, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x05070b, 0.72
        );
        const title = this.add
            .text(cx, 168, `LEVEL ${level}`, { ...MONO, fontSize: '40px', fontStyle: 'bold', color: '#ffdd66' })
            .setOrigin(0.5);
        const sub = this.add
            .text(cx, 212, 'Chronos adapts. Choose one.', { ...MONO, fontSize: '16px', color: '#aab0bf' })
            .setOrigin(0.5);
        const nums = offers.map((_, i) => String(i + 1));
        const keys = nums.length > 1 ? `${nums.slice(0, -1).join(', ')} or ${nums[nums.length - 1]}` : nums[0];
        const hint = this.add
            .text(cx, 448, `Press ${keys} or click a card`, { ...MONO, fontSize: '14px', color: '#8899aa' })
            .setOrigin(0.5);
        c.add([dim, title, sub, hint]);

        const cardW = 300;
        const cardH = 150;
        const gap = 28;
        const totalW = offers.length * cardW + (offers.length - 1) * gap;
        const top = 260;
        offers.forEach((skill, i) => {
            const x = cx - totalW / 2 + i * (cardW + gap);
            const color = cssColor(skill.color);
            const bg = this.add
                .rectangle(x, top, cardW, cardH, 0x0a0c11, 0.96)
                .setOrigin(0)
                .setStrokeStyle(2, 0x2a3242)
                .setInteractive({ useHandCursor: true });
            const accent = this.add.rectangle(x, top, cardW, 4, skill.color).setOrigin(0);
            const key = this.add.text(x + 20, top + 22, `[${i + 1}]`, { ...MONO, fontSize: '14px', color: '#8899aa' });
            const name = this.add.text(x + 20, top + 56, skill.name, {
                ...MONO, fontSize: '20px', fontStyle: 'bold', color,
            });
            const desc = this.add.text(x + 20, top + 100, skill.description, {
                ...MONO,
                fontSize: '16px',
                color: '#e0e6f0',
                lineSpacing: 4,
                wordWrap: { width: cardW - 40, useAdvancedWrap: true },
            });

            bg.on('pointerover', () => bg.setStrokeStyle(2, skill.color));
            bg.on('pointerout', () => bg.setStrokeStyle(2, 0x2a3242));
            bg.on('pointerdown', (pointer) => {
                if (pointer.rightButtonDown()) return;
                this.pickSkill(i);
            });
            c.add([bg, accent, key, name, desc]);
        });

        // Fades in over the arm delay, so the cards visibly wake up before they take input.
        c.setAlpha(0);
        this.tweens.add({ targets: c, alpha: 1, duration: CONFIG.SKILL_ARM_MS });

        this.skillVisible = true;
        this.bindSkillInput();
    }

    pickSkill(index) {
        if (!this.skillVisible || !this.skillOffers) return;
        if (performance.now() < this.skillArmedAt) return;
        const skill = this.skillOffers[index];
        if (!skill) return;
        this.hideSkillSelect();
        this.gameScene.events.emit('skill-chosen', skill.id);
    }

    onSkillKey(event) {
        if (!event || event.repeat) return;
        const K = Phaser.Input.Keyboard.KeyCodes;
        const index = {
            [K.ONE]: 0, [K.NUMPAD_ONE]: 0,
            [K.TWO]: 1, [K.NUMPAD_TWO]: 1,
            [K.THREE]: 2, [K.NUMPAD_THREE]: 2,
        }[event.keyCode];
        if (index !== undefined) this.pickSkill(index);
    }

    bindSkillInput() {
        if (this.skillBound) return;
        this.skillBound = true;
        this.input.keyboard.on('keydown', this.onSkillKey, this);
    }

    unbindSkillInput() {
        if (!this.skillBound) return;
        this.skillBound = false;
        this.input.keyboard.off('keydown', this.onSkillKey, this);
    }

    hideSkillSelect() {
        this.unbindSkillInput();
        this.skillVisible = false;
        this.skillOffers = null;
        if (this.skillContainer) {
            this.skillContainer.destroy();
            this.skillContainer = null;
        }
    }

    cleanupSkillUI() {
        this.hideSkillSelect();
        this.skillUIReady = false;
        const events = this.gameScene && this.gameScene.events;
        if (events) events.off('skill-select', this.showSkillSelect, this);
    }

    // =====================================================================
    // Dialogue
    // =====================================================================

    buildDialogueBox() {
        const c = this.add.container(0, 0).setDepth(300).setVisible(false);
        this.dialogueContainer = c;

        const bg = this.add
            .rectangle(BOX_X, BOX_Y, BOX_W, D.BOX_HEIGHT, 0x0a0c11, 0.94)
            .setOrigin(0)
            .setStrokeStyle(2, 0x2a3242);
        this.dialogueAccent = this.add
            .rectangle(BOX_X, BOX_Y, 4, D.BOX_HEIGHT, 0x66e0ff)
            .setOrigin(0);

        // Portrait square with the speaker's initial
        this.portraitFrame = this.add
            .rectangle(BOX_X + 24, BOX_Y + 24, PORTRAIT, PORTRAIT, 0x11151d)
            .setOrigin(0)
            .setStrokeStyle(2, 0x66e0ff);
        this.portraitInitial = this.add
            .text(BOX_X + 24 + PORTRAIT / 2, BOX_Y + 24 + PORTRAIT / 2 - 8, '', {
                ...MONO,
                fontSize: '64px',
                fontStyle: 'bold',
                color: '#66e0ff',
            })
            .setOrigin(0.5);
        this.portraitTag = this.add
            .text(BOX_X + 24 + PORTRAIT / 2, BOX_Y + 24 + PORTRAIT - 14, '', {
                ...MONO,
                fontSize: '11px',
                color: '#7a8496',
            })
            .setOrigin(0.5);

        this.speakerName = this.add.text(TEXT_X, BOX_Y + 22, '', {
            ...MONO,
            fontSize: '18px',
            fontStyle: 'bold',
            color: '#66e0ff',
        });
        this.speakerTag = this.add.text(TEXT_X, BOX_Y + 27, '', {
            ...MONO,
            fontSize: '12px',
            color: '#7a8496',
        });

        this.bodyText = this.add.text(TEXT_X, BOX_Y + 58, '', {
            ...MONO,
            fontSize: '18px',
            color: '#e0e6f0',
            lineSpacing: 6,
            wordWrap: { width: TEXT_W, useAdvancedWrap: true },
        });

        const hintStyle = { ...MONO, fontSize: '12px', color: '#8899aa' };
        this.continueHint = this.add
            .text(BOX_X + BOX_W - 24, BOX_Y + D.BOX_HEIGHT - 16, 'SPACE ▸ continue', hintStyle)
            .setOrigin(1, 1)
            .setVisible(false);
        this.continueBlink = this.tweens.add({
            targets: this.continueHint,
            alpha: 0.3,
            yoyo: true,
            repeat: -1,
            duration: 500,
        });
        this.choiceHint = this.add
            .text(BOX_X + BOX_W - 24, BOX_Y + D.BOX_HEIGHT - 16, 'Press 1 or 2 to answer', {
                ...hintStyle,
                color: '#ffdd66',
            })
            .setOrigin(1, 1)
            .setVisible(false);
        this.skipHint = this.add
            .text(BOX_X + BOX_W - 24, BOX_Y + 18, 'TAB skip', { ...hintStyle, color: '#556070' })
            .setOrigin(1, 0)
            .setVisible(false);

        c.add([
            bg, this.dialogueAccent, this.portraitFrame, this.portraitInitial,
            this.portraitTag, this.speakerName, this.speakerTag, this.bodyText,
            this.continueHint, this.choiceHint, this.skipHint,
        ]);
    }

    showDialogueLine({ speaker, text, choices, skippable, onContinue, onChoice, onSkip }) {
        if (!this.dialogueContainer) return;

        this.lineCallbacks = { onContinue, onChoice, onSkip };
        this.currentSpeakerId = speaker.id;
        this.currentSpeaker = speaker;
        this.currentText = text || '';
        this.currentChoices = choices && choices.length ? choices : null;
        this.lineSkippable = !!skippable;
        this.clearChoices();

        const color = cssColor(speaker.color);
        this.dialogueAccent.setFillStyle(speaker.color);
        this.portraitFrame.setStrokeStyle(2, speaker.color);
        this.portraitInitial.setText(speaker.name.replace(/^DR\.\s*/, '').charAt(0)).setColor(color);
        this.portraitTag.setText(speaker.tag);
        this.speakerName.setText(speaker.name).setColor(color);
        this.speakerTag.setText(`// ${speaker.tag}`);
        this.speakerTag.x = this.speakerName.x + this.speakerName.width + 12;

        this.continueHint.setVisible(false);
        this.choiceHint.setVisible(false);
        this.skipHint.setVisible(this.lineSkippable);

        this.dialogueContainer.setVisible(true);
        this.dialogueVisible = true;
        this.bindDialogueInput();
        this.startTypewriter();
    }

    startTypewriter() {
        this.stopTypewriter();
        // Pre-wrap the full line so words don't jump to the next row mid-typing.
        this.wrappedText = this.bodyText.getWrappedText(this.currentText).join('\n');
        this.typedChars = 0;
        this.bodyText.setText('');

        if (this.wrappedText.length === 0) {
            this.onLineTyped();
            return;
        }

        this.isTyping = true;
        this.typeTimer = this.time.addEvent({
            delay: D.TYPEWRITER_MS,
            loop: true,
            callback: this.typeTick,
            callbackScope: this,
        });
    }

    typeTick() {
        this.typedChars++;
        this.bodyText.setText(this.wrappedText.slice(0, this.typedChars));

        const ch = this.wrappedText.charAt(this.typedChars - 1);
        if (this.typedChars % 2 === 0 && ch.trim() !== '') {
            if (this.currentSpeaker.id === 'guard') audio.playGuardBlip();
            else audio.playBlip(this.currentSpeaker.pitch, this.currentSpeaker.waveType);
        }

        if (this.typedChars >= this.wrappedText.length) this.onLineTyped();
    }

    stopTypewriter() {
        if (this.typeTimer) {
            this.typeTimer.remove(false);
            this.typeTimer = null;
        }
    }

    onLineTyped() {
        this.stopTypewriter();
        this.isTyping = false;
        this.bodyText.setText(this.wrappedText);

        if (this.currentChoices) {
            this.renderChoices(this.currentChoices);
            this.choiceHint.setVisible(true);
        } else {
            this.continueHint.setVisible(true);
        }
    }

    renderChoices(choices) {
        this.clearChoices();
        const btnW = (TEXT_W - 16) / 2;
        const btnH = 36;
        const y = BOX_Y + 122;

        choices.forEach((choice, i) => {
            const x = TEXT_X + i * (btnW + 16);
            const bg = this.add
                .rectangle(x, y, btnW, btnH, 0x161b25)
                .setOrigin(0)
                .setStrokeStyle(1, 0x3b4456)
                .setInteractive({ useHandCursor: true });
            const label = this.add
                .text(x + 14, y + btnH / 2, `[${choice.key}] ${choice.label}`, {
                    ...MONO,
                    fontSize: '15px',
                    color: '#e0e6f0',
                })
                .setOrigin(0, 0.5);

            bg.on('pointerover', () => bg.setFillStyle(0x1f2633).setStrokeStyle(1, 0xffdd66));
            bg.on('pointerout', () => bg.setFillStyle(0x161b25).setStrokeStyle(1, 0x3b4456));
            bg.on('pointerdown', () => this.selectChoice(i));

            this.dialogueContainer.add([bg, label]);
            this.choiceButtons.push(bg, label);
        });
    }

    clearChoices() {
        for (const obj of this.choiceButtons) obj.destroy();
        this.choiceButtons = [];
    }

    passDebounce() {
        const now = performance.now();
        if (now - this.lastAdvanceAt < D.ADVANCE_DEBOUNCE_MS) return false;
        this.lastAdvanceAt = now;
        return true;
    }

    selectChoice(index) {
        if (!this.dialogueVisible || !this.currentChoices) return;
        const choice = this.currentChoices[index];
        if (!choice || !this.passDebounce()) return;
        if (this.isTyping) this.onLineTyped();
        this.clearChoices();
        this.currentChoices = null;
        this.lineCallbacks.onChoice(choice);
    }

    handleDialogueAdvance() {
        if (!this.dialogueVisible || !this.passDebounce()) return;
        if (this.isTyping) {
            this.onLineTyped();
            return;
        }
        if (this.currentChoices) return; // must pick an answer
        this.lineCallbacks.onContinue();
    }

    // ----- Input -----

    onAdvanceKey(event) {
        if (event && event.repeat) return;
        this.handleDialogueAdvance();
    }

    onChoiceOneKey(event) {
        if (event && event.repeat) return;
        this.selectChoice(0);
    }

    onChoiceTwoKey(event) {
        if (event && event.repeat) return;
        this.selectChoice(1);
    }

    onSkipKey(event) {
        if (event) event.preventDefault();
        if (!this.dialogueVisible || !this.lineSkippable) return;
        this.lineCallbacks.onSkip();
    }

    onDialoguePointer(pointer, currentlyOver) {
        if (currentlyOver && currentlyOver.length > 0) return; // a choice button handles it
        if (pointer.rightButtonDown()) return;
        this.handleDialogueAdvance();
    }

    bindDialogueInput() {
        if (this.dialogueBound) return;
        this.dialogueBound = true;
        const kb = this.input.keyboard;
        kb.on('keydown-SPACE', this.onAdvanceKey, this);
        kb.on('keydown-ENTER', this.onAdvanceKey, this);
        kb.on('keydown-ONE', this.onChoiceOneKey, this);
        kb.on('keydown-NUMPAD_ONE', this.onChoiceOneKey, this);
        kb.on('keydown-TWO', this.onChoiceTwoKey, this);
        kb.on('keydown-NUMPAD_TWO', this.onChoiceTwoKey, this);
        kb.on('keydown-TAB', this.onSkipKey, this);
        this.input.on('pointerdown', this.onDialoguePointer, this);
    }

    unbindDialogueInput() {
        if (!this.dialogueBound) return;
        this.dialogueBound = false;
        const kb = this.input.keyboard;
        kb.off('keydown-SPACE', this.onAdvanceKey, this);
        kb.off('keydown-ENTER', this.onAdvanceKey, this);
        kb.off('keydown-ONE', this.onChoiceOneKey, this);
        kb.off('keydown-NUMPAD_ONE', this.onChoiceOneKey, this);
        kb.off('keydown-TWO', this.onChoiceTwoKey, this);
        kb.off('keydown-NUMPAD_TWO', this.onChoiceTwoKey, this);
        kb.off('keydown-TAB', this.onSkipKey, this);
        this.input.off('pointerdown', this.onDialoguePointer, this);
    }

    hideDialogue() {
        this.stopTypewriter();
        this.isTyping = false;
        this.dialogueVisible = false;
        this.currentChoices = null;
        this.lineCallbacks = null;
        this.currentSpeakerId = null;
        this.unbindDialogueInput();
        if (!this.dialogueContainer) return; // UI already shut down
        this.clearChoices();
        this.dialogueContainer.setVisible(false);
    }

    cleanupDialogueInput() {
        this.hideDialogue();
        this.dialogueContainer = null;
        this.dialogueReady = false;
    }

    // =====================================================================
    // End cards
    // =====================================================================

    showGameOver(stats) {
        this.renderEndCard('PREDICTION FAILED', '#ff4466', stats, {
            subtitle: '"No... that won\'t work."',
            prompt: 'Press R to Rewind  ·  spend Shards',
        });
    }

    showVictory(stats) {
        this.renderEndCard('STAGE CLEAR', '#66ffaa', stats, {
            subtitle: 'Vance will run it again tomorrow.',
            prompt: 'Press R to Restart  ·  spend Shards',
        });
    }

    renderEndCard(title, titleColor, stats, { subtitle, prompt }) {
        this.hideDialogue();
        this.hideSkillSelect();
        this.hideBossBar();
        const cx = CONFIG.ARENA_WIDTH / 2;
        const cy = CONFIG.ARENA_HEIGHT / 2;

        this.add
            .rectangle(cx, cy, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x000000, 0.72)
            .setDepth(200);

        this.add
            .text(cx, cy - 110, title, {
                ...MONO,
                fontSize: '58px',
                color: titleColor,
                fontStyle: 'bold',
            })
            .setOrigin(0.5)
            .setDepth(201);

        this.add
            .text(cx, cy - 58, subtitle, {
                ...MONO,
                fontSize: '18px',
                color: '#aab0bf',
                fontStyle: 'italic',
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

        if (typeof stats.shardsEarned === 'number') {
            this.add
                .text(cx, cy + 104, `+${stats.shardsEarned} CHRONOS SHARDS   ·   total ${stats.shardsTotal}`, {
                    ...MONO,
                    fontSize: '16px',
                    color: '#66e0ff',
                    fontStyle: 'bold',
                })
                .setOrigin(0.5)
                .setDepth(201);
        }

        this.add
            .text(cx, cy + 150, prompt, {
                ...MONO,
                fontSize: '20px',
                color: '#ffffff',
            })
            .setOrigin(0.5)
            .setDepth(201);
    }
}
