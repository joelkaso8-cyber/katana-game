import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './tests',
    // Safe in any order: every test gets its own BrowserContext and page (the
    // built-in test-scoped `page` fixture; no worker-scoped pages here), so
    // localStorage, init scripts and window globals never leak between tests.
    // E.g. phase-m's "window.__test__ is absent without ?debug=1" check cannot be
    // raced by tests that load ?debug=1; no file-order or serial mode is needed.
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    reporter: 'list',
    use: {
        baseURL: 'http://localhost:3100',
        trace: 'on-first-retry',
    },
    webServer: {
        // Its own test server (NEON_TEST=1 -> __TEST__, see vite.config.js) on its own
        // port, so a `npm run dev` on 3000 is never reused for tests.
        command: 'npx vite --port 3100 --strictPort --bypass-lock', // Vite 8 locks a second dev server; this one is separate by design
        env: { NEON_TEST: '1' },
        url: 'http://localhost:3100',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
    },
    projects: [
        {
            name: 'chromium',
            // New headless mode: the old headless shell logs GPU driver warnings
            // for any WebGL page, which is noise unrelated to the game.
            use: { ...devices['Desktop Chrome'], channel: 'chromium' },
        },
    ],
});
