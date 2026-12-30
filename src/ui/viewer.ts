import { BLACK, WHITE } from '../core/chess.ts';
import { type Replay, type Step, replay } from '../core/replay.ts';
import type { GameStore } from '../store.ts';
import { BoardView } from './board.ts';
import { el } from './dom.ts';
import { Gallery } from './gallery.ts';
import { icon, iconButton } from './icons.ts';
import { PIECE_IMAGES } from './pieces.ts';

const SPEEDS = [1, 2, 4, 8];
const MOVE_MS = 700;
const SLIDE_MS = 220;
const NEXT_GAME_MS = 1600;

/** The start position, shown while there are no games. */
const EMPTY: Replay = {
  ...replay(new TextEncoder().encode('1. e4 *')),
  steps: [],
  ending: '',
};

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Plays games back: the board, its controls, the move list and the gallery. */
export class Viewer {
  private store: GameStore | null = null;
  private game = 0;
  private replay = EMPTY;
  private ply = 0;
  private playing = false;
  private speed = 0;
  private timer = 0;
  private request = 0;
  /** Where each store was left, to return there after switching tabs. */
  private readonly places = new WeakMap<GameStore, { game: number; ply: number }>();

  private readonly board = new BoardView();
  private readonly bars = [new PlayerBar(BLACK), new PlayerBar(WHITE)];
  private readonly slider = el('input', 'slider', {
    type: 'range',
    min: '0',
    'aria-label': 'Position in the game',
    oninput: () => {
      this.pause();
      this.go(this.slider.valueAsNumber);
    },
  });
  private readonly playButton = iconButton('play', 'Play', () => (this.playing ? this.pause() : this.play()));
  private readonly speedButton = el('button', 'speed', { type: 'button', onclick: () => this.nextSpeed() });
  private readonly stage: HTMLElement;

  private readonly intro = howItWorks();
  private readonly record: HTMLElement;
  private readonly number = el('input', 'game-number', {
    type: 'number',
    min: '1',
    'aria-label': 'Game number',
    onchange: () => {
      const wanted = Math.round(this.number.valueAsNumber) || 1;
      void this.open(Math.min(Math.max(wanted, 1), this.store?.count ?? 1) - 1);
    },
  });
  private readonly total = el('span', 'soft');
  private readonly browse: HTMLElement;
  private readonly ending = el('p', 'soft');
  private readonly explain = el('div', 'explain');
  private readonly moves = el('div', 'moves');
  private readonly gallery = new Gallery();
  private readonly grow = () => {
    this.countGames();
    this.gallery.grow();
  };

  constructor(table: HTMLElement, sheet: HTMLElement) {
    this.playButton.classList.add('play');
    this.stage = el(
      'div',
      'stage',
      {},
      this.bars[0].element,
      this.board.element,
      this.bars[1].element,
      el(
        'div',
        'controls',
        {},
        iconButton('first', 'Start of game', () => this.jump(0)),
        iconButton('left', 'Previous move', () => this.jump(this.ply - 1)),
        this.playButton,
        iconButton('right', 'Next move', () => this.jump(this.ply + 1)),
        iconButton('last', 'End of game', () => this.jump(this.replay.steps.length)),
        this.slider,
        this.speedButton,
        iconButton('flip', 'Turn the board around', () => {
          this.board.flip();
          this.stage.classList.toggle('flipped');
        }),
      ),
    );
    table.append(this.stage);

    this.browse = el(
      'div',
      'browse',
      {},
      iconButton('left', 'Previous game', () => void this.open(this.game - 1)),
      iconButton('right', 'Next game', () => void this.open(this.game + 1)),
    );
    this.record = el(
      'div',
      'record',
      { hidden: true },
      el('div', 'record-title', {}, el('h2', '', {}, 'Game ', this.number, this.total), this.browse),
      this.ending,
      this.explain,
      this.moves,
      this.gallery.element,
    );
    sheet.append(this.intro, this.record);

    this.moves.addEventListener('click', (event) => {
      const ply = (event.target as HTMLElement).dataset.ply;
      if (ply) this.jump(Number(ply));
    });
    this.gallery.onopen = (game) => void this.open(game, 0, true);
    document.addEventListener('keydown', (event) => this.key(event));
    this.showSpeed();
    this.display(EMPTY, 0);
  }

