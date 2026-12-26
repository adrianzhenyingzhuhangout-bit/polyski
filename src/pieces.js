// Track data format: what a track is made of, and how untrusted data is cleaned.
// A track is an ordered chain of pieces. Each one starts where the last one ended,
// so there is always a connected run from the start gate to the finish.

const P = {
  steep: { label: 'Steepness', min: -15, max: 40, step: 1, unit: '°' },
  width: { label: 'Width', min: 6, max: 20, step: 1, unit: ' m' },
  len: { label: 'Length', min: 10, max: 120, step: 2, unit: ' m' },
};

export const PIECES = {
  straight: {
    label: 'Straight',
    params: { len: { ...P.len, def: 40 }, steep: { ...P.steep, def: 18 }, width: { ...P.width, def: 12 } },
    walls: false,
  },
  turn: {
    label: 'Turn',
    params: {
      dir: { label: 'Direction', choice: [[-1, 'Left'], [1, 'Right']], def: 1 },
      angle: { label: 'Angle', min: 15, max: 270, step: 5, def: 90, unit: '°' },
      radius: { label: 'Radius', min: 16, max: 80, step: 2, def: 36, unit: ' m' },
      bank: { label: 'Banking', min: 0, max: 50, step: 1, def: 20, unit: '°' },
      steep: { ...P.steep, def: 14 },
      width: { ...P.width, def: 12 },
    },
    walls: true,
  },
  jump: {
    label: 'Jump',
    params: {
      lip: { label: 'Ramp angle', min: -30, max: 35, step: 1, def: 12, unit: '°' },
      gap: { label: 'Gap', min: 4, max: 60, step: 1, def: 18, unit: ' m' },
      drop: { label: 'Landing drop', min: -5, max: 40, step: 1, def: 6, unit: ' m' },
      steep: { ...P.steep, label: 'Landing slope', def: 24 },
      width: { ...P.width, def: 14 },
    },
    walls: false,
  },
  bumps: {
    label: 'Rollers',
    params: {
      count: { label: 'Rollers', min: 1, max: 8, step: 1, def: 3 },
      height: { label: 'Height', min: 0.4, max: 3, step: 0.2, def: 1.2, unit: ' m' },
      steep: { ...P.steep, def: 16 },
      width: { ...P.width, def: 12 },
    },
    walls: false,
  },
  slalom: {
    label: 'Cone rows',
    params: {
      count: { label: 'Rows', min: 1, max: 12, step: 1, def: 6 },
      spacing: { label: 'Row spacing', min: 10, max: 50, step: 1, def: 20, unit: ' m' },
      steep: { ...P.steep, def: 16 },
      width: { ...P.width, def: 14 },
    },
    walls: true,
  },
  rocks: {
    label: 'Rock rows',
    params: {
      count: { label: 'Rows', min: 1, max: 10, step: 1, def: 4 },
      spacing: { label: 'Row spacing', min: 16, max: 50, step: 1, def: 30, unit: ' m' },
      steep: { ...P.steep, def: 14 },
      width: { ...P.width, def: 16 },
    },
    walls: true,
  },
  loop: {
    label: 'Loop',
    params: {
      dir: { label: 'Exit side', choice: [[-1, 'Left'], [1, 'Right']], def: 1 },
      radius: { label: 'Radius', min: 7, max: 14, step: 1, def: 8, unit: ' m' },
      steep: { ...P.steep, def: 12 },
      width: { ...P.width, min: 6, max: 12, def: 10 },
    },
    walls: true,
  },
  checkpoint: {
    label: 'Checkpoint',
    params: { steep: { ...P.steep, def: 16 }, width: { ...P.width, def: 12 } },
    walls: false,
  },
};

export const THEMES = ['day', 'sunset', 'night'];
export const MAX_PIECES = 120;

