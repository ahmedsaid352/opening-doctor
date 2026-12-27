// Build step: the mistakes club players really make in the opening, and how to punish them.
//   npx tsx scripts/build-punish.ts <folder with games-*.txt> [workers]
// Run with SF=<native Stockfish binary>: a few thousand searches.
// Input: one game per line, the first 20 plies in SAN (made from the Lichess open database, CC0: rated blitz and
// rapid games where both players are rated 1100-1700). Output: src/data/punish.json
//   - every opening position reached in at least MIN_POS games,
//   - the moves played there in at least MIN_MOVE games (and SHARE of the games) that Stockfish says lose
//     at least 10 % winning chances,
//   - the engine's punishment (the best answer and its line), what it wins, and how often players found it.
import { Chess } from 'chess.js';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyMove, lineMaterial } from '../src/analysis/review';
import { UciEngine, type EvalResult } from '../src/engine/uci';
import { winPct } from '../src/engine/winpct';
import { positionKey } from '../src/games/position';
import { LIBRARY } from '../src/data/library';
import { nodePort } from './nodePort';

const MIN_POS = Number(process.env.MIN_POS ?? 150);   // games that reach a position
const MIN_MOVE = Number(process.env.MIN_MOVE ?? 25);  // games with the mistake
const SHARE = 0.04;       // of the games in that position
// inside the library's openings (less common at club level, e.g. the King's Indian) lower limits are used
const LIB_MIN_POS = Number(process.env.LIB_MIN_POS ?? MIN_POS), LIB_MIN_MOVE = Number(process.env.LIB_MIN_MOVE ?? MIN_MOVE);
// rarer moves are looked at too, and kept only when they are bad enough: a blunder from 1 % of the games,
// a mistake from 2 %, an inaccuracy from SHARE (4 %): a rare blunder is worth knowing, a rare inaccuracy is not
const RARE_SHARE = Number(process.env.RARE_SHARE ?? SHARE), RARE_MIN = Number(process.env.RARE_MIN ?? MIN_MOVE);
const KEEP_SHARE: Record<string, number> = { blunder: RARE_SHARE, mistake: Math.max(RARE_SHARE, 0.02), inaccuracy: SHARE };
const COUNT_MIN = Math.min(MIN_MOVE, LIB_MIN_MOVE, RARE_MIN);
const inLib = (path: string[]) => LIBRARY.some(o => o.root.every((m, i) => path[i] === m));
const MAX_PLY = 16;       // the mistake is one of the first 16 plies
const NODES_POS = Number(process.env.NODES_POS ?? 200_000), NODES_AFTER = Number(process.env.NODES_AFTER ?? 450_000);

const [dir = '.', workersArg = '10'] = process.argv.slice(2);
const files = readdirSync(dir).filter(f => /^games-.*\.txt$/.test(f));
const games: string[][] = [];
for (const f of files) for (const l of readFileSync(join(dir, f), 'utf8').split('\n')) if (l) games.push(l.split(' '));
console.log(`${games.length} games from ${files.length} files`);

// 1. how often each move order was played, level by level (only below move orders played often enough)
const count = new Map<string, number>();
for (let d = 1; d <= MAX_PLY + 2; d++) {
  for (const g of games) {
    if (g.length < d) continue;
    const parent = g.slice(0, d - 1).join(' ');
    if (d > 1 && (count.get(parent) ?? 0) < COUNT_MIN) continue;
    const k = g.slice(0, d).join(' ');
    count.set(k, (count.get(k) ?? 0) + 1);
  }
}
count.set('', games.length);

