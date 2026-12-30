/**
 * A small, fast chess engine: just enough to play out legal games.
 *
 * Squares use the "0x88" layout, `rank * 16 + file`, so `square & 0x88` is
 * non-zero exactly when a step has left the board.
 */

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

/** Colour is one extra bit: white pieces are 1-6, black pieces are 9-14. */
export const WHITE = 0;
export const BLACK = 8;

export type DrawRule = 'material' | 'fifty' | 'repetition';

const KNIGHT_STEPS = [-33, -31, -18, -14, 14, 18, 31, 33];
const KING_STEPS = [-17, -16, -15, -1, 1, 15, 16, 17];
/** Which piece, besides the queen, slides along each of the king's steps. */
const SLIDER = [BISHOP, ROOK, BISHOP, ROOK, ROOK, BISHOP, ROOK, BISHOP];
const PROMOTIONS = [QUEEN, ROOK, BISHOP, KNIGHT];
/** Usual worth of each piece in pawns, counted against white for black pieces. */
const WORTH = [0, 1, 3, 3, 5, 9, 0, 0, 0, -1, -3, -3, -5, -9, 0, 0];

const WHITE_SHORT = 1;
const WHITE_LONG = 2;
const BLACK_SHORT = 4;
const BLACK_LONG = 8;

/** Castling rights that survive a move touching each square. */
const RIGHTS_KEPT = new Uint8Array(128).fill(15);
RIGHTS_KEPT[0x00] = 15 & ~WHITE_LONG;
RIGHTS_KEPT[0x04] = 15 & ~(WHITE_SHORT | WHITE_LONG);
RIGHTS_KEPT[0x07] = 15 & ~WHITE_SHORT;
RIGHTS_KEPT[0x70] = 15 & ~BLACK_LONG;
RIGHTS_KEPT[0x74] = 15 & ~(BLACK_SHORT | BLACK_LONG);
RIGHTS_KEPT[0x77] = 15 & ~BLACK_SHORT;

/**
 * Random numbers that fingerprint a position, used to spot repetition.
 * Slots: 0-127 en passant square, `piece << 7 | square`, then castling rights.
 */
const RIGHTS_SLOT = 15 << 7;
const HASH_A = new Int32Array(2048);
const HASH_B = new Int32Array(2048);
for (let i = 0, seed = 0x2545f491; i < 2048; i++) {
  for (const table of [HASH_A, HASH_B]) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    table[i] = Math.imul(seed, 0x9e3779b1);
  }
}

/** A move packs its squares and promotion piece into one number. */
export const moveFrom = (move: number) => move & 127;
export const moveTo = (move: number) => (move >> 7) & 127;
export const movePromotion = (move: number) => move >> 14;

export class Position {
  readonly board = new Uint8Array(128);
  /** Legal moves found by the last `generate()` call. */
  readonly moves = new Int32Array(256);
  side = WHITE;
  /** Whether the side to move is in check. Updated by `generate()`. */
  inCheck = false;
  /** Half moves since the last capture or pawn move. */
  clock = 0;
  /** How far ahead white is in material, in pawns. */
  lead = 0;

  private rights = 0;
  private enPassant = -1;
  private pieces = 0;
  private readonly kings = new Uint8Array(2);

  private hashA = 0;
  private hashB = 0;
  private readonly seenA = new Int32Array(256);
  private readonly seenB = new Int32Array(256);

  private readonly movers = new Uint8Array(16);
  private found = 0;
  private checkers = 0;
  /** `block` and `pinned` hold `stamp` for squares that matter this turn. */
  private stamp = 0;
  private readonly block = new Int32Array(128);
  private readonly pinned = new Int32Array(128);
  private readonly pinStep = new Int8Array(128);

  constructor(fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1') {
    const [rows, side, rights, enPassant, clock] = fen.split(' ');
    rows.split('/').forEach((row, i) => {
      let square = (7 - i) * 16;
      for (const char of row) {
        if (char >= '1' && char <= '8') {
          square += Number(char);
          continue;
        }
        const type = 'pnbrqk'.indexOf(char.toLowerCase()) + 1;
        const piece = type | (char === char.toLowerCase() ? BLACK : WHITE);
        if (type === KING) this.kings[piece >> 3] = square;
        this.put(square++, piece);
      }
    });
    this.side = side === 'w' ? WHITE : BLACK;
    this.rights = ['K', 'Q', 'k', 'q'].reduce((bits, c, i) => bits | (rights.includes(c) ? 1 << i : 0), 0);
    if (enPassant !== '-') this.enPassant = (Number(enPassant[1]) - 1) * 16 + enPassant.charCodeAt(0) - 97;
    this.clock = Number(clock);
    this.toggle(RIGHTS_SLOT + this.rights);
    if (this.enPassant >= 0) this.toggle(this.enPassant);
    this.remember();
  }

