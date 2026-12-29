// Track data format: what a track is made of, and how untrusted data is cleaned.
// A track is an ordered chain of pieces. Each one starts where the last one ended,
// so there is always a connected run from the start gate to the finish.

const P = {
  steep: { label: 'Steepness', min: -15, max: 40, step: 1, unit: '°' },
  width: { label: 'Width', min: 3, max: 20, step: 1, unit: ' m' },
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
  loop: {
    label: 'Loop',
    params: {
      dir: { label: 'Exit side', choice: [[-1, 'Left'], [1, 'Right']], def: 1 },
      radius: { label: 'Radius', min: 7, max: 14, step: 1, def: 8, unit: ' m' },
      steep: { ...P.steep, def: 12 },
      width: { ...P.width, max: 12, def: 10 },
    },
    walls: true,
  },
  checkpoint: {
    label: 'Checkpoint',
    params: { steep: { ...P.steep, def: 16 }, width: { ...P.width, def: 12 } },
    walls: false,
  },
};

// How the run curves from side to side, as the slope at its edges: above 0 the sides are raised, like a
// half-pipe, and below 0 they are lowered, so that the middle is highest. Only stored when not flat.
export const CURVE = { label: 'Sides', min: -45, max: 45, step: 1, def: 0, unit: '\u00b0' };

export const THEMES = ['day', 'sunset', 'night'];
export const MAX_PIECES = 120;

// Things placed by hand. Each belongs to a piece, so it moves with it. In metres:
//   ['cone', along, across]
//   ['rock', along, across, size]
//   ['tree', along, across, size]
//   ['sign', along, across, size, turned, text] turned 0 faces whoever comes down the run
//   ['bear', along, across, size, speed, round, stops] walks from there to each stop in turn, then back
//     the way it came, or straight to where it began if round is 1. Stops are [along, across] from
//     where it stands, so a path moves with its bear, and may run on into the pieces around it.
//   ['ramp', along, across, height, length, width, turned, tilt] in degrees: turned 0 rises down the
//     run, ready to jump from, and 180 falls down the run, ready to land on. Tilt leans the lip over
//     to the right, to roll whoever jumps from it.
// "along" is measured from the start of the piece and "across" from its middle, to the right.
// The start may hold all but ramps, and the start and finish may be painted on.
export const MAX_ITEMS = 300;
export const ROCK = { min: 0.5, max: 2, def: 1 };
export const TREE = { min: 0.5, max: 1.6, def: 0.9 };
export const RAMP = {
  height: { label: 'Height', min: 0.4, max: 5, step: 0.1, def: 1.8, unit: ' m' },
  length: { label: 'Length', min: 3, max: 24, step: 0.5, def: 10, unit: ' m' },
  width: { label: 'Width', min: 2, max: 20, step: 0.5, def: 5, unit: ' m' },
  turned: { label: 'Rotation', min: -180, max: 180, step: 5, def: 0, unit: '\u00b0' },
  tilt: { label: 'Side tilt', min: -45, max: 45, step: 1, def: 0, unit: '\u00b0' },
};
export const SIGN = {
  size: { label: 'Size', min: 0.6, max: 2.5, step: 0.1, def: 1 },
  turned: { label: 'Rotation', min: -180, max: 180, step: 5, def: 0, unit: '\u00b0' },
};
export const BEAR = {
  size: { label: 'Size', min: 0.6, max: 2, step: 0.1, def: 1 },
  speed: { label: 'Speed', min: 0, max: 40, step: 1, def: 9, unit: ' km/h' },
};
export const MAX_BEARS = 20;
export const MAX_STOPS = 12; // on the path of one bear
export const MAX_SIGNS = 40;
export const MAX_TEXT = 80; // letters on a sign
export const CLEAR = 7; // metres kept free where the skier stands at the start

// Line breaks stay. Other control characters go, and so do the ones that turn text around.
function cleanText(raw) {
  if (typeof raw !== 'string') return '';
  return [...raw.slice(0, MAX_TEXT * 4).replace(/\r\n?/g, '\n').replace(/(?!\n)\p{Cc}|\p{Cs}|[\u202a-\u202e\u2066-\u2069]/gu, '')].slice(0, MAX_TEXT).join('');
}