  /** Shows a chess file's games, or the empty board. Returning to a file resumes where it was left. */
  show(store: GameStore | null, autoplay = false): void {
    this.pause();
    if (this.store) {
      this.places.set(this.store, { game: this.game, ply: this.ply });
      this.store.removeEventListener('grow', this.grow);
    }
    this.store = store;
    this.stage.classList.toggle('idle', store === null);
    this.intro.hidden = store !== null;
    this.record.hidden = store === null;
    this.gallery.show(store);
    if (!store) {
      this.request++;
      this.display(EMPTY, 0);
      return;
    }
    store.addEventListener('grow', this.grow);
    const place = this.places.get(store) ?? { game: 0, ply: 0 };
    this.countGames();
    void this.open(place.game, place.ply, autoplay);
  }

  scrollIntoView(): void {
    this.stage.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
  }

  private async open(game: number, ply = 0, autoplay = false): Promise<void> {
    const { store } = this;
    if (!store || game < 0 || game >= store.count) return;
    this.pause();
    const request = ++this.request;
    const next = await store.open(game);
    if (request !== this.request) return;
    this.game = game;
    this.number.value = String(game + 1);
    this.countGames();
    this.gallery.select(game);
    this.ending.textContent = next.ending;
    this.display(next, ply);
    if (autoplay) this.play();
  }

  private display(next: Replay, ply: number): void {
    this.replay = next;
    this.listMoves(next.steps);
    this.slider.max = String(next.steps.length);
    this.go(ply, 0);
  }

  private countGames(): void {
    const count = this.store?.count ?? 0;
    this.number.max = String(count);
    this.number.style.width = `calc(${String(count).length}ch + 18px)`;
    this.number.disabled = count < 2;
    this.total.textContent = count > 1 ? ` of ${count.toLocaleString('en')}` : '';
    this.browse.hidden = count < 2;
    const [previous, next] = this.browse.querySelectorAll('button');
    previous.disabled = this.game === 0;
    next.disabled = this.game >= count - 1;
  }

  private jump(ply: number): void {
    this.pause();
    this.go(ply);
  }

  private go(ply: number, slideMs?: number): void {
    const { steps, frames } = this.replay;
    const target = Math.min(Math.max(ply, 0), steps.length);
    const oneStep = Math.abs(target - this.ply) === 1;
    const slide = slideMs ?? (oneStep && !reducedMotion.matches ? Math.min(SLIDE_MS, this.delay * 0.7) : 0);
    this.ply = target;
    const frame = frames[target];
    const step = steps[target - 1] as Step | undefined;

    this.board.show(frame.squares, { from: step?.from ?? -1, to: step?.to ?? -1, check: frame.check }, slide);
    this.board.element.ariaLabel = step ? `Board after ${moveName(target, step)}` : 'Board at the start of the game';
    for (const bar of this.bars) bar.update(steps.slice(0, target), frame.lead);
    this.slider.value = String(target);
    this.slider.style.setProperty('--filled', `${steps.length ? (target / steps.length) * 100 : 0}%`);
    this.explainMove(target, step);
    this.highlightMove(target);
  }

  private play(): void {
    if (!this.store) return;
    if (this.ply === this.replay.steps.length) this.go(0, 0);
    this.playing = true;
    this.showPlaying();
    this.schedule();
  }

  private pause(): void {
    clearTimeout(this.timer);
    if (!this.playing) return;
    this.playing = false;
    this.showPlaying();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    const atEnd = this.ply === this.replay.steps.length;
    if (!atEnd) {
      this.timer = window.setTimeout(() => {
        this.go(this.ply + 1);
        this.schedule();
      }, this.delay);
    } else if (this.store && this.game + 1 < this.store.count) {
      this.timer = window.setTimeout(() => void this.open(this.game + 1, 0, true), NEXT_GAME_MS / SPEEDS[this.speed]);
    } else {
      this.pause();
    }
  }

  private get delay(): number {
    return MOVE_MS / SPEEDS[this.speed];
  }

  private nextSpeed(): void {
    this.speed = (this.speed + 1) % SPEEDS.length;
    this.showSpeed();
    if (this.playing) this.schedule();
  }

  private showSpeed(): void {
    this.speedButton.textContent = `${SPEEDS[this.speed]}×`;
    this.speedButton.ariaLabel = this.speedButton.title = `Speed: ${SPEEDS[this.speed]} times`;
  }

