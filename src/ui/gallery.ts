import { RESULTS } from '../core/pgn.ts';
import type { GameStore } from '../store.ts';
import { el, plural } from './dom.ts';
import { PIECE_IMAGES } from './pieces.ts';

const GAP = 12;
const LABEL_HEIGHT = 22;
const SMALLEST_TILE = 80;
/** Browsers limit how tall an element can be. A longer list scrolls faster than its scrollbar instead. */
const TALLEST = 12_000_000;

const images = Promise.all(
  PIECE_IMAGES.map(async (src) => {
    if (!src) return null;
    const image = new Image();
    image.src = src;
    await image.decode();
    return image;
  }),
);

/**
 * Every game's final position as a small board. A video can fill thousands of
 * games, so only the boards in view exist.
 */
export class Gallery {
  readonly element: HTMLElement;
  onopen = (_game: number) => {};
  private readonly title = el('h2');
  private readonly scroller = el('div', 'tiles');
  private readonly sizer = el('div', 'tiles-sizer');
  private readonly tiles = new Map<number, HTMLButtonElement>();
  private store: GameStore | null = null;
  private selected = 0;
  private columns = 3;
  private tileSize = SMALLEST_TILE;
  /** Every piece drawn once at tile size, because drawing SVGs is slow. */
  private sprites: HTMLCanvasElement | null = null;

  constructor() {
    this.scroller.append(this.sizer);
    this.scroller.addEventListener('scroll', () => this.render(), { passive: true });
    this.element = el('div', 'gallery', { hidden: true }, this.title, this.scroller);
    new ResizeObserver(() => void this.resize()).observe(this.scroller);
  }

  show(store: GameStore | null): void {
    this.store = store;
    this.selected = 0;
    this.scroller.scrollTop = 0;
    this.clearTiles();
    this.grow();
  }

  /** Call when the store has gained games. */
  grow(): void {
    const count = this.store?.count ?? 0;
    this.element.hidden = count < 2;
    this.title.textContent = `All ${plural(count, 'game')}`;
    this.sizer.style.height = `${Math.min(this.height, TALLEST)}px`;
    this.render();
  }

  select(game: number): void {
    this.tiles.get(this.selected)?.removeAttribute('aria-current');
    this.selected = game;
    const { speed, rowHeight } = this;
    const { scrollTop, clientHeight } = this.scroller;
    const top = Math.floor(game / this.columns) * rowHeight;
    if (top < scrollTop * speed || top + rowHeight - GAP > scrollTop * speed + clientHeight) {
      this.scroller.scrollTop = (top - (clientHeight - rowHeight) / 2) / speed;
    }
    this.tiles.get(game)?.setAttribute('aria-current', 'true');
  }

  private get rowHeight(): number {
    return this.tileSize + LABEL_HEIGHT + GAP;
  }

  /** Height of the whole list, were there no limit. */
  private get height(): number {
    return Math.ceil((this.store?.count ?? 0) / this.columns) * this.rowHeight - GAP;
  }

  /** How far the list moves for each pixel scrolled. */
  private get speed(): number {
    const view = this.scroller.clientHeight;
    return this.height > TALLEST ? (this.height - view) / (TALLEST - view) : 1;
  }

  private async resize(): Promise<void> {
    const width = this.sizer.clientWidth;
    if (width === 0) return;
    const columns = Math.max(1, Math.floor((width + GAP) / (SMALLEST_TILE + GAP)));
    const tileSize = Math.floor((width - GAP * (columns - 1)) / columns);
    if (this.sprites && columns === this.columns && tileSize === this.tileSize) {
      this.render();
      return;
    }
    this.columns = columns;
    this.tileSize = tileSize;
    this.sprites = drawSprites(await images, Math.round((tileSize * devicePixelRatio) / 8));
    this.clearTiles();
    this.grow();
    this.select(this.selected);
  }

  private clearTiles(): void {
    for (const tile of this.tiles.values()) tile.remove();
    this.tiles.clear();
  }

  private render(): void {
    if (!this.store || !this.sprites) return;
    const { rowHeight, columns } = this;
    const { scrollTop, clientHeight } = this.scroller;
    const top = scrollTop * this.speed;
    const first = Math.max(0, Math.floor(top / rowHeight) - 1) * columns;
    const last = Math.min(this.store.count, (Math.ceil((top + clientHeight) / rowHeight) + 1) * columns);
    for (const [game, tile] of this.tiles) {
      if (game >= first && game < last) continue;
      tile.remove();
      this.tiles.delete(game);
    }
    for (let game = first; game < last; game++) {
      if (!this.tiles.has(game)) this.addTile(this.store, this.sprites, game);
      this.tiles.get(game)!.style.top = `${Math.floor(game / columns) * rowHeight - top + scrollTop}px`;
    }
  }

  private addTile(store: GameStore, sprites: HTMLCanvasElement, game: number): void {
    const result = RESULTS[store.result(game)].replaceAll('1/2', '½').replace('-', '–');
    const number = (game + 1).toLocaleString('en');
    const tile = el(
      'button',
      'tile',
      { type: 'button', 'aria-label': `Game ${number}, ${result}`, onclick: () => this.onopen(game) },
      drawBoard(store.finalBoard(game), sprites, this.scroller),
      el('span', 'tile-label', {}, el('span', '', {}, number), el('span', 'soft', {}, result)),
    );
    tile.style.width = `${this.tileSize}px`;
    tile.style.left = `${(game % this.columns) * (this.tileSize + GAP)}px`;
    if (game === this.selected) tile.setAttribute('aria-current', 'true');
    this.tiles.set(game, tile);
    this.sizer.append(tile);
  }
}

function drawSprites(pieces: (HTMLImageElement | null)[], size: number): HTMLCanvasElement {
  const canvas = el('canvas', '', { width: size * pieces.length, height: size });
  const context = canvas.getContext('2d')!;
  pieces.forEach((image, i) => image && context.drawImage(image, i * size, 0, size, size));
  return canvas;
}

function drawBoard(squares: Uint8Array, sprites: HTMLCanvasElement, themed: Element): HTMLCanvasElement {
  const size = sprites.height;
  const canvas = el('canvas', '', { width: size * 8, height: size * 8 });
  const context = canvas.getContext('2d')!;
  const colours = getComputedStyle(themed);
  const light = colours.getPropertyValue('--square-light');
  const dark = colours.getPropertyValue('--square-dark');
  for (let i = 0; i < 64; i++) {
    const x = (i & 7) * size;
    const y = (7 - (i >> 3)) * size;
    context.fillStyle = ((i & 7) + (i >> 3)) % 2 ? light : dark;
    context.fillRect(x, y, size, size);
    if (squares[i]) context.drawImage(sprites, squares[i] * size, 0, size, size, x, y, size, size);
  }
  return canvas;
}
