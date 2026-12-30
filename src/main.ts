import '@fontsource-variable/instrument-sans/wght.css';
import './style.css';
import { DecodePanel } from './ui/decode-panel.ts';
import { EncodePanel } from './ui/encode-panel.ts';
import { Viewer } from './ui/viewer.ts';

const byId = (id: string) => document.getElementById(id)!;

const viewer = new Viewer(byId('table'), byId('sheet'));
const panels = {
  encode: new EncodePanel(byId('encode')),
  decode: new DecodePanel(byId('decode')),
};
type Name = keyof typeof panels;
let active: Name = 'encode';

function open(name: Name): void {
  if (name === active) return;
  active = name;
  for (const other of Object.keys(panels) as Name[]) {
    const tab = byId(`${other}-tab`);
    tab.ariaSelected = String(other === name);
    tab.tabIndex = other === name ? 0 : -1;
    byId(other).hidden = other !== name;
  }
  viewer.show(panels[name].store);
}

for (const name of Object.keys(panels) as Name[]) {
  panels[name].onstore = () => {
    const { store } = panels[name];
    if (name !== active) return;
    viewer.show(store, true);
    // On a phone the board is further down the page.
    if (store && name === 'encode') viewer.scrollIntoView();
  };

  const tab = byId(`${name}-tab`);
  tab.addEventListener('click', () => open(name));
  tab.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const other: Name = name === 'encode' ? 'decode' : 'encode';
    open(other);
    byId(`${other}-tab`).focus();
  });
}

panels.encode.onchess = (file) => {
  open('decode');
  panels.decode.box.setFile(file);
};

// Files can be dropped anywhere on the page, or pasted.
const hasFile = (data: DataTransfer | null) => data?.types.includes('Files') ?? false;
let dragLeft = 0;

document.addEventListener('dragover', (event) => {
  if (!hasFile(event.dataTransfer)) return;
  event.preventDefault();
  document.body.classList.add('dropping');
  // Browsers don't reliably say when a drag leaves the window.
  clearTimeout(dragLeft);
  dragLeft = window.setTimeout(() => document.body.classList.remove('dropping'), 200);
});
document.addEventListener('drop', (event) => take(event, event.dataTransfer));
document.addEventListener('paste', (event) => take(event, event.clipboardData));

function take(event: Event, data: DataTransfer | null): void {
  const file = data?.files[0];
  if (!file) return;
  event.preventDefault();
  panels[active].box.setFile(file);
}
