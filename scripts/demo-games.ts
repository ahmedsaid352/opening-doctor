// Demo data for store screenshots: made-up games of a fictional "demo_player" (clearly a demo, no real person),
// analysed by the real engine. npx tsx scripts/demo-games.ts out.json
import { Chess } from 'chess.js';
import { writeFileSync } from 'node:fs';
import { buildCoachReport } from '../src/analysis/coach';
import { analyseMoves, extractUserMoves } from '../src/analysis/pipeline';
import { memoryCache } from '../src/engine/cache';
import { nodeBudget, UciEngine } from '../src/engine/uci';
import type { GameRecord, Outcome } from '../src/games/types';
import { nodePort } from './nodePort';

const lines: [string, 'white' | 'black', Outcome[]][] = [
  // repeated: Italian, 5.Ng5?! (white)
  ['e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5 Ng5 O-O Nxf7 Rxf7 Bxf7+ Kxf7', 'white', ['loss', 'loss', 'loss', 'win', 'loss']],
  // repeated: Philidor, 6...Nf6? walks into Qb3 (black)
  ['e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Qxb7 Nbd7 Nc3', 'black', ['loss', 'loss', 'loss', 'draw']],
  // early queen (white)
  ['e4 e5 Qh5 Nc6 Bc4 g6 Qf3 Nf6 Qb3 Na5 Bxf7+ Ke7 Qc3', 'white', ['loss', 'win', 'loss']],
  // fine games for the tables
  ['d4 d5 Nf3 Nf6 Bf4 e6 e3 Bd6 Bg3 O-O Nbd2 c5 c3 Nc6 Bd3 b6', 'white', ['win', 'win', 'draw', 'win', 'win', 'loss']],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7', 'black', ['win', 'loss', 'win', 'draw', 'win']],
  ['d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5 O-O Nc6', 'black', ['win', 'draw', 'loss', 'win']],
  ['e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7', 'white', ['win', 'draw', 'win']],
  ['c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5 Bg2 Nb6 Nf3 Nc6 O-O Be7', 'white', ['draw', 'win']],
];
const games: GameRecord[] = [];
let i = 0;
for (const [moves, color, outs] of lines) {
  const c = new Chess(); for (const m of moves.split(' ')) c.move(m); // throws if a line is illegal
  for (const o of outs) games.push({ id: `demo${i}`, site: 'chesscom', url: '', userColor: color, outcome: o, timeClass: 'blitz', endTime: Date.UTC(2026, 11, 20) - i++ * 3600_000, moves: moves.split(' '), opponent: 'rival' });
}
const e = new UciEngine(nodePort()); await e.init();
const nps = await e.calibrate(); const nodes = nodeBudget(nps); const t = Date.now();
const v = await analyseMoves(extractUserMoves(games), { evaluate: (f, n, m) => e.analyse(f, n, m), cache: memoryCache(), nodes });
e.close();
const rep = buildCoachReport(games, v, { site: 'chesscom', username: 'demo_player', engine: { nps, ...nodes, seconds: Math.round((Date.now() - t) / 1000) } });
writeFileSync(process.argv[2] ?? 'demo.json', JSON.stringify(rep));
console.log('games', games.length, 'repeated', rep.repeated.map(r => `${r.san}x${r.count}`), 'top3', rep.top3.map(x => x.kind), 'hero', rep.hero?.san, rep.hero?.count, 'weak', rep.weakLines.map(w => w.name));
