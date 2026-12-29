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

// `touch` stays null, and goes by the device each time, until someone picks for themselves.
export const settings = { sound: true, volume: 1, music: null, levelMusic: false, ghost: true, high: true, blur: true, first: false, touch: null, ...read('settings', {}) };

// Whether this is a phone or a tablet, not a computer that happens to have a touch screen as well.
export function handheld(nav = globalThis.navigator ?? {}, coarse = !!globalThis.matchMedia?.('(pointer: coarse)').matches) {
  const ua = nav.userAgent ?? '';
  if (nav.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  if (/Macintosh/.test(ua)) return nav.maxTouchPoints > 1; // an iPad calls itself a Mac, and no Mac has a touch screen
  return coarse && nav.maxTouchPoints > 0;
}
export const touchOn = () => settings.touch ?? handheld();
if (!(settings.volume >= 0 && settings.volume <= 1)) settings.volume = 1;
if (!(typeof settings.music === 'number' && settings.music >= 0 && settings.music <= 1)) settings.music = settings.volume; // there was one volume for both
export const saveSettings = () => write('settings', settings);

export const customTracks = () => [].concat(read('tracks', [])).map(cleanTrack).filter(Boolean);
export function saveCustom(track) {
  const list = customTracks();
  const i = list.findIndex((t) => t.id === track.id);
  if (i >= 0) list[i] = track; else list.push(track);
  return write('tracks', JSON.parse(JSON.stringify(list)));
}
export const deleteCustom = (id) => write('tracks', customTracks().filter((t) => t.id !== id));

// How long levels take the bot, or null for never. The number goes up when the bot changes.
const TIMES = 'times.3';
const MOST_TIMES = 400;
export function timeFor(key) {
  const t = read(TIMES, {})?.[key];
  return t === null || Number.isFinite(t) ? t : undefined;
}
export function keepTime(key, seconds) {
  const all = Object.entries({ ...read(TIMES, {}), [key]: seconds });
  write(TIMES, Object.fromEntries(all.slice(-MOST_TIMES)));
}

const finite = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);

export function bestFor(key) {
  const b = read('best.' + key, null);
  if (!b || !Number.isFinite(b.time)) return null;
  const frames = Array.isArray(b.frames) && b.frames.every((f) => finite(f, 14)) ? b.frames : null;
  const splits = finite(b.splits, b.splits?.length) ? b.splits : [];
  const speeds = finite(b.speeds, splits.length) ? b.speeds : speedsFrom(frames, splits);
  return { time: b.time, splits, speeds, frames, tape: Tape.valid(b.tape) ? b.tape : null, rules: Number.isInteger(b.rules) ? b.rules : b.edges === true ? 1 : 0 };
}
// Best runs saved before speeds were kept still have the ghost, which shows how fast it was moving.
function speedsFrom(frames, splits) {
  const gap = 8 / 120; // seconds between ghost frames
  if (!frames || frames.length < 3) return [];
  return splits.map((t) => {
    const i = Math.min(frames.length - 2, Math.max(1, Math.round(t / gap) - 1));
    const a = frames[i - 1], b = frames[i + 1];
    return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (2 * gap);
  });
}

// For a recorded run that no longer gets to the finish, because the game has changed. The time stands.
export function dropTape(key) {
  const b = read('best.' + key, null);
  if (b) write('best.' + key, { ...b, tape: null });
}

export function saveBest(key, best) {
  // The time matters more than the ghost if storage is nearly full.
  if (!write('best.' + key, best)) { write('best.' + key, { ...best, frames: null }); memory['best.' + key] = best; }
}
