// Explanation sentences (Arabic + English) built only from verified facts. No fact → better move + line only.
import type { Fact } from './facts';

export type Lang = 'en' | 'ar';

const PIECE: Record<Lang, Record<string, string>> = {
  en: { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' },
  ar: { p: 'بيدق', n: 'حصان', b: 'فيل', r: 'طابية', q: 'وزير', k: 'ملك' },
};

/** Moves/squares stay left-to-right inside Arabic text. */
const iso = (s: string | number) => `\u2066${s}\u2069`;

/** One fact as a sentence. `them`: the move was the opponent's, so the sentence talks about them, not "you". */
export function factText(lang: Lang, f: Fact, them = false): string {
  const p = f.params;
  const piece = (k: string | number) => PIECE[lang][String(k)] ?? String(k);
  if (them) switch (f.id) {
    case 'F1': return lang === 'en'
      ? `After ${p.move}, your opponent's ${piece(p.piece)} on ${p.sq} was left undefended: ${p.reply} wins it.`
      : `بعد ${iso(p.move)} الـ${piece(p.piece)} بتاع خصمك على ${iso(p.sq)} اتساب من غير حماية، و${iso(p.reply)} بتكسبه.`;
    case 'F2': return lang === 'en'
      ? `Your opponent could have taken the ${piece(p.target)} on ${p.sq} for free with ${p.best}.`
      : `خصمك كان ممكن ياخد الـ${piece(p.target)} على ${iso(p.sq)} ببلاش بـ${iso(p.best)}.`;
    case 'F3': return lang === 'en'
      ? `Your opponent moved the same ${piece(p.piece)} twice while ${p.n} pieces were still at home.`
      : `خصمك حرّك نفس الـ${piece(p.piece)} مرتين وعنده ${iso(p.n)} قطع لسه مطلعتش.`;
    case 'F4': return lang === 'en'
      ? `Your opponent brought the queen out early: ${p.reply} attacks her and gains time.`
      : `خصمك طلّع الوزير بدري، و${iso(p.reply)} بيهاجمه ويكسب وقت.`;
    case 'F9': return lang === 'en'
      ? `Your opponent left the known line at move ${p.n}. The main move is ${p.book}.`
      : `خصمك خرج عن الخط المعروف في النقلة ${iso(p.n)}، والنقلة الأساسية ${iso(p.book)}.`;
  }
  switch (f.id) {
    case 'F1': return lang === 'en'
      ? `After ${p.move}, your ${piece(p.piece)} on ${p.sq} was left undefended: ${p.reply} wins it.`
      : `بعد ${iso(p.move)} الـ${piece(p.piece)} على ${iso(p.sq)} اتساب من غير حماية، و${iso(p.reply)} بتكسبه.`;
    case 'F2': return lang === 'en'
      ? `The ${piece(p.target)} on ${p.sq} could be taken for free with ${p.best}.`
      : `كان ممكن تاخد الـ${piece(p.target)} على ${iso(p.sq)} ببلاش بـ${iso(p.best)}.`;
    case 'F3': return lang === 'en'
      ? `You moved the same ${piece(p.piece)} twice while ${p.n} pieces were still at home.`
      : `حركت نفس الـ${piece(p.piece)} مرتين وعندك ${iso(p.n)} قطع لسه مطلعتش.`;
    case 'F4': return lang === 'en'
      ? `Early queen move: ${p.reply} attacks her and gains time.`
      : `طلعت الوزير بدري، و${iso(p.reply)} بيهاجمه ويكسب وقت.`;
    case 'F9': return lang === 'en'
      ? `You left the known line at move ${p.n}. The main move is ${p.book}.`
      : `خرجت عن الخط المعروف في النقلة ${iso(p.n)}، والنقلة الأساسية ${iso(p.book)}.`;
  }
}

export function fallbackText(lang: Lang, best: string, line: string[]): string {
  const l = line.join(' ');
  return lang === 'en' ? `Better: ${best}. Line: ${l}.` : `الأفضل: ${iso(best)}. التكملة: ${iso(l)}.`;
}

export function lineText(lang: Lang, line: string[]): string {
  const l = line.join(' ');
  return lang === 'en' ? `Line: ${l}.` : `التكملة: ${iso(l)}.`;
}

export function explain(lang: Lang, facts: Fact[], best: string, line: string[]): string[] {
  return facts.length ? facts.map(f => factText(lang, f)) : [fallbackText(lang, best, line)];
}
