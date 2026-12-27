// Drill checking and the "drill again" queue (missed drills first, at most 5 new a day).
import type { CoachReport, Drill } from './coach';

export const OWN_CONTINUATION_MOVES = 4;
/** after this many wrong tries the answer is shown (the player still has to play it) */
export const MAX_MISSES = 3;
export const NEW_PER_DAY = 5;

export type DrillStep = 'find' | 'continue' | 'done';
export interface DrillState { drill: Drill; step: number; misses: number; status: 'playing' | 'solved' | 'failed'; revealed: boolean }

/** Index in drill.line of the player's k-th move (0 = the better move, 1.. = continuation). */
const ownIndex = (k: number) => k * 2;

export function startDrill(drill: Drill): DrillState {
  return { drill, step: 0, misses: 0, status: 'playing', revealed: false };
}

/** Number of own moves to play in this drill (better move + up to 4 continuation moves the engine line covers). */
export function ownMovesTotal(d: Drill): number {
  return Math.min(1 + OWN_CONTINUATION_MOVES, Math.floor((d.line.length + 1) / 2));
}

export interface MoveCheck { ok: boolean; reply?: string; finished: boolean; hint?: string; answer?: string }

/** Checks the player's move (UCI). On success returns the opponent's reply to auto-play (UCI). */
export function checkMove(s: DrillState, uci: string): MoveCheck {
  const d = s.drill;
  const expected = d.line[ownIndex(s.step)];
  const ok = s.step === 0 ? d.accepted.includes(uci) || uci === expected : uci === expected;
  if (!ok) {
    // no limit on tries: a drill never fails, it only counts the misses (and shows the answer after a few)
    s.misses++;
    if (s.misses >= MAX_MISSES) s.revealed = true;
    return { ok: false, finished: false, hint: expected.slice(0, 2), answer: s.revealed ? expected : undefined };
  }
  // an accepted alternative to the engine's first choice: the line no longer applies, so the drill is solved
  if (s.step === 0 && uci !== expected) { s.status = 'solved'; return { ok: true, finished: true }; }
  s.step++;
  if (s.step >= ownMovesTotal(d) || !d.line[ownIndex(s.step)]) {
    s.status = 'solved'; // misses are counted in s.misses
    return { ok: true, finished: true, reply: d.line[ownIndex(s.step) - 1] };
  }
  return { ok: true, finished: false, reply: d.line[ownIndex(s.step) - 1] };
}

export interface QueueState { results: Record<string, { last: 'ok' | 'miss'; at: number }>; newDay: string; newCount: number }
export const emptyQueue = (): QueueState => ({ results: {}, newDay: '', newCount: 0 });

const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Today's drills: missed ones first, then new ones (max 5 new a day), ordered by the report's priorities. */
export function todaysDrills(report: CoachReport, q: QueueState, now = Date.now(), max = 5): string[] {
  const order = [
    ...(report.openingLeaks ?? []).map(l => l.drillId),
    ...report.top3.map(t => t.drillId).filter((x): x is string => !!x),
    ...(report.hero ? [report.hero.drillId] : []),
    ...report.repeated.map(r => r.drillId),
    ...report.weakLines.map(w => w.deviation?.drillId).filter((x): x is string => !!x),
    ...Object.keys(report.drills),
  ].filter((id, i, a) => a.indexOf(id) === i && report.drills[id]);
  const missed = order.filter(id => q.results[id]?.last === 'miss');
  const newLeft = Math.max(0, NEW_PER_DAY - (q.newDay === dayOf(now) ? q.newCount : 0));
  const fresh = order.filter(id => !q.results[id]).slice(0, newLeft);
  return [...missed, ...fresh].slice(0, max);
}

export function recordResult(q: QueueState, id: string, ok: boolean, now = Date.now()): QueueState {
  const isNew = !q.results[id];
  const day = dayOf(now);
  const newCount = isNew ? (q.newDay === day ? q.newCount + 1 : 1) : q.newCount;
  return { results: { ...q.results, [id]: { last: ok ? 'ok' : 'miss', at: now } }, newDay: isNew ? day : q.newDay, newCount };
}
