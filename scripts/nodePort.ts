// Node: run the same Stockfish build as a child process (used by tests and the live check).
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { UciPort } from '../src/engine/uci';

export function nodePort(): UciPort {
  const p = spawn(process.execPath, ['node_modules/stockfish/bin/stockfish-19-lite-single.js'], { stdio: ['pipe', 'pipe', 'ignore'] });
  const cbs: ((l: string) => void)[] = [];
  createInterface({ input: p.stdout! }).on('line', l => cbs.forEach(cb => cb(l)));
  return { send: c => p.stdin!.write(c + '\n'), onLine: cb => void cbs.push(cb), close: () => p.kill() };
}
