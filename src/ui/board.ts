import { el } from './dom.ts';
import { PIECE_IMAGES } from './pieces.ts';

export interface Marks {
  /** Squares of the last move, and of a king in check. -1 for none. */
  from: number;
  to: number;
  check: number;
}

/** Draws a position and slides whichever pieces changed place. */
export class BoardView {
  readonly element = el('div', 'board', { role: 'img' });
  private flipped = false;
  private squares: Uint8Array = new Uint8Array(64);
  private marks: Marks = { from: -1, to: -1, check: -1 };
  private readonly markers = { from: el('div', 'mark'), to: el('div', 'mark'), check: el('div', 'mark check') };
  private readonly pieces = new Map<number, HTMLElement>();
  private readonly coordinates = el('div', 'coordinates');
  private raised: HTMLElement[] = [];

  constructor() {
    this.element.append(...Object.values(this.markers), this.coordinates);
    this.layOut();
  }

  show(squares: Uint8Array, marks: Marks, slideMs: number): void {
    this.element.style.setProperty('--slide', `${slideMs}ms`);
    const left: number[] = [];
    const arrived: number[] = [];
    for (let i = 0; i < 64; i++) {
      if (squares[i] === this.squares[i]) continue;
      if (this.squares[i]) left.push(i);
      if (squares[i]) arrived.push(i);
    }

    const lifted = new Map(left.map((square) => [square, this.pieces.get(square)!]));
    for (const square of left) this.pieces.delete(square);
    for (const piece of this.raised) piece.style.zIndex = '';
    this.raised = [];

    for (const to of arrived) {
      const from = nearest(to, [...lifted.keys()].filter((square) => this.squares[square] === squares[to]));
      const piece = lifted.get(from) ?? this.newPiece(squares[to]);
      lifted.delete(from);
      piece.style.zIndex = '1';
      this.raised.push(piece);
      this.pieces.set(to, piece);
      this.place(piece, to);
    }
    for (const piece of lifted.values()) {
      piece.classList.add('gone');
      setTimeout(() => piece.remove(), slideMs);
    }

    this.squares = squares;
    this.marks = marks;
    this.placeMarks();
  }

  flip(): void {
    this.flipped = !this.flipped;
    this.element.style.setProperty('--slide', '0ms');
    this.layOut();
  }

  private newPiece(code: number): HTMLElement {
    const piece = el('div', 'piece');
    piece.style.backgroundImage = `url("${PIECE_IMAGES[code]}")`;
    this.element.append(piece);
    return piece;
  }

  private place(node: HTMLElement, square: number): void {
    const file = square & 7;
    const rank = square >> 3;
    node.style.setProperty('--x', String(this.flipped ? 7 - file : file));
    node.style.setProperty('--y', String(this.flipped ? rank : 7 - rank));
  }

  private placeMarks(): void {
    for (const key of ['from', 'to', 'check'] as const) {
      this.markers[key].hidden = this.marks[key] < 0;
      if (this.marks[key] >= 0) this.place(this.markers[key], this.marks[key]);
    }
  }

  private layOut(): void {
    for (const [square, piece] of this.pieces) this.place(piece, square);
    this.placeMarks();
    this.coordinates.replaceChildren();
    for (let i = 0; i < 8; i++) {
      // Labels start from a dark corner (a1), or a light one (a8, h1) when flipped.
      const shade = (i % 2 === 0) === this.flipped ? '' : 'on-dark';
      const file = el('span', `file ${shade}`, {}, 'abcdefgh'[i]);
      const rank = el('span', shade, {}, String(i + 1));
      this.place(file, this.flipped ? 56 + i : i);
      this.place(rank, this.flipped ? i * 8 + 7 : i * 8);
      this.coordinates.append(file, rank);
    }
  }
}

function nearest(to: number, squares: number[]): number {
  const distance = (from: number) => Math.hypot((from & 7) - (to & 7), (from >> 3) - (to >> 3));
  return squares.reduce((best, square) => (best < 0 || distance(square) < distance(best) ? square : best), -1);
}