// Cones and rocks placed by hand. Each belongs to a piece, so it moves with it:
// ['cone', metres along the piece, metres right of the middle] or ['rock', along, across, size].
// Rows of cones and rocks have no list until something in them is moved; an empty list means none.
export const MAX_ITEMS = 300;
export const ROCK = { min: 0.5, max: 2, def: 1 };
export const hasRows = (piece) => piece.type === 'slalom' || piece.type === 'rocks';

export function cleanItem(raw) {
  if (!Array.isArray(raw) || (raw[0] !== 'cone' && raw[0] !== 'rock')) return null;
  const num = (v, lo, hi) => (Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100 : null);
  const at = num(raw[1], 0, 700), x = num(raw[2], -10, 10);
  if (at === null || x === null) return null;
  return raw[0] === 'cone' ? ['cone', at, x] : ['rock', at, x, num(raw[3], ROCK.min, ROCK.max) ?? ROCK.def];
}

export function makePiece(type, over = {}) {
  const def = PIECES[type];
  const p = { type };
  for (const k in def.params) p[k] = def.params[k].def;
  p.walls = def.walls;
  p.ice = false;
  return cleanPiece({ ...p, ...over });
}

function cleanPiece(raw) {
  if (!raw || !Object.hasOwn(PIECES, raw.type)) return null;
  const def = PIECES[raw.type];
  const out = { type: raw.type };
  for (const k in def.params) {
    const d = def.params[k];
    const v = Number(raw[k]);
    if (d.choice) out[k] = d.choice.some(([c]) => c === v) ? v : d.def;
    else out[k] = Number.isFinite(v) ? Math.min(d.max, Math.max(d.min, v)) : d.def;
  }
  out.walls = typeof raw.walls === 'boolean' ? raw.walls : def.walls;
  out.ice = raw.ice === true;
  if (Array.isArray(raw.items)) {
    const items = raw.items.slice(0, MAX_ITEMS).map(cleanItem).filter(Boolean);
    if (items.length || hasRows(out)) out.items = items;
  }
  return out;
}

// Accepts anything (saved data, pasted codes) and returns a safe track, or null.
export function cleanTrack(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.pieces)) return null;
  const pieces = raw.pieces.slice(0, MAX_PIECES).map(cleanPiece).filter(Boolean);
  let left = MAX_ITEMS;
  for (const p of pieces) if (p.items) { p.items = p.items.slice(0, left); left -= p.items.length; }
  return {
    id: typeof raw.id === 'string' ? raw.id.slice(0, 40) : newId(),
    name: (typeof raw.name === 'string' ? raw.name.trim().slice(0, 28) : '') || 'Untitled level',
    theme: THEMES.includes(raw.theme) ? raw.theme : 'day',
    grade: ['green', 'blue', 'red', 'black'].includes(raw.grade) ? raw.grade : 'custom',
    pieces,
  };
}

export const newId = () => 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);

// Share codes: base64url JSON of only the fields that differ from the defaults.
const PREFIX = 'POLYSKI1.';

export function encodeTrack(track) {
  const pieces = track.pieces.map((p) => {
    const base = makePiece(p.type);
    const o = { type: p.type };
    for (const k in base) if (p[k] !== base[k]) o[k] = p[k];
    if (p.items) o.items = p.items;
    return o;
  });
  const bytes = new TextEncoder().encode(JSON.stringify({ name: track.name, theme: track.theme, pieces }));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return PREFIX + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeTrack(code) {
  try {
    const s = code.replace(/\s+/g, '');
    if (!s.startsWith(PREFIX) || s.length > 60000) return null;
    const bin = atob(s.slice(PREFIX.length).replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const raw = JSON.parse(new TextDecoder().decode(bytes));
    return cleanTrack({ ...raw, id: newId(), grade: 'custom' });
  } catch {
    return null;
  }
}

// Raise this when handling or piece shapes change enough that old times and ghosts are not comparable,
// or when a recorded run would no longer play back the same way.
const RULES = 4;

// Changes whenever the shape of the run changes, so old best times do not carry over.
export function trackKey(track) {
  return track.id + '-' + hash(RULES + JSON.stringify(track.pieces));
}

export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
