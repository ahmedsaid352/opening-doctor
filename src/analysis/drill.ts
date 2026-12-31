// Drill checking and the "drill again" queue (spaced repetition, the daily set and the streak).
import type { CoachReport, Drill } from './coach';

export const OWN_CONTINUATION_MOVES = 4;
/** after this many wrong tries the answer is shown (the player still has to play it) */
export const MAX_MISSES = 3;

export type DrillStep = 'find' | 'continue' | 'done';
export interface DrillState {
  drill: Drill; step: number;
  /** wrong tries in the whole drill (for the result) */ misses: number;
  /** wrong tries at the current move (for the hints; starts again at each move) */ stepMisses: number;
  status: 'playing' | 'solved' | 'failed'; revealed: boolean;
  /** set by the screen when the drill ends: a hint was used, and the time of the result it recorded (-1: a retry) */
  helped?: boolean; doneAt?: number;
}

/** Index in drill.line of the player's k-th move (0 = the better move, 1.. = continuation). */
const ownIndex = (k: number) => k * 2;

export function startDrill(drill: Drill): DrillState {
  return { drill, step: 0, misses: 0, stepMisses: 0, status: 'playing', revealed: false };
}

/** Number of own moves to play in this drill (better move + up to 4 continuation moves the engine line covers). */
export function ownMovesTotal(d: Drill): number {
  return Math.min(1 + OWN_CONTINUATION_MOVES, Math.floor((d.line.length + 1) / 2));
}

export interface MoveCheck {
  ok: boolean; reply?: string; finished: boolean; hint?: string; answer?: string;
  /** a good move, just not the drill's: no miss, but the player is asked for the drill's move */
  alt?: boolean;
}

