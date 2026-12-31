// Turns engine verdicts into the coaching report: #1 leak, top 3 to train, blunder rate, weak lines, drills.
import { CLASS_RANK, type MoveClass } from '../engine/winpct';
import type { Color, GameRecord, Site } from '../games/types';
import { buildReport, classify, familyRoot, MIN_GAMES, type OpeningReport } from '../stats/openings';
import { Chess } from 'chess.js';
import { positionKey } from '../games/position';
import { bookMoves } from './book';
import type { Fact } from './facts';
import { uciLineToSan, type MoveVerdict } from './pipeline';

export interface Drill {
  id: string; fen: string; color: Color; played: string; playedUci: string;
  bestSan: string; accepted: string[]; line: string[]; lineSan: string[];
  opening: string; facts: Fact[]; count: number; avgLoss: number; moveNumber: number;
}

export interface RepeatedMistake {
  drillId: string; color: Color; san: string; bestSan: string; count: number; lost: number;
  avgLoss: number; cls: MoveClass; opening: string; moveNumber: number; lastTime: number;
}

export interface TrainItem {
  kind: 'repeat' | 'line' | 'fact' | 'single';
  opening: string; color?: Color; score: number; drillId?: string;
  /** values for the sentence: count, lost, san, best, factId, games, scorePct */
  params: Record<string, string | number>;
}

/** The coaching is about the opening: hero, top 3, repeats and weak-line deviations only use these moves. */
export const OPENING_MOVES = 10;
/** the mistake the report leads with comes from these first moves (later ones are middlegame for most players) */
export const LEAD_MOVES = 8;

export interface LaterMistake { drillId: string; color: Color; san: string; bestSan: string; moveNumber: number; opening: string; loss: number; gameId: string }

/**
 * A place where the user leaves opening theory (the position is in the opening book, the move is not) and it
 * costs them. This is the heart of the report: "you play X, and at move N you go wrong".
 */
export interface OpeningLeak {
  family: string; color: Color; familyGames: number; familyScore: number;
  moveNumber: number; played: string; bookMove: string; bestSan: string;
  count: number; lost: number; avgLoss: number; drillId: string;
  /** true: left the opening book here; false: already out of book, a plain mistake in the opening phase */
  inBook: boolean;
  /** SAN from the start up to (not including) the user's wrong move */
  prefix: string[];
  /** a clean line from move 1: the game's moves up to the user's first slip, the right move there, then book/engine */
  practice: string[];
  /** ply index in practice where the user first went wrong in this game */
  focusPly: number;
  /** ply index → what the user played there in this game, where it differs from the line */
  yours: Record<number, { san: string; cls: MoveClass }>;
  /** an earlier, smaller slip in the same game (the line is fixed from there) */
  slip?: { moveNumber: number; played: string; best: string; cls: MoveClass };
}

export interface MainOpening { family: string; color: Color; games: number; scorePct: number; root: string[]; theirs?: boolean }

export interface GameStat { mistakes: number; blunders: number; opening: string }

export interface BlunderRate { games: number; gamesWithBlunder: number; pctGames: number; userMoves: number; blunders: number; per100: number }

export interface WeakLine {
  name: string; color: Color; games: number; scorePct: number; lossPct: number;
  deviation?: { moveNumber: number; san: string; bestSan: string; count: number; drillId: string };
}

