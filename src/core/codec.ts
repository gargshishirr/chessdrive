import { BLACK, Position } from './chess.ts';
import { BLACK_WINS, DRAW, RESULTS, WHITE_WINS, readGames, writeMove } from './pgn.ts';

/** What we remember about each game so it can be listed and opened without replaying them all. */
export interface GameTable {
  /** Where each game starts in the text, plus where the last one ends. */
  offsets: Uint32Array;
  /** Half moves per game. */
  plies: Uint16Array;
  /** Index into RESULTS per game. */
  results: Uint8Array;
  /** Final position of each game, 32 bytes each: see `packBoard`. */
  boards: Uint8Array;
}

export interface EncodedGames extends GameTable {
  text: Uint8Array<ArrayBuffer>;
}

export interface DecodedGames extends GameTable {
  /** The stored bits. Each game starts on a new byte. */
  bits: Uint8Array;
  /** Number of bits per game. */
  lengths: Uint32Array;
}

/** No game can outgrow this: the fifty-move rule stops it long before. */
const LONGEST_GAME = 160_000;
const BOARD_BYTES = 32;
/**
 * After 30 moves each, a side that is a queen behind resigns. Without this,
 * most games drag on for 160 moves and end in a draw with few pieces left.
 */
const RESIGN_FROM = 60;
const RESIGN_LEAD = 9;
const START = new Position();
const ascii = new TextEncoder();

/**
 * The bits a move stores, as `width << 8 | value`.
 *
 * With 20 legal moves, 4 bits (16 values) are too few to name them all and
 * 5 bits (32 values) are too many. So the first 12 moves store 4 bits and the
 * other 8 store 5: every pattern of bits then leads to exactly one legal move.
 */
export function moveBits(index: number, count: number): number {
  const width = 31 - Math.clz32(count);
  const short = (2 << width) - count;
  return index < short ? (width << 8) | index : ((width + 1) << 8) | (index + short);
}

/** Turns bytes into games. `round` goes in front of each game's round number. */
export function encodeGames(data: Uint8Array, round: string, date: string): EncodedGames {
  const position = new Position();
  const moves = new Uint8Array(LONGEST_GAME);
  const table = new TableBuilder();
  let text = new Uint8Array(data.length * 12 + 4096);
  let size = 0;

  const total = data.length * 8;
  let bit = 0;
  const peek = (width: number) => {
    const at = bit >> 3;
    const window = (data[at] << 16) | ((data[at + 1] ?? 0) << 8) | (data[at + 2] ?? 0);
    return (window >> (24 - (bit & 7) - width)) & ((1 << width) - 1);
  };

  while (bit < total) {
    position.copy(START);
    let plies = 0;
    let end = 0;
    let result = -1;
    while (result < 0) {
      const count = position.generate();
      if (plies > 0) {
        if (position.inCheck) moves[end++] = count === 0 ? 35 : 43; // # or +
        moves[end++] = 32;
      }
      if (count === 0) {
        result = !position.inCheck ? DRAW : position.side === BLACK ? WHITE_WINS : BLACK_WINS;
      } else if (position.drawRule()) {
        result = DRAW;
      } else if (plies >= RESIGN_FROM && Math.abs(position.lead) >= RESIGN_LEAD) {
        result = leader(position, RESIGN_LEAD);
      } else if (bit >= total) {
        result = leader(position, 3);
      } else {
        if (position.side !== BLACK) end = writeNumber((plies >> 1) + 1, moves, end);
        const width = 31 - Math.clz32(count);
        const short = (2 << width) - count;
        let index = peek(width);
        if (index < short) {
          bit += width;
        } else {
          index = peek(width + 1) - short;
          bit += width + 1;
        }
        const move = position.moves[index];
        end = writeMove(position, move, count, moves, end);
        position.make(move);
        plies++;
      }
    }

    const head = ascii.encode(
      `[Event "ChessDrive"]\n[Site "?"]\n[Date "${date}"]\n[Round "${round}${table.count + 1}"]\n` +
        `[White "White"]\n[Black "Black"]\n[Result "${RESULTS[result]}"]\n\n`,
    );
    const tail = ascii.encode(`${RESULTS[result]}\n\n`);
    const next = size + head.length + end + tail.length;
    if (next > text.length) {
      const bigger = new Uint8Array(next * 2);
      bigger.set(text);
      text = bigger;
    }
    text.set(head, size);
    text.set(moves.subarray(0, end), size + head.length);
    text.set(tail, next - tail.length);
    table.add(position, size, plies, result);
    size = next;
  }
  return { text: text.slice(0, size), ...table.build(size) };
}

