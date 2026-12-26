/** Position identity without move counters: pieces, side to move, castling, en passant. */
export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
