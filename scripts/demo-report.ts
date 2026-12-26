// Builds a demo report (for store screenshots) from a public account's games, shown as "demo_player".
// npx tsx scripts/demo-report.ts <chess.com user> <count> <out.json>
import { writeFileSync } from 'node:fs';
import { buildCoachReport } from '../src/analysis/coach';
import { analyseMoves, extractUserMoves } from '../src/analysis/pipeline';
import { memoryCache } from '../src/engine/cache';
import { nodeBudget, UciEngine } from '../src/engine/uci';
import { fetchGames } from '../src/fetch';
import type { HttpGet } from '../src/fetch/http';
import { nodePort } from './nodePort';
const get: HttpGet = async (url, headers) => {
  const r = await fetch(url, { headers }); const h: Record<string, string> = {}; r.headers.forEach((v, k) => (h[k] = v));
  return { status: r.status, text: await r.text(), headers: h };
};
const [user, count = '100', out = 'demo-report.json'] = process.argv.slice(2);
const games = await fetchGames('chesscom', user, { count: Number(count), timeClass: 'all' }, { get });
const e = new UciEngine(nodePort()); await e.init();
const nps = await e.calibrate(); const nodes = nodeBudget(nps); const t = Date.now();
const v = await analyseMoves(extractUserMoves(games), { evaluate: (f, n, m) => e.analyse(f, n, m), cache: memoryCache(), nodes });
e.close();
const rep = buildCoachReport(games, v, { site: 'chesscom', username: 'demo_player', engine: { nps, ...nodes, seconds: Math.round((Date.now() - t) / 1000) } });
writeFileSync(out, JSON.stringify(rep));
console.log('games', games.length, 'seconds', rep.engine.seconds, 'repeated', rep.repeated.length, 'top3', rep.top3.length, 'hero', rep.hero?.san, rep.hero?.count);
