// Mobile Adaptive Guardrail: watches the rolling frame time during play. When the average
// drops below 45 FPS (after a 2 s warm-up), it lowers non-gameplay visual load one step at a
// time: rain 200 -> 100 -> 40 streaks, splatter 40 -> 20 -> 10 draws per frame. Hitboxes,
// physics and timing are never touched.
// shortcut: it only steps down, never back up; add hysteresis if devices recover mid-run.
const WINDOW = 90;          // frames in the rolling average
const MIN_FPS = 45;
const WARMUP_MS = 2000;
const STEPS = [
    { rain: 200, splat: 40 },
    { rain: 100, splat: 20 },
    { rain: 40, splat: 10 },
];

export class PerfGuard {
    constructor(scene) {
        this.scene = scene;
        this.samples = [];
        this.sum = 0;
        this.level = 0;
        this.elapsed = 0;
        this.cooldown = 0;
    }

    get avgFps() { return this.samples.length ? 1000 / (this.sum / this.samples.length) : 60; }

    /** deltaMs: real frame time. */
    sample(deltaMs) {
        this.samples.push(deltaMs);
        this.sum += deltaMs;
        if (this.samples.length > WINDOW) this.sum -= this.samples.shift();
        this.elapsed += deltaMs;
        this.cooldown -= deltaMs;
        if (this.elapsed < WARMUP_MS || this.cooldown > 0 || this.samples.length < WINDOW) return;
        if (this.avgFps < MIN_FPS && this.level < STEPS.length - 1) this.setLevel(this.level + 1);
    }

    setLevel(level) {
        this.level = level;
        this.cooldown = 1500; // let the new load settle before judging again
        this.samples.length = 0;
        this.sum = 0;
        const s = STEPS[level];
        if (this.scene.rain) this.scene.rain.limit = s.rain;
        this.scene.splatter.maxDraws = s.splat;
        this.scene.events.emit('perf:degrade', level);
    }
}
