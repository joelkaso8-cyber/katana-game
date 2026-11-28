import { defineConfig } from 'vite';

export default defineConfig({
    server: {
        port: 3000,
        strictPort: true,
    },
    build: {
        outDir: 'dist',
        target: 'es2020',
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