/** Checks the player's move (UCI). On success returns the opponent's reply to auto-play (UCI). */
export function checkMove(s: DrillState, uci: string): MoveCheck {
  const d = s.drill;
  const expected = d.line[ownIndex(s.step)];
  // another good first move (within the engine's margin): praised, not counted as a miss, but the drill goes on
  // along its own line, so the player still plays the whole line (a drill is never one move)
  if (s.step === 0 && uci !== expected && d.accepted.includes(uci)) return { ok: false, alt: true, finished: false };
  if (uci !== expected) {
    // no limit on tries: a drill never fails, it only counts the misses (and shows the answer after a few at this move)
    s.misses++;
    s.stepMisses++;
    if (s.stepMisses >= MAX_MISSES) s.revealed = true;
    return { ok: false, finished: false, hint: expected.slice(0, 2), answer: s.revealed ? expected : undefined };
  }
  s.step++;
  s.stepMisses = 0;
  s.revealed = false;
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
/** Drills in one day's set. */
export const DAILY = 5;
/** Places kept for new drills in a day's set when there are any (the rest go to drills that are due). */
export const NEW_SLOTS = 2;

export interface DrillResult {
  last: 'ok' | 'miss'; at: number;
  /** clean solves in a row on different days (0 = new or just missed) */
  box: number;
  /** when it comes back */
  due: number;
  /** kept so a drill from an older report can still come back */
  drill?: Drill;
  /** the day of the first try that counted, and whether it was clean (for the day's score) */
  firstToday?: string; firstOk?: boolean;
}
export interface Streak { count: number; best: number; /** last day counted (local, yyyy-mm-dd) */ day: string }
/** The day's set, fixed when the day starts: only these count for the day and the streak. */
export interface DayPlan { day: string; ids: string[]; /** played to the end today (a skip is not played) */ played: string[]; celebrated?: boolean;
  /** a copy of each planned drill, so a new report that drops one cannot empty the day's set (and count the day) */
  drills?: Record<string, Drill> }
export interface QueueState {
  results: Record<string, DrillResult>;
  /** kept from older versions; no longer used */
  newDay: string; newCount: number; doneCount: number;
  streak: Streak;
  plan?: DayPlan;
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
  return report?.drills[id] ?? q.results[id]?.drill ?? q.plan?.drills?.[id];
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

/**
 * The day's set: fixed once a day (so it does not change while the player works through it). Due drills first, the
 * longest-waiting first, with NEW_SLOTS places kept for new ones so new mistakes get their turn; DAILY in all.
 * Made again during the day only while it is still empty and untouched (the first report arrived meanwhile).
 */
export function ensurePlan(report: CoachReport | null, q: QueueState, now = Date.now()): QueueState {
  const day = dayOf(now), p = q.plan;
  if (p && p.day === day && (p.ids.length || p.played.length || !report)) {
    // a set made by an older version has no copies yet: take them while the report still has the drills
    if (p.drills || !report) return q;
    const drills: Record<string, Drill> = {};
    for (const id of p.ids) { const d = drillById(report, q, id); if (d) drills[id] = d; }
    return { ...q, plan: { ...p, drills } };
  }
  const due = dueDrills(report, q, now);
  const fresh = report ? reportOrder(report).filter(id => !q.results[id]) : [];
  const dueN = Math.min(due.length, DAILY - Math.min(NEW_SLOTS, fresh.length));
  const ids = [...due.slice(0, dueN), ...fresh.slice(0, DAILY - dueN)];
  const drills: Record<string, Drill> = {};
  for (const id of ids) { const d = drillById(report, q, id); if (d) drills[id] = d; }
  return { ...q, plan: { day, ids, played: [], celebrated: p?.day === day ? p.celebrated : false, drills } };
}

/** What is left of the day's set (drills that no longer exist are dropped). */
export function todaysDrills(report: CoachReport | null, q: QueueState, now = Date.now()): string[] {
  const p = ensurePlan(report, q, now).plan!;
  return p.ids.filter(id => !p.played.includes(id) && drillById(report, q, id));
}

/** The day's set as a whole: its size, how many are played, and how many of those were solved without help. */
export function dayProgress(report: CoachReport | null, q: QueueState, now = Date.now()): { total: number; played: number; clean: number } {
  const p = ensurePlan(report, q, now).plan!;
  const ids = p.ids.filter(id => drillById(report, q, id) || p.played.includes(id));
  const day = dayOf(now);
  // the first try of the day decides (a retry is practice), so the clean count reads the day's first result
  const clean = ids.filter(id => p.played.includes(id) && q.results[id]?.firstToday === day && q.results[id]?.firstOk).length;
  return { total: ids.length, played: ids.filter(id => p.played.includes(id)).length, clean };
}

/**
 * Records one try of a drill played to the end (clean = no wrong move and no full hint). The first try of a day
 * decides; another try the same day is practice and changes nothing. A drill tried before it is due (from a chip)
 * moves no box when clean, so practising every day does not learn it faster than the schedule; a miss still counts.
 * A skip is not a try: never call this for one.
 */
export function recordResult(q: QueueState, id: string, clean: boolean, now = Date.now(), drill?: Drill, report: CoachReport | null = null): QueueState {
  q = ensurePlan(report, q, now);
  const prev = q.results[id];
  const day = dayOf(now);
  const plan = q.plan!;
  const inPlan = plan.ids.includes(id);
  const played = inPlan && !plan.played.includes(id) ? [...plan.played, id] : plan.played;
  if (prev && dayOf(prev.at) === day) return creditDay({ ...q, plan: { ...plan, played } }, report, now);
  const early = !!prev && prev.due > now && !inPlan;
  const box = clean ? (early ? prev!.box : Math.min((prev?.box ?? 0) + 1, INTERVALS.length)) : 0;
  const due = !clean ? dayStart(now, 1) : early ? prev!.due : dayStart(now, INTERVALS[box - 1]);
  const res: DrillResult = { last: clean ? 'ok' : 'miss', at: now, box, due, drill: drill ?? prev?.drill, firstToday: day, firstOk: clean };
  return creditDay({ ...q, results: { ...q.results, [id]: res }, plan: { ...plan, played } }, report, now);
}

/**
 * Counts today for the streak: once the whole day's set is played, or, on a day with nothing to do (all learned and
 * not due yet, no new mistakes), as a reward for keeping up. A player who has never done a drill gets nothing.
 */
export function creditDay(q: QueueState, report: CoachReport | null, now = Date.now()): QueueState {
  const day = dayOf(now);
  if (q.streak.day === day || !Object.keys(q.results).length) return q;
  q = ensurePlan(report, q, now);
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
  // "due" means: in what is left of today's set. A due drill that did not fit in today's set comes tomorrow.
  const left = new Set(todaysDrills(report, q, now));
  for (const [id, r] of Object.entries(q.results)) {
    const drill = drillById(report, q, id);
    if (!drill) continue;
    const late = r.due <= now && !left.has(id);
    const stage: DrillStage = left.has(id) ? 'due' : r.box >= LEARNED_BOX ? 'learned' : 'learning';
    items.push({ id, drill, stage, box: r.box, due: late ? dayStart(now, 1) : r.due, last: r.last });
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
