# Deploying Neon Katana

The game is a static site. One build produces everything a host needs.

## 1. Build

```bash
npm install          # first time only
npm run build        # writes the dist/ folder
npm test             # optional: the full Playwright suite (240 tests)
```

The deployable folder is **`C:\Users\Joel1\katana-game\dist`**. It holds `index.html`, `assets/` (the game code and the Phaser engine), the sprite PNGs and `sheets/`. A clean build prints no warnings.

- `vite.config.js` sets `base: './'`, so every URL in `dist/index.html` is relative (`./assets/...`) and the game also loads its art by relative path. The build works from a domain root, a subfolder, or an itch.io iframe without changes.
- Rebuild after every code change. The file names in `assets/` change with each build.
- `dist/index.html` does **not** run by double-clicking it (`file://`): browsers block ES modules there. Test it through a server instead: `npm run preview` serves `dist/` at http://localhost:4173.

- Neon Sovereign (the top-down mode) needs no extra files: every texture and sound is generated at runtime, so `dist/` is the same folder. Its dev-only checks (`window.__feeltest`, `__bosstest`, `__perftest`) exist only under `npm run dev`; the production build compiles them out (`tests/sovereign-phase5.spec.js` checks this).

## 2. Netlify Drop (quickest way to share a link)

1. Run `npm run build`.
2. Open https://app.netlify.com/drop in a browser.
3. Drag the **`dist` folder itself** onto the drop zone. Drag the folder, not the files inside it, and not a zip.
4. Netlify uploads it and shows a random `*.netlify.app` URL a few seconds later.

**The URL is temporary until you claim it.** A drop made without being logged in is an unclaimed site, and Netlify deletes it unless you sign in and claim it from the page it shows after the upload. Once it's claimed, you can rename the site and drop a new `dist` folder onto it to update it.

Saves (shards, unlocks, loadout) live in the browser's localStorage for that URL. A new URL starts with an empty save.

## 3. itch.io (HTML5 game page)

1. Run `npm run build`.
2. Zip the **contents** of `dist`, so that `index.html` sits at the root of the zip:
   - Windows: open `dist`, select everything inside it (`index.html`, `assets`, `sheets`, the PNGs), right-click, **Send to → Compressed (zipped) folder**.
   - Do **not** zip the `dist` folder itself. itch.io then finds `dist/index.html` instead of `index.html` and shows a blank page.
3. On itch.io: **Create new project**, set **Kind of project** to **HTML**, upload the zip and tick **This file will be played in the browser**.
4. Embed options:
   - Viewport: **1280 × 720** (the game's native size; it scales to fit either way).
   - Tick **Mobile friendly** and set orientation to **Landscape**.
   - Tick **Fullscreen button**.
5. Save and open the page to check it.

**Subfolders.** itch.io serves the game from a deep, generated path inside an iframe on another domain. `base: './'` is what makes that work: nothing in the build points at `/`.

**iframe and touch caveats:**
- Phones see the game inside itch.io's page, in an iframe. The on-screen touch buttons turn on automatically on touch devices. The page can still scroll around the iframe on some phones, so players should use itch.io's **fullscreen** button.
- Sound starts after the first tap or key press (browser autoplay rules). Taps inside the iframe count.
- Fullscreen and landscape lock from inside the game only work when itch.io's fullscreen option is on (it grants the iframe fullscreen permission). iOS Safari doesn't allow orientation lock at all; players rotate the phone themselves.
- Saves use localStorage inside the iframe. Browsers that block third-party storage (Safari in some modes) may not keep progress between visits. The game keeps running without a save; it just doesn't remember.
- Controllers work inside the iframe in Chromium-based browsers and Firefox once the frame has focus (click the game once).

## 4. Mobile support (checked in code; no real phone was used)

- `index.html` has a mobile viewport meta (`width=device-width, initial-scale=1`, no pinch or double-tap zoom, `viewport-fit=cover`).
- The canvas uses Phaser `Scale.FIT` with `autoCenter`. It fills the screen at 16:9 and resizes on rotation and window resize (tested at 844×390, 390×844 and 1024×768, both orientations).
- `#game` sets `touch-action: none`, no text selection, no long-press callout and no tap highlight; the page has `overscroll-behavior: none` (no pull-to-refresh).
- Audio unlocks on the first `pointerdown`, `touchstart`, `touchend` or `keydown`. It keeps listening until the audio context is actually running, so iOS (which only resumes audio inside a touch) and a phone that suspends audio again are both covered.
- Touch controls (`src/touch.js`) show on coarse-pointer touch devices, or anywhere with `?touch=1`.

## 5. Credits and licence

The pixel art comes from the free "Neon Sovereign" kit by SiriusForge: free for games, including commercial use, but the raw PNGs may not be redistributed on their own. Shipping them inside the game build is fine. Keep the game's own repository private if it goes to GitHub, and credit the kit on the store page (see the Credits section in README.md).
