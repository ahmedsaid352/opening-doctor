// Drill checking and the "drill again" queue (spaced repetition, the daily set and the streak).
import type { CoachReport, Drill } from './coach';

export const OWN_CONTINUATION_MOVES = 4;
/** after this many wrong tries the answer is shown (the player still has to play it) */
export const MAX_MISSES = 3;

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

// ---------- the "drill again" queue: spaced repetition and the daily streak ----------

/** Days until a drill comes back after its 1st, 2nd, 3rd... clean solve in a row (box 1, 2, 3...). */
export const INTERVALS = [1, 3, 7, 21, 60];
/** A drill solved cleanly this many times in a row is "learned". */
export const LEARNED_BOX = 3;
/** Drills in one day's set (due ones first, then new ones). */
export const DAILY = 5;

export interface DrillResult {
  last: 'ok' | 'miss'; at: number;
  /** clean solves in a row on different days (0 = new or just missed) */
  box: number;
  /** when it comes back */
  due: number;
  /** kept so a drill from an older report can still come back */
  drill?: Drill;
}
export interface Streak { count: number; best: number; /** last day counted (local, yyyy-mm-dd) */ day: string }
export interface QueueState {
  results: Record<string, DrillResult>;
  /** the day the counters below belong to */
  newDay: string; newCount: number; doneCount: number;
  streak: Streak;
}
export const emptyQueue = (): QueueState => ({ results: {}, newDay: '', newCount: 0, doneCount: 0, streak: { count: 0, best: 0, day: '' } });

/** The local calendar day (players think in their own days, not UTC ones). */
export const dayOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Local midnight of the day `days` days after the one of t. */
const dayStart = (t: number, days = 0) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return d.getTime(); };

/** Brings a queue saved by an older version (or a partial one) to the current shape. */
export function normalizeQueue(raw: Partial<QueueState> | null | undefined): QueueState {
  const q = { ...emptyQueue(), ...(raw ?? {}) } as QueueState;
  q.streak = { ...emptyQueue().streak, ...(raw?.streak ?? {}) };
  q.doneCount ??= 0;
  const results: Record<string, DrillResult> = {};
  for (const [id, r] of Object.entries(q.results ?? {})) {
    if (typeof r.box === 'number' && typeof r.due === 'number') { results[id] = r; continue; }
    // old entry ({ last, at } only): a solve counts as the first box, a miss comes back next day
    results[id] = r.last === 'ok'
      ? { ...r, box: 1, due: dayStart(r.at, INTERVALS[0]) }
      : { ...r, box: 0, due: dayStart(r.at, 1) };
  }
  q.results = results;
  return q;
}

/** All drills the player can be given: the report's, then ones kept from older reports. */
export function drillById(report: CoachReport | null, q: QueueState, id: string): Drill | undefined {
  return report?.drills[id] ?? q.results[id]?.drill;
}

/** The report's drills in the order its sections show them. */
function reportOrder(report: CoachReport): string[] {
  return [
    ...(report.openingLeaks ?? []).map(l => l.drillId),
    ...report.top3.map(t => t.drillId).filter((x): x is string => !!x),
    ...(report.hero ? [report.hero.drillId] : []),
    ...report.repeated.map(r => r.drillId),
    ...report.weakLines.map(w => w.deviation?.drillId).filter((x): x is string => !!x),
    ...Object.keys(report.drills),
  ].filter((id, i, a) => a.indexOf(id) === i && report.drills[id]);
}

/** Drills already seen that are due now, the longest-waiting first. */
export function dueDrills(report: CoachReport | null, q: QueueState, now = Date.now()): string[] {
  return Object.entries(q.results)
    .filter(([id, r]) => r.due <= now && drillById(report, q, id))
    .sort((a, b) => a[1].due - b[1].due)
    .map(([id]) => id);
}

