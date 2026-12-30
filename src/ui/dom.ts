import { icon } from './icons.ts';

type Props<K extends keyof HTMLElementTagNameMap> = Partial<HTMLElementTagNameMap[K]> & {
  [attribute: `aria-${string}`]: string;
};

/** Creates an element. Keys with a dash are set as attributes, the rest as properties. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  props: Props<K> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [key, value] of Object.entries(props)) {
    if (key.includes('-')) node.setAttribute(key, String(value));
    else Object.assign(node, { [key]: value });
  }
  node.append(...children);
  return node;
}

/** "1 game", "2,140 games" */
export function plural(count: number, noun: string): string {
  return `${count.toLocaleString('en')} ${noun}${count === 1 ? '' : 's'}`;
}

export function fileSize(bytes: number): string {
  if (bytes < 1000) return plural(bytes, 'byte');
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 999.5 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

export function saveButton(label: string, file: Blob, name: string): HTMLButtonElement {
  const save = () => {
    const url = URL.createObjectURL(file);
    el('a', '', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  return el('button', 'button primary', { type: 'button', onclick: save }, icon('download'), label);
}

export function copyButton(label: string, text: () => Promise<string> | string): HTMLButtonElement {
  const copy = async () => {
    await navigator.clipboard.writeText(await text());
    button.replaceChildren(icon('check'), 'Copied');
    setTimeout(() => button.replaceChildren(icon('copy'), label), 1500);
  };
  const button = el('button', 'button', { type: 'button', onclick: () => void copy() }, icon('copy'), label);
  return button;
}
