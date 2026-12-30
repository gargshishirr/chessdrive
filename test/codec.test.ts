import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { Chess } from 'chess.js';
import { decodeGames, encodeGames } from '../src/core/codec.ts';
import { CHUNK, type Content, Problem, Unpacker, pack } from '../src/core/container.ts';
import { IllegalMove } from '../src/core/pgn.ts';
import { replay } from '../src/core/replay.ts';

const utf8 = new TextEncoder();
const text = (value: string): Content => ({ kind: 'text', name: '', type: '', bytes: utf8.encode(value) });
const file = (bytes: Uint8Array<ArrayBuffer>, name = 'photo.jpg', type = 'image/jpeg'): Content => ({
  kind: 'file',
  name,
  type,
  bytes,
});

async function toChess(content: Content): Promise<string> {
  const payload = await pack(content);
  let pgn = '';
  for (let i = 0; i < payload.chunks; i++) {
    pgn += new TextDecoder().decode(encodeGames(payload.chunk(i), `${i + 1}.`, '2026.12.31').text);
  }
  return pgn;
}

async function fromChess(pgn: string): Promise<Content> {
  const bytes = utf8.encode(pgn);
  const unpacker = new Unpacker(bytes.length);
  unpacker.add(decodeGames(bytes));
  return unpacker.finish();
}

const splitGames = (pgn: string) => pgn.split(/(?=\[Event )/).filter(Boolean);
const problem = (pattern: RegExp) => (error: unknown) => error instanceof Problem && pattern.test(error.message);

test('text comes back exactly', async () => {
  for (const value of ['A', 'Hello, world!', 'नमस्ते ♞ 👋🏽', 'line one\r\nline two\n', 'x'.repeat(5000)]) {
    assert.deepEqual(await fromChess(await toChess(text(value))), text(value));
  }
});

test('files come back exactly, with their name and type', async () => {
  const cases = [
    file(new Uint8Array(0), 'empty.bin', ''),
    file(new Uint8Array(randomBytes(50_000)), 'छुट्टी 🏖.jpg'),
    file(new Uint8Array(300_000), 'zeros.mp4', 'video/mp4'),
    file(utf8.encode('the same words again and again. '.repeat(2000)), 'notes.txt', 'text/plain'),
  ];
  for (const content of cases) assert.deepEqual(await fromChess(await toChess(content)), content);
});

test('data that ends on or near a chunk edge comes back exactly', async () => {
  const empty = (await pack(file(new Uint8Array(randomBytes(CHUNK))))).length - CHUNK;
  for (const size of [CHUNK - empty - 1, CHUNK - empty, CHUNK - empty + 1, CHUNK * 2 - empty]) {
    const content = file(new Uint8Array(randomBytes(size)));
    assert.deepEqual(await fromChess(await toChess(content)), content);
  }
});

test('a move stores the bits the README says it does', () => {
  const { text: pgn } = encodeGames(utf8.encode('A'), '', '2026.12.31');
  assert.match(new TextDecoder().decode(pgn), /\n1\. c3 a6 /);
});

test('each kind of content has its own opening', async () => {
  const photo = new Uint8Array(randomBytes(500));
  assert.match(await toChess(text('hi')), /\n1\. e4 e5 2\. Nf3 Nc6 3\. Bb5 /);
  assert.match(await toChess(file(photo)), /\n1\. e4 e5 2\. Nf3 Nc6 3\. Bc4 /);
  assert.match(await toChess(text('ha'.repeat(200))), /\n1\. e4 e5 2\. Nf3 Nc6 3\. d4 /);
  assert.match(await toChess(file(new Uint8Array(500))), /\n1\. e4 e5 2\. Nf3 Nc6 3\. Nc3 /);
});

test('an independent chess library accepts every game', async () => {
  const games = splitGames(await toChess(file(new Uint8Array(randomBytes(20_000)))));
  assert.ok(games.length > 200);
  for (const game of games) {
    const chess = new Chess();
    chess.loadPgn(game);
    const { steps, frames, ending } = replay(utf8.encode(game));
    assert.deepEqual(steps.map((step) => step.san), chess.history());
    assert.equal(frames.length, steps.length + 1);
    assert.equal(ending.includes('checkmate'), chess.isCheckmate());
  }
});

test('games still decode after a chess app has reformatted them', async () => {
  const original = text('Annotated, wrapped and renumbered');
  const messy = splitGames(await toChess(original))
    .map((game) => game.split('\n\n')[1])
    .join('\r\n\r\n')
    .replaceAll(/(\d+)\. (\S+) /g, '$1.$2 {[%clk 0:10:00] (a note)} $1... ')
    .replace(' {', ' $1 (1. d4 d5 (1... Nf6)) {')
    .replaceAll(' $1 ', '\r\n$1 ');
  assert.deepEqual(await fromChess(messy), original);
});

test('damaged files are refused with a reason', async () => {
  const pgn = await toChess(file(new Uint8Array(randomBytes(2000))));
  const games = splitGames(pgn);

  await assert.rejects(fromChess(games.slice(0, -1).join('')), problem(/missing/));
  await assert.rejects(fromChess([games[0], games[2], games[1], ...games.slice(3)].join('')), problem(/changed|missing/));
  await assert.rejects(fromChess('1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 1-0'), problem(/no stored data/));
  await assert.rejects(fromChess('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 1-0'), Problem);
  await assert.rejects(fromChess('hello'), IllegalMove);
  assert.throws(() => decodeGames(utf8.encode('1. e4 e5 2. Ke3 *')), { label: '2. Ke3', game: 0 });
});
