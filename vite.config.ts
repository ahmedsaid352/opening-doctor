import { defineConfig } from 'vite';
// Relative base so the same build works in the Android WebView and on GitHub Pages.
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 1500 } });
