// Player settings, saved under neon_sovereign_v1_settings. Unknown or broken values fall
// back to the defaults; blocked storage just means nothing is remembered.
const KEY = 'neon_sovereign_v1_settings';

export const SETTING_OPTIONS = {
    shake: ['Off', 'Low', 'Med', 'High'],
    hitstop: ['On', 'Off'],
    flashing: ['On', 'Off'],
    slowmo: ['Light', 'Normal', 'Deep'],
    touch: ['Auto', 'On', 'Off'],
};
export const SETTING_LABELS = {
    shake: 'Screen Shake', hitstop: 'Hitstop', flashing: 'Flashing', slowmo: 'Slow-Mo Intensity', touch: 'Touch Controls',
};
const DEFAULTS = { shake: 'Med', hitstop: 'On', flashing: 'On', slowmo: 'Normal', touch: 'Auto' };
const SLOWMO_SCALE = { Light: 0.5, Normal: 0.35, Deep: 0.25 };

export class SettingsSystem {
    constructor() {
        this.values = { ...DEFAULTS };
        try {
            const raw = JSON.parse(window.localStorage.getItem(KEY) || '{}');
            for (const k of Object.keys(DEFAULTS)) {
                if (raw && SETTING_OPTIONS[k].includes(raw[k])) this.values[k] = raw[k];
            }
        } catch (_) { /* corrupt or blocked: defaults */ }
    }

    get(k) { return this.values[k]; }

    set(k, v) {
        if (!SETTING_OPTIONS[k] || !SETTING_OPTIONS[k].includes(v)) return false;
        this.values[k] = v;
        try { window.localStorage.setItem(KEY, JSON.stringify(this.values)); } catch (_) { /* blocked */ }
        return true;
    }

    /** Steps a setting to its next option and returns the new value. */
    cycle(k) {
        const opts = SETTING_OPTIONS[k];
        this.set(k, opts[(opts.indexOf(this.values[k]) + 1) % opts.length]);
        return this.values[k];
    }

    slowmoScale() { return SLOWMO_SCALE[this.values.slowmo]; }
}
