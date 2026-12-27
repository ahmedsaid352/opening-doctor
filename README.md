# Opening Doctor

A free chess opening coach for club players (Android, and web). It analyzes a player's finished games from Chess.com
or Lichess with Stockfish on the device and shows where they lose in the opening: the #1 leak, repeated mistakes,
per-opening results, and board drills. It also teaches how to punish the opening mistakes that 1100-1700 players
really make (counted in 1,000,000 Lichess games), and has an openings library with main lines, traps and a course. No own server, no paid API, no AI text. Not affiliated with
Chess.com or Lichess.

## Commands (Node 24: `export PATH=~/.local/node24/bin:$PATH`)
- `npm run dev -- --host`: the app at http://localhost:5173 and on the LAN for phone testing (Chess.com goes through a
  dev-only proxy in vite.config.ts because it sends no CORS header; the Android app calls it directly)
- `npm test`: unit + integration tests (real Stockfish in Node for the engine test)
- `npm run build && npx cap sync android && (cd android && ./gradlew assembleDebug bundleRelease)`: Android builds
  (JAVA_HOME=~/.local/jdk, ANDROID_HOME=~/Android/Sdk; release signing reads android/keystore.properties, not in git)
- `npm run openings`: rebuild `src/data/openings.json` + `book.json` from lichess-org/chess-openings (CC0)
- `npx tsx scripts/live-check.ts <chess.com user> [count]`: live fetch + engine + report in the terminal
- `npx tsx scripts/demo-games.ts out.json`: demo report of a fictional player
- `SF=<native stockfish> npx tsx scripts/build-punish.ts`: rebuild `src/data/punish.json` (needs the Lichess
  database game lists; see the script header). `npx tsx scripts/build-lib-lines.ts`: rebuild `src/data/libLines.json`
  from the Lichess masters explorer.

Web build: Chess.com refuses browser requests (403 without a CORS header), so a web deployment needs a small proxy
that forwards `api.chess.com/pub/` requests with an honest User-Agent (planned: a Cloudflare Worker).

## How it works
- `src/fetch`: Chess.com Published-Data API (one request at a time, 429 back-off, honest User-Agent on Android via
  CapacitorHttp), Lichess export (needs "Connect Lichess": OAuth PKCE, no scope, token stays on the device).
- `src/engine`: Stockfish 19 lite single-thread WASM in a Web Worker (`public/stockfish/`), UCI, node-limited
  searches scaled to the measured speed, IndexedDB cache so interrupted runs resume.
- `src/analysis`: user moves through move 15; win% (Lichess formula) loss thresholds 10/20/30; book moves from the
  CC0 opening list are not engine-checked; pass B re-checks the 15 worst moves deeper with 2 lines; facts F1–F4/F9
  explain mistakes only when verified; coach report + drills ("drill again" queue, 5 new a day).
- Report order: opening theory leaks first (left the book, deep-checked), main lines of the user's openings, drills,
  game review (every move classified, punishing line, "try your own move"), then other mistakes. Drills have no try
  limit. `src/analysis/lines.ts`: 5 clearly different main lines per opening from the Lichess opening explorer,
  learning path (watch, play, finish from the middle, mixed test). `src/data/library.ts`: openings library with
  traps, each checked by tests/library.test.ts (and Stockfish when written).
- `src/ui`: plain DOM app, English + Arabic (full RTL, boards never mirror). `src/platform`: storage (Capacitor
  Preferences on Android), ads (AdMob test ids, UMP consent, rules in ads.ts), Lichess login, native HTTP.
- `store/`: listing texts, data safety answers, icon, feature graphic, screenshots, owner release checklist.
  `docs/`: privacy policy and app-ads.txt template for GitHub Pages.

## License
GPL-3.0-or-later (see COPYING).

Additional permission under GNU GPL version 3 section 7: as the copyright holder of the Opening Doctor code, the
author grants permission to link or combine this code with the Google Mobile Ads SDK and Google Play services
libraries, and to convey the result, without those libraries being subject to the GPL. This permission covers only
the Opening Doctor code, not third-party GPL code. Stockfish runs unmodified as a separate program (Web Worker, UCI).

Third-party: Stockfish 19 and stockfish.js (GPL-3.0, public/stockfish/), chess.js (BSD-2-Clause), opening names
lichess-org/chess-openings (CC0-1.0), cburnett pieces (GPLv2+, public/pieces/LICENSE.txt), IBM Plex fonts (OFL-1.1),
Capacitor and the AdMob plugin (MIT). See the in-app "About and licenses" screen.
