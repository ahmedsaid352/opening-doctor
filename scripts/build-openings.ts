// Build step: download the open opening-name database (lichess-org/chess-openings, CC0)
// and turn it into a position → name table that ships inside the app (no network at run time).
import { Chess } from 'chess.js';
import { writeFileSync } from 'node:fs';
import { positionKey } from '../src/games/position';

const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/';
const out: Record<string, [string, string]> = {};
let lines = 0;
for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const tsv = await (await fetch(`${BASE}${f}.tsv`)).text();
  for (const row of tsv.trim().split('\n').slice(1)) {
    const [eco, name, pgn] = row.split('\t');
    const chess = new Chess();
    for (const tok of pgn.split(/\s+/)) if (!/^\d+\.+$/.test(tok)) chess.move(tok);
    out[positionKey(chess.fen())] = [eco, name];
    lines++;
  }
}
writeFileSync('src/data/openings.json', JSON.stringify(out));
console.log(`${lines} lines → ${Object.keys(out).length} positions`);
