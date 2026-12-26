// Live check against the real API (one account, one request at a time): npx tsx scripts/live-check.ts <chesscom user> [count]
import { fetchGames } from '../src/fetch';
import type { HttpGet } from '../src/fetch/http';
import { buildReport } from '../src/stats/openings';
const nodeGet: HttpGet = async (url, headers) => {
  const r = await fetch(url, { headers });
  const h: Record<string, string> = {}; r.headers.forEach((v, k) => (h[k] = v));
  return { status: r.status, text: await r.text(), headers: h };
};
const [user = 'hikaru', count = '50'] = process.argv.slice(2);
const t = Date.now();
const games = await fetchGames('chesscom', user, { count: Number(count), timeClass: 'blitz', onProgress: p => console.log('  ', p) }, { get: nodeGet });
const rep = buildReport(games);
console.log(`${games.length} games in ${Date.now() - t} ms, unnamed ${rep.unnamed}`);
for (const c of ['white', 'black'] as const) {
  console.log(`\n${c}: ${rep.byColor[c].overall.games} games, score ${rep.byColor[c].overall.scorePct}%`);
  for (const o of rep.byColor[c].openings.slice(0, 5)) console.log(`  ${o.name}: ${o.games} (W ${o.winPct}% D ${o.drawPct}% L ${o.lossPct}%)${o.smallSample ? ' small' : ''}`);
}
console.log('\nweakest:', rep.weakest.map(w => `${w.color} ${w.name} ${w.scorePct}%`));
