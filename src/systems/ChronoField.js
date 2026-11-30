// Chrono Shift's enemy-only time (Cyber Arena). While active, `timeModifier` is the
// slow factor (0.25) and 1 otherwise. It never touches scene.time.timeScale or the
// physics world's timeScale, so the hero, the HUD, the dialogue and the world clock
// keep full speed. Three things run on it:
//   1. enemy AI: GameScene passes delta * timeModifier to every enemy update, so
//      their state timers (wind-ups, lunges, fire cooldowns) slow down;
//   2. enemy and enemy-shot movement: after every physics step (Arcade's
//      'worldstep', fired after the colliders), each slowed body's movement for
//      that step is scaled by timeModifier. Velocities stay untouched, so knockback
//      and AI read the same numbers as in normal time;
//   3. enemy shot lifetimes (wall-clock in bullet.js) are extended by the slowed
//      share of each frame, so a slowed shot still travels its full range.
// Parried shots belong to the hero and are never slowed.
export class ChronoField {
    constructor(scene) {
        this.scene = scene;
        this.timeModifier = 1;
        this.remainingMs = 0;
        this.activations = 0;
        this.onStep = this.onStep.bind(this);
        const world = scene.physics && scene.physics.world;
        if (world) world.on('worldstep', this.onStep);
        scene.events.once('shutdown', () => {
            try { if (world) world.off('worldstep', this.onStep); } catch (_) { /* world already gone */ }
            this.timeModifier = 1;
            this.remainingMs = 0;
        });
    }

    get active() {
        return this.timeModifier < 1;
    }

    /** Starts (or extends) the field. A second cast keeps the stronger slow and the longer time. */
    start(durationMs, factor) {
        this.remainingMs = Math.max(this.remainingMs, durationMs);
        this.timeModifier = Math.min(this.active ? this.timeModifier : 1, factor);
        this.activations += 1;
    }

    stop() {
        this.remainingMs = 0;
        this.timeModifier = 1;
    }

    /** Real-time countdown, called once per gameplay frame. */
    update(deltaMs) {
        if (!this.active) return;
        this.remainingMs -= deltaMs;
        if (this.remainingMs <= 0) this.stop();
    }

    /** The delta an enemy's update receives. */
    enemyDelta(deltaMs) {
        return deltaMs * this.timeModifier;
    }

    /** Keeps a slowed enemy shot alive for the time it lost (bullet.js lifetime is wall-clock). */
    extendShot(bullet, deltaMs) {
        if (!this.active || bullet.deflected) return;
        bullet.spawnedAt += deltaMs * (1 - this.timeModifier);
    }

    onStep() {
        if (!this.active) return;
        const k = this.timeModifier;
        for (const e of this.scene.enemies || []) slowBody(e && e.sprite && e.sprite.body, k);
        for (const b of this.scene.bullets || []) if (b && !b.deflected) slowBody(b.sprite && b.sprite.body, k);
    }
}

/** Scales the movement the body made in the step that just ran. */
function slowBody(body, k) {
    if (!body || !body.enable || !body.moves || !body.prev) return;
    body.position.x = body.prev.x + (body.position.x - body.prev.x) * k;
    body.position.y = body.prev.y + (body.position.y - body.prev.y) * k;
    body.updateCenter();
}
