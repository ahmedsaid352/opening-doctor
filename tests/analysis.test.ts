import { Chess } from 'chess.js';
import { inBook, isBookMove, bookMoves } from '../src/analysis/book';
import { buildCoachReport } from '../src/analysis/coach';
import { checkMove, creditDay, currentStreak, emptyQueue, normalizeQueue, progressOf, recordResult, startDrill, todaysDrills } from '../src/analysis/drill';
import { explain, factText } from '../src/analysis/explain';
import { detectFacts } from '../src/analysis/facts';
import { analyseMoves, extractUserMoves, type Evaluate } from '../src/analysis/pipeline';
import { memoryCache } from '../src/engine/cache';
import type { EvalResult } from '../src/engine/uci';
import { positionKey } from '../src/games/position';
import type { GameRecord, Outcome } from '../src/games/types';

const fenAfter = (moves: string) => { const c = new Chess(); for (const m of moves.split(' ').filter(Boolean)) c.move(m); return c.fen(); };
const key = (moves: string) => positionKey(fenAfter(moves));

describe('book', () => {
  it('knows main lines and their moves', () => {
    expect(isBookMove(key(''), 'e4')).toBe(true);
    expect(isBookMove(key('e4 e5'), 'Nf3')).toBe(true);
    expect(bookMoves(key('e4 e5 Nf3 Nc6'))).toContain('Bb5');
    expect(isBookMove(key('e4 e5 Nf3 Nc6'), 'Ng5')).toBe(false);
    expect(inBook(key('e4 e5 Nf3 Nc6 Bb5'))).toBe(true);
  });
});

describe('facts F1–F4 + F9', () => {
  it('F1 hanging piece: 2.Bc4?? bxc4', () => {
    const f = detectFacts({ fenBefore: fenAfter('e4 b5'), played: 'Bc4', reply: 'b5c4', moveNumber: 2 });
    expect(f.map(x => x.id)).toContain('F1');
    expect(factText('en', f[0])).toMatch(/bishop on c4 was left undefended: bxc4/);
  });
  it('F2 missed free capture: knight on e5 could be taken', () => {
    const f = detectFacts({ fenBefore: fenAfter('e4 Nc6 Nf3 Ne5'), played: 'd3', best: 'f3e5', moveNumber: 3 });
    expect(f.map(x => x.id)).toContain('F2');
    expect(factText('ar', f.find(x => x.id === 'F2')!)).toContain('ببلاش');
  });
  it('F3 same knight twice early', () => {
    const f = detectFacts({ fenBefore: fenAfter('e4 e5 Nf3 Nc6'), played: 'Ng5', moveNumber: 3 });
    expect(f.map(x => x.id)).toContain('F3');
  });
  it('F3 not for a knight escaping an attack', () => {
    const f = detectFacts({ fenBefore: fenAfter('e4 e5 Nc3 d6 Nd5 c6'), played: 'Nc3', moveNumber: 4 });
    expect(f.map(x => x.id)).not.toContain('F3');
  });
  it('F4 early queen chased by a developing move', () => {
    const f = detectFacts({ fenBefore: fenAfter('e4 e5'), played: 'Qh5', reply: 'g8f6', moveNumber: 2 });
    expect(f.map(x => x.id)).toContain('F4');
  });
  it('F9 left the known line, and no fact → only best move + line', () => {
    const f = detectFacts({ fenBefore: fenAfter('e4 e5'), played: 'a3', moveNumber: 2, bookMove: 'Nf3' });
    expect(f.map(x => x.id)).toEqual(['F9']);
    expect(explain('en', [], 'Nf3', ['Nf3', 'Nc6'])).toEqual(['Better: Nf3. Line: Nf3 Nc6.']);
  });
});

