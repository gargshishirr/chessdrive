import { GameStore } from '../store.ts';
import { el } from './dom.ts';
import type { InputBox } from './input-box.ts';
import { RunStatus } from './run-status.ts';

/** What both tabs share: an input box, a button that starts the work, its progress and its result. */
export abstract class Panel {
  /** The games to show on the board while this tab is open. */
  store: GameStore | null = null;
  /** Called when `store` changes. */
  onstore = () => {};
  readonly box: InputBox;
  protected readonly start: HTMLButtonElement;
  protected readonly status = new RunStatus();
  protected readonly result = el('div', 'result', { hidden: true });
  private current: AbortController | null = null;

  constructor(box: InputBox, action: string) {
    this.box = box;
    this.start = el('button', 'button primary', { type: 'button', onclick: () => void this.run() }, action);
    box.onchange = () => this.changed();
    box.onsubmit = () => void this.run();
  }

  /** Does the work, adding games to `store` along the way. Returns what to show at the end. */
  protected abstract work(value: File | string, store: GameStore, signal: AbortSignal): Promise<Node[]>;

  protected changed(): void {
    this.reset();
  }

  protected reset(): void {
    this.current?.abort();
    this.current = null;
    this.status.clear();
    this.result.hidden = true;
    this.result.replaceChildren();
    this.start.hidden = false;
    this.start.disabled = this.box.isEmpty;
  }

  protected async run(): Promise<void> {
    if (this.start.disabled || this.start.hidden) return;
    const store = new GameStore();
    const run = new AbortController();
    this.current = run;
    this.start.hidden = true;
    this.status.start(() => this.reset());
    // Start playing the first games while the rest are still being worked on.
    store.addEventListener('grow', () => this.setStore(store), { once: true });

    try {
      const shown = await this.work(this.box.value, store, run.signal);
      if (run.signal.aborted) return;
      this.status.clear();
      this.result.replaceChildren(...shown);
      this.result.hidden = false;
    } catch (error) {
      if (this.current === run) {
        this.start.hidden = false;
        this.status.fail(error);
        if (store.count === 0) this.setStore(null);
      } else if (!this.current) {
        this.setStore(null);
      }
    }
  }

  private setStore(store: GameStore | null): void {
    this.store = store;
    this.onstore();
  }
}
