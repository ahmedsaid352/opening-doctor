// Live end-to-end check: real Chess.com games (one request at a time, honest User-Agent) + real Stockfish.
// npx tsx scripts/live-check.ts <chess.com user> [count]
import { buildCoachReport } from '../src/analysis/coach';
import { explain } from '../src/analysis/explain';
import { analyseMoves, extractUserMoves } from '../src/analysis/pipeline';
import { memoryCache } from '../src/engine/cache';
import { nodeBudget, UciEngine } from '../src/engine/uci';
import { fetchGames } from '../src/fetch';
import type { HttpGet } from '../src/fetch/http';
import { nodePort } from './nodePort';

const nodeGet: HttpGet = async (url, headers) => {
  const r = await fetch(url, { headers });
  const h: Record<string, string> = {}; r.headers.forEach((v, k) => (h[k] = v));
  return { status: r.status, text: await r.text(), headers: h };
};
const [user = 'hikaru', count = '30'] = process.argv.slice(2);
let t = Date.now();
const games = await fetchGames('chesscom', user, { count: Number(count), timeClass: 'all' }, { get: nodeGet });
console.log(`fetched ${games.length} games in ${Date.now() - t} ms`);
const engine = new UciEngine(nodePort());
await engine.init();
const nps = await engine.calibrate();
const nodes = nodeBudget(nps);
console.log('nps', nps, 'budget', nodes);
t = Date.now();
const moves = extractUserMoves(games);
let last = '';
const verdicts = await analyseMoves(moves, {
  evaluate: (f, n, m) => engine.analyse(f, n, m), cache: memoryCache(), nodes,
  onProgress: p => { const s = `${p.pass} ${p.done}/${p.total}`; if (p.done % 50 === 0 && s !== last) { last = s; console.log('  ', s, 'eta', p.etaSec); } },
});
const seconds = Math.round((Date.now() - t) / 1000);
engine.close();
const rep = buildCoachReport(games, verdicts, { site: 'chesscom', username: user, engine: { nps, ...nodes, seconds } });
console.log(`analysed ${moves.length} user moves (${moves.filter(m => !m.book).length} out of book) in ${seconds} s`);
console.log('blunder rate', rep.blunder);
if (rep.hero) console.log('HERO', rep.hero, explain('en', rep.drills[rep.hero.drillId].facts, rep.hero.bestSan, rep.drills[rep.hero.drillId].lineSan));
console.log('TOP3', rep.top3.map(x => `${x.kind} ${x.opening} ${JSON.stringify(x.params)}`));
console.log('repeated', rep.repeated.length, 'drills', Object.keys(rep.drills).length, 'weak lines', rep.weakLines.map(w => `${w.color} ${w.name} ${w.scorePct}% dev ${w.deviation?.san ?? '-'}`));
