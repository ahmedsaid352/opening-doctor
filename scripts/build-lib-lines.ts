// Build step: the 5 main lines of every opening in the library, fetched once from the Lichess masters explorer
// (games of titled players) and shipped inside the app, so the library opens at once, offline, for everyone.
//   npx tsx scripts/build-lib-lines.ts
import { writeFileSync } from 'node:fs';
import { diverseTopLines, explorer, type LinesResult } from '../src/analysis/lines';
import { LIBRARY } from '../src/data/library';
import { classify } from '../src/stats/openings';
import type { HttpGet } from '../src/fetch/http';

let last = 0;
const politeGet: HttpGet = async (url, headers) => {
  // one request at a time, at most ~2 per second
  const wait = last + 500 - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  last = Date.now();
  const r = await fetch(url, { headers: { ...headers, 'User-Agent': 'ChessAnalyzer-build (open-source opening trainer)' } });
  const h: Record<string, string> = {}; r.headers.forEach((v, k) => (h[k.toLowerCase()] = v));
  return { status: r.status, text: await r.text(), headers: h };
};

const ex = explorer(politeGet, 'masters');

/** The name a line must end in (opening list naming), so a transposition into another opening is not filed here. */
const OWN: Record<string, string> = {
  italian: 'Italian Game', ruy: 'Ruy Lopez', qg: "Queen's Gambit", london: 'London System', scotch: 'Scotch Game',
  vienna: 'Vienna Game', english: 'English Opening', sicilian: 'Sicilian Defense', french: 'French Defense',
  carokann: 'Caro-Kann Defense', scandinavian: 'Scandinavian Defense', petrov: "Petrov's Defense", philidor: 'Philidor Defense',
  kingsindian: "King's Indian Defense", slav: 'Slav Defense', dutch: 'Dutch Defense', budapest: 'Budapest', englund: 'Englund Gambit',
};
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// the name after a space or punctuation, not a hyphen (so "Slav Defense" does not match "Semi-Slav Defense")
const endsIn = (id: string) => { const re = new RegExp(`(^|[\\s:,])${esc(OWN[id])}`); return (moves: string[]) => re.test(classify(moves)?.name ?? ''); };
const out: Record<string, LinesResult> = {};
for (const o of LIBRARY) {
  const t = Date.now();
  // a wider search than the app does live: more branch points looked at before choosing the 5 lines
  if (!OWN[o.id]) throw new Error(`no name for ${o.id}`);
  const r = await diverseTopLines(o.root, ex, { maxRequests: 90, accept: endsIn(o.id) });
  out[o.root.join(' ')] = { source: 'masters', ...r };
  console.log(`${o.id}: ${r.lines.length} lines, ${r.rootGames} games (${Math.round((Date.now() - t) / 1000)} s)`);
  for (const l of r.lines) console.log(`   ${l.share}%  ${l.moves.join(' ')}`);
}
writeFileSync('src/data/libLines.json', JSON.stringify(out));
console.log(`${Object.keys(out).length} openings saved`);