  copy(other: Position): void {
    this.board.set(other.board);
    this.kings.set(other.kings);
    this.seenA.set(other.seenA);
    this.seenB.set(other.seenB);
    this.side = other.side;
    this.clock = other.clock;
    this.lead = other.lead;
    this.rights = other.rights;
    this.enPassant = other.enPassant;
    this.pieces = other.pieces;
    this.hashA = other.hashA;
    this.hashB = other.hashB;
  }

  /**
   * Fills `moves` with every legal move and returns how many there are.
   *
   * The order is part of the file format, so it must never change: pawn moves
   * first, then the other pieces, each group scanned from a1 to h8.
   */
  generate(): number {
    const { board, movers } = this;
    const us = this.side;
    this.found = 0;
    this.findThreats();

    let count = 0;
    for (let row = 0; row < 128; row += 16) {
      for (let square = row; square < row + 8; square++) {
        const piece = board[square];
        if (piece === 0 || (piece & BLACK) !== us) continue;
        if ((piece & 7) !== PAWN) movers[count++] = square;
        else if (this.checkers < 2) this.pawnMoves(square);
      }
    }
    for (let i = 0; i < count; i++) {
      const square = movers[i];
      const type = board[square] & 7;
      if (type === KING) this.kingMoves(square);
      else if (this.checkers > 1) continue;
      else if (type === KNIGHT) this.knightMoves(square);
      else this.sliderMoves(square, type);
    }
    return this.found;
  }

  make(move: number): void {
    const { board } = this;
    const from = moveFrom(move);
    const to = moveTo(move);
    const promotion = movePromotion(move);
    const us = this.side;
    const forward = us === WHITE ? 16 : -16;
    const piece = board[from];
    const type = piece & 7;

    this.clock++;
    if (board[to] !== 0) {
      this.lift(to);
      this.clock = 0;
    }
    this.lift(from);
    this.put(to, promotion === 0 ? piece : us | promotion);

    let enPassant = -1;
    if (type === PAWN) {
      this.clock = 0;
      if (to === this.enPassant) {
        this.lift(to - forward);
      } else if (to - from === 2 * forward) {
        const enemyPawn = PAWN | (us ^ BLACK);
        if (board[to - 1] === enemyPawn || board[to + 1] === enemyPawn) enPassant = to - forward;
      }
    } else if (type === KING) {
      this.kings[us >> 3] = to;
      if (to - from === 2) this.slideRook(to + 1, to - 1);
      else if (from - to === 2) this.slideRook(to - 2, to + 1);
    }

    if (this.enPassant >= 0) this.toggle(this.enPassant);
    if (enPassant >= 0) this.toggle(enPassant);
    this.enPassant = enPassant;

    const rights = this.rights & RIGHTS_KEPT[from] & RIGHTS_KEPT[to];
    if (rights !== this.rights) {
      this.toggle(RIGHTS_SLOT + this.rights);
      this.toggle(RIGHTS_SLOT + rights);
      this.rights = rights;
    }

    this.side = us ^ BLACK;
    this.remember();
  }

  /** The rule that makes this position a draw, stalemate aside. */
  drawRule(): DrawRule | null {
    if (this.pieces <= 4 && this.cannotMate()) return 'material';
    if (this.clock >= 100) return 'fifty';
    if (this.clock >= 8 && this.repeated()) return 'repetition';
    return null;
  }

  private lift(square: number): void {
    const piece = this.board[square];
    this.toggle((piece << 7) | square);
    this.lead -= WORTH[piece];
    this.board[square] = 0;
    this.pieces--;
  }

  private put(square: number, piece: number): void {
    this.toggle((piece << 7) | square);
    this.lead += WORTH[piece];
    this.board[square] = piece;
    this.pieces++;
  }

  private slideRook(from: number, to: number): void {
    const rook = this.board[from];
    this.lift(from);
    this.put(to, rook);
  }