/** Today's set: due drills first, then new ones from the report (at most DAILY a day, done ones included). */
export function todaysDrills(report: CoachReport | null, q: QueueState, now = Date.now(), max = DAILY): string[] {
  const today = q.newDay === dayOf(now);
  const left = Math.max(0, max - (today ? q.doneCount : 0));
  const newLeft = Math.max(0, DAILY - (today ? q.newCount : 0));
  const fresh = report ? reportOrder(report).filter(id => !q.results[id]).slice(0, newLeft) : [];
  return [...dueDrills(report, q, now), ...fresh].slice(0, left);
}

/** Records one try of a drill (clean = no wrong move and no full hint), then counts the day for the streak if the set is done. */
export function recordResult(q: QueueState, id: string, clean: boolean, now = Date.now(), drill?: Drill, report: CoachReport | null = null): QueueState {
  const prev = q.results[id];
  const day = dayOf(now);
  const sameDay = q.newDay === day;
  // a drill tried again the same day (the retry button) moves no box and is not counted twice
  const again = !!prev && dayOf(prev.at) === day;
  const box = again ? (clean ? prev.box : 0) : clean ? Math.min((prev?.box ?? 0) + 1, INTERVALS.length) : 0;
  const due = !clean || box === 0 ? dayStart(now, 1) : again && prev.last === 'ok' ? prev.due : dayStart(now, INTERVALS[box - 1]);
  const res: DrillResult = { last: clean ? 'ok' : 'miss', at: now, box, due, drill: drill ?? prev?.drill };
  const next: QueueState = {
    ...q,
    results: { ...q.results, [id]: res },
    newDay: day,
    newCount: (sameDay ? q.newCount : 0) + (prev ? 0 : 1),
    doneCount: (sameDay ? q.doneCount : 0) + (again ? 0 : 1),
  };
  return creditDay(next, report, now);
}

/** Counts today for the streak once there is nothing left to do today (and the player has done drills before). */
export function creditDay(q: QueueState, report: CoachReport | null, now = Date.now()): QueueState {
  const day = dayOf(now);
  if (q.streak.day === day || !Object.keys(q.results).length) return q;
  if (todaysDrills(report, q, now).length) return q;
  const count = q.streak.day === dayOf(dayStart(now, -1)) ? q.streak.count + 1 : 1;
  return { ...q, streak: { count, best: Math.max(q.streak.best, count), day } };
}

/** The streak as it stands now: it is gone once a whole day was missed. */
export function currentStreak(q: QueueState, now = Date.now()): number {
  const d = q.streak.day;
  return d === dayOf(now) || d === dayOf(dayStart(now, -1)) ? q.streak.count : 0;
}

export type DrillStage = 'due' | 'learning' | 'learned';
export interface ProgressItem { id: string; drill: Drill; stage: DrillStage; box: number; due: number; last: 'ok' | 'miss' }
export interface Progress { items: ProgressItem[]; learned: number; learning: number; due: number; fresh: number }

/** Every drill seen so far, with where it stands, plus how many new ones the report still has. */
export function progressOf(report: CoachReport | null, q: QueueState, now = Date.now()): Progress {
  const items: ProgressItem[] = [];
  for (const [id, r] of Object.entries(q.results)) {
    const drill = drillById(report, q, id);
    if (!drill) continue;
    const stage: DrillStage = r.due <= now ? 'due' : r.box >= LEARNED_BOX ? 'learned' : 'learning';
    items.push({ id, drill, stage, box: r.box, due: r.due, last: r.last });
  }
  const rank = { due: 0, learning: 1, learned: 2 };
  items.sort((a, b) => rank[a.stage] - rank[b.stage] || a.due - b.due);
  const fresh = report ? reportOrder(report).filter(id => !q.results[id]).length : 0;
  return {
    items, fresh,
    learned: items.filter(i => i.stage === 'learned').length,
    learning: items.filter(i => i.stage === 'learning').length,
    due: items.filter(i => i.stage === 'due').length,
  };
}