// 2. the same per position (move orders that transpose meet), with the moves played there
interface Pos { key: string; fen: string; n: number; path: string[]; pathN: number; moves: Map<string, number> }
const positions = new Map<string, Pos>();
const fenOf = new Map<string, string>();
const walk = (prefix: string): string | null => {
  if (fenOf.has(prefix)) return fenOf.get(prefix)!;
  const c = new Chess();
  try { for (const s of prefix ? prefix.split(' ') : []) c.move(s); } catch { return null; }
  fenOf.set(prefix, c.fen());
  return c.fen();
};
for (const [prefix, n] of count) {
  const plies = prefix ? prefix.split(' ').length : 0;
  if (n < COUNT_MIN || plies > MAX_PLY + 1) continue;
  const fen = walk(prefix);
  if (!fen) continue;
  const key = positionKey(fen);
  const p = positions.get(key) ?? { key, fen, n: 0, path: [], pathN: -1, moves: new Map() };
  p.n += n;
  if (n > p.pathN) { p.path = prefix ? prefix.split(' ') : []; p.pathN = n; }
  positions.set(key, p);
}
for (const [prefix, n] of count) {
  if (!prefix) continue;
  const parts = prefix.split(' ');
  const parentPrefix = parts.slice(0, -1).join(' ');
  const pf = fenOf.get(parentPrefix);
  if (!pf) continue;
  const p = positions.get(positionKey(pf));
  if (!p) continue;
  const san = parts[parts.length - 1];
  p.moves.set(san, (p.moves.get(san) ?? 0) + n);
}

// 3. candidates: popular moves in positions played often enough
interface Cand { pos: Pos; san: string; uci: string; cnt: number; after: string; afterKey: string }
const cands: Cand[] = [];
for (const p of positions.values()) {
  const lib = inLib(p.path);
  if (p.n < (lib ? LIB_MIN_POS : MIN_POS) || p.path.length >= MAX_PLY) continue;
  for (const [san, cnt] of p.moves) {
    const common = cnt >= (lib ? LIB_MIN_MOVE : MIN_MOVE) && cnt / p.n >= SHARE;
    const rare = cnt >= RARE_MIN && cnt / p.n >= RARE_SHARE;
    if (!common && !rare) continue;
    const c = new Chess(p.fen);
    let mv;
    try { mv = c.move(san); } catch { continue; }
    cands.push({ pos: p, san, uci: mv.lan, cnt, after: c.fen(), afterKey: positionKey(c.fen()) });
  }
}
const needPos = new Map<string, string>(), needAfter = new Map<string, string>();
for (const c of cands) { needPos.set(c.pos.key, c.pos.fen); needAfter.set(c.afterKey, c.after); }
console.log(`${positions.size} positions, ${cands.length} popular moves → ${needPos.size} + ${needAfter.size} searches`);
if (process.env.DRY) process.exit(0);

// 4. Stockfish (a pool of processes)
const workers = Number(workersArg);
const engines = await Promise.all(Array.from({ length: workers }, async () => { const e = new UciEngine(nodePort()); await e.init(64); return e; }));
// searches already done (same position, same nodes) are kept on disk: a rerun with lower limits only adds new ones
const CACHE = join(dir, 'evals-cache.json');
const evals = new Map<string, EvalResult>();
const disk: Record<string, EvalResult> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
const jobs: [string, string, number][] = [
  ...[...needPos].map(([k, f]) => [`P ${k}`, f, NODES_POS] as [string, string, number]),
  ...[...needAfter].map(([k, f]) => [`A ${k}`, f, NODES_AFTER] as [string, string, number]),
].filter(([id, , nodes]) => {
  const hit = disk[`${id} ${nodes}`];
  if (hit) evals.set(id, hit);
  return !hit;
});
console.log(`${jobs.length} new searches (${evals.size} from the cache)`);
let lastSave = Date.now();
const saveCache = () => { for (const [id, r] of evals) disk[`${id} ${r.nodes}`] = r; writeFileSync(CACHE, JSON.stringify(disk)); };
let next = 0, done = 0;
const t0 = Date.now();
await Promise.all(engines.map(async e => {
  while (next < jobs.length) {
    const [id, fen, nodes] = jobs[next++];
    const c = new Chess(fen);
    if (c.isGameOver()) { evals.set(id, { lines: [{ multipv: 1, cp: c.isCheckmate() ? -1000 : 0, mate: c.isCheckmate() ? 0 : undefined, depth: 0, pv: [] }], nodes }); }
    else evals.set(id, await e.analyse(fen, nodes, 1));
    if (Date.now() - lastSave > 60_000) { lastSave = Date.now(); saveCache(); }
    if (++done % 200 === 0) {
      const s = (Date.now() - t0) / 1000;
      console.log(`  ${done}/${jobs.length}  ${Math.round(s)} s  eta ${Math.round((s / done) * (jobs.length - done))} s`);
    }
  }
}));
engines.forEach(e => e.close());
saveCache();

