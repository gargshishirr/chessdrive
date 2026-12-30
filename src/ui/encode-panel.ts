import type { Content } from '../core/container.ts';
import { encode } from '../convert.ts';
import type { GameStore } from '../store.ts';
import { copyButton, el, fileSize, plural, saveButton } from './dom.ts';
import { icon } from './icons.ts';
import { InputBox } from './input-box.ts';
import { Panel } from './panel.ts';

/** Averages measured over many files, for the estimate shown before starting. */
const BYTES_PER_GAME = 58.5;
const GROWTH = 12.2;
const LARGEST_FILE = 100_000_000;
const LARGEST_COPY = 1_000_000;

export class EncodePanel extends Panel {
  /** Called with a chess file to decode: the one just made, or one added here by mistake. */
  onchess = (_file: File) => {};
  private readonly estimate = el('p', 'soft');

  constructor(root: HTMLElement) {
    super(
      new InputBox({
        label: 'Message to store',
        placeholder: 'Type or paste a message',
        attach: 'Add image, video or file',
        accept: '',
      }),
      'Turn into chess',
    );
    root.append(
      el('h2', '', {}, 'Turn it into chess'),
      this.box.element,
      this.estimate,
      this.start,
      this.status.element,
      this.result,
    );
    this.reset();
  }

  protected override changed(): void {
    const { value } = this.box;
    if (value instanceof File && /\.pgn$/i.test(value.name)) {
      this.box.setFile(null);
      this.onchess(value);
    } else {
      this.reset();
    }
  }

  protected override reset(): void {
    super.reset();
    const { value } = this.box;
    const size = typeof value === 'string' ? new TextEncoder().encode(value).length : value.size;
    this.estimate.hidden = false;
    if (this.box.isEmpty) {
      this.estimate.textContent = 'It stays on your computer. Nothing is uploaded.';
    } else if (size > LARGEST_FILE) {
      this.start.disabled = true;
      this.estimate.textContent = `This file is ${fileSize(size)}. The limit is ${fileSize(LARGEST_FILE)}, because the chess file comes out about ${Math.round(GROWTH)} times bigger.`;
    } else {
      const games = Math.max(1, Math.round((size + 9) / BYTES_PER_GAME));
      const about = `About ${plural(Number(games.toPrecision(2)), 'game')}`;
      this.estimate.textContent = size < 10_000 ? about : `${about}, ${fileSize(size * GROWTH)} chess file`;
    }
  }

  protected override async work(value: File | string, store: GameStore, signal: AbortSignal): Promise<Node[]> {
    this.estimate.hidden = true;
    await encode(
      await toContent(value),
      store,
      (fraction) => this.status.update(fraction, `${plural(store.count, 'game')} so far`),
      signal,
    );

    const what = typeof value === 'string' ? 'message' : (/^(image|video)\//.exec(value.type)?.[1] ?? 'file');
    const chessFile = new File([store.file()], `${typeof value === 'string' ? 'message' : value.name}.pgn`);
    const actions = el(
      'div',
      'actions',
      {},
      el('button', 'button', { type: 'button', onclick: () => this.onchess(chessFile) }, icon('undo'), 'Decode it'),
    );
    if (store.size <= LARGEST_COPY) actions.prepend(copyButton('Copy moves', () => chessFile.text()));
    return [
      el('p', 'result-title', {}, `Your ${what} is now ${plural(store.count, 'chess game')}`),
      el('p', 'soft', {}, `${plural(store.plies, 'move')}, ${fileSize(store.size)}`),
      saveButton('Download chess file', chessFile, chessFile.name),
      actions,
    ];
  }
}

async function toContent(value: File | string): Promise<Content> {
  if (typeof value === 'string') return { kind: 'text', name: '', type: '', bytes: new TextEncoder().encode(value) };
  return { kind: 'file', name: value.name, type: value.type, bytes: new Uint8Array(await value.arrayBuffer()) };
}
