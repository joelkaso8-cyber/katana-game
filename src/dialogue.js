import {
    SPEAKERS,
    INTRO_DIALOGUE, WAVE_COMMS, OUTRO_TWIST, VANCE_DEFEAT, TRUE_ENDING,
    resolveIntroFinal, resolveOutroFinal,
} from './story.js';

export class DialogueRunner {
    constructor(gameScene) {
        this.gameScene = gameScene;
        this.uiScene = gameScene.scene.get('UI');
        this.active = false;
        this.queue = [];
        this.currentScript = null;
        this.currentLineIndex = 0;
        this.onComplete = null;
    }

    play(script, { onComplete } = {}) {
        if (this.active) {
            this.queue.push({ script, onComplete });
            return;
        }
        this.active = true;
        this.currentScript = script;
        this.currentLineIndex = 0;
        this.onComplete = onComplete || null;
        this.gameScene.dialogueActive = true;
        this.pauseWorld();
        this.next();
    }

    skip() {
        if (!this.active) return;
        this.finish();
    }

    next() {
        if (!this.active) return;
        if (this.currentLineIndex >= this.currentScript.lines.length) {
            this.finish();
            return;
        }
        const raw = this.currentScript.lines[this.currentLineIndex++];
        const line = this.resolve(raw);
        const speaker = SPEAKERS[line.speaker];
        if (!speaker) { this.next(); return; }
        this.uiScene.showDialogueLine({
            speaker,
            text: line.text,
            choices: line.choices || null,
            skippable: !!this.currentScript.skippable,
            onContinue: () => this.next(),
            onChoice: (choice) => {
                this.gameScene.dialogueTone = choice.tone;
                this.next();
            },
            onSkip: () => this.skip(),
        });
    }

    resolve(raw) {
        if (!raw.toneBased) return raw;
        const tone = this.gameScene.dialogueTone || 'cold';
        const text = raw.scope === 'intro'
            ? resolveIntroFinal(tone)
            : resolveOutroFinal(tone);
        return { ...raw, text };
    }

    finish() {
        if (!this.active) return;
        this.active = false;
        this.gameScene.dialogueActive = false;
        this.uiScene.hideDialogue();
        this.currentLineIndex = 0;
        this.currentScript = null;
        const p = this.gameScene.player;
        if (p) { p.prevSpace = true; p.prevW = true; }
        this.resumeWorld();
        const cb = this.onComplete;
        this.onComplete = null;
        if (cb) cb();
        if (this.queue.length > 0) {
            const next = this.queue.shift();
            this.play(next.script, { onComplete: next.onComplete });
        }
    }

    pauseWorld() {
        const w = this.gameScene.physics.world;
        if (!w.isPaused) w.pause();
    }

    resumeWorld() {
        if (this.gameScene.gameOver || this.gameScene.victory) return;
        const w = this.gameScene.physics.world;
        if (w.isPaused) w.resume();
    }

    destroy() {
        this.active = false;
        this.queue.length = 0;
        this.gameScene.dialogueActive = false;
        if (this.uiScene && this.uiScene.hideDialogue) {
            this.uiScene.hideDialogue();
        }
    }
}

export { INTRO_DIALOGUE, WAVE_COMMS, OUTRO_TWIST, VANCE_DEFEAT, TRUE_ENDING };