  private toggle(slot: number): void {
    this.hashA ^= HASH_A[slot];
    this.hashB ^= HASH_B[slot];
  }

  private remember(): void {
    this.seenA[this.clock] = this.hashA;
    this.seenB[this.clock] = this.hashB;
  }

  private repeated(): boolean {
    let times = 1;
    for (let i = this.clock - 4; i >= 0; i -= 2) {
      if (this.seenA[i] === this.hashA && this.seenB[i] === this.hashB && ++times === 3) return true;
    }
    return false;
  }

  /** King against king, plus at most one minor piece or same-coloured bishops. */
  private cannotMate(): boolean {
    let knights = 0;
    const bishops: number[] = [];
    for (let square = 0; square < 128; square++) {
      if (square & 0x88) continue;
      const piece = this.board[square];
      const type = piece & 7;
      if (type === PAWN || type === ROOK || type === QUEEN) return false;
      if (type === KNIGHT) knights++;
      if (type === BISHOP) bishops.push((piece & BLACK) | (((square >> 4) + square) & 1));
    }
    if (knights + bishops.length < 2) return true;
    return knights === 0 && bishops.length === 2 && (bishops[0] ^ bishops[1]) === BLACK;
  }

  /** Looks outwards from our king for checks and for pieces pinned to it. */
  private findThreats(): void {
    const { board, block, pinned, pinStep } = this;
    const us = this.side;
    const them = us ^ BLACK;
    const king = this.kings[us >> 3];
    const stamp = ++this.stamp;
    let checkers = 0;

    for (let i = 0; i < 8; i++) {
      const step = KING_STEPS[i];
      let shield = -1;
      for (let square = king + step; (square & 0x88) === 0; square += step) {
        const piece = board[square];
        if (piece === 0) continue;
        if ((piece & BLACK) === us) {
          if (shield >= 0) break;
          shield = square;
          continue;
        }
        const type = piece & 7;
        if (type === QUEEN || type === SLIDER[i]) {
          if (shield < 0) {
            checkers++;
            for (let s = king + step; s !== square; s += step) block[s] = stamp;
            block[square] = stamp;
          } else {
            pinned[shield] = stamp;
            pinStep[shield] = step;
          }
        }
        break;
      }
    }
    for (let i = 0; i < 8; i++) {
      const square = king + KNIGHT_STEPS[i];
      if ((square & 0x88) === 0 && board[square] === (them | KNIGHT)) {
        checkers++;
        block[square] = stamp;
      }
    }
    const ahead = king + (us === WHITE ? 16 : -16);
    for (let square = ahead - 1; square <= ahead + 1; square += 2) {
      if ((square & 0x88) === 0 && board[square] === (them | PAWN)) {
        checkers++;
        block[square] = stamp;
      }
    }
    this.checkers = checkers;
    this.inCheck = checkers > 0;
  }

  /** Whether moving off `from` along `step` keeps our king safe. */
  private free(from: number, step: number): boolean {
    if (this.pinned[from] !== this.stamp) return true;
    return this.pinStep[from] === step || this.pinStep[from] === -step;
  }

  /** Adds a move unless we are in check and it does not deal with it. */
  private add(from: number, to: number): void {
    if (this.checkers === 0 || this.block[to] === this.stamp) this.moves[this.found++] = from | (to << 7);
  }

  private pawnMoves(from: number): void {
    // Targets go in ascending order, so black's list mirrors white's.
    if (this.side === WHITE) {
      this.pawnCapture(from, 15);
      this.pawnPush(from, 16);
      this.pawnCapture(from, 17);
      if (from >> 4 === 1) this.pawnDouble(from, 16);
    } else {
      if (from >> 4 === 6) this.pawnDouble(from, -16);
      this.pawnCapture(from, -17);
      this.pawnPush(from, -16);
      this.pawnCapture(from, -15);
    }
  }

  private pawnPush(from: number, step: number): void {
    if (this.board[from + step] === 0 && this.free(from, step)) this.addPawn(from, from + step);
  }

  private pawnDouble(from: number, step: number): void {
    const { board } = this;
    if (board[from + step] === 0 && board[from + 2 * step] === 0 && this.free(from, step)) {
      this.add(from, from + 2 * step);
    }
  }

