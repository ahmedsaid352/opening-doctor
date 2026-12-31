// The openings library: famous openings with their idea and their best-known traps.
// Every trap below was checked move by move with chess.js, and its end position with Stockfish (the side that
// sets the trap is winning, or mates). Main lines are not stored here: they come from the opening explorer.
import type { Color } from '../games/types';

export interface Trap {
  id: string;
  name: { en: string; ar: string };
  /** SAN from the start position */
  moves: string[];
  /** index in `moves` of the losing move (the one to avoid) */
  blunder: number;
  /** what happens, in one sentence */
  idea: { en: string; ar: string };
  /** the setter gives material for a strong attack (not a clean material win) */
  attack?: true;
}

export interface LibOpening {
  id: string;
  name: string;
  nameAr: string;
  /** the side that chooses this opening */
  color: Color;
  /** SAN moves that start it */
  root: string[];
  idea: { en: string; ar: string };
  traps: Trap[];
}

const m = (s: string) => s.split(' ');

/** Keeps chess moves ("5...Ngf6??", "O-O", "e4") left-to-right inside Arabic sentences. */
export const MOVE_RE = /(\d+\.{1,3})?(O-O(-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?)[+#]?[?!]*/g;
export const isoMoves = (text: string) => text.replace(MOVE_RE, x => `\u2066${x}\u2069`);

/** The text in the current language (plain; the page wraps the moves). */
export const libText = (t: { en: string; ar: string }, lang: 'en' | 'ar') => (lang === 'ar' ? t.ar : t.en);

export const LIBRARY: LibOpening[] = [
  // ---------- White ----------
  {
    id: 'italian', name: 'Italian Game', nameAr: 'الافتتاح الإيطالي', color: 'white', root: m('e4 e5 Nf3 Nc6 Bc4'),
    idea: { en: 'Quick development: the bishop aims at f7, the weakest point near the black king.', ar: 'تطوير سريع: الفيل بيبص على f7، أضعف نقطة جنب الملك الأسود.' },
    traps: [
      { id: 'friedliver', name: { en: 'Fried Liver Attack', ar: 'هجوم الفرايد ليفر (الكبدة المقلية)' }, moves: m('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Ke6 Nc3'), blunder: 9, attack: true,
        idea: { en: 'After 5...Nxd5? White sacrifices on f7 and drags the black king into the open: a very dangerous attack. Black should play 5...Na5.', ar: 'بعد 5...Nxd5? الأبيض بيضحّي على f7 ويطلّع الملك الأسود في النص: هجوم خطير جداً. الأسود المفروض يلعب 5...Na5.' } },
      { id: 'blackburne', name: { en: 'Blackburne Shilling Trap', ar: 'فخ بلاكبرن' }, moves: m('e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#'), blunder: 6,
        idea: { en: 'A trap for White: 4.Nxe5? looks like a free pawn, but 4...Qg5 attacks everything and greedy play ends in mate. Answer 3...Nd4 with 4.Nxd4 or 4.O-O.', ar: 'فخ للأبيض: 4.Nxe5? شكلها بيدق ببلاش، بس 4...Qg5 بتهاجم كل حاجة والطمع بيخلص بكش مات. رد على 3...Nd4 بـ 4.Nxd4 أو 4.O-O.' } },
    ],
  },
  {
    id: 'ruy', name: 'Ruy Lopez', nameAr: 'الروي لوبيز (الإسباني)', color: 'white', root: m('e4 e5 Nf3 Nc6 Bb5'),
    idea: { en: 'The bishop pressures the knight that defends e5. Slow, rich play with long-term pressure.', ar: 'الفيل بيضغط على الحصان اللي بيحمي e5. لعب هادي وغني وضغط طويل.' },
    traps: [
      { id: 'noahsark', name: { en: "Noah's Ark Trap", ar: 'فخ سفينة نوح' }, moves: m('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6 d4 b5 Bb3 Nxd4 Nxd4 exd4 Qxd4 c5 Qd5 Be6 Qc6+ Bd7 Qd5 c4'), blunder: 14,
        idea: { en: 'A trap for White: after 8.Qxd4? the black pawns chase the queen and then trap the bishop on b3. Take back with 8.c3 or avoid the line.', ar: 'فخ للأبيض: بعد 8.Qxd4? بيادق الأسود بتطارد الوزير وبعدين بتحبس الفيل على b3. خد بـ 8.c3 أو ابعد عن الخط ده.' } },
    ],
  },
  {
    id: 'qg', name: "Queen's Gambit", nameAr: 'جامبيت الوزير', color: 'white', root: m('d4 d5 c4'),
    idea: { en: 'White offers the c-pawn to pull the black d-pawn away from the centre.', ar: 'الأبيض بيعرض بيدق c عشان يبعّد بيدق d الأسود عن النص.' },
    traps: [
      { id: 'qga', name: { en: 'Queen\'s Gambit Accepted: holding the pawn', ar: 'جامبيت الوزير المقبول: التمسك بالبيدق' }, moves: m('d4 d5 c4 dxc4 e3 b5 a4 c6 axb5 cxb5 Qf3 Nc6 Qxc6+ Bd7 Qa6'), blunder: 5,
        idea: { en: 'Black tries to keep the extra pawn with 3...b5?, but the long diagonal opens: Qf3 hits the rook on a8, and after 6...Nc6 7.Qxc6+ White wins a whole knight.', ar: 'الأسود بيحاول يحتفظ بالبيدق بـ 3...b5? بس القطر الطويل بيتفتح: Qf3 بتهاجم الطابية على a8، وبعد 6...Nc6 7.Qxc6+ الأبيض بيكسب حصان كامل.' } },
      { id: 'elephant', name: { en: 'Elephant Trap', ar: 'فخ الفيل' }, moves: m('d4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5 Nxd5 Nxd5 Bxd8 Bb4+ Qd2 Bxd2+ Kxd2 Kxd8'), blunder: 10,
        idea: { en: 'A trap for White: the knight on d7 only looks pinned. After 6.Nxd5?? Nxd5! 7.Bxd8 Bb4+ Black gets the queen back and stays a piece up.', ar: 'فخ للأبيض: الحصان على d7 شكله مدبّس بس. بعد 6.Nxd5?? Nxd5! 7.Bxd8 Bb4+ الأسود بيرجّع الوزير ويفضل كسبان قطعة.' } },
      { id: 'lasker', name: { en: 'Lasker Trap (Albin Countergambit)', ar: 'فخ لاسكر (جامبيت ألبين)' }, moves: m('d4 d5 c4 e5 dxe5 d4 e3 Bb4+ Bd2 dxe3 Bxb4 exf2+ Ke2 fxg1=N+'), blunder: 10,
        idea: { en: 'A trap for White: after 6.Bxb4?? the pawn takes on f2 and promotes to a knight with check. Play 4.Nf3 instead of 4.e3.', ar: 'فخ للأبيض: بعد 6.Bxb4?? البيدق بياخد على f2 ويترقّى لحصان بكش. العب 4.Nf3 بدل 4.e3.' } },
    ],
  },
  {
    id: 'london', name: 'London System', nameAr: 'نظام لندن', color: 'white', root: m('d4 d5 Bf4'),
    idea: { en: 'A solid setup: bishop to f4 early, then e3, Nf3, c3 and Nbd2 against almost anything.', ar: 'تركيبة متينة: الفيل على f4 بدري، وبعدين e3 و Nf3 و c3 و Nbd2 قدام أي حاجة تقريباً.' },
    traps: [],
  },
  {
    id: 'scotch', name: 'Scotch Game', nameAr: 'الافتتاح الاسكتلندي', color: 'white', root: m('e4 e5 Nf3 Nc6 d4'),
    idea: { en: 'White opens the centre at once with d4 and gets free piece play.', ar: 'الأبيض بيفتح النص على طول بـ d4 وبياخد حرية لقطعه.' },
    traps: [],
  },
  {
    id: 'vienna', name: 'Vienna Game', nameAr: 'افتتاح فيينا', color: 'white', root: m('e4 e5 Nc3'),
    idea: { en: 'The knight comes out first so White can follow with f4 or Bc4 and attack.', ar: 'الحصان بيطلع الأول عشان الأبيض يكمّل بـ f4 أو Bc4 ويهاجم.' },
    traps: [],
  },
  {
    id: 'english', name: 'English Opening', nameAr: 'الافتتاح الإنجليزي', color: 'white', root: m('c4'),
    idea: { en: 'White controls d5 from the side and plays a flexible, positional game.', ar: 'الأبيض بيسيطر على d5 من الجنب وبيلعب لعب هادي ومرن، بيحسّن قطعه خطوة بخطوة.' },
    traps: [],
  },
  // ---------- Black ----------
  {
    id: 'sicilian', name: 'Sicilian Defense', nameAr: 'الدفاع الصقلي', color: 'black', root: m('e4 c5'),
    idea: { en: 'Black fights for d4 from the side and plays for a win in sharp, unbalanced positions.', ar: 'الأسود بيحارب على d4 من الجنب وبيلعب على المكسب في أوضاع حادة.' },
    traps: [
      { id: 'siberian', name: { en: 'Siberian Trap (Smith-Morra)', ar: 'الفخ السيبيري (سميث موررا)' }, moves: m('e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 e6 Bc4 Qc7 O-O Nf6 Qe2 Ng4 h3 Nd4 Nxd4 Qh2#'), blunder: 16,
        idea: { en: 'A trap for White: 9.h3?? lets 9...Nd4! hit the queen, and taking the knight allows Qh2 mate.', ar: 'فخ للأبيض: 9.h3?? بتسمح بـ 9...Nd4! اللي بتهاجم الوزير، ولو أخدت الحصان فيه كش مات بـ Qh2.' } },
      { id: 'dragonBb5', name: { en: 'Dragon: the loose knight on g4', ar: 'التنين: الحصان السايب على g4' }, moves: m('e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Ng4 Bb5+ Bd7 Qxg4'), blunder: 11,
        idea: { en: '6...Ng4?? attacks the bishop, but 7.Bb5+ blocks the bishop on c8 and the queen takes the knight on g4.', ar: '6...Ng4?? بتهاجم الفيل، بس 7.Bb5+ بتقفل على فيل c8 والوزير بياخد الحصان على g4.' } },
    ],
  },
  {
    id: 'french', name: 'French Defense', nameAr: 'الدفاع الفرنسي', color: 'black', root: m('e4 e6'),
    idea: { en: 'Black builds a solid pawn chain and hits back at the white centre with ...c5 and ...f6.', ar: 'الأسود بيبني سلسلة بيادق متينة وبيرد على نص الأبيض بـ ...c5 و ...f6.' },
    traps: [
      { id: 'milnerbarry', name: { en: 'Advance French: the greedy knight', ar: 'الفرنسي المتقدم: الحصان الطماع' }, moves: m('e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 Bd3 cxd4 cxd4 Nxd4 Nxd4 Qxd4 Bb5+'), blunder: 13,
        idea: { en: '7...Nxd4?? wins a pawn, but after 8...Qxd4 the bishop checks from b5 and the white queen takes the black queen on d4.', ar: '7...Nxd4?? بتكسب بيدق، بس بعد 8...Qxd4 الفيل بيكش من b5 والوزير الأبيض بياخد الوزير الأسود على d4.' } },
    ],
  },
  {
    id: 'carokann', name: 'Caro-Kann Defense', nameAr: 'دفاع كارو كان', color: 'black', root: m('e4 c6'),
    idea: { en: 'Like the French, but the light-squared bishop gets out before ...e6. Very solid.', ar: 'زي الفرنسي، بس فيل المربعات البيضاء بيطلع قبل ...e6. متين جداً.' },
    traps: [
      { id: 'smothered', name: { en: 'Smothered mate on d6', ar: 'مات الخنق على d6' }, moves: m('e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Qe2 Ngf6 Nd6#'), blunder: 9,
        idea: { en: 'With the queen on e2, 5...Ngf6?? walks into Nd6 mate: the king is boxed in by its own pieces. Play 5...Ndf6 instead.', ar: 'لما الوزير الأبيض يقف على e2، النقلة 5...Ngf6?? بتدخل في كش مات Nd6: الملك محبوس بقطعه. العب 5...Ndf6 بدلها.' } },
    ],
  },
  {
    id: 'scandinavian', name: 'Scandinavian Defense', nameAr: 'الدفاع الإسكندنافي', color: 'black', root: m('e4 d5'),
    idea: { en: 'Black challenges e4 on move one and develops quickly, often with the queen on a5 or d6.', ar: 'الأسود بيتحدى e4 من أول نقلة وبيطوّر بسرعة، غالباً والوزير على a5 أو d6.' },
    traps: [],
  },
  {
    id: 'petrov', name: 'Petrov Defense', nameAr: 'دفاع بتروف', color: 'black', root: m('e4 e5 Nf3 Nf6'),
    idea: { en: 'Black counterattacks e4 instead of defending e5. Solid and symmetrical.', ar: 'الأسود بيهاجم e4 بدل ما يحمي e5. متين ومتماثل.' },
    traps: [
      { id: 'petrovcopy', name: { en: 'Copycat trap', ar: 'فخ التقليد' }, moves: m('e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2 Nf6 Nc6+'), blunder: 7,
        idea: { en: 'Copying White with 3...Nxe4? is risky, and 4...Nf6?? loses the queen to the discovered check Nc6+. Play 3...d6 first.', ar: 'تقليد الأبيض بـ 3...Nxe4? خطر، و 4...Nf6?? بتخسّر الوزير بالكش المكشوف Nc6+. العب 3...d6 الأول.' } },
      { id: 'stafford', name: { en: 'Stafford Gambit trap', ar: 'فخ جامبيت ستافورد' }, moves: m('e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6 d3 Bc5 Bg5 Nxe4 Bxd8 Bxf2+ Ke2 Bg4#'), blunder: 10,
        idea: { en: 'A trap for White: 6.Bg5?? attacks the queen, but Black ignores it with 6...Nxe4!, and if 7.Bxd8 then Bxf2+ and Bg4 is mate.', ar: 'فخ للأبيض: 6.Bg5?? بتهاجم الوزير، بس الأسود بيطنّش ويلعب 6...Nxe4!، ولو 7.Bxd8 يبقى Bxf2+ و Bg4 كش مات.' } },
    ],
  },
  {
    id: 'philidor', name: 'Philidor Defense', nameAr: 'دفاع فيليدور', color: 'black', root: m('e4 e5 Nf3 d6'),
    idea: { en: 'Black defends e5 with a pawn and keeps a compact, solid position.', ar: 'الأسود بيحمي e5 ببيدق وبيحافظ على وضع متماسك.' },
    traps: [
      { id: 'legal', name: { en: "Légal's Mate", ar: 'كش مات ليجال' }, moves: m('e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#'), blunder: 9,
        idea: { en: 'White gives the queen, and 5...Bxd1?? allows mate with three minor pieces. Take the knight on e5 instead.', ar: 'الأبيض بيدي الوزير، و 5...Bxd1?? بتسمح بكش مات بتلات قطع صغيرة. خد الحصان على e5 بدلها.' } },
    ],
  },
  {
    id: 'kingsindian', name: "King's Indian Defense", nameAr: 'الدفاع الهندي الملكي', color: 'black', root: m('d4 Nf6 c4 g6'),
    idea: { en: 'Black lets White take the centre, castles fast, then strikes with ...e5 or ...c5 and often attacks the king.', ar: 'الأسود بيسيب الأبيض ياخد النص، يأمّن ملكه بالتبييت بسرعة، وبعدين يضرب بـ ...e5 أو ...c5 وغالباً بيهاجم الملك.' },
    traps: [],
  },
  {
    id: 'slav', name: 'Slav Defense', nameAr: 'الدفاع السلافي', color: 'black', root: m('d4 d5 c4 c6'),
    idea: { en: 'Black holds d5 with ...c6 and keeps the light-squared bishop free.', ar: 'الأسود بيمسك d5 بـ ...c6 وبيسيب فيل المربعات البيضاء حر.' },
    traps: [],
  },
  {
    id: 'dutch', name: 'Dutch Defense', nameAr: 'الدفاع الهولندي', color: 'black', root: m('d4 f5'),
    idea: { en: 'Black grabs e4 with the f-pawn and plays for a kingside attack.', ar: 'الأسود بياخد e4 ببيدق f وبيلعب على هجوم في جناح الملك.' },
    traps: [
      { id: 'dutchmate', name: { en: 'Dutch: mate on g6', ar: 'الهولندي: كش مات على g6' }, moves: m('d4 f5 Bg5 h6 Bh4 g5 Bg3 f4 e3 h5 Bd3 Rh6 Qxh5+ Rxh5 Bg6#'), blunder: 11,
        idea: { en: 'Chasing the bishop weakens the king. 6...Rh6?? allows Qxh5+! and Bg6 mate.', ar: 'مطاردة الفيل بتضعّف الملك. 6...Rh6?? بتسمح بـ Qxh5+! وكش مات Bg6.' } },
    ],
  },
  {
    id: 'budapest', name: 'Budapest Gambit', nameAr: 'جامبيت بودابست', color: 'black', root: m('d4 Nf6 c4 e5'),
    idea: { en: 'A gambit: Black gives the e-pawn for quick piece play and wins it back with ...Ng4.', ar: 'جامبيت: الأسود بيدي بيدق e عشان يطوّر بسرعة وبيرجّعه بـ ...Ng4.' },
    traps: [
      { id: 'budapestmate', name: { en: 'Budapest: knight mate on d3', ar: 'بودابست: كش مات بالحصان على d3' }, moves: m('d4 Nf6 c4 e5 dxe5 Ng4 Bf4 Nc6 Nf3 Bb4+ Nbd2 Qe7 a3 Ngxe5 axb4 Nd3#'), blunder: 14,
        idea: { en: 'A trap for White: 8.axb4?? takes the bishop, and Nd3 is mate: the king is boxed in by its own pieces.', ar: 'فخ للأبيض: 8.axb4?? بتاخد الفيل، و Nd3 كش مات: الملك محبوس بقطعه.' } },
    ],
  },
  {
    id: 'englund', name: 'Englund Gambit', nameAr: 'جامبيت إنجلوند', color: 'black', root: m('d4 e5'),
    idea: { en: 'A tricky gambit against 1.d4. Objectively dubious, but full of traps.', ar: 'جامبيت مخادع ضد 1.d4. مش سليم أوي، بس مليان فخاخ.' },
    traps: [
      { id: 'englundmate', name: { en: 'Englund trap: mate on c1', ar: 'فخ إنجلوند: كش مات على c1' }, moves: m('d4 e5 dxe5 Nc6 Nf3 Qe7 Bf4 Qb4+ Bd2 Qxb2 Bc3 Bb4 Qd2 Bxc3 Qxc3 Qc1#'), blunder: 10,
        idea: { en: 'A trap for White: 6.Bc3? looks like it traps the queen, but after 6...Bb4! the queen escapes with mate on c1.', ar: 'فخ للأبيض: 6.Bc3? شكلها بتحبس الوزير، بس بعد 6...Bb4! الوزير بيهرب بكش مات على c1.' } },
    ],
  },
];
