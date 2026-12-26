// The opening "book": positions and their known moves, from lichess-org/chess-openings (CC0), shipped in the app.
import bookJson from '../data/book.json';
import namesJson from '../data/openings.json';

const BOOK = bookJson as unknown as Record<string, string[]>;
const NAMED = namesJson as unknown as Record<string, unknown>;

/** Known moves (SAN, most common first) from this position, or undefined if the position is out of book. */
export const bookMoves = (key: string): string[] | undefined => BOOK[key];
export const isBookMove = (key: string, san: string) => !!BOOK[key]?.includes(san);
export const inBook = (key: string) => key in BOOK || key in NAMED;
