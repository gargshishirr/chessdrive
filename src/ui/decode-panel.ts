import { decode } from '../convert.ts';
import type { GameStore } from '../store.ts';
import { copyButton, el, fileSize, plural, saveButton } from './dom.ts';
import { icon } from './icons.ts';
import { InputBox } from './input-box.ts';
import { preview } from './media.ts';
import { Panel } from './panel.ts';

/** Longer text is cut on screen, since it slows the page down. Copy and download still give all of it. */
const LONGEST_TEXT = 100_000;

export class DecodePanel extends Panel {
  private url = '';

  constructor(root: HTMLElement) {
    super(
      new InputBox({
        label: 'Chess moves to decode',
        placeholder: 'Paste chess moves',
        attach: 'Choose chess file',
        accept: '.pgn',
      }),
      'Decode',
    );
    root.append(el('h2', '', {}, 'Turn it back'), this.box.element, this.start, this.status.element, this.result);
    this.reset();
  }

  protected override changed(): void {
    this.reset();
    // A chosen file needs no second click.
    if (this.box.value instanceof File) void this.run();
  }

  protected override reset(): void {
    super.reset();
    URL.revokeObjectURL(this.url);
  }

  protected override async work(value: File | string, store: GameStore, signal: AbortSignal): Promise<Node[]> {
    const { kind, name, type, bytes } = await decode(
      value instanceof File ? value : new Blob([value]),
      store,
      (fraction) => this.status.update(fraction, `${plural(store.count, 'game')} read`),
      signal,
    );
    const exact = el('p', 'exact', {}, icon('check'), 'Exact copy, every byte checked');

    if (kind === 'text') {
      const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
      const shown = text.length > LONGEST_TEXT ? `${text.slice(0, LONGEST_TEXT)}…` : text;
      return [
        el('pre', 'message', { tabIndex: 0 }, shown),
        exact,
        el(
          'div',
          'actions',
          {},
          copyButton('Copy text', () => text),
          saveButton('Download', new Blob([bytes], { type: 'text/plain' }), 'message.txt'),
        ),
      ];
    }

    const file = new Blob([bytes], { type });
    this.url = URL.createObjectURL(file);
    return [
      ...preview(this.url, type, name),
      el('div', 'file-line', {}, icon('file'), el('span', 'file-name', {}, name), el('span', 'soft', {}, fileSize(bytes.length))),
      exact,
      saveButton('Download original', file, name),
    ];
  }
}
