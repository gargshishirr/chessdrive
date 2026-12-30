import { type Content, Problem, Unpacker, pack } from './core/container.ts';
import { runJobs } from './jobs.ts';
import type { GameStore } from './store.ts';

/** Size of the pieces a chess file is cut into for decoding. */
const SEGMENT = 1 << 20;

type Progress = (fraction: number) => void;

/** Turns content into games, adding them to `store` as they are ready. */
export async function encode(content: Content, store: GameStore, progress: Progress, signal: AbortSignal): Promise<void> {
  const payload = await pack(content);
  const date = new Date().toLocaleDateString('en-CA').replaceAll('-', '.');
  let done = 0;
  await runJobs(
    payload.chunks,
    (index) => ({
      type: 'encode',
      data: payload.chunk(index),
      round: payload.chunks > 1 ? `${index + 1}.` : '',
      date,
    }),
    (outcome) => {
      if (outcome.type !== 'encoded') return;
      const { text, ...table } = outcome.games;
      store.add(new Blob([text]), table);
      progress(++done / payload.chunks);
    },
    signal,
  );
}

/** Reads a chess file back into its original content. */
export async function decode(file: Blob, store: GameStore, progress: Progress, signal: AbortSignal): Promise<Content> {
  const cuts = await cutBetweenGames(file);
  const unpacker = new Unpacker(file.size);
  let done = 0;
  await runJobs(
    cuts.length - 1,
    (index) => ({ type: 'decode', text: file.slice(cuts[index], cuts[index + 1]) }),
    (outcome) => {
      if (outcome.type === 'illegal') throw unreadable(store.count + outcome.game, outcome.label);
      if (outcome.type !== 'decoded') return;
      unpacker.add(outcome.games);
      store.add(file.slice(cuts[done], cuts[done + 1]), outcome.games);
      progress(++done / (cuts.length - 1));
    },
    signal,
  );
  return unpacker.finish();
}

function unreadable(game: number, label: string): Problem {
  if (game === 0 && label.startsWith('1. ')) {
    return new Problem('This isn’t a chess file. Choose the .pgn file you saved from Encode.');
  }
  return new Problem(`Game ${game + 1} has a move that can’t be played (${label}). The chess file was edited or damaged.`);
}

/** Finds places to cut a chess file so that no game is split in two. */
async function cutBetweenGames(file: Blob): Promise<number[]> {
  const cuts = [0];
  for (let at = SEGMENT; at < file.size; at += SEGMENT) {
    // Latin-1 keeps one character per byte, so positions stay correct.
    const nearby = new TextDecoder('latin1').decode(await file.slice(at, at + 65536).arrayBuffer());
    const found = nearby.indexOf('\n[Event ');
    if (found >= 0) cuts.push(at + found + 1);
  }
  return [...cuts, file.size];
}
