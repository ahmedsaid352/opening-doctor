// Win probability from an engine score (Lichess formula), and move classification by win% lost.

/** Mate scores count as ±1000 centipawns. */
export const MATE_CP = 1000;

export interface Score { cp?: number; mate?: number }

export function scoreToCp(s: Score): number {
  if (s.mate !== undefined) return s.mate > 0 ? MATE_CP : s.mate < 0 ? -MATE_CP : -MATE_CP; // mate 0 = side to move is mated
  return Math.max(-MATE_CP, Math.min(MATE_CP, s.cp ?? 0));
}

/** 0..100, from the point of view of the side the score is for. */
export function winPct(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export type MoveClass = 'ok' | 'inaccuracy' | 'mistake' | 'blunder';
export const THRESHOLDS = { inaccuracy: 10, mistake: 20, blunder: 30 };
/** Book moves are only flagged when they lose at least this much. */
export const BOOK_FLAG_MIN = 20;

export function classifyLoss(loss: number, inBook = false): MoveClass {
  if (inBook && loss < BOOK_FLAG_MIN) return 'ok';
  if (loss >= THRESHOLDS.blunder) return 'blunder';
  if (loss >= THRESHOLDS.mistake) return 'mistake';
  if (loss >= THRESHOLDS.inaccuracy) return 'inaccuracy';
  return 'ok';
}

export const CLASS_RANK: Record<MoveClass, number> = { ok: 0, inaccuracy: 1, mistake: 2, blunder: 3 };
