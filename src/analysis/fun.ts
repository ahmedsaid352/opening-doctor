// Light-hearted notes in a game review (Arabic only), on the player's own blunders:
// - the "Horus Gambit" (named by Arab chess content after a streamer): a queen check that leaves the queen
//   unprotected where the two queens attack each other. A blunder, but it often works in fast games.
// - a blunder the opponent did not punish.
import { Chess, type Square } from 'chess.js';
import type { ReviewedMove } from './review';

export type FunNote = 'horusWin' | 'horusLost' | 'luckyBlunder';

/**
 * The blunder went unpunished only if, after the opponent's answer, they are no longer clearly better
 * (their score after the answer, from their side, at most this many centipawns). A weaker punishment
 * that still leaves them winning is not "lucky".
 */
export const LUCKY_MAX_CP = 150;

const queenOf = (c: Chess, color: 'w' | 'b'): Square | null => {
  for (const row of c.board()) for (const p of row) if (p && p.type === 'q' && p.color === color) return p.square;
  return null;
};

/** True when the move is a Horus Gambit: a queen check, the two queens attack each other, and the checking queen is unprotected. */
export function isHorusGambit(m: ReviewedMove): boolean {
  if (m.cls !== 'blunder' || !m.san.includes('+')) return false;
  const before = new Chess(m.fenBefore);
  if (before.get(m.uci.slice(0, 2) as Square)?.type !== 'q') return false;
  const me = before.turn(), them = me === 'w' ? 'b' : 'w';
  const after = new Chess(m.fenAfter);
  const mine = m.uci.slice(2, 4) as Square, theirs = queenOf(after, them);
  if (!theirs) return false;
  // the queens see each other (each attacks the other's square), and nothing of mine guards my queen
  return after.attackers(mine, them).includes(theirs) && after.attackers(theirs, me).includes(mine) && !after.attackers(mine, me).length;
}

/** The note for the move at index i of the review, if it is the player's blunder and one of the cases above. */
export function funNote(moves: ReviewedMove[], i: number, userColor: 'white' | 'black'): FunNote | null {
  const m = moves[i];
  if (!m || m.color !== userColor || m.cls !== 'blunder') return null;
  const reply = moves[i + 1], next = moves[i + 2];
  if (!reply) return null;
  if (isHorusGambit(m)) {
    const myQueen = m.uci.slice(2, 4);
    if (reply.uci.slice(2, 4) === myQueen) return 'horusLost'; // they took the queen
    const theirQueen = queenOf(new Chess(reply.fenAfter), m.color === 'white' ? 'b' : 'w');
    if (next && theirQueen && next.uci.slice(2, 4) === theirQueen && new Chess(next.fenBefore).get(theirQueen as Square)?.type === 'q') return 'horusWin';
  }
  // not punished: the answer was not the punishing move, and the position is roughly level again
  if (reply.uci !== m.punishLine[0] && reply.afterCp <= LUCKY_MAX_CP) return 'luckyBlunder';
  return null;
}
