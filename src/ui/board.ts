// Chess board: tap-to-move and drag, legal-move dots, arrows. Never mirrors in right-to-left layouts.
import { Chess, type PieceSymbol, type Square } from 'chess.js';

export type ArrowColor = 'best' | 'played' | 'hint';
export interface Arrow { from: string; to: string; color: ArrowColor }

const FILES = 'abcdefgh';
const pieceUrl = (color: string, type: string) => `${import.meta.env.BASE_URL}pieces/${color}${type.toUpperCase()}.svg`;

export interface BoardOptions {
  orientation: 'white' | 'black';
  interactive?: boolean;
  /** called with a UCI move after a legal move by the player's side */
  onMove?: (uci: string) => void;
  label?: string;
}

export class Board {
  readonly el: HTMLDivElement;
  private chess = new Chess();
  private selected: Square | null = null;
  private arrows: Arrow[] = [];
  private lastMove: [string, string] | null = null;
  private squares = new Map<string, HTMLDivElement>();
  private svg: SVGSVGElement;
  private drag: { from: Square; ghost: HTMLImageElement; startX: number; startY: number; moved: boolean } | null = null;
  locked = false;

  constructor(parent: HTMLElement, private o: BoardOptions) {
    this.el = document.createElement('div');
    this.el.className = 'board';
    this.el.dir = 'ltr';
    this.el.setAttribute('role', 'grid');
    this.el.setAttribute('aria-label', o.label ?? 'Chess board');
    for (let i = 0; i < 64; i++) {
      const sq = document.createElement('div');
      this.el.appendChild(sq);
    }
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('viewBox', '0 0 8 8');
    this.svg.classList.add('arrows');
    this.svg.innerHTML = `<defs>${(['best', 'played', 'hint'] as ArrowColor[]).map(c =>
      `<marker id="ah-${c}" markerWidth="3" markerHeight="3" refX="1.6" refY="1.5" orient="auto"><path d="M0,0 L3,1.5 L0,3 z" class="ah ${c}"/></marker>`).join('')}</defs>`;
    this.el.appendChild(this.svg);
    parent.appendChild(this.el);
    if (o.interactive) {
      this.el.addEventListener('pointerdown', e => this.down(e));
      window.addEventListener('pointermove', this.moveH);
      window.addEventListener('pointerup', this.upH);
    }
    this.render();
  }

  destroy() {
    window.removeEventListener('pointermove', this.moveH);
    window.removeEventListener('pointerup', this.upH);
    this.el.remove();
  }

  get fen() { return this.chess.fen(); }
  setFen(fen: string) { this.chess.load(fen); this.selected = null; this.lastMove = null; this.render(); }
  setArrows(a: Arrow[]) { this.arrows = a; this.renderArrows(); }

  /** Plays a UCI move on the board (no check of whose turn). Returns SAN or null. */
  play(uci: string): string | null {
    try {
      const m = this.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: (uci[4] as PieceSymbol) || 'q' });
      this.lastMove = [m.from, m.to];
      this.selected = null;
      this.render();
      return m.san;
    } catch { return null; }
  }

  undo() { this.chess.undo(); this.lastMove = null; this.render(); }

  private sqName(i: number): string {
    const r = Math.floor(i / 8), c = i % 8;
    return this.o.orientation === 'white' ? `${FILES[c]}${8 - r}` : `${FILES[7 - c]}${r + 1}`;
  }

  private xy(sq: string): [number, number] {
    const f = FILES.indexOf(sq[0]), r = Number(sq[1]);
    return this.o.orientation === 'white' ? [f + 0.5, 8 - r + 0.5] : [7 - f + 0.5, r - 1 + 0.5];
  }

  private render() {
    const targets = new Set(this.selected ? this.chess.moves({ square: this.selected, verbose: true }).map(m => m.to) : []);
    this.squares.clear();
    [...this.el.children].forEach((node, i) => {
      if (i >= 64) return;
      const d = node as HTMLDivElement;
      const name = this.sqName(i);
      const r = Math.floor(i / 8), c = i % 8;
      const p = this.chess.get(name as Square);
      d.className = `sq ${(r + c) % 2 ? 'dark' : 'light'}`
        + (this.selected === name ? ' sel' : '') + (this.lastMove?.includes(name) ? ' last' : '')
        + (targets.has(name as Square) ? (p ? ' cap' : ' dot') : '');
      d.dataset.sq = name;
      d.setAttribute('role', 'gridcell');
      d.setAttribute('aria-label', p ? `${name} ${p.color === 'w' ? 'white' : 'black'} ${p.type}` : name);
      d.innerHTML = p ? `<img alt="" draggable="false" src="${pieceUrl(p.color, p.type)}">` : '';
      if (c === 0) d.insertAdjacentHTML('beforeend', `<span class="coord rank">${name[1]}</span>`);
      if (r === 7) d.insertAdjacentHTML('beforeend', `<span class="coord file">${name[0]}</span>`);
      this.squares.set(name, d);
    });
    this.renderArrows();
  }

  private renderArrows() {
    const defs = this.svg.querySelector('defs')!.outerHTML;
    this.svg.innerHTML = defs + this.arrows.map(a => {
      const [x1, y1] = this.xy(a.from), [x2, y2] = this.xy(a.to);
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
      const ex = x2 - (dx / len) * 0.35, ey = y2 - (dy / len) * 0.35;
      return `<line x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}" class="arrow ${a.color}" marker-end="url(#ah-${a.color})"/>`;
    }).join('');
  }

  private squareAt(x: number, y: number): Square | null {
    const el = document.elementFromPoint(x, y)?.closest('.sq') as HTMLElement | null;
    return (el?.dataset.sq as Square) ?? null;
  }

  private tryMove(from: Square, to: Square): boolean {
    const m = this.chess.moves({ square: from, verbose: true }).find(x => x.to === to);
    if (!m) return false;
    const uci = `${from}${to}${m.promotion ? 'q' : ''}`;
    this.o.onMove?.(uci);
    return true;
  }

  private down(e: PointerEvent) {
    if (this.locked) return;
    const sq = this.squareAt(e.clientX, e.clientY);
    if (!sq) return;
    const p = this.chess.get(sq);
    if (this.selected && this.selected !== sq && this.tryMove(this.selected, sq)) { this.selected = null; return; }
    if (p && p.color === this.chess.turn()) {
      this.selected = sq;
      this.render();
      const ghost = document.createElement('img');
      ghost.src = pieceUrl(p.color, p.type);
      ghost.className = 'ghost';
      this.drag = { from: sq, ghost, startX: e.clientX, startY: e.clientY, moved: false };
      e.preventDefault();
    } else { this.selected = null; this.render(); }
  }

  private moveH = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6) {
      d.moved = true;
      const size = this.el.getBoundingClientRect().width / 8;
      d.ghost.style.width = d.ghost.style.height = `${size * 1.1}px`;
      document.body.appendChild(d.ghost);
      this.squares.get(d.from)?.querySelector('img')?.classList.add('lifted');
    }
    if (d.moved) {
      d.ghost.style.left = `${e.clientX}px`;
      d.ghost.style.top = `${e.clientY}px`;
    }
  };

  private upH = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    d.ghost.remove();
    if (!d.moved) return; // a tap: keep the selection, the next tap picks the target
    const to = this.squareAt(e.clientX, e.clientY);
    if (!to || to === d.from || !this.tryMove(d.from, to)) this.render();
    else this.selected = null;
  };
}
