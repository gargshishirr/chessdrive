import check from 'lucide-static/icons/check.svg?raw';
import first from 'lucide-static/icons/chevron-first.svg?raw';
import last from 'lucide-static/icons/chevron-last.svg?raw';
import left from 'lucide-static/icons/chevron-left.svg?raw';
import right from 'lucide-static/icons/chevron-right.svg?raw';
import copy from 'lucide-static/icons/copy.svg?raw';
import download from 'lucide-static/icons/download.svg?raw';
import file from 'lucide-static/icons/file.svg?raw';
import flip from 'lucide-static/icons/arrow-up-down.svg?raw';
import paperclip from 'lucide-static/icons/paperclip.svg?raw';
import pause from 'lucide-static/icons/pause.svg?raw';
import play from 'lucide-static/icons/play.svg?raw';
import undo from 'lucide-static/icons/undo-2.svg?raw';
import warning from 'lucide-static/icons/triangle-alert.svg?raw';
import x from 'lucide-static/icons/x.svg?raw';
import { el } from './dom.ts';

const ICONS = { check, first, last, left, right, copy, download, file, flip, paperclip, pause, play, undo, warning, x };

export function icon(name: keyof typeof ICONS): HTMLElement {
  return el('span', 'icon', { 'aria-hidden': 'true', innerHTML: ICONS[name] });
}

/** A button that shows only an icon. `label` is read out and shown on hover. */
export function iconButton(name: keyof typeof ICONS, label: string, onclick: () => void): HTMLButtonElement {
  return el('button', 'icon-button', { type: 'button', title: label, 'aria-label': label, onclick }, icon(name));
}
