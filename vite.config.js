import { defineConfig } from 'vite';

export default defineConfig({
    // NEON_TEST=1 (set only by the Playwright web server) turns __TEST__ on; every other
    // build has it false, so test-only branches are compiled out of the shipped game.
    define: {
        __TEST__: JSON.stringify(process.env.NEON_TEST === '1'),
    },
    // Relative asset URLs, so the build runs from any folder (itch.io iframe,
    // a subfolder on a host, Netlify Drop). Game assets also load by relative path.
    base: './',
    server: {
        port: 3000,
        strictPort: true,
    },
    build: {
        outDir: 'dist',
        target: 'es2020',
        // The Phaser vendor chunk alone is ~1.2 MB minified (318 KB gzip) and can't
        // be split further. The limit sits just above it, so the warning still fires
        // if the game's own chunk ever grows past that.
        chunkSizeWarningLimit: 1300,
        rolldownOptions: {
            output: {
                // Phaser goes in its own vendor chunk: it only changes when the
                // engine is upgraded, so browsers keep it cached across game updates.
                // (Rolldown's replacement for Rollup's deprecated manualChunks.)
                codeSplitting: {
                    groups: [
                        { name: 'phaser', test: /[\\/]node_modules[\\/]phaser[\\/]/ },
                    ],
                },
            },
        },
    },
});
