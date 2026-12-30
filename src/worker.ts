import { type DecodedGames, type EncodedGames, decodeGames, encodeGames } from './core/codec.ts';
import { IllegalMove } from './core/pgn.ts';

export type Job =
  | { type: 'encode'; data: Uint8Array<ArrayBuffer>; round: string; date: string }
  | { type: 'decode'; text: Blob };

export type Outcome =
  | { type: 'encoded'; games: EncodedGames }
  | { type: 'decoded'; games: DecodedGames }
  | { type: 'illegal'; game: number; label: string };

self.onmessage = async ({ data: job }: MessageEvent<Job>) => {
  try {
    if (job.type === 'encode') {
      const games = encodeGames(job.data, job.round, job.date);
      reply({ type: 'encoded', games }, games.text.buffer);
    } else {
      const games = decodeGames(new Uint8Array(await job.text.arrayBuffer()));
      reply({ type: 'decoded', games });
    }
  } catch (error) {
    if (!(error instanceof IllegalMove)) throw error;
    reply({ type: 'illegal', game: error.game, label: error.label });
  }
};

function reply(outcome: Outcome, ...transfer: Transferable[]): void {
  self.postMessage(outcome, { transfer });
}
