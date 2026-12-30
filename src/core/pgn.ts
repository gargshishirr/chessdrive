import { BISHOP, KING, KNIGHT, PAWN, Position, QUEEN, ROOK, WHITE, moveFrom, movePromotion, moveTo } from './chess.ts';

/** How a game can end, in the order used by result codes. */
export const RESULTS = ['1-0', '0-1', '1/2-1/2', '*'] as const;
export const WHITE_WINS = 0;
export const BLACK_WINS = 1;
export const DRAW = 2;
export const UNFINISHED = 3;

const code = (char: string) => char.charCodeAt(0);
const LETTERS = new Uint8Array(7);
LETTERS[KNIGHT] = code('N');
LETTERS[BISHOP] = code('B');
LETTERS[ROOK] = code('R');
LETTERS[QUEEN] = code('Q');
LETTERS[KING] = code('K');

const START = new Position();

/** Writes a move in standard notation, without the check sign. Returns the new end of `out`. */
export function writeMove(position: Position, move: number, count: number, out: Uint8Array, at: number): number {
  const { board, moves } = position;
  const from = moveFrom(move);
  const to = moveTo(move);
  const piece = board[from];
  const type = piece & 7;

  if (type === KING && Math.abs(to - from) === 2) {
    out[at++] = code('O');
    out[at++] = code('-');
    out[at++] = code('O');
    if (to < from) {
      out[at++] = code('-');
      out[at++] = code('O');
    }
    return at;
  }

  const file = code('a') + (from & 7);
  let capture = board[to] !== 0;
  if (type === PAWN) {
    if ((from & 7) !== (to & 7)) {
      capture = true;
      out[at++] = file;
    }
  } else {
    out[at++] = LETTERS[type];
    let clash = false;
    let sameFile = false;
    let sameRank = false;
    for (let i = 0; i < count; i++) {
      const other = moveFrom(moves[i]);
      if (moveTo(moves[i]) !== to || other === from || board[other] !== piece) continue;
      clash = true;
      if ((other & 7) === (from & 7)) sameFile = true;
      if (other >> 4 === from >> 4) sameRank = true;
    }
    if (clash && (!sameFile || sameRank)) out[at++] = file;
    if (sameFile) out[at++] = code('1') + (from >> 4);
  }
  if (capture) out[at++] = code('x');
  out[at++] = code('a') + (to & 7);
  out[at++] = code('1') + (to >> 4);
  if (movePromotion(move)) {
    out[at++] = code('=');
    out[at++] = LETTERS[movePromotion(move)];
  }
  return at;
}

/** Finds which legal move `text[start..end]` describes, or -1 if none of them. */
function findMove(position: Position, count: number, text: Uint8Array, start: number, end: number): number {
  const { board, moves } = position;
  const first = text[start];

  if (first === code('O') || first === code('0')) {
    let rooms = 0;
    for (let i = start; i < end; i++) if (text[i] === first) rooms++;
    const step = rooms === 3 ? -2 : 2;
    for (let i = 0; i < count; i++) {
      const from = moveFrom(moves[i]);
      if ((board[from] & 7) === KING && moveTo(moves[i]) - from === step) return i;
    }
    return -1;
  }

  let type = PAWN;
  let promotion = 0;
  let file = -1;
  let rank = -1;
  let fromFile = -1;
  let fromRank = -1;
  for (let i = start; i < end; i++) {
    const char = text[i];
    if (char >= code('a') && char <= code('h')) {
      fromFile = file;
      file = char - code('a');
    } else if (char >= code('1') && char <= code('8')) {
      fromRank = rank;
      rank = char - code('1');
    } else {
      const piece = LETTERS.indexOf(char);
      if (piece > 0) {
        if (i === start) type = piece;
        else promotion = piece;
      }
    }
  }
  if (file < 0 || rank < 0) return -1;

  const to = rank * 16 + file;
  for (let i = 0; i < count; i++) {
    const move = moves[i];
    const from = moveFrom(move);
    if (
      moveTo(move) === to &&
      (board[from] & 7) === type &&
      movePromotion(move) === promotion &&
      (fromFile < 0 || (from & 7) === fromFile) &&
      (fromRank < 0 || from >> 4 === fromRank)
    ) {
      return i;
    }
  }
  return -1;
}

