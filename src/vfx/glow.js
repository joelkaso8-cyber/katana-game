// Neon glow (Cyber Arena): camera bloom over the fight and selective glow on signs
// and weapon previews. Both are WebGL post-FX (Phaser 3.60+), so on the Canvas
// renderer they are skipped and the game looks as before.
//
// Auto by default: on with a real GPU, off on software WebGL (SwiftShader, llvmpipe,
// Microsoft Basic Render), where bloom halved the frame rate in testing (25 -> 13 fps
// at 1280x720). That is also what a browser with hardware acceleration switched off
// uses. Automated browsers (Playwright) also get auto = off: with 8 parallel test
// browsers the bloom made one pause-menu test 4x slower. G in a run forces it on or
// off and saves the choice in its own key (the pause-menu settings record is
// unchanged); ?glow=0 / ?glow=1 override both.
import Phaser from 'phaser';
import { Storage } from '../config.js';
import { isAutomatedBrowser } from '../upgrades.js';

const KEY = 'neon_katana_glow';
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

// Bloom tuned down from the brief's (1.2, 1.2, 1.5, 4): at strength 4 the dark
// #0A0B14 ground washed out to grey. These keep the ground dark and the neon bright.
export const BLOOM = { color: 0xffffff, offsetX: 1, offsetY: 1, blurStrength: 1.1, strength: 0.9, steps: 4 };
export const GLOW = { outerStrength: 4, innerStrength: 0, knockout: false, quality: 0.1, distance: 12 };

function urlChoice() {
    try {
        const v = new URLSearchParams(window.location.search).get('glow');
        return v === '0' ? false : v === '1' ? true : null;
    } catch (_) {
        return null;
    }
}

let softwareCache = null;
/** True when WebGL runs on a software rasteriser (no GPU). */
export function isSoftwareRenderer(game) {
    if (softwareCache !== null) return softwareCache;
    let soft = false;
    try {
        const gl = game && game.renderer && game.renderer.gl;
        const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
        const name = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
        soft = SOFTWARE.test(name);
    } catch (_) {
        soft = false;
    }
    softwareCache = soft;
    return soft;
}

/** 'on' | 'off' | 'auto' as saved (G cycles on/off from whatever is showing). */
export function glowChoice() {
    const v = Storage.getString(KEY);
    return v === '1' ? 'on' : v === '0' ? 'off' : 'auto';
}

/** Is the glow showing? URL override, then the saved choice, then auto (GPU only). */
export function glowEnabled(game = (typeof window !== 'undefined' ? window.__NEON : null)) {
    const url = urlChoice();
    if (url !== null) return url;
    const c = glowChoice();
    if (c !== 'auto') return c === 'on';
    return !isAutomatedBrowser() && !isSoftwareRenderer(game);
}

export function setGlowEnabled(on) {
    Storage.setString(KEY, on ? '1' : '0');
}

/** True when this scene renders with WebGL (post-FX available). */
export function fxAvailable(scene) {
    return !!(scene && scene.sys && scene.sys.game && scene.sys.game.renderer
        && scene.sys.game.renderer.type === Phaser.WEBGL);
}

/** Adds the bloom to a camera. Returns the effect, or null (Canvas, or glow off). */
export function addBloom(scene, camera = scene.cameras.main) {
    if (!fxAvailable(scene) || !glowEnabled(scene.sys.game) || !camera.postFX) return null;
    const b = BLOOM;
    return camera.postFX.addBloom(b.color, b.offsetX, b.offsetY, b.blurStrength, b.strength, b.steps);
}

/** Selective neon glow on one object (Image, Sprite, Text, TileSprite). Null when unavailable. */
export function addGlow(obj, color, outerStrength = GLOW.outerStrength) {
    if (!obj || !fxAvailable(obj.scene) || !glowEnabled(obj.scene.sys.game) || !obj.preFX) return null;
    const g = GLOW;
    return obj.preFX.addGlow(color, outerStrength, g.innerStrength, g.knockout, g.quality, g.distance);
}
