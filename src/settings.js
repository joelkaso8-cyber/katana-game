// Player settings for the campaign / biome runs (pause menu toggles), saved in
// localStorage under one key and written only when a toggle changes (a fresh save
// gains no key). Music and SFX are applied by src/audio.js, shake by the GameScene's
// camera, the controls footer by the UI scene.
//   music           synthwave loop during runs
//   sfx             sound effects (M still mutes everything)
//   shake           camera shake
//   controlsFooter  the key hints along the bottom (H toggles it in a run)
import { Storage } from './config.js';

const KEY = 'neon_katana_settings';
export const SETTING_DEFAULTS = { music: true, sfx: true, shake: true, controlsFooter: true };
export const SETTING_KEYS = Object.keys(SETTING_DEFAULTS);

function read() {
    try {
        const raw = JSON.parse(Storage.getString(KEY) || 'null');
        return raw && typeof raw === 'object' ? raw : {};
    } catch (_) {
        return {};
    }
}

const listeners = new Set();

export const settings = {
    get(key) {
        const v = read()[key];
        return typeof v === 'boolean' ? v : SETTING_DEFAULTS[key];
    },
    all() {
        return Object.fromEntries(SETTING_KEYS.map((k) => [k, settings.get(k)]));
    },
    set(key, value) {
        if (!(key in SETTING_DEFAULTS)) return;
        const next = { ...read(), [key]: !!value };
        Storage.setString(KEY, JSON.stringify(next));
        for (const fn of listeners) fn(key, !!value);
    },
    toggle(key) {
        settings.set(key, !settings.get(key));
        return settings.get(key);
    },
    /** fn(key, value) after every change; returns the unsubscribe function. */
    onChange(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
    },
};