  private pawnCapture(from: number, step: number): void {
    const to = from + step;
    if (to & 0x88) return;
    const target = this.board[to];
    if (target !== 0) {
      if ((target & BLACK) !== this.side && this.free(from, step)) this.addPawn(from, to);
    } else if (to === this.enPassant && this.enPassantIsSafe(from, to)) {
      this.moves[this.found++] = from | (to << 7);
    }
  }

  private addPawn(from: number, to: number): void {
    const rank = to >> 4;
    if (rank !== 0 && rank !== 7) {
      this.add(from, to);
    } else if (this.checkers === 0 || this.block[to] === this.stamp) {
      for (let i = 0; i < 4; i++) this.moves[this.found++] = from | (to << 7) | (PROMOTIONS[i] << 14);
    }
  }

  /** En passant removes two pawns at once, so simply try it and look. */
  private enPassantIsSafe(from: number, to: number): boolean {
    const { board } = this;
    const us = this.side;
    const victim = to - (us === WHITE ? 16 : -16);
    const enemyPawn = board[victim];
    board[to] = board[from];
    board[from] = 0;
    board[victim] = 0;
    const safe = !this.attacked(this.kings[us >> 3], us ^ BLACK);
    board[from] = board[to];
    board[to] = 0;
    board[victim] = enemyPawn;
    return safe;
  }

  private knightMoves(from: number): void {
    if (this.pinned[from] === this.stamp) return;
    for (let i = 0; i < 8; i++) {
      const to = from + KNIGHT_STEPS[i];
      if (to & 0x88) continue;
      const target = this.board[to];
      if (target === 0 || (target & BLACK) !== this.side) this.add(from, to);
    }
  }

  private sliderMoves(from: number, type: number): void {
    const { board, side } = this;
    for (let i = 0; i < 8; i++) {
      const step = KING_STEPS[i];
      if ((type !== QUEEN && type !== SLIDER[i]) || !this.free(from, step)) continue;
      for (let to = from + step; (to & 0x88) === 0; to += step) {
        const target = board[to];
        if (target !== 0 && (target & BLACK) === side) break;
        this.add(from, to);
        if (target !== 0) break;
      }
    }
  }

  private kingMoves(from: number): void {
    const { board, moves } = this;
    const us = this.side;
    const them = us ^ BLACK;

    // Take the king off the board so it cannot hide behind itself.
    const king = board[from];
    board[from] = 0;
    for (let i = 0; i < 8; i++) {
      const to = from + KING_STEPS[i];
      if (to & 0x88) continue;
      const target = board[to];
      if (target !== 0 && (target & BLACK) === us) continue;
      if (!this.attacked(to, them)) moves[this.found++] = from | (to << 7);
    }
    board[from] = king;

    if (this.checkers > 0) return;
    const short = us === WHITE ? WHITE_SHORT : BLACK_SHORT;
    const long = us === WHITE ? WHITE_LONG : BLACK_LONG;
    if (
      this.rights & short &&
      board[from + 1] === 0 &&
      board[from + 2] === 0 &&
      !this.attacked(from + 1, them) &&
      !this.attacked(from + 2, them)
    ) {
      moves[this.found++] = from | ((from + 2) << 7);
    }
    if (
      this.rights & long &&
      board[from - 1] === 0 &&
      board[from - 2] === 0 &&
      board[from - 3] === 0 &&
      !this.attacked(from - 1, them) &&
      !this.attacked(from - 2, them)
    ) {
      moves[this.found++] = from | ((from - 2) << 7);
    }
  }

  private attacked(square: number, by: number): boolean {
    const { board } = this;
    const behind = square + (by === WHITE ? -16 : 16);
    const pawn = by | PAWN;
    if (((behind - 1) & 0x88) === 0 && board[behind - 1] === pawn) return true;
    if (((behind + 1) & 0x88) === 0 && board[behind + 1] === pawn) return true;

    const knight = by | KNIGHT;
    for (let i = 0; i < 8; i++) {
      const s = square + KNIGHT_STEPS[i];
      if ((s & 0x88) === 0 && board[s] === knight) return true;
    }
    for (let i = 0; i < 8; i++) {
      const step = KING_STEPS[i];
      let s = square + step;
      if (s & 0x88) continue;
      if (board[s] === (by | KING)) return true;
      while ((s & 0x88) === 0 && board[s] === 0) s += step;
      if (s & 0x88) continue;
      const piece = board[s];
      const type = piece & 7;
      if ((piece & BLACK) === by && (type === QUEEN || type === SLIDER[i])) return true;
    }
    return false;
  }
}