  private showPlaying(): void {
    const label = this.playing ? 'Pause' : 'Play';
    this.playButton.replaceChildren(icon(this.playing ? 'pause' : 'play'));
    this.playButton.ariaLabel = this.playButton.title = label;
  }

  private key(event: KeyboardEvent): void {
    if (!this.store || event.metaKey || event.ctrlKey || event.altKey) return;
    const { target } = event;
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement || target instanceof HTMLVideoElement) return;
    if (target instanceof HTMLElement && target.role === 'tab') return;
    if (event.key === 'ArrowLeft') this.jump(this.ply - 1);
    else if (event.key === 'ArrowRight') this.jump(this.ply + 1);
    else if (event.key === ' ' && !(target instanceof HTMLButtonElement)) this.playing ? this.pause() : this.play();
    else return;
    event.preventDefault();
  }

  private explainMove(ply: number, step: Step | undefined): void {
    if (!step) {
      this.explain.replaceChildren(el('p', 'soft', {}, 'Every move stores a few bits of your data. Press play to see which.'));
      return;
    }
    const forced = step.choices === 1;
    this.explain.replaceChildren(
      el('strong', '', {}, moveName(ply, step)),
      el(
        'div',
        'soft',
        {},
        forced ? 'The only legal move,' : `Legal move ${step.choice} of ${step.choices}`,
        el('div', 'stores', {}, forced ? 'so it stores nothing' : 'stores', ...[...step.bits].map(bitBox)),
      ),
    );
  }

  private listMoves(steps: Step[]): void {
    const rows: HTMLElement[] = [];
    for (let i = 0; i < steps.length; i += 2) {
      const row = el('div', 'move-row', {}, el('span', 'move-number', {}, `${i / 2 + 1}.`));
      for (let ply = i + 1; ply <= Math.min(i + 2, steps.length); ply++) {
        const move = el('button', 'move', { type: 'button', tabIndex: -1 }, steps[ply - 1].san);
        move.dataset.ply = String(ply);
        row.append(move);
      }
      rows.push(row);
    }
    this.moves.replaceChildren(...rows);
    this.moves.scrollTop = 0;
  }

  private highlightMove(ply: number): void {
    this.moves.querySelector('.now')?.classList.remove('now');
    const move = this.moves.querySelector<HTMLElement>(`[data-ply="${ply}"]`);
    move?.classList.add('now');
    const top = move?.offsetTop ?? 0;
    const { scrollTop, clientHeight } = this.moves;
    if (top < scrollTop || top + 32 > scrollTop + clientHeight) this.moves.scrollTop = top - clientHeight / 2;
  }
}

/** One side's name, the pieces it has captured, and its lead. */
class PlayerBar {
  readonly element: HTMLElement;
  private readonly colour: number;
  private readonly captured = el('span', 'captured');
  private readonly lead = el('span', 'lead');
  private shown = '';

  constructor(colour: number) {
    this.colour = colour;
    const name = colour === WHITE ? 'White' : 'Black';
    this.element = el('div', 'player', {}, el('span', `disc ${name.toLowerCase()}`), name, this.captured, this.lead);
  }

  update(steps: Step[], whiteLead: number): void {
    const taken = steps.map((step) => step.taken).filter((piece) => piece && (piece & BLACK) !== this.colour);
    taken.sort((a, b) => a - b);
    if (taken.join() !== this.shown) {
      this.shown = taken.join();
      this.captured.replaceChildren(...taken.map((piece) => el('img', '', { src: PIECE_IMAGES[piece], alt: '' })));
    }
    const lead = this.colour === WHITE ? whiteLead : -whiteLead;
    this.lead.textContent = lead > 0 ? `+${lead}` : '';
  }
}

const moveName = (ply: number, step: Step) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'} ${step.san}`;

const bitBox = (bit: string) => el('span', bit === '1' ? 'bit on' : 'bit', {}, bit);

function howItWorks(): HTMLElement {
  return el(
    'div',
    'intro',
    {},
    el('h2', '', {}, 'How it works'),
    el(
      'ol',
      '',
      {},
      el('li', '', {}, 'Everything on a computer is a long line of 1s and 0s.'),
      el('li', '', {}, 'Every legal move on the board gets a number, so the 1s and 0s can pick which move is played.'),
      el('li', '', {}, 'The games that come out are your data. Replaying them gives back the same 1s and 0s.'),
    ),
  );
}