export function cleanItem(raw) {
  if (!Array.isArray(raw)) return null;
  const num = (v, lo, hi) => (Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100 : null);
  const at = num(raw[1], 0, 700), x = num(raw[2], -10, 10);
  if (at === null || x === null) return null;
  if (raw[0] === 'cone') return ['cone', at, x];
  if (raw[0] === 'rock') return ['rock', at, x, num(raw[3], ROCK.min, ROCK.max) ?? ROCK.def];
  if (raw[0] === 'tree') return ['tree', at, x, num(raw[3], TREE.min, TREE.max) ?? TREE.def];
  if (raw[0] === 'sign') return ['sign', at, x, ...Object.values(SIGN).map((d, i) => num(raw[3 + i], d.min, d.max) ?? d.def), cleanText(raw[5])];
  if (raw[0] === 'bear') {
    const stops = (Array.isArray(raw[6]) ? raw[6] : []).slice(0, MAX_STOPS)
      .map((o) => (Array.isArray(o) ? [num(o[0], -90, 90), num(o[1], -20, 20)] : [null])).filter((o) => !o.includes(null));
    return ['bear', at, x, ...Object.values(BEAR).map((d, i) => num(raw[3 + i], d.min, d.max) ?? d.def), raw[5] === 1 ? 1 : 0, stops];
  }
  if (raw[0] === 'ramp') return ['ramp', at, x, ...Object.values(RAMP).map((d, i) => num(raw[3 + i], d.min, d.max) ?? d.def)];
  return null;
}

// What the run is covered with. Each piece is all one of these, and the other two can be painted on it:
// the first of them is stored as `paint` and the second as `paint2`.
export const SNOW_ON = 0, ICE_ON = 1, SOIL_ON = 2;
const OTHERS = [[ICE_ON, SOIL_ON], [SNOW_ON, SOIL_ON], [SNOW_ON, ICE_ON]];
export const groundOf = (o) => (o.ice ? ICE_ON : o.soil ? SOIL_ON : SNOW_ON);
export const groundIn = (base, cell) => (cell ? OTHERS[base][cell - 1] : base); // what a painted cell stands for
export const cellFor = (base, ground) => OTHERS[base].indexOf(ground) + 1; // and the other way round

// Paint is a grid of half-metre cells over each piece, 40 to a row: 0 where there is none, 1 or 2. Both
// kinds are stored as the lengths of the stretches that do not have it and that do, in turn.
export const PAINT = { cols: 40, rows: 1400, cell: 0.5 };
export const MAX_PAINT = 9000; // numbers in a level

export function packPaint(mask, cell = 1) {
  const out = [];
  let now = false, from = 0;
  for (let i = 0; i < mask.length; i++) if ((mask[i] === cell) !== now) { out.push(i - from); from = i; now = !now; }
  if (now) out.push(mask.length - from);
  return out;
}

export function unpackPaint(...kinds) {
  const mask = new Uint8Array(PAINT.cols * PAINT.rows);
  kinds.forEach((runs, c) => {
    let i = 0;
    runs?.forEach((n, k) => { if (k % 2) mask.fill(c + 1, i, i + n); i += n; });
  });
  return mask;
}

function cleanPaint(raw) {
  if (!Array.isArray(raw) || !raw.length || raw.length % 2 || raw.length > MAX_PAINT) return null;
  if (!raw.every((n, i) => Number.isInteger(n) && (n > 0 || (i === 0 && n === 0)))) return null;
  return raw.reduce((a, n) => a + n, 0) <= PAINT.cols * PAINT.rows ? raw.slice() : null;
}

// Moguls are heights on a grid of whole metres over each piece, 21 across. Written as text: a letter
// is a height, from A for one step to z for 52, and a number is that many flat spots in a row.
export const SNOW = { cols: 21, rows: 700, step: 0.04, most: 52 };
export const MAX_SNOW = 20000; // characters in a level
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export function packMoguls(heights) {
  let out = '';
  let flat = 0;
  for (const h of heights) {
    if (!h) { flat++; continue; }
    out += (flat || '') + LETTERS[Math.min(SNOW.most, h) - 1];
    flat = 0;
  }
  return out;
}

export function unpackMoguls(text) {
  const out = new Uint8Array(SNOW.cols * SNOW.rows);
  let i = 0;
  for (const [t] of text.matchAll(/\d+|[A-Za-z]/g)) {
    if (/\d/.test(t)) i += Number(t);
    else out[i++] = LETTERS.indexOf(t) + 1; // past the end is ignored
  }
  return out;
}

const cleanMoguls = (raw) => (typeof raw === 'string' && raw && raw.length <= MAX_SNOW && /^[\dA-Za-z]+$/.test(raw) ? packMoguls(unpackMoguls(raw)) : '');

