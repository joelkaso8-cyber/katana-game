// 'SovBoot': draws every Neon Sovereign texture once (ProceduralTextures), then starts the
// next scene (the Sovereign menu by default). Audio needs no boot step: it rides on the
// campaign's shared context, which the main menu's unlock gate has already opened.
import Phaser from 'phaser';
import { generateSovereignTextures } from '../systems/ProceduralTextures.js';
import { SettingsSystem } from '../systems/SettingsSystem.js';
import { MetaSave } from '../systems/MetaSave.js';

export class BootScene extends Phaser.Scene {
    constructor() {
        super({ key: 'SovBoot' });
    }

    create(data) {
        generateSovereignTextures(this);
        if (!this.registry.get('sovMeta')) this.registry.set('sovMeta', new MetaSave());
        if (!this.registry.get('sovSettings')) this.registry.set('sovSettings', new SettingsSystem());
        this.scene.start((data && data.next) || 'SovMenu', (data && data.data) || {});
    }
}
