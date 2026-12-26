// The two PIN boxes. Holding A, D and ' together opens the real one: a bare text box that
// shows only the digits typed into it. The / key opens a decoy that never accepts anything.
import { hash } from './pieces.js';

const $ = (id) => document.getElementById(id);
const PIN = '1dfgjya';

// What has been typed, and the part of it that shows.
export class Entry {
  constructor() { this.text = ''; }
  key(k) {
    if (k === 'Backspace') this.text = this.text.slice(0, -1);
    else if (k.length === 1 && this.text.length < 40) this.text += k;
  }
  get shown() { return this.text.replace(/\D/g, ''); }
  get right() { return hash(this.text) === PIN; }
}

// Tracks which keys are down, by physical key so Shift or Caps Lock can't leave one stuck.
export class Chord {
  constructor(keys) { this.keys = keys; this.down = new Map(); }
  press(e) {
    this.down.set(e.code, e.code === 'Quote' ? "'" : e.key.toLowerCase());
    const now = new Set(this.down.values());
    return this.keys.every((k) => now.has(k));
  }
  release(e) { this.down.delete(e.code); }
  clear() { this.down.clear(); }
}

export function pinBoxes({ onOpen, onUnlock }) {
  const chord = new Chord(['a', 'd', "'"]);
  const real = $('box');
  const field = $('box-text');
  let entry = new Entry();
  const show = () => { field.value = entry.shown; };
  const wipe = () => { entry = new Entry(); show(); };

  field.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab' || e.key === 'Escape') return;
    e.preventDefault();
    if (e.key === 'Enter') {
      const ok = entry.right;
      wipe();
      if (ok) { real.close(); onUnlock(); }
    } else if (!e.repeat || e.key === 'Backspace') { entry.key(e.key); show(); }
  });
  field.addEventListener('beforeinput', (e) => e.preventDefault()); // no pasting or dropping
  real.addEventListener('close', wipe);

  const decoy = $('pin');
  $('pin-text').oninput = () => { $('pin-text').value = $('pin-text').value.replace(/\D/g, ''); $('pin-note').textContent = ''; };
  $('pin-form').onsubmit = (e) => {
    e.preventDefault();
    $('pin-note').textContent = $('pin-text').value.length < 4 ? 'Enter all 4 digits.' : 'Incorrect PIN.';
    $('pin-text').value = '';
  };
  $('pin-close').onclick = () => decoy.close();

  addEventListener('keyup', (e) => chord.release(e));
  addEventListener('blur', () => chord.clear());

  // Returns true when the key opened one of the boxes.
  return (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const open = chord.press(e) ? real : e.key === '/' ? decoy : null;
    if (!open) return false;
    e.preventDefault();
    chord.clear();
    onOpen();
    if (open === decoy) { $('pin-text').value = ''; $('pin-note').textContent = ''; }
    open.showModal();
    return true;
  };
}
