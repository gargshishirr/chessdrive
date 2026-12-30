import { type GameTable, unpackBoard } from './core/codec.ts';
import { type Replay, replay } from './core/replay.ts';

interface Part {
  text: Blob;
  table: GameTable;
  /** Number of the part's first game. */
  first: number;
}

/**
 * A chess file and an index of its games. The text stays in Blobs, which the
 * browser can keep on disk, because a video can become a gigabyte of moves.
 */
export class GameStore extends EventTarget {
  count = 0;
  /** Half moves in all games together. */
  plies = 0;
  size = 0;
  private readonly parts: Part[] = [];

  add(text: Blob, table: GameTable): void {
    this.parts.push({ text, table, first: this.count });
    this.count += table.plies.length;
    this.size += text.size;
    for (const plies of table.plies) this.plies += plies;
    this.dispatchEvent(new Event('grow'));
  }

  file(): Blob {
    return new Blob(this.parts.map((part) => part.text), { type: 'application/vnd.chess-pgn' });
  }

  async open(game: number): Promise<Replay> {
    const { text, table, first } = this.find(game);
    const { offsets } = table;
    const slice = text.slice(offsets[game - first], offsets[game - first + 1]);
    return replay(new Uint8Array(await slice.arrayBuffer()));
  }

  /** Final position of a game: pieces on a1 to h8. */
  finalBoard(game: number): Uint8Array {
    const { table, first } = this.find(game);
    return unpackBoard(table.boards, game - first);
  }

  result(game: number): number {
    const { table, first } = this.find(game);
    return table.results[game - first];
  }

  private find(game: number): Part {
    let low = 0;
    let high = this.parts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.parts[middle].first <= game) low = middle;
      else high = middle - 1;
    }
    return this.parts[low];
  }
}
