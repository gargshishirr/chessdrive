import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Position } from '../src/core/chess.ts';

/** Counts every possible game of `depth` moves. The right answers are well known. */
function perft(position: Position, depth: number): number {
  const count = position.generate();
  if (depth === 1) return count;
  const moves = position.moves.slice(0, count);
  const next = new Position();
  let total = 0;
  for (const move of moves) {
    next.copy(position);
    next.make(move);
    total += perft(next, depth - 1);
  }
  return total;
}

const POSITIONS: [name: string, fen: string, counts: number[]][] = [
  ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [20, 400, 8902, 197281]],
  ['castling and pins', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['en passant', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467, 422333]],
  ['checks', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
  ['middlegame', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890]],
];

for (const [name, fen, counts] of POSITIONS) {
  test(`finds every legal move: ${name}`, () => {
    counts.forEach((expected, i) => assert.equal(perft(new Position(fen), i + 1), expected));
  });
}

test('knows when a game is drawn', () => {
  assert.equal(new Position('8/8/4k3/8/8/3K4/8/8 w - - 0 1').drawRule(), 'material');
  assert.equal(new Position('8/8/4k3/8/8/3KN3/8/8 w - - 0 1').drawRule(), 'material');
  assert.equal(new Position('8/5b2/4k3/8/8/3KB3/8/8 w - - 0 1').drawRule(), null);
  assert.equal(new Position('8/6b1/4k3/8/8/3KB3/8/8 w - - 0 1').drawRule(), 'material');
  assert.equal(new Position('8/8/4k3/8/8/3KR3/8/8 w - - 100 90').drawRule(), 'fifty');
});
