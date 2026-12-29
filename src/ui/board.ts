import { t } from './i18n';
// Chess board: tap-to-move and drag, legal-move dots, arrows, square highlights and move badges.
// Never mirrors in right-to-left layouts.
import { sound } from './sound';
import { Chess, type PieceSymbol, type Square } from 'chess.js';

export type ArrowColor = 'best' | 'played' | 'line';
export interface Arrow { from: string; to: string; color: ArrowColor }
export type MarkKind = 'hint' | 'good' | 'bad';
export interface Badge { sq: string; cls: string; label: string }

const FILES = 'abcdefgh';
const pieceUrl = (color: string, type: string) => `${import.meta.env.BASE_URL}pieces/${color}${type.toUpperCase()}.svg`;

export interface BoardOptions {
  orientation: 'white' | 'black';
  interactive?: boolean;
  /** called with a UCI move after a legal move by the side to move; the caller decides whether to play it */
  onMove?: (uci: string) => void;
  label?: string;
}

export class Board {
  readonly el: HTMLDivElement;
  private chess = new Chess();
  private selected: Square | null = null;
  private arrows: Arrow[] = [];
  private marks = new Map<string, MarkKind>();
  private badge: Badge | null = null;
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
    this.el.setAttribute('aria-label', o.label ?? t().boardLabel);
    for (let i = 0; i < 64; i++) this.el.appendChild(document.createElement('div'));
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('viewBox', '0 0 8 8');
    this.svg.classList.add('arrows');
    this.el.appendChild(this.svg);
    parent.appendChild(this.el);
    this.el.addEventListener('pointerdown', e => this.down(e));
    window.addEventListener('pointermove', this.moveH);
    window.addEventListener('pointerup', this.upH);
    this.render();
  }

  destroy() {
    window.removeEventListener('pointermove', this.moveH);
    window.removeEventListener('pointerup', this.upH);
    this.drag?.ghost.remove();
    this.el.remove();
  }

  get fen() { return this.chess.fen(); }
  get turn(): 'white' | 'black' { return this.chess.turn() === 'w' ? 'white' : 'black'; }
  setInteractive(on: boolean) { this.o.interactive = on; this.el.classList.toggle('live', on); if (!on) { this.selected = null; this.render(); } }
  setFen(fen: string) { this.chess.load(fen); this.selected = null; this.lastMove = null; this.render(); }
  setArrows(a: Arrow[]) { this.arrows = a; this.renderArrows(); }
  setMarks(m: [string, MarkKind][]) { this.marks = new Map(m); this.render(); }
  setBadge(b: Badge | null) { this.badge = b; if (b?.cls === 'brilliant') sound('brilliant'); this.render(); }
  clearDecor() { this.arrows = []; this.marks.clear(); this.badge = null; this.render(); }

  /** Plays a UCI move on the board (no check of whose turn). Returns SAN or null. */
  play(uci: string): string | null {
    try {
      const m = this.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: (uci[4] as PieceSymbol) || 'q' });
      this.lastMove = [m.from, m.to];
      this.selected = null;
      this.render();
      sound(this.chess.isCheckmate() ? 'mate' : this.chess.inCheck() ? 'check' : m.captured ? 'capture' : 'move');
      return m.san;
    } catch { return null; }
  }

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
    this.el.classList.toggle('live', !!this.o.interactive);
    [...this.el.children].forEach((node, i) => {
      if (i >= 64) return;
      const d = node as HTMLDivElement;
      const name = this.sqName(i);
      const r = Math.floor(i / 8), c = i % 8;
      const p = this.chess.get(name as Square);
      const mark = this.marks.get(name);
      d.className = `sq ${(r + c) % 2 ? 'dark' : 'light'}`
        + (this.selected === name ? ' sel' : '') + (this.lastMove?.includes(name) ? ' last' : '')
        + (mark ? ` mark-${mark}` : '')
        + (targets.has(name as Square) ? (p ? ' cap' : ' dot') : '');
      d.dataset.sq = name;
      d.setAttribute('role', 'gridcell');
      d.setAttribute('aria-label', p ? t().sqLabel(name, p.color === 'w', p.type) : name);
      d.innerHTML = p ? `<img alt="" draggable="false" src="${pieceUrl(p.color, p.type)}">` : '';
      if (c === 0) d.insertAdjacentHTML('beforeend', `<span class="coord rank">${name[1]}</span>`);
      if (r === 7) d.insertAdjacentHTML('beforeend', `<span class="coord file">${name[0]}</span>`);
      if (this.badge?.sq === name) d.insertAdjacentHTML('beforeend', `<span dir="ltr" class="sq-badge cls-${this.badge.cls}" aria-hidden="true">${this.badge.label}</span>`);
      this.squares.set(name, d);
    });
    this.renderArrows();
  }

  private renderArrows() {
    this.svg.innerHTML = this.arrows.filter(a => a.from !== a.to).map(a => {
      const [x1, y1] = this.xy(a.from), [x2, y2] = this.xy(a.to);
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      // shaft stops where the head starts; the head is a filled triangle drawn as its own polygon
      const head = 0.42, half = 0.24;
      const bx = x2 - ux * head, by = y2 - uy * head;
      const sx = x1 + ux * 0.18, sy = y1 + uy * 0.18;
      const px = -uy * half, py = ux * half;
      return `<g class="arrow ${a.color}"><line x1="${sx}" y1="${sy}" x2="${bx}" y2="${by}"/>`
        + `<polygon points="${x2},${y2} ${bx + px},${by + py} ${bx - px},${by - py}"/></g>`;
    }).join('');
  }

  private squareAt(x: number, y: number): Square | null {
    const el = document.elementFromPoint(x, y)?.closest('.sq') as HTMLElement | null;
    return el && this.el.contains(el) ? (el.dataset.sq as Square) : null;
  }

  private tryMove(from: Square, to: Square): boolean {
    const m = this.chess.moves({ square: from, verbose: true }).find(x => x.to === to);
    if (!m) return false;
    const uci = `${from}${to}${m.promotion ? 'q' : ''}`;
    this.selected = null;
    this.render();
    this.o.onMove?.(uci);
    return true;
  }

  private down(e: PointerEvent) {
    if (this.locked || !this.o.interactive) return;
    const sq = this.squareAt(e.clientX, e.clientY);
    if (!sq) return;
    const p = this.chess.get(sq);
    if (this.selected && this.selected !== sq && this.tryMove(this.selected, sq)) return;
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
  };
}