/** Reads the bits back out of every game in a PGN file. */
export function decodeGames(text: Uint8Array): DecodedGames {
  const table = new TableBuilder();
  const bits = new Uint8Array((text.length >> 1) + 16);
  const lengths: number[] = [];
  let size = 0;
  let held = 0;
  let holding = 0;
  let length = 0;
  let plies = 0;
  let last = 0;

  readGames(text, {
    move(_position, index, count) {
      const packed = moveBits(index, count);
      const width = packed >> 8;
      held = (held << width) | (packed & 255);
      holding += width;
      length += width;
      plies++;
      if (holding >= 8) {
        holding -= 8;
        bits[size++] = held >> holding;
        held &= (1 << holding) - 1;
      }
    },
    end(position, result, start, end) {
      if (holding > 0) bits[size++] = held << (8 - holding);
      lengths.push(length);
      table.add(position, start, plies, result);
      held = holding = length = plies = 0;
      last = end;
    },
  });
  return { bits: bits.slice(0, size), lengths: Uint32Array.from(lengths), ...table.build(last) };
}

/** Squares a1 to h8, two per byte. */
function packBoard(board: Uint8Array): Uint8Array {
  const packed = new Uint8Array(BOARD_BYTES);
  for (let i = 0; i < 64; i += 2) {
    const square = (i >> 3) * 16 + (i & 7);
    packed[i >> 1] = board[square] | (board[square + 1] << 4);
  }
  return packed;
}

export function unpackBoard(boards: Uint8Array, game: number): Uint8Array {
  const board = new Uint8Array(64);
  for (let i = 0; i < 64; i++) board[i] = (boards[game * BOARD_BYTES + (i >> 1)] >> ((i & 1) * 4)) & 15;
  return board;
}

class TableBuilder {
  private readonly offsets: number[] = [];
  private readonly plies: number[] = [];
  private readonly results: number[] = [];
  private readonly boards: Uint8Array[] = [];

  get count(): number {
    return this.offsets.length;
  }

  add(position: Position, offset: number, plies: number, result: number): void {
    this.offsets.push(offset);
    this.plies.push(plies);
    this.results.push(result);
    this.boards.push(packBoard(position.board));
  }

  build(end: number): GameTable {
    const boards = new Uint8Array(this.count * BOARD_BYTES);
    this.boards.forEach((board, i) => boards.set(board, i * BOARD_BYTES));
    return {
      offsets: Uint32Array.from([...this.offsets, end]),
      plies: Uint16Array.from(this.plies),
      results: Uint8Array.from(this.results),
      boards,
    };
  }
}

/** Who has won if the other side gives up when `lead` pawns behind. */
function leader(position: Position, lead: number): number {
  return position.lead >= lead ? WHITE_WINS : position.lead <= -lead ? BLACK_WINS : DRAW;
}

function writeNumber(value: number, out: Uint8Array, at: number): number {
  if (value >= 1000) out[at++] = 48 + Math.floor(value / 1000);
  if (value >= 100) out[at++] = 48 + (Math.floor(value / 100) % 10);
  if (value >= 10) out[at++] = 48 + (Math.floor(value / 10) % 10);
  out[at++] = 48 + (value % 10);
  out[at++] = 46; // .
  out[at++] = 32;
  return at;
}
