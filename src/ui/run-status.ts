import { Problem } from '../core/container.ts';
import { el } from './dom.ts';
import { icon } from './icons.ts';

/** The strip under the main button: progress while working, or what went wrong. */
export class RunStatus {
  readonly element = el('div', 'run-status', { role: 'status' });
  private readonly bar = el('progress', '', { max: 1, 'aria-label': 'Progress' });
  private readonly note = el('span', 'soft');

  start(cancel: () => void): void {
    this.bar.value = 0;
    this.note.textContent = 'Starting';
    this.element.replaceChildren(
      this.bar,
      el('div', 'run-line', {}, this.note, el('button', 'link', { type: 'button', onclick: cancel }, 'Cancel')),
    );
  }

  update(fraction: number, note: string): void {
    this.bar.value = fraction;
    this.note.textContent = `${Math.floor(fraction * 100)}%, ${note}`;
  }

  fail(error: unknown): void {
    if (!(error instanceof Problem)) console.error(error);
    const message = error instanceof Problem ? error.message : 'That didn’t work. Try again, or try a smaller file.';
    this.element.replaceChildren(el('p', 'problem', {}, icon('warning'), message));
  }

  clear(): void {
    this.element.replaceChildren();
  }
}
