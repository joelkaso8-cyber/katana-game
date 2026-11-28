// Phaser 3.90 replays queued key events: its KeyboardManager clears the queue only
// on POST_STEP, yet every DOM key event runs each scene's KeyboardPlugin.update over
// the whole queue. When a keydown and its keyup land inside one frame (a slow frame,
// a quick tap), the keyup pass dispatches that keydown a second time, with the very
// same event object. Handlers that act once per press (restart, mute, menu panels,
// dialogue) call firstKeyEvent() so the replay is ignored.

const handled = new WeakMap(); // DOM event -> Set of handler tags that already ran

/** True the first time `tag` sees this key event; false for Phaser's replays. */
export function firstKeyEvent(event, tag) {
    if (!event || typeof event !== 'object') return true; // direct calls (tests, buttons)
    let tags = handled.get(event);
    if (!tags) {
        tags = new Set();
        handled.set(event, tags);
    }
    if (tags.has(tag)) return false;
    tags.add(tag);
    return true;
}
