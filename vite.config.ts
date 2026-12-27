import { defineConfig } from 'vite';
// Relative base so the same build works in the Android WebView and on GitHub Pages.
// Dev only: Chess.com's API sends no CORS header, so in the browser (`npm run dev`, phone testing on the LAN)
// requests go through this proxy, which sends the app's honest User-Agent. The Android app calls Chess.com directly.
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1500 },
  server: {
    // a Cloudflare quick tunnel (cloudflared) gives a *.trycloudflare.com link for testers outside the LAN
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/dev-proxy/chesscom': {
        target: 'https://api.chess.com', changeOrigin: true,
        rewrite: p => p.replace(/^\/dev-proxy\/chesscom/, ''),
        headers: { 'User-Agent': 'OpeningDoctor/dev (open-source; local testing)' },
      },
    },
  },
});
