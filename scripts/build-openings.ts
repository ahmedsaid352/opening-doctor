// Build step: download the open opening database (lichess-org/chess-openings, CC0) and ship two tables inside the app
// (no network at run time):
//   openings.json  position → [eco, name]          (names an opening)
//   book.json      position → known next moves (SAN), most common first (the "book" used to judge moves)
import { Chess } from 'chess.js';
import { writeFileSync } from 'node:fs';
import { positionKey } from '../src/games/position';

const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/';
const names: Record<string, [string, string]> = {};
const book = new Map<string, Map<string, number>>();
let lines = 0;
for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const tsv = await (await fetch(`${BASE}${f}.tsv`)).text();
  for (const row of tsv.trim().split('\n').slice(1)) {
    const [eco, name, pgn] = row.split('\t');
    const chess = new Chess();
    for (const tok of pgn.split(/\s+/)) {
      if (/^\d+\.+$/.test(tok)) continue;
      const before = positionKey(chess.fen());
      const san = chess.move(tok).san;
      const m = book.get(before) ?? new Map<string, number>();
      m.set(san, (m.get(san) ?? 0) + 1);
      book.set(before, m);
    }
    names[positionKey(chess.fen())] = [eco, name];
    lines++;
  }
}
const bookOut: Record<string, string[]> = {};
for (const [k, m] of book) bookOut[k] = [...m.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
writeFileSync('src/data/openings.json', JSON.stringify(names));
writeFileSync('src/data/book.json', JSON.stringify(bookOut));
console.log(`${lines} lines → ${Object.keys(names).length} named positions, ${book.size} book positions`);