// The items, moguls and paint of a piece, or of the start or finish. Leaves out whatever is empty.
function cleanLoad(raw, out, kinds) {
  const items = (Array.isArray(raw?.items) ? raw.items : []).slice(0, MAX_ITEMS).map(cleanItem).filter((o) => o && kinds.includes(o[0]));
  if (items.length) out.items = items;
  for (const k of ['paint', 'paint2']) {
    const paint = cleanPaint(raw?.[k]);
    if (paint) out[k] = paint;
  }
  const moguls = kinds.length ? cleanMoguls(raw?.moguls) : '';
  if (moguls) out.moguls = moguls;
  return out;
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
  if (raw.soil === true && !out.ice) out.soil = true; // only there when it is, so older levels stay just as they were
  const curve = Math.round(Math.min(CURVE.max, Math.max(CURVE.min, Number(raw.curve) || 0)));
  if (curve) out.curve = curve;
  if ((raw.type === 'turn' || raw.type === 'jump') && raw.signs === false) out.signs = false; // these have signs unless told not to
  return cleanLoad(raw, out, raw.type === 'straight' ? ['cone', 'rock', 'tree', 'sign', 'bear', 'ramp'] : ['cone', 'rock', 'tree', 'sign', 'bear']);
}

// ---- Rows from older levels ----
// Levels used to have pieces that came with rows of cones or rocks. They are now plain straights
// of the same shape, with every cone and rock in the same place, each free to be moved.

const ROWS = {
  slalom: { count: [1, 12, 6], spacing: [10, 50, 20], steep: [-15, 40, 16], width: [6, 20, 14] },
  rocks: { count: [1, 10, 4], spacing: [16, 50, 30], steep: [-15, 40, 14], width: [6, 20, 16] },
};
const isRows = (p) => !!p && Object.hasOwn(ROWS, p.type);

export function rowsPiece(raw) {
  const out = { type: raw.type };
  for (const [k, [min, max, def]] of Object.entries(ROWS[raw.type])) {
    const v = Number(raw[k]);
    out[k] = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
  }
  out.walls = typeof raw.walls === 'boolean' ? raw.walls : true;
  out.ice = raw.ice === true;
  if (Array.isArray(raw.items)) out.items = raw.items.slice(0, MAX_ITEMS).map(cleanItem).filter(Boolean);
  return out;
}

// id is the piece's place in the level, which decides how its rocks were scattered.
export function fromRows(p, id) {
  let items = p.items;
  if (!items) {
    items = [];
    const edge = p.width / 2 - 1.6;
    let lane = 0;
    for (let i = 0; i < p.count; i++) {
      const at = Math.round((i + 0.75) * p.spacing);
      if (p.type === 'slalom') {
        const fence = Math.min(5, Math.floor(p.width / 2 - 1));
        for (let c = 0; c < fence; c++) items.push(['cone', at, (i % 2 ? 1 : -1) * (0.1 + c)]);
        continue;
      }
      const rand = (k) => { const v = Math.sin((id + 1) * 127.1 + i * 311.7 + k * 74.7) * 43758.5; return v - Math.floor(v); };
      lane = Math.max(-edge + 1, Math.min(edge - 1, lane + (rand(0) - 0.5) * p.spacing * 0.17));
      for (let k = 0; k < 3; k++) {
        const size = 0.7 + rand(k + 1) * 0.7;
        const side = k === 0 ? (rand(9) < 0.5 ? -1 : 1) : k === 1 ? -1 : 1;
        const x = lane + side * (1.5 + size + rand(k + 4) * 3.4);
        const near = items.at(-1);
        if (Math.abs(x) > edge + 0.6 || (near && near[1] === at && Math.abs(near[2] - x) < size + near[3])) continue;
        items.push(['rock', at, x, size]);
      }
    }
  }
  // Long ones become several straights in a row.
  const total = Math.round((p.count + 0.5) * p.spacing);
  const parts = Math.ceil(total / PIECES.straight.params.len.max);
  return Array.from({ length: parts }, (_, i) => {
    const from = Math.round((total * i) / parts), to = Math.round((total * (i + 1)) / parts);
    const o = { type: 'straight', len: to - from, steep: p.steep, width: p.width, walls: p.walls, ice: p.ice };
    const mine = items.filter((it) => it[1] >= from && it[1] < to).map((it) => [it[0], it[1] - from, ...it.slice(2)]);
    if (mine.length) o.items = mine;
    return o;
  });
}