// three games where White plays the same bad 3.Ng5 (out of book) and loses
const mk = (moves: string, outcome: Outcome, i: number): GameRecord => ({
  id: `g${i}`, site: 'chesscom', url: '', userColor: 'white', outcome, timeClass: 'blitz',
  endTime: 1_800_000_000_000 - i * 1000, moves: moves.split(' '), opponent: 'x',
});
const games = [
  ...[0, 1, 2].map(i => mk('e4 e5 Nf3 Nc6 Ng5 d5 exd5 Nd4', 'loss', i)),
  ...[3, 4, 5].map(i => mk('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6', 'win', i)),
];
const BAD_AFTER = key('e4 e5 Nf3 Nc6 Ng5');
const BAD_BEFORE = key('e4 e5 Nf3 Nc6');
let calls = 0;
const fakeEval: Evaluate = async (fen, nodes, multipv) => {
  calls++;
  const k = positionKey(fen);
  const r: EvalResult = { nodes, lines: [{ multipv: 1, cp: 0, depth: 10, pv: [] }] };
  if (k === BAD_AFTER) r.lines = [{ multipv: 1, cp: 400, depth: 10, pv: ['d7d5', 'e4d5'] }];
  if (k === BAD_BEFORE) r.lines = [
    { multipv: 1, cp: 40, depth: 10, pv: ['f1b5', 'a7a6', 'b5a4', 'g8f6', 'e1g1', 'f8e7', 'f1e1', 'b7b5', 'a4b3'] },
    { multipv: 2, cp: 30, depth: 10, pv: ['f1c4', 'f8c5'] },
  ].slice(0, multipv);
  return r;
};