// 5. keep the real mistakes
const toSan = (fen: string, pv: string[]) => {
  const c = new Chess(fen), out: string[] = [];
  for (const u of pv) { try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] as 'q' | undefined }).san); } catch { break; } }
  return out;
};
export interface PunishEntry {
  /** position before the mistake */ k: string;
  /** the most common move order to it */ p: string[];
  /** games that reached it */ n: number;
  /** the mistake (SAN) and in how many of those games it was played */ m: string; c: number;
  /** winning chances lost (%), and the class */ l: number; cls: string;
  /** punishment line from the position after the mistake (SAN, punisher first) */ pv: string[];
  /** score after the mistake for the punisher (cp, mate counts ±1000), and mate in N if any */ e: number; mt?: number;
  /** material won along the punishment (pawns) */ g: number;
  /** of the players who met the mistake: how many found the first move of the punishment (%) */ f?: number;
}
const out: PunishEntry[] = [];
for (const c of cands) {
  const pre = evals.get(`P ${c.pos.key}`)!.lines[0], post = evals.get(`A ${c.afterKey}`)!.lines[0];
  if (!pre || !post) continue;
  const bestUci = pre.pv[0];
  const { cls, loss } = classifyMove({ bestCp: pre.cp, afterCp: -post.cp, playedIsBest: bestUci === c.uci, book: false, sacrifice: false, chance: false });
  if (loss < 10 || !['inaccuracy', 'mistake', 'blunder'].includes(cls)) continue;
  if (c.cnt / c.pos.n < KEEP_SHARE[cls]) continue;
  // the punisher must end up clearly better (a mistake from a lost position into a lost position teaches nothing)
  if (winPct(post.cp) < 58) continue;
  const pv = toSan(c.after, post.pv.slice(0, 12));
  if (!pv.length) continue;
  const punisher = c.after.split(' ')[1] as 'w' | 'b';
  const g = lineMaterial(c.after, post.pv, punisher, 10);
  const afterPos = positions.get(c.afterKey);
  let f: number | undefined;
  if (afterPos && afterPos.n >= COUNT_MIN) {
    const tot = [...afterPos.moves.values()].reduce((a, b) => a + b, 0);
    // moves below MIN_MOVE games are not counted, so measure against everything that reached the position
    f = Math.round(((afterPos.moves.get(pv[0]) ?? 0) / Math.max(tot, afterPos.n)) * 100);
  }
  out.push({
    k: c.pos.key, p: c.pos.path, n: c.pos.n, m: c.san, c: c.cnt, l: Math.round(loss), cls, pv,
    e: post.cp, ...(post.mate !== undefined && post.mate > 0 ? { mt: post.mate } : {}), g, ...(f !== undefined ? { f } : {}),
  });
}
out.sort((a, b) => b.c - a.c);
writeFileSync('src/data/punish.json', JSON.stringify({ games: games.length, band: '1100-1700', source: 'lichess', entries: out }));
console.log(`${out.length} mistakes kept (${Math.round((Date.now() - t0) / 1000)} s of search)`);
for (const e of out.slice(0, 15)) console.log(`  ${e.p.join(' ')} | ${e.m}? ${Math.round((e.c / e.n) * 100)}% of ${e.n}  -${e.l}% ${e.cls} → ${e.pv.slice(0, 5).join(' ')}  +${e.g}  found ${e.f ?? '?'}%`);