export interface CoachReport {
  version: 9; createdAt: number; site: Site; username: string; gameCount: number;
  openings: OpeningReport;
  hero: RepeatedMistake | null;
  top3: TrainItem[];
  blunder: BlunderRate;
  repeated: RepeatedMistake[];
  weakLines: WeakLine[];
  drills: Record<string, Drill>;
  /** mistakes after the opening (moves 11-15): extra, shown after the opening work */
  later: LaterMistake[];
  /** opening theory mistakes, most costly first (shown first) */
  openingLeaks: OpeningLeak[];
  /** the openings the user plays most, per colour, with the moves that start them */
  mainOpenings: MainOpening[];
  gameStats: Record<string, GameStat>;
  engine: { nps: number; passA: number; passB: number; seconds: number };
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r1 = (x: number) => Math.round(x * 10) / 10;

export function buildCoachReport(
  games: GameRecord[], verdicts: MoveVerdict[],
  meta: { site: Site; username: string; engine: CoachReport['engine']; now?: number },
): CoachReport {
  const now = meta.now ?? Date.now();
  const byId = new Map(games.map(g => [g.id, g]));
  const openingOf = new Map(games.map(g => [g.id, classify(g.moves)?.family ?? 'Unknown opening']));
  const newest = Math.max(0, ...games.map(g => g.endTime));
  const recency = (t: number) => (newest - t <= 30 * 86400_000 ? 1 : 0.5);

  // drills + repeated mistakes: group flagged moves by position + move played
  const opening = verdicts.filter(v => v.moveNumber <= OPENING_MOVES);
  const allFlagged = verdicts.filter(v => CLASS_RANK[v.cls] >= 1);
  const flagged = allFlagged.filter(v => v.moveNumber <= OPENING_MOVES);
  const groups = new Map<string, MoveVerdict[]>();
  for (const v of allFlagged) {
    const k = `${v.keyBefore}|${v.uci}`;
    groups.set(k, [...(groups.get(k) ?? []), v]);
  }
  const drills: Record<string, Drill> = {};
  const makeDrill = (id: string, vs: MoveVerdict[]): Drill => {
    const best = vs.reduce((a, b) => (b.deep && !a.deep ? b : a), vs[0]); // prefer the deep (pass B) verdict
    return drills[id] ??= {
      id, fen: best.fenBefore, color: best.color, played: best.san, playedUci: best.uci, bestSan: best.bestSan,
      accepted: best.accepted, line: best.pv.slice(0, 9), lineSan: uciLineToSan(best.fenBefore, best.pv.slice(0, 9)),
      opening: openingOf.get(best.gameId) ?? '', facts: best.facts, count: new Set(vs.map(v => v.gameId)).size,
      avgLoss: r1(avg(vs.map(v => v.loss))), moveNumber: best.moveNumber,
    };
  };

  const repeated: RepeatedMistake[] = [];
  for (const [k, vs] of groups) {
    if (vs[0].moveNumber > OPENING_MOVES) continue;
    const gameIds = [...new Set(vs.map(v => v.gameId))];
    const worst = vs.reduce((a, b) => (CLASS_RANK[b.cls] > CLASS_RANK[a.cls] ? b : a));
    const min = CLASS_RANK[worst.cls] >= 2 ? 2 : 3;
    if (gameIds.length < min) continue;
    const d = makeDrill(k, vs);
    repeated.push({
      drillId: d.id, color: worst.color, san: worst.san, bestSan: d.bestSan, count: gameIds.length,
      lost: gameIds.filter(id => byId.get(id)?.outcome === 'loss').length, avgLoss: d.avgLoss, cls: worst.cls,
      opening: d.opening, moveNumber: worst.moveNumber, lastTime: Math.max(...vs.map(v => v.endTime)),
    });
  }
  repeated.sort((a, b) => b.count * b.avgLoss - a.count * a.avgLoss || b.lastTime - a.lastTime);

  // blunder rate in the opening (first OPENING_MOVES moves)
  const gamesWithBlunder = new Set(opening.filter(v => v.cls === 'blunder').map(v => v.gameId)).size;
  const blunders = opening.filter(v => v.cls === 'blunder').length;
  const blunder: BlunderRate = {
    games: games.length, gamesWithBlunder, pctGames: games.length ? r1((gamesWithBlunder / games.length) * 100) : 0,
    userMoves: opening.length, blunders, per100: opening.length ? r1((blunders / opening.length) * 100) : 0,
  };

  // openings + weak lines with their deviation point (most common first mistake in those games)
  const openings = buildReport(games);
  const firstMistake = new Map<string, MoveVerdict>();
  for (const v of opening) if (CLASS_RANK[v.cls] >= 2 && !firstMistake.has(v.gameId)) firstMistake.set(v.gameId, v);
  const weakSrc = openings.weakest.filter(w => w.scorePct <= 50);
  // a variation that covers exactly the same games as its opening adds nothing
  const weakDedup = weakSrc.filter(w => !weakSrc.some(o => o !== w && o.color === w.color && w.name.startsWith(`${o.name}:`) && o.games === w.games));
  const weakLines: WeakLine[] = weakDedup.map(w => {
    const counts = new Map<string, MoveVerdict[]>();
    for (const id of w.gameIds) {
      const v = firstMistake.get(id);
      if (v) { const k = `${v.keyBefore}|${v.uci}`; counts.set(k, [...(counts.get(k) ?? []), v]); }
    }
    const top = [...counts.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    const wl: WeakLine = { name: w.name, color: w.color, games: w.games, scorePct: w.scorePct, lossPct: w.lossPct };
    if (top) {
      const d = makeDrill(top[0], groups.get(top[0]) ?? top[1]);
      wl.deviation = { moveNumber: top[1][0].moveNumber, san: top[1][0].san, bestSan: d.bestSan, count: top[1].length, drillId: d.id };
    }
    return wl;
  });

  // top 3: repeated mistakes, weak lines (5+ games, score ≤ 40%), fact types seen in 3+ games, single big mistakes
  const familyGames = new Map<string, number>();
  for (const g of games) { const f = openingOf.get(g.id)!; familyGames.set(f, (familyGames.get(f) ?? 0) + 1); }
  const pool: TrainItem[] = [];
  for (const r of repeated) pool.push({
    kind: 'repeat', opening: r.opening, color: r.color, drillId: r.drillId,
    score: r.count * r.avgLoss * recency(r.lastTime), params: { count: r.count, lost: r.lost, san: r.san, best: r.bestSan, move: r.moveNumber },
  });
  for (const w of weakLines) if (w.games >= MIN_GAMES && w.scorePct <= 40) pool.push({
    kind: 'line', opening: w.name, color: w.color, drillId: w.deviation?.drillId,
    score: w.games * (100 - w.scorePct) * 0.3, params: { games: w.games, scorePct: w.scorePct, lossPct: w.lossPct, move: w.deviation?.moveNumber ?? 0, san: w.deviation?.san ?? '', best: w.deviation?.bestSan ?? '' },
  });
  const factGames = new Map<string, Set<string>>();
  const factLoss = new Map<string, number[]>();
  for (const v of flagged) for (const f of v.facts) {
    if (f.id === 'F9') continue;
    factGames.set(f.id, (factGames.get(f.id) ?? new Set()).add(v.gameId));
    factLoss.set(f.id, [...(factLoss.get(f.id) ?? []), v.loss]);
  }
  for (const [id, gs] of factGames) if (gs.size >= 3) {
    // the most frequent position of that fact becomes its drill
    const ex = flagged.filter(v => v.facts.some(f => f.id === id)).sort((a, b) => b.loss - a.loss)[0];
    const d = makeDrill(`${ex.keyBefore}|${ex.uci}`, groups.get(`${ex.keyBefore}|${ex.uci}`) ?? [ex]);
    pool.push({ kind: 'fact', opening: `fact:${id}`, drillId: d.id, score: gs.size * avg(factLoss.get(id)!), params: { factId: id, games: gs.size } });
  }
  for (const v of flagged) {
    if (CLASS_RANK[v.cls] < 2 || (familyGames.get(openingOf.get(v.gameId)!) ?? 0) < MIN_GAMES) continue;
    const id = `${v.keyBefore}|${v.uci}`;
    if (repeated.some(r => r.drillId === id)) continue;
    const d = makeDrill(id, groups.get(id) ?? [v]);
    pool.push({ kind: 'single', opening: d.opening, color: v.color, drillId: d.id, score: v.loss * recency(v.endTime) * 0.8, params: { san: v.san, best: v.bestSan, move: v.moveNumber } });
  }
  pool.sort((a, b) => b.score - a.score);
  const top3: TrainItem[] = [];
  const usedOpenings = new Set<string>();
  for (const it of pool) {
    if (top3.length >= 3) break;
    if (usedOpenings.has(it.opening)) continue;
    // keep room so at least 2 of the 3 can be drilled
    const drillable = top3.filter(t => t.drillId).length + (it.drillId ? 1 : 0);
    if (drillable < Math.min(2, top3.length + 1) && pool.some(p => p.drillId && !usedOpenings.has(p.opening) && p !== it)) continue;
    top3.push(it); usedOpenings.add(it.opening);
  }

  const hero = repeated[0] ?? (() => {
    const v = flagged.filter(f => CLASS_RANK[f.cls] >= 2).sort((a, b) => b.loss - a.loss)[0];
    if (!v) return null;
    const d = makeDrill(`${v.keyBefore}|${v.uci}`, groups.get(`${v.keyBefore}|${v.uci}`) ?? [v]);
    return { drillId: d.id, color: v.color, san: v.san, bestSan: v.bestSan, count: 1, lost: byId.get(v.gameId)?.outcome === 'loss' ? 1 : 0, avgLoss: v.loss, cls: v.cls, opening: d.opening, moveNumber: v.moveNumber, lastTime: v.endTime };
  })();

  // opening theory leaks: left the book and lost something (or did it in 2+ games)
  const famStat = new Map<string, { games: number; score: number }>();
  for (const color of ['white', 'black'] as Color[]) for (const o of openings.byColor[color].openings) famStat.set(`${color}|${o.name}`, { games: o.games, score: o.scorePct });
  const devGroups = new Map<string, MoveVerdict[]>();
  // a book departure, or any real mistake in the first moves (most club mistakes come after the book ends)
  // also clear inaccuracies in the first moves (checked by the deep pass): that is where the opening goes wrong
  const early = (v: MoveVerdict) => v.moveNumber <= LEAD_MOVES && !v.book && v.deep === true && v.loss >= 12;
  for (const v of opening) if (v.bookMove || CLASS_RANK[v.cls] >= 2 || early(v)) { const k = `${v.keyBefore}|${v.uci}`; devGroups.set(k, [...(devGroups.get(k) ?? []), v]); }
  const openingLeaks: OpeningLeak[] = [];
  for (const [k, vs] of devGroups) {
    const gameIds = [...new Set(vs.map(v => v.gameId))];
    // judge by the deep (second pass) result when there is one; the quick pass is too noisy to accuse a move
    const deep = vs.filter(v => v.deep);
    const avgLoss = r1(avg((deep.length ? deep : vs).map(v => v.loss)));
    if (!(avgLoss >= 10 || (gameIds.length >= 2 && avgLoss >= 6))) continue;
    const v0 = vs.reduce((a, b) => (b.deep && !a.deep ? b : a), vs[0]);
    const g = byId.get(v0.gameId)!;
    const prefix = g.moves.slice(0, v0.ply - 1);
    // where to fix: the first of the user's moves in this game that was not book and not (nearly) the best,
    // so the line to learn is clean from move 1, not the user's own moves with only the last one fixed
    const mine = verdicts.filter(v => v.gameId === v0.gameId && v.ply < v0.ply).sort((a, b) => a.ply - b.ply);
    const slipV = mine.find(v => !v.book && v.loss >= 6 && v.bestSan && v.bestSan !== v.san);
    const fixV = slipV ?? v0;
    const inBook = !!v0.bookMove;
    const pick = (v: MoveVerdict) => {
      const known = v.bookMove ? (bookMoves(v.keyBefore) ?? [v.bookMove]) : [v.bestSan];
      const acceptedSan = new Set(v.accepted.map(u => uciLineToSan(v.fenBefore, [u])[0]));
      return known.find(m => m === v.bestSan) ?? known.find(m => acceptedSan.has(m)) ?? known[0];
    };
    const bookMove = pick(v0);
    const fixMove = fixV === v0 ? bookMove : pick(fixV);
    const practice = [...g.moves.slice(0, fixV.ply - 1), fixMove];
    const c = new Chess();
    try {
      for (const m of practice) c.move(m);
      // then the engine's line when it starts with this move, else the book, up to move 10
      const pvSan = fixMove === fixV.bestSan ? uciLineToSan(fixV.fenBefore, fixV.pv).slice(1) : [];
      for (const m of pvSan) { if (practice.length >= 20) break; practice.push(c.move(m).san); }
      while (practice.length < Math.min(20, fixV.ply + 6)) { const nx = bookMoves(positionKey(c.fen()))?.[0]; if (!nx) break; practice.push(c.move(nx).san); }
    } catch { /* keep what we have */ }
    // what the user played in this game, move by move, where it differs from the line (same position only)
    const yours: Record<number, { san: string; cls: MoveClass }> = {};
    for (const v of [...mine, v0]) if (v.ply - 1 < practice.length && v.ply <= fixV.ply && practice[v.ply - 1] !== v.san) yours[v.ply - 1] = { san: v.san, cls: v.cls };
    const slip = slipV ? { moveNumber: slipV.moveNumber, played: slipV.san, best: fixMove, cls: slipV.cls } : undefined;
    const famCount = new Map<string, number>();
    for (const v of vs) { const f = openingOf.get(v.gameId)!; famCount.set(f, (famCount.get(f) ?? 0) + 1); }
    const family = [...famCount.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const fs = famStat.get(`${v0.color}|${family}`) ?? { games: gameIds.length, score: 0 };
    // an opening played once is not a habit: its mistake stays a drill, but it is not called a leak
    if (fs.games < 2) continue;
    const d = makeDrill(k, groups.get(k) ?? vs);
    openingLeaks.push({
      family, color: v0.color, familyGames: fs.games, familyScore: fs.score, moveNumber: v0.moveNumber, played: v0.san,
      bookMove, bestSan: d.bestSan, count: gameIds.length,
      lost: gameIds.filter(id => byId.get(id)?.outcome === 'loss').length, avgLoss, drillId: d.id, inBook, prefix, practice, focusPly: fixV.ply - 1, yours, slip,
    });
  }
  openingLeaks.sort((a, b) => b.count * b.avgLoss - a.count * a.avgLoss || a.moveNumber - b.moveNumber);
  // the first one shown: in the opening that costs the user most (played often, and the opening moves lose there),
  // a mistake in the real opening moves (up to LEAD_MOVES) when there is one
  const pain = new Map<string, number>();
  for (const v of opening) if (!v.book && v.loss >= 10) { const k = `${v.color}|${openingOf.get(v.gameId)}`; pain.set(k, (pain.get(k) ?? 0) + Math.min(v.loss, 50)); }
  // only accuse an opening the user played enough to judge (the table says so too), when there is one
  const painSorted = [...pain.entries()].sort((a, b) => b[1] - a[1]);
  const enough = painSorted.filter(([k]) => (famStat.get(k)?.games ?? 0) >= MIN_GAMES && openingLeaks.some(l => `${l.color}|${l.family}` === k));
  const twice = painSorted.filter(([k]) => (famStat.get(k)?.games ?? 0) >= 2);
  const worstFam = (enough[0] ?? twice[0])?.[0];
  const inFam = openingLeaks.filter(l => `${l.color}|${l.family}` === worstFam);
  // a repeated mistake is a habit worth the headline; a one-off is only used when nothing repeats
  const lead = inFam.filter(l => l.moveNumber <= LEAD_MOVES && l.count >= 2)[0] ?? inFam.filter(l => l.count >= 2)[0]
    ?? inFam.filter(l => l.moveNumber <= LEAD_MOVES)[0] ?? inFam[0];
  if (lead) openingLeaks.splice(0, openingLeaks.length, lead, ...openingLeaks.filter(l => l !== lead));

  // extra: worst mistakes after the opening, one per position
  const later: LaterMistake[] = [];
  const seenLater = new Set<string>();
  for (const v of allFlagged.filter(x => x.moveNumber > OPENING_MOVES && CLASS_RANK[x.cls] >= 2).sort((a, b) => b.loss - a.loss)) {
    const id = `${v.keyBefore}|${v.uci}`;
    if (seenLater.has(id)) continue;
    seenLater.add(id);
    const d = makeDrill(id, groups.get(id) ?? [v]);
    later.push({ drillId: d.id, color: v.color, san: v.san, bestSan: v.bestSan, moveNumber: v.moveNumber, opening: d.opening, loss: v.loss, gameId: v.gameId });
    if (later.length >= 5) break;
  }

  // main openings: up to 3 per colour with 2+ games, and the moves that start each
  const mainOpenings: MainOpening[] = [];
  for (const color of ['white', 'black'] as Color[]) {
    for (const o of openings.byColor[color].openings.filter(x => x.games >= 2).slice(0, 3)) {
      const roots = new Map<string, number>();
      for (const id of o.gameIds) {
        const g = byId.get(id);
        const r = g && familyRoot(g.moves, o.name);
        if (r) roots.set(r.join(' '), (roots.get(r.join(' ')) ?? 0) + 1);
      }
      const top = [...roots.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0];
      if (top) mainOpenings.push({ family: o.name, color, games: o.games, scorePct: o.scorePct, root: top[0].split(' '), ...(o.theirs ? { theirs: true } : {}) });
    }
  }

  const gameStats: Record<string, GameStat> = {};
  for (const g of games) gameStats[g.id] = { mistakes: 0, blunders: 0, opening: openingOf.get(g.id) ?? '' };
  for (const v of flagged) {
    const s = gameStats[v.gameId];
    if (!s) continue;
    if (v.cls === 'blunder') s.blunders++; else if (v.cls === 'mistake') s.mistakes++;
  }

  return {
    version: 9, createdAt: now, site: meta.site, username: meta.username, gameCount: games.length,
    openings, hero, top3, blunder, repeated: repeated.slice(0, 10), weakLines, drills, later, openingLeaks: openingLeaks.slice(0, 5), mainOpenings, gameStats, engine: meta.engine,
  };
}
