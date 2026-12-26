// Saved data in this browser: settings, your own runs, best times and ghosts.
import { cleanTrack } from './pieces.js';
import { Tape } from './replay.js';

const KEY = 'polyski.v1.';
const memory = {};

function read(name, fallback) {
  if (name in memory) return memory[name];
  try {
    const raw = localStorage.getItem(KEY + name);
    return (memory[name] = raw === null ? fallback : JSON.parse(raw));
  } catch { return (memory[name] = fallback); }
}

function write(name, value) {
  memory[name] = value;
  try { localStorage.setItem(KEY + name, JSON.stringify(value)); return true; } catch { return false; }
}

export const settings = { sound: true, ghost: true, high: true, blur: true, first: false, ...read('settings', {}) };
export const saveSettings = () => write('settings', settings);

export const customTracks = () => [].concat(read('tracks', [])).map(cleanTrack).filter(Boolean);
export function saveCustom(track) {
  const list = customTracks();
  const i = list.findIndex((t) => t.id === track.id);
  if (i >= 0) list[i] = track; else list.push(track);
  return write('tracks', JSON.parse(JSON.stringify(list)));
}
export const deleteCustom = (id) => write('tracks', customTracks().filter((t) => t.id !== id));

const finite = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);

export function bestFor(key) {
  const b = read('best.' + key, null);
  if (!b || !Number.isFinite(b.time)) return null;
  const frames = Array.isArray(b.frames) && b.frames.every((f) => finite(f, 14)) ? b.frames : null;
  return { time: b.time, splits: Array.isArray(b.splits) ? b.splits : [], frames, tape: Tape.valid(b.tape) ? b.tape : null };
}
export function saveBest(key, best) {
  // The time matters more than the ghost if storage is nearly full.
  if (!write('best.' + key, best)) { write('best.' + key, { ...best, frames: null }); memory['best.' + key] = best; }
}
