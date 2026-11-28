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
        baseURL: 'http://localhost:3000',
        trace: 'on-first-retry',
    },
    webServer: {
        command: 'npm run dev',
        url: 'http://localhost:3000',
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
