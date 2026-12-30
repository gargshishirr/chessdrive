import { BLACK, KING, PAWN, Position, moveFrom, moveTo } from './chess.ts';
import { moveBits } from './codec.ts';
import { BLACK_WINS, DRAW, WHITE_WINS, readGames, writeMove } from './pgn.ts';

export interface Step {
  /** The move in standard notation, such as "Nf3". */
  san: string;
  from: number;
  to: number;
  /** Piece captured by this move, or 0. */
  taken: number;
  /** This was legal move number `choice` of `choices`, which stores `bits`. */
  choice: number;
  choices: number;
  bits: string;
}

export interface Frame {
  /** Pieces on a1 to h8. */
  squares: Uint8Array;
  /** Square of the king in check, or -1. */
  check: number;
  /** How far ahead white is, in pawns. */
  lead: number;
}

export interface Replay {
  steps: Step[];
  /** One more than `steps`: the first is the starting position. */
  frames: Frame[];
  ending: string;
}

/** Plays through a single game and keeps every position, so any move can be shown at once. */
export function replay(text: Uint8Array): Replay {
  const steps: Step[] = [];
  const frames: Frame[] = [];
  const buffer = new Uint8Array(16);
  let ending = '';

  const capture = (position: Position, sign: string) => {
    frames.push({ squares: toSquares(position.board), check: position.inCheck ? kingSquare(position) : -1, lead: position.lead });
    if (position.inCheck && steps.length > 0) steps[steps.length - 1].san += sign;
  };

  readGames(text, {
    move(position, index, count) {
      capture(position, '+');
      const move = position.moves[index];
      const from = moveFrom(move);
      const to = moveTo(move);
      const enPassant = (position.board[from] & 7) === PAWN && (from & 7) !== (to & 7) && position.board[to] === 0;
      const packed = moveBits(index, count);
      const width = packed >> 8;
      steps.push({
        san: new TextDecoder().decode(buffer.subarray(0, writeMove(position, move, count, buffer, 0))),
        from: toIndex(from),
        to: toIndex(to),
        taken: enPassant ? PAWN | (position.side ^ BLACK) : position.board[to],
        choice: index + 1,
        choices: count,
        bits: width === 0 ? '' : (packed & 255).toString(2).padStart(width, '0'),
      });
    },
    end(position, result) {
      const stuck = position.generate() === 0;
      capture(position, stuck ? '#' : '+');
      ending = describe(position, result, stuck);
    },
  });
  return { steps, frames, ending };
}

function describe(position: Position, result: number, stuck: boolean): string {
  if (stuck && position.inCheck) return position.side === BLACK ? 'White wins by checkmate' : 'Black wins by checkmate';
  if (stuck) return 'Draw by stalemate';
  if (result === WHITE_WINS) return 'White wins by resignation';
  if (result === BLACK_WINS) return 'Black wins by resignation';
  if (result !== DRAW) return 'Unfinished game';
  switch (position.drawRule()) {
    case 'material':
      return 'Draw, too few pieces to win';
    case 'fifty':
      return 'Draw by the fifty-move rule';
    case 'repetition':
      return 'Draw by repetition';
    default:
      return 'Draw agreed';
  }
}

const toIndex = (square: number) => (square >> 4) * 8 + (square & 7);

function toSquares(board: Uint8Array): Uint8Array {
  return Uint8Array.from({ length: 64 }, (_, i) => board[(i >> 3) * 16 + (i & 7)]);
}

function kingSquare(position: Position): number {
  return toIndex(position.board.indexOf(KING | position.side));
}
