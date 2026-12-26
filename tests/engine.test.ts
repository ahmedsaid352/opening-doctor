import 'fake-indexeddb/auto';
import { cacheKey, idbCache, memoryCache } from '../src/engine/cache';
import { nodeBudget, parseInfo, UciEngine } from '../src/engine/uci';
import { classifyLoss, scoreToCp, winPct } from '../src/engine/winpct';
import { nodePort } from '../scripts/nodePort';

describe('win% and classes', () => {
  it('Lichess formula, symmetric, mate = ±1000 cp', () => {
    expect(winPct(0)).toBeCloseTo(50);
    expect(winPct(300) + winPct(-300)).toBeCloseTo(100);
    expect(winPct(1000)).toBeGreaterThan(97);
    expect(scoreToCp({ mate: 3 })).toBe(1000);
    expect(scoreToCp({ mate: -2 })).toBe(-1000);
    expect(scoreToCp({ mate: 0 })).toBe(-1000);
  });
  it('thresholds 10/20/30, book moves only from 20', () => {
    expect(classifyLoss(9)).toBe('ok');
    expect(classifyLoss(10)).toBe('inaccuracy');
    expect(classifyLoss(20)).toBe('mistake');
    expect(classifyLoss(30)).toBe('blunder');
    expect(classifyLoss(15, true)).toBe('ok');
    expect(classifyLoss(25, true)).toBe('mistake');
  });
});

describe('UCI', () => {
  it('parses info lines and ignores bounds', () => {
    const p = parseInfo('info depth 12 seldepth 17 multipv 2 score cp -34 nodes 23297 nps 245231 time 95 pv e7e5 g1f3')!;
    expect(p).toMatchObject({ multipv: 2, cp: -34, depth: 12, pv: ['e7e5', 'g1f3'] });
    expect(parseInfo('info depth 17 multipv 1 score cp -31 upperbound nodes 1 pv e7e6')).toBeNull();
    expect(parseInfo('info depth 5 multipv 1 score mate 2 nodes 9 pv d8h4')!.cp).toBe(1000);
  });
  it('node budget scales with speed and stays in range', () => {
    expect(nodeBudget(50_000)).toEqual({ passA: 15_000, passB: 80_000 });
    expect(nodeBudget(150_000)).toEqual({ passA: 30_000, passB: 180_000 });
    expect(nodeBudget(2_000_000)).toEqual({ passA: 40_000, passB: 200_000 });
  });
  it('real Stockfish 19 lite: MultiPV 2, finds mate in one, measures nps', async () => {
    const e = new UciEngine(nodePort());
    await e.init();
    const r = await e.analyse('rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2', 50_000, 2);
    expect(r.lines.length).toBe(2);
    expect(r.lines[0].pv[0]).toBe('d8h4');
    expect(r.lines[0].mate).toBe(1);
    const nps = await e.calibrate();
    expect(nps).toBeGreaterThan(10_000);
    console.log('nps (this machine, node):', nps);
    e.close();
  });
});

describe('cache', () => {
  it('IndexedDB and memory caches store results by position + engine + nodes', async () => {
    for (const c of [idbCache(), memoryCache()]) {
      const k = cacheKey('k1', 30000, 1);
      expect(await c.get(k)).toBeUndefined();
      await c.set(k, { lines: [{ multipv: 1, cp: 12, depth: 9, pv: ['e2e4'] }], nodes: 30000 });
      expect((await c.get(k))!.lines[0].cp).toBe(12);
      expect(await c.get(cacheKey('k1', 40000, 1))).toBeUndefined();
    }
  });
});
