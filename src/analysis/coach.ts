// Turns engine verdicts into the coaching report: #1 leak, top 3 to train, blunder rate, weak lines, drills.
import { CLASS_RANK, type MoveClass } from '../engine/winpct';
import type { Color, GameRecord, Site } from '../games/types';
import { buildReport, classify, MIN_GAMES, type OpeningReport } from '../stats/openings';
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

export interface BlunderRate { games: number; gamesWithBlunder: number; pctGames: number; userMoves: number; blunders: number; per100: number }

export interface WeakLine {
  name: string; color: Color; games: number; scorePct: number; lossPct: number;
  deviation?: { moveNumber: number; san: string; bestSan: string; count: number; drillId: string };
}

export interface CoachReport {
  version: 1; createdAt: number; site: Site; username: string; gameCount: number;
  openings: OpeningReport;
  hero: RepeatedMistake | null;
  top3: TrainItem[];
  blunder: BlunderRate;
  repeated: RepeatedMistake[];
  weakLines: WeakLine[];
  drills: Record<string, Drill>;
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
  const flagged = verdicts.filter(v => CLASS_RANK[v.cls] >= 1);
  const groups = new Map<string, MoveVerdict[]>();
  for (const v of flagged) {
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

  // blunder rate in the first 15 moves
  const gamesWithBlunder = new Set(verdicts.filter(v => v.cls === 'blunder').map(v => v.gameId)).size;
  const blunders = verdicts.filter(v => v.cls === 'blunder').length;
  const blunder: BlunderRate = {
    games: games.length, gamesWithBlunder, pctGames: games.length ? r1((gamesWithBlunder / games.length) * 100) : 0,
    userMoves: verdicts.length, blunders, per100: verdicts.length ? r1((blunders / verdicts.length) * 100) : 0,
  };

  // openings + weak lines with their deviation point (most common first mistake in those games)
  const openings = buildReport(games);
  const firstMistake = new Map<string, MoveVerdict>();
  for (const v of verdicts) if (CLASS_RANK[v.cls] >= 2 && !firstMistake.has(v.gameId)) firstMistake.set(v.gameId, v);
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

  return {
    version: 1, createdAt: now, site: meta.site, username: meta.username, gameCount: games.length,
    openings, hero, top3, blunder, repeated: repeated.slice(0, 10), weakLines, drills, engine: meta.engine,
  };
}