describe('pipeline + coach report', () => {
  it('skips book moves, flags the repeated mistake, caches (resume = no new engine calls)', async () => {
    const moves = extractUserMoves(games);
    expect(moves.every(m => m.ply <= 30)).toBe(true);
    expect(moves.find(m => m.san === 'Nf3')!.book).toBe(true);
    const ng5 = moves.find(m => m.san === 'Ng5')!;
    expect(ng5.book).toBe(false);
    expect(ng5.bookMove).toBe('Bb5');
    const cache = memoryCache();
    calls = 0;
    const v = await analyseMoves(moves, { evaluate: fakeEval, cache, nodes: { passA: 30000, passB: 200000 } });
    const first = calls;
    expect(first).toBeGreaterThan(0);
    const bad = v.filter(x => x.san === 'Ng5');
    expect(bad.length).toBe(3);
    expect(bad[0].cls).toBe('blunder');
    expect(bad[0].deep).toBe(true);
    expect(bad[0].accepted).toEqual(['f1b5', 'f1c4']); // 2nd line within 5 win%
    expect(bad[0].facts.map(f => f.id)).toContain('F3');
    calls = 0;
    await analyseMoves(moves, { evaluate: fakeEval, cache, nodes: { passA: 30000, passB: 200000 } });
    expect(calls).toBe(0);
    // several engines at once (answers coming back out of order) give the same verdicts
    const slow: typeof fakeEval = async (f, n, m) => { await new Promise(r => setTimeout(r, Math.random() * 4)); return fakeEval(f, n, m); };
    const par = await analyseMoves(moves, { evaluate: slow, cache: memoryCache(), nodes: { passA: 30000, passB: 200000 }, parallel: 3 });
    expect(par).toEqual(v);

    const rep = buildCoachReport(games, v, { site: 'chesscom', username: 'me', engine: { nps: 1, passA: 1, passB: 1, seconds: 1 } });
    expect(rep.hero).toMatchObject({ san: 'Ng5', bestSan: 'Bb5', count: 3, lost: 3 });
    expect(rep.repeated[0].count).toBe(3);
    expect(rep.top3[0].kind).toBe('repeat');
    expect(rep.top3.filter(t => t.drillId).length).toBeGreaterThanOrEqual(Math.min(2, rep.top3.length));
    expect(new Set(rep.top3.map(t => t.opening)).size).toBe(rep.top3.length);
    expect(rep.blunder).toMatchObject({ games: 6, gamesWithBlunder: 3, pctGames: 50 });
    const d = rep.drills[rep.hero!.drillId];
    expect(d.lineSan.slice(0, 3)).toEqual(['Bb5', 'a6', 'Ba4']);
    expect(JSON.parse(JSON.stringify(rep)).hero.san).toBe('Ng5'); // storable
  });

  it('drill: alternatives within 5% accepted, continuation, no try limit, answer shown after 3 misses, queue', async () => {
    const moves = extractUserMoves(games);
    const v = await analyseMoves(moves, { evaluate: fakeEval, cache: memoryCache(), nodes: { passA: 1, passB: 2 } });
    const rep = buildCoachReport(games, v, { site: 'chesscom', username: 'me', engine: { nps: 1, passA: 1, passB: 1, seconds: 1 } });
    const d = rep.drills[rep.hero!.drillId];
    let s = startDrill(d);
    expect(checkMove(s, 'f1c4')).toMatchObject({ ok: true, finished: true });
    s = startDrill(d);
    expect(checkMove(s, 'f1b5')).toMatchObject({ ok: true, finished: false, reply: 'a7a6' });
    expect(checkMove(s, 'b5a4')).toMatchObject({ ok: true, reply: 'g8f6' });
    expect(checkMove(s, 'a2a3')).toMatchObject({ ok: false, finished: false, hint: 'e1' });
    expect(checkMove(s, 'a2a3')).toMatchObject({ ok: false, finished: false });
    expect(checkMove(s, 'a2a3')).toMatchObject({ ok: false, finished: false, answer: 'e1g1' }); // shown, never failed
    expect(s.status).toBe('playing');
    expect(checkMove(s, 'e1g1')).toMatchObject({ ok: true });

    const day = 86_400_000;
    let q = emptyQueue();
    const t = new Date(2026, 11, 26, 12).getTime();
    expect(todaysDrills(rep, q, t)[0]).toBe(rep.top3[0].drillId);
    q = recordResult(q, d.id, false, t, d, rep);
    expect(todaysDrills(rep, q, t)).not.toContain(d.id); // a miss comes back tomorrow, not today
    expect(todaysDrills(rep, q, t + day)[0]).toBe(d.id); // due ones first
    for (let i = 0; i < 6; i++) q = recordResult(q, `x${i}`, true, t);
    expect(todaysDrills(rep, q, t)).toEqual([]); // the day's set is done
    expect(currentStreak(q, t)).toBe(1); // and the day counts
    // spaced repetition: clean solves push it out to 1, 3, 7 days, then it is learned
    let now = t + day;
    for (const gap of [1, 3, 7]) {
      q = recordResult(q, d.id, true, now, d, rep);
      expect(q.results[d.id].due).toBe(new Date(2026, 11, new Date(now).getDate() + gap).getTime());
      now = q.results[d.id].due + 9 * 3_600_000;
    }
    expect(progressOf(rep, q, t + 2 * day).items.find(i => i.id === d.id)?.stage).toBe('learned');
    // a retry the same day does not move it again
    const before = q.results[d.id];
    q = recordResult(q, d.id, true, before.at + 60_000, d, rep);
    expect(q.results[d.id].box).toBe(before.box);
    // a miss starts it again
    q = recordResult(q, d.id, false, now, d, rep);
    expect(q.results[d.id].box).toBe(0);
    // the drill is kept, so it comes back even after a new report without it
    const other = { ...rep, drills: {}, top3: [], repeated: [], weakLines: [], openingLeaks: [], hero: null };
    expect(todaysDrills(other as typeof rep, q, now + day)).toContain(d.id);
  });

  it('keeps the streak only for days in a row, and reads old saved queues', () => {
    const day = 86_400_000, t = new Date(2026, 11, 26, 12).getTime();
    let q = emptyQueue();
    q = recordResult(q, 'a', true, t);
    expect(currentStreak(q, t)).toBe(1); // nothing left in the set (no report): the day counts
    q = creditDay(q, null, t + day);
    expect(currentStreak(q, t + day)).toBe(2);
    expect(currentStreak(q, t + 3 * day)).toBe(0); // a whole day missed
    q = creditDay(q, null, t + 3 * day);
    expect(q.streak).toMatchObject({ count: 1, best: 2 });
    const old = normalizeQueue({ results: { a: { last: 'ok', at: t }, b: { last: 'miss', at: t } } } as never);
    expect(old.results.a).toMatchObject({ box: 1, due: new Date(2026, 11, 27).getTime() });
    expect(old.results.b).toMatchObject({ box: 0, due: new Date(2026, 11, 27).getTime() });
    expect(old.streak.count).toBe(0);
  });
});