// Difficulty, as on the signs at a ski resort. Levels shared before double black was added had red
// and black in place of the last two.
export const GRADES = { green: 'Green', blue: 'Blue', single: 'Single black', double: 'Double black' };
export function cleanGrade(grade) {
  const now = { red: 'single', black: 'double' }[grade] || grade;
  return typeof now === 'string' && Object.hasOwn(GRADES, now) ? now : 'custom';
}

// Accepts anything (saved data, pasted codes) and returns a safe track, or null.
export function cleanTrack(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.pieces)) return null;
  const pieces = raw.pieces.slice(0, MAX_PIECES * 2).map((p) => (isRows(p) ? rowsPiece(p) : cleanPiece(p))).filter(Boolean)
    .flatMap((p, id) => (isRows(p) ? fromRows(p, id).map(cleanPiece) : p)).slice(0, MAX_PIECES * 2);
  const start = cleanLoad(raw.start, {}, ['cone', 'rock', 'tree', 'sign', 'bear']);
  if (start.items) start.items = start.items.filter((o) => o[1] >= CLEAR);
  const finish = cleanLoad(raw.finish, {}, []);
  let left = MAX_ITEMS;
  let paint = MAX_PAINT;
  let snow = MAX_SNOW;
  let boards = MAX_SIGNS;
  let bears = MAX_BEARS;
  for (const p of [start, ...pieces, finish]) {
    if (p.items) { p.items = p.items.filter((o) => (o[0] !== 'sign' || boards-- > 0) && (o[0] !== 'bear' || bears-- > 0)).slice(0, left); left -= p.items.length; if (!p.items.length) delete p.items; }
    for (const k of ['paint', 'paint2']) if (p[k] && (paint -= p[k].length) < 0) delete p[k];
    if (p.moguls && (snow -= p.moguls.length) < 0) delete p.moguls;
  }
  return {
    id: typeof raw.id === 'string' ? raw.id.slice(0, 40) : newId(),
    name: (typeof raw.name === 'string' ? raw.name.trim().slice(0, 28) : '') || 'Untitled level',
    theme: THEMES.includes(raw.theme) ? raw.theme : 'day',
    grade: cleanGrade(raw.grade),
    pieces,
    ...(Object.keys(start).length && { start }),
    ...(Object.keys(finish).length && { finish }),
  };
}

// The piece with this number, or the start (-1) or finish (one past the last piece).
export function partOf(track, id) {
  if (id < 0) return (track.start ??= {});
  return id === track.pieces.length ? (track.finish ??= {}) : track.pieces[id];
}

export const newId = () => 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);

// Share codes: base64url JSON of only the fields that differ from the defaults.
const PREFIX = 'POLYSKI1.';

const ends = ({ start, finish }) => ({
  ...(start?.items || start?.paint || start?.paint2 || start?.moguls ? { start } : {}), ...(finish?.paint || finish?.paint2 ? { finish } : {}),
});

export function encodeTrack(track) {
  const pieces = track.pieces.map((p) => {
    const base = makePiece(p.type);
    const o = { type: p.type };
    for (const k in base) if (p[k] !== base[k]) o[k] = p[k];
    if (p.soil) o.soil = true;
    if (p.curve) o.curve = p.curve;
    if (p.signs === false) o.signs = false;
    if (p.items) o.items = p.items;
    if (p.paint) o.paint = p.paint;
    if (p.paint2) o.paint2 = p.paint2;
    if (p.moguls) o.moguls = p.moguls;
    return o;
  });
  const bytes = new TextEncoder().encode(JSON.stringify({ name: track.name, theme: track.theme, pieces, ...ends(track) }));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return PREFIX + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeTrack(code) {
  try {
    const s = code.replace(/\s+/g, '');
    if (!s.startsWith(PREFIX) || s.length > 120000) return null;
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
const RULES = 9;

// Changes whenever the shape of the run changes, so old best times do not carry over.
export function trackKey(track) {
  if (track.key) return track.id + '-' + track.key;
  // In one set order, whichever was put on the piece first. Turn and jump signs, and what is written on the
  // others, change nothing about the skiing.
  const tidy = ({ items, paint, paint2, moguls, signs, curve, ...rest }) => ({ ...rest, items: items?.map((o) => (o[0] === 'sign' ? o.slice(0, 5) : o)), paint, moguls, paint2, curve });
  const { start, finish } = ends(track);
  const extra = JSON.stringify({ start: start && tidy(start), finish: finish && tidy(finish) });
  return track.id + '-' + shapeKey(track.pieces.map(tidy), extra === '{}' ? '' : extra);
}
export const shapeKey = (pieces, extra = '') => hash(RULES + JSON.stringify(pieces) + extra);

export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
