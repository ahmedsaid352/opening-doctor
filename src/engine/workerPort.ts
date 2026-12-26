// Browser / Android WebView: Stockfish runs as a separate program in a Web Worker (UCI over postMessage).
import type { UciPort } from './uci';

export function workerPort(url = `${import.meta.env.BASE_URL}stockfish/stockfish-19-lite-single.js`): UciPort {
  const w = new Worker(url);
  const cbs: ((l: string) => void)[] = [];
  w.onmessage = e => String(e.data).split('\n').forEach(l => l && cbs.forEach(cb => cb(l)));
  return { send: c => w.postMessage(c), onLine: cb => void cbs.push(cb), close: () => w.terminate() };
}
