import { el, fileSize } from './dom.ts';
import { icon, iconButton } from './icons.ts';
import { preview } from './media.ts';

interface Options {
  label: string;
  placeholder: string;
  /** Text of the button that picks a file. */
  attach: string;
  accept: string;
}

/** A text field that can hold a file instead: chosen, dropped or pasted. */
export class InputBox {
  readonly element: HTMLElement;
  onchange = () => {};
  /** Called for Ctrl+Enter or Cmd+Enter in the text field. */
  onsubmit = () => {};
  private file: File | null = null;
  private url = '';
  private readonly text: HTMLTextAreaElement;
  private readonly slot = el('div', 'box-file', { hidden: true });
  private readonly attach: HTMLElement;

  constructor({ label, placeholder, attach, accept }: Options) {
    this.text = el('textarea', '', {
      placeholder,
      'aria-label': label,
      spellcheck: false,
      oninput: () => this.onchange(),
      onkeydown: (event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) this.onsubmit();
      },
    });
    const picker = el('input', '', {
      type: 'file',
      accept,
      hidden: true,
      onchange: () => {
        if (picker.files?.[0]) this.setFile(picker.files[0]);
        picker.value = '';
      },
    });
    this.attach = el(
      'div',
      'box-bar',
      {},
      el('button', 'attach', { type: 'button', onclick: () => picker.click() }, icon('paperclip'), attach),
      picker,
    );
    this.element = el('div', 'box', {}, this.text, this.slot, this.attach);
  }

  get value(): File | string {
    return this.file ?? this.text.value;
  }

  get isEmpty(): boolean {
    return !this.file && this.text.value === '';
  }

  setFile(file: File | null): void {
    URL.revokeObjectURL(this.url);
    this.file = file;
    this.url = file ? URL.createObjectURL(file) : '';
    this.text.hidden = this.attach.hidden = file !== null;
    this.slot.hidden = file === null;
    this.slot.replaceChildren();
    if (file) {
      const remove = iconButton('x', 'Remove file', () => {
        this.setFile(null);
        this.text.focus();
      });
      this.slot.append(
        ...preview(this.url, file.type, file.name),
        el('div', 'file-line', {}, icon('file'), el('span', 'file-name', {}, file.name), el('span', 'soft', {}, fileSize(file.size)), remove),
      );
    }
    this.onchange();
  }
}
