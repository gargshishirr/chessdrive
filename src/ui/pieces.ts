import { BLACK } from '../core/chess.ts';

const FILES = import.meta.glob<string>('../pieces/*.svg', { query: '?raw', import: 'default', eager: true });

/** Image address for each piece code. A size is added because canvas needs one. */
export const PIECE_IMAGES = Array.from({ length: 15 }, (_, piece) => {
  const letter = 'PNBRQK'[(piece & 7) - 1];
  if (!letter) return '';
  const svg = FILES[`../pieces/${piece & BLACK ? 'b' : 'w'}${letter}.svg`];
  return `data:image/svg+xml,${encodeURIComponent(svg.replace('<svg', '<svg width="96" height="96"'))}`;
});