export class IllegalMove extends Error {
  readonly game: number;
  readonly label: string;

  constructor(game: number, label: string) {
    super(`Illegal move ${label} in game ${game + 1}`);
    this.game = game;
    this.label = label;
  }
}

export interface GameVisitor {
  /** Called just before each move is played: it is number `index` of `count` legal moves. */
  move(position: Position, index: number, count: number): void;
  /** Called after a game's last move, with the part of the text it came from. */
  end(position: Position, result: number, start: number, end: number): void;
}

/** Plays through every game in a PGN file. Comments, side lines and annotations are skipped. */
export function readGames(text: Uint8Array, visitor: GameVisitor): void {
  const position = new Position();
  const { length } = text;
  let games = 0;
  let plies = 0;
  let start = -1;
  let at = 0;

  const finish = (result: number) => {
    if (plies > 0) {
      visitor.end(position, result, start, at);
      position.copy(START);
      games++;
      plies = 0;
    }
    start = -1;
  };
  const skipTo = (char: string) => {
    const found = text.indexOf(code(char), at);
    at = found < 0 ? length : found + 1;
  };

  while (at < length) {
    const char = text[at];
    if (char <= 32) {
      at++;
      continue;
    }
    if (char === code('[')) {
      if (plies > 0) finish(UNFINISHED);
      if (start < 0) start = at;
      for (let quoted = false; at < length; at++) {
        if (text[at] === code('"') && text[at - 1] !== code('\\')) quoted = !quoted;
        else if (text[at] === code(']') && !quoted) break;
      }
      at++;
      continue;
    }
    if (char === code('{')) {
      skipTo('}');
      continue;
    }
    if (char === code(';')) {
      skipTo('\n');
      continue;
    }
    if (char === code('(')) {
      for (let depth = 0; at < length; ) {
        if (text[at] === code('(')) depth++;
        else if (text[at] === code(')') && --depth === 0) break;
        at++;
      }
      at++;
      continue;
    }

    if (start < 0) start = at;
    const from = at++;
    while (at < length && text[at] > 32 && !isBreak(text[at])) at++;

    const second = text[from + 1];
    if (char === code('*')) {
      finish(UNFINISHED);
      continue;
    }
    if (char === code('$')) continue;
    if (char >= code('0') && char <= code('9')) {
      if (char === code('1') && second === code('-')) {
        finish(WHITE_WINS);
        continue;
      }
      if (char === code('0') && second === code('-') && text[from + 2] === code('1')) {
        finish(BLACK_WINS);
        continue;
      }
      if (char === code('1') && second === code('/')) {
        finish(DRAW);
        continue;
      }
      if (second !== code('-')) {
        // A move number such as "12." or "12...", maybe glued to its move.
        at = from;
        while (at < length && ((text[at] >= code('0') && text[at] <= code('9')) || text[at] === code('.'))) at++;
        continue;
      }
    }
    if (char === code('.') || char === code('!') || char === code('?')) continue;

    const count = position.generate();
    const index = findMove(position, count, text, from, at);
    if (index < 0) {
      const dots = position.side === WHITE ? '.' : '...';
      const san = new TextDecoder().decode(text.subarray(from, Math.min(at, from + 12)));
      throw new IllegalMove(games, `${(plies >> 1) + 1}${dots} ${san}`);
    }
    visitor.move(position, index, count);
    position.make(position.moves[index]);
    plies++;
  }
  finish(UNFINISHED);
}

function isBreak(char: number): boolean {
  return (
    char === code('{') ||
    char === code('(') ||
    char === code(')') ||
    char === code('[') ||
    char === code(';') ||
    char === code('$')
  );
}
