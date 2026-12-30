import { el } from './dom.ts';

/** An image, video or sound to look at, or nothing if the browser can't show this file. */
export function preview(url: string, type: string, name: string): HTMLElement[] {
  const onerror = () => media.remove();
  let media: HTMLElement;
  if (type.startsWith('image/')) media = el('img', 'media', { src: url, alt: name, onerror });
  else if (type.startsWith('video/')) media = el('video', 'media', { src: url, controls: true, playsInline: true, onerror });
  else if (type.startsWith('audio/')) media = el('audio', 'media', { src: url, controls: true, onerror });
  else return [];
  return [media];
}
