// Turns a track (a list of pieces) into a 3D course: a ribbon sampled every metre,
// plus the queries the physics needs. No rendering in here.
import { Vector3 } from '../vendor/three.module.min.js';
import { CLEAR, ICE_ON, PAINT, SNOW, SOIL_ON, groundIn, groundOf, unpackMoguls, unpackPaint } from './pieces.js';

const RAD = Math.PI / 180;
export const WALL_H = 1.1;
export const SLAB = 1.2;
// What is drawn is what is solid. All of this is in metres.
export const LINE = 1.2; // metres on from the finish gate that the line takes up
export const EDGE = 0.4; // how far the board goes on past the width of its piece
export const BOARD = SLAB + 0.15; // from the top of the snow to the underside
export const WALL_W = 0.28; // walls stand on the outermost part of the width
export const CAP = WALL_H + 0.14; // the top of the snow on a wall
const CELL = 8;
const ROOM = 1.6; // how far beside the run it can still be found
const cellKey = (x, z) => (x + 4096) * 8192 + (z + 4096);

// Box filter with a window that shrinks at the ends of a run.
function smooth(a, half) {
  const n = a.length;
  const sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + a[i];
  return a.map((_, i) => {
    const lo = Math.max(0, i - half);
    const hi = Math.min(n - 1, i + half);
    return (sum[hi + 1] - sum[lo]) / (hi - lo + 1);
  });
}
const smooth2 = (a, half) => smooth(smooth(a, Math.ceil(half / 2)), Math.floor(half / 2));

// Shrinks a ramp that is too big for where it stands, and keeps it on the straights there, len metres long.
function fitRamp(m, x, [h, l, w, turned, tilt = 0], len, width) {
  const a = turned * RAD;
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const k = Math.min(1, len / (c * l + s * w), width / (s * l + c * w));
  const reach = (k * (c * l + s * w)) / 2, side = (k * (s * l + c * w)) / 2; // half its size along and across
  // How far one side of a tilted lip is above the middle. The low side never goes under the snow.
  const e = Math.sign(tilt) * Math.min(3, Math.tan(Math.abs(tilt) * RAD) * w * k * 0.5);
  return {
    h: Math.max(h * k, Math.abs(e)), e, l: l * k, w: w * k, cos: Math.cos(a), sin: Math.sin(a), reach, side,
    m: Math.max(reach, Math.min(len - reach, m)), x: Math.max(side - width / 2, Math.min(width / 2 - side, x)),
  };
}

// The smoothest way past every row of cones, rocks and ramps, with room to spare where there is any.
// Where a ramp leaves no way round, that is over the middle of it.
function route(rows) {
  let before = null;
  const steps = rows.map(({ at, w, row }) => {
    const gap = before && before[0] === at[0] ? Math.max(8, at[1] - before[1]) : 60;
    before = at;
    const spots = [];
    for (let x = 1 - w / 2; x <= w / 2 - 1; x += 0.25) {
      const room = Math.min(w / 2 - Math.abs(x) - 1.5, ...row.map((o) => Math.abs(o.x - x) - o.r));
      spots.push({ x, cost: (1.5 - Math.max(0, Math.min(1.5, room))) * 4 + x * x * 0.002, from: null });
    }
    return { gap, spots };
  });
  steps.forEach(({ gap, spots }, i) => {
    if (!i) return;
    for (const o of spots) {
      let best = Infinity;
      for (const b of steps[i - 1].spots) {
        const total = b.cost + (o.x - b.x) ** 2 / gap;
        if (total < best) { best = total; o.from = b; }
      }
      o.cost += best;
    }
  });
  const lanes = [];
  let o = steps.at(-1)?.spots.reduce((a, b) => (b.cost < a.cost ? b : a));
  for (let i = rows.length - 1; i >= 0; i--, o = o.from) lanes.unshift({ at: rows[i].at, x: o.x });
  return lanes;
}

// How high a ramp is at a spot on it, along and across the ramp itself.
export const rampTop = (o, l, q) => (l / o.l) ** 2 * (o.h - (o.e * q * 2) / o.w);
const tilt = (n, top, t, r) => n.addScaledVector(t, -top.along).addScaledVector(r, -top.across).normalize();

function layout(track) {
  const runs = [{ raw: [], gap: 0, drop: 0 }];
  const gates = [];
  const cones = [];
  const rocks = [];
  const trees = [];
  const signs = [];
  const bears = [];
  const ramps = [];
  const later = []; // what to put down once all the pieces are there
  const rows = []; // things placed close together, which the skier on the menu passes in one go
  const spots = []; // for each piece, where each metre of it ended up
  let turnsOver = 0; // full pitch rotations made by loops so far
  const add = (n, piece, p, fn) => {
    const run = runs[runs.length - 1];
    n = Math.max(2, Math.round(n));
    const spot = (spots[piece] ??= []);
    for (let i = 0; i < n; i++) {
      spot.push([runs.length - 1, run.raw.length]);
      run.raw.push({
        m: spot.length - 1, k: 0, pitch: 0, detail: 0, bank: 0, lat: 0, curve: Math.tan((p.curve || 0) * RAD) / p.width, w: p.width, wall: !!p.walls, ice: !!p.ice, soil: !!p.soil && !p.ice, piece, kerb: false, guide: false,
        ...fn(i, n),
      });
    }
  };
  const here = () => [runs.length - 1, runs[runs.length - 1].raw.length];
  const slope = (deg) => -deg * RAD + turnsOver;

  // Things put down by hand. One past the end of a shortened piece waits there unused.
  const placed = (p, id) => {
    const here = [];
    // Ramps can stand across the joint of one straight and the next.
    const plain = (i) => track.pieces[i]?.type === 'straight';
    let lo = id, hi = id;
    while (plain(id) && plain(lo - 1)) lo--;
    while (plain(id) && plain(hi + 1)) hi++;
    const span = (a, b) => { let n = 0; for (let i = a; i < b; i++) n += spots[i].length; return n; };
    const before = span(lo, id), len = span(lo, hi + 1);
    const metre = (m) => [spots[id][0][0], spots[id][0][1] + Math.max(-before, Math.min(len - before - 1, Math.floor(m)))];
    p.items.forEach(([kind, m, across, ...size], k) => {
      if (kind === 'ramp') {
        let o = fitRamp(m + before, across, size, len, p.width);
        // No wider than the narrowest straight it stands on
        let width = p.width;
        for (let i = lo, from = 0; i <= hi; from += spots[i++].length) {
          if (from < o.m + o.reach - 0.01 && from + spots[i].length > o.m - o.reach + 0.01) width = Math.min(width, track.pieces[i].width);
        }
        if (width < p.width) o = fitRamp(m + before, across, size, len, width);
        o.m -= before;
        ramps.push({ ...o, at: metre(o.m), f: o.m - Math.floor(o.m), piece: id, k, room: len });
        for (const along of [-1, 0, 1]) here.push({ m: Math.max(-before, Math.min(len - before - 1, o.m + along * o.reach)), x: o.x, r: o.side });
        return;
      }
      const at = spots[id][Math.floor(m)];
      if (!at) return;
      const x = Math.max(0.5 - p.width / 2, Math.min(p.width / 2 - 0.5, across));
      const o = { at, x, piece: id, k, f: m % 1, m };
      if (kind === 'bear') { // never in the same place for long, so the skier on the menu looks out for them itself
        bears.push(Object.assign(o, { size: size[0], speed: size[1] / 3.6, round: size[2] === 1, stops: size[3] }));
        return;
      }
      if (kind === 'cone') cones.push(o);
      else if (kind === 'tree') trees.push(Object.assign(o, { size: size[0], turn: k * 2.4 }));
      else if (kind === 'sign') signs.push(Object.assign(o, { size: size[0], turn: size[1], text: size[2] }));
      else rocks.push(Object.assign(o, { size: size[0], turn: k * 2.4 }));
      here.push({ m, x, r: kind === 'cone' ? 0.3 : kind === 'sign' ? 0.5 : size[0] * (kind === 'tree' ? 0.6 : 0.95) });
    });
    here.sort((a, b) => a.m - b.m);
    for (let i = 0, j; i < here.length; i = j) {
      for (j = i + 1; j < here.length && here[j].m - here[j - 1].m < 3; j++);
      const row = here.slice(i, j);
      rows.push({ at: metre(row[Math.floor(row.length / 2)].m), w: p.width, row });
    }
  };

  add(16, -1, { width: 12, walls: true }, () => ({ pitch: slope(8) }));
  if (track.start?.items) placed({ ...track.start, width: 12 }, -1);

  track.pieces.forEach((p, id) => {
    const pitch = slope(p.steep);
    if (p.type === 'straight') add(p.len, id, p, () => ({ pitch }));
    else if (p.type === 'checkpoint') {
      add(6, id, p, () => ({ pitch }));
      gates.push({ type: 'checkpoint', at: here() });
      add(6, id, p, () => ({ pitch }));
    } else if (p.type === 'turn') {
      add(p.radius * p.angle * RAD, id, p, () => ({ pitch, k: p.dir / p.radius, bank: p.dir * p.bank * RAD, kerb: true }));
    } else if (p.type === 'jump') {
      add(16, id, p, () => ({ pitch: slope(-p.lip), kerb: true }));
      runs.push({ raw: [], gap: p.gap, drop: p.drop });
      add(44, id, p, (i) => ({ pitch, kerb: i < 6 }));
    } else if (p.type === 'bumps') {
      const wave = 14;
      add(p.count * wave, id, p, (i) => ({
        pitch, detail: Math.atan((Math.PI * p.height) / wave) * Math.sin((i / wave) * 2 * Math.PI),
      }));
    } else if (p.type === 'loop') {
      // Straight lead in and out, so banking from neighbouring turns does not twist the loop.
      const len = p.radius * 2 * Math.PI;
      add(14, id, p, () => ({ pitch }));
      add(len, id, p, (i, n) => ({
        pitch: pitch + (i / n) * 2 * Math.PI, lat: (p.dir * (p.width + 3)) / len, kerb: true, guide: true,
      }));
      turnsOver += 2 * Math.PI;
      add(14, id, p, () => ({ pitch: pitch + 2 * Math.PI }));
    }
    if (p.items) later.push([p, id]);
  });
  for (const [p, id] of later) placed(p, id);

  const end = { width: 14, walls: true };
  add(12, track.pieces.length, end, () => ({ pitch: slope(8) }));
  gates.push({ type: 'finish', at: here() });
  add(100, track.pieces.length, end, (i) => ({ pitch: slope(i < 25 ? 4 : 0) })); // room to stop
  return { runs, gates, cones, rocks, trees, signs, bears, ramps, lanes: route(rows) };
}

export function buildCourse(track) {
  const { runs: plan, gates, ...things } = layout(track);
  const samples = [];
  const runs = [];
  const pos = new Vector3(0, 0, 0);
  const dir = new Vector3();
  let yaw = 0;

  plan.forEach((run, ri) => {
    const { raw } = run;
    if (ri > 0) {
      pos.x += Math.sin(yaw) * run.gap;
      pos.z -= Math.cos(yaw) * run.gap;
      pos.y -= run.drop;
    }
    const k = smooth2(raw.map((r) => r.k), 7);
    const pitch = smooth2(raw.map((r) => r.pitch), 10);
    const bank = smooth2(raw.map((r) => r.bank), 15);
    const w = smooth2(raw.map((r) => r.w), 6);
    const lat = smooth2(raw.map((r) => r.lat), 6);
    const curve = track.pieces.some((p) => p.curve) ? smooth2(raw.map((r) => r.curve), 10) : null;
    const first = samples.length;
    raw.forEach((r, i) => {
      const th = pitch[i] + r.detail;
      const f = new Vector3(Math.sin(yaw), 0, -Math.cos(yaw));
      const r0 = new Vector3(Math.cos(yaw), 0, Math.sin(yaw));
      const t = f.clone().multiplyScalar(Math.cos(th));
      t.y = Math.sin(th);
      const n0 = f.clone().multiplyScalar(-Math.sin(th));
      n0.y = Math.cos(th);
      const n = n0.multiplyScalar(Math.cos(bank[i])).addScaledVector(r0, Math.sin(bank[i])).normalize();
      dir.copy(t).addScaledVector(r0, lat[i]).normalize();
      const right = dir.clone().cross(n).normalize();
      // Step along the average of neighbouring directions so surface and normals agree.
      if (i > 0) pos.addScaledVector(samples.at(-1).t, 0.5).addScaledVector(dir, 0.5);
      samples.push({
        p: pos.clone(), t: dir.clone(), n: right.clone().cross(dir).normalize(), r: right,
        w: w[i], wall: r.wall, ice: r.ice, soil: r.soil, kerb: r.kerb, guide: r.guide, piece: r.piece, m: r.m, run: ri, s: samples.length,
        curve: curve ? curve[i] : 0, bend: curve ? ((curve[i + 1] ?? curve[i]) - (curve[i - 1] ?? curve[i])) / 2 : 0, // see bedAt()
      });
      yaw += k[i];
    });
    pos.addScaledVector(dir, 0.5);
    runs.push({ first, last: samples.length - 1 });
  });

  return new Course(track, samples, runs, gates, things);
}

// Soil lies in low humps a few metres long, with clods on them, mostly flat with a bigger one here and
// there. This is how high all that is at a spot, in metres. It is there to be seen and felt, and does not
// change which way anyone goes.
const CLOD = 0.075, HUMP = 0.13;
const clod = (i, j) => { const v = Math.sin(i * 12.9898 + j * 78.233) * 43758.5; return CLOD * (v - Math.floor(v)) ** 2; };
function small(s, x) {
  const i = Math.floor(s), j = Math.floor(x), u = s - i, v = x - j;
  return (clod(i, j) * (1 - v) + clod(i, j + 1) * v) * (1 - u) + (clod(i + 1, j) * (1 - v) + clod(i + 1, j + 1) * v) * u;
}
export const clods = (s, x) => (HUMP / 4) * (2 + Math.sin(s * 1.9 + Math.sin(x * 0.7) * 1.3) + Math.sin(s * 1.13 + x * 1.37 + 2)) + small(s, x);
export const patchy = (s, x) => small(s, x) / CLOD; // the same clods from 0 to 1, for colouring it

export class Course {
  constructor(track, samples, runs, gates, { cones, rocks, trees, signs, bears, ramps, lanes }) {
    this.track = track;
    this.samples = samples;
    this.runs = runs;
    const index = ([run, i]) => Math.min(runs[run].first + i, runs[run].last);
    this.gates = gates.map((g) => ({ type: g.type, i: index(g.at), s: samples[index(g.at)] }));
    this.checkpoints = this.gates.filter((g) => g.type === 'checkpoint');
    this.finish = this.gates.at(-1);
    this.bars = Course.bars(this.finish.s);
    this.curved = samples.some((s) => s.curve);
    const place = (o) => {
      const s = samples[index(o.at)];
      const p = s.p.clone().addScaledVector(s.r, o.x).addScaledVector(s.t, o.f || 0);
      const bed = this.bedAt(s.s + (o.f || 0), o.x);
      if (bed) p.addScaledVector(s.n, bed.h);
      return { m: s.m, ...o, i: s.s, p, n: s.n, t: s.t, right: s.r };
    };
    this.ramps = ramps.map(place);
    this.rampsOn = new Map();
    for (const o of this.ramps) {
      o.s = o.i + o.f;
      const under = samples.slice(Math.max(0, Math.floor(o.s - o.reach)), Math.ceil(o.s + o.reach) + 1).map((s) => s.piece);
      for (const piece of new Set(under)) this.rampsOn.set(piece, [...(this.rampsOn.get(piece) || []), o]);
    }
    this.rise = Math.max(0, ...this.ramps.map((o) => o.h + Math.abs(o.e)));
    this.bumps = null; // moguls: a height for every metre along and across
    [track.start, ...track.pieces].forEach((p, i) => { if (p?.moguls) this.pile(i - 1, unpackMoguls(p.moguls)); });
    // Things stand on top of a ramp or mogul that is under them. None hang upside down in a loop.
    const stand = (o) => {
      const top = this.topAt(o.piece, o.i + o.f, o.x);
      if (!top) return o;
      const n = tilt(o.n.clone(), top, o.t, o.right);
      const t = o.t.clone().addScaledVector(n, -o.t.dot(n)).normalize();
      return { ...o, p: o.p.addScaledVector(o.n, top.h - (this.bedAt(o.i + o.f, o.x)?.h || 0)), n, t, right: t.clone().cross(n) };
    };
    const upright = (o) => o.n.y > 0;
    const put = (list) => list.map(place).filter(upright).map(stand);
    this.cones = put(cones);
    this.rocks = put(rocks).map((o) => ({ ...o, up: o.n, r: o.size * 0.95, h: o.size * 1.15, kind: 'rock' }));
    this.trees = put(trees).map((o) => ({ ...o, up: UP, r: o.size * 0.36, h: o.size * 7, kind: 'tree' }));
    // A sign's post is solid. Its board starts 2.2 m up, clear of anyone's head.
    this.signs = put(signs).map((o) => ({ ...o, up: UP, r: 0.12 * o.size, h: 2.2 + 1.5 * o.size, mid: 2.2 + 0.75 * o.size, kind: 'sign' }));
    this.solids = [...this.rocks, ...this.trees, ...this.signs];
    this.bears = bears.map(place).filter(upright).map((o) => this.walk(o));
    this.lanes = lanes.map(place);
    this.paint = new Map(); // painted cells by piece
    [track.start, ...track.pieces, track.finish].forEach((p, i) => { if (p?.paint || p?.paint2) this.paint.set(i - 1, unpackPaint(p.paint, p.paint2)); });
    this.gone = null; // metres of track that have been shot away, and what else has (see laser.js)
    this.barred = true; // the finish gate still stands
    this.grid = new Map();
    const v = new Vector3();
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      if (a.run !== b.run) continue;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const s of [a, b]) {
        for (const side of [-1, 1]) {
          const high = s.curve * (s.w / 2 + ROOM) ** 2;
          for (const h of [-SLAB - 0.8 + Math.min(0, high), 3 + Math.max(0, high)]) {
            v.copy(s.p).addScaledVector(s.r, side * (s.w / 2 + ROOM)).addScaledVector(s.n, h);
            x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x);
            z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z);
          }
        }
      }
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
          const key = cellKey(cx, cz);
          if (!this.grid.has(key)) this.grid.set(key, []);
          this.grid.get(key).push(i);
        }
      }
    }
  }

  // Works out the path of a bear. It keeps to the run it is on: not over gaps, up loops, through the
  // finish or onto the skier at the start.
  walk(o) {
    const { samples, runs, finish } = this;
    const home = o.i + o.f;
    const { first, last } = runs[samples[o.i].run];
    let lo = o.i, hi = o.i;
    while (lo > Math.max(first, CLEAR) && samples[lo - 1].n.y > 0.6) lo--;
    while (hi < Math.min(last - 1, finish.i - 3) && samples[hi + 1].n.y > 0.6) hi++;
    const path = [{ s: home, x: o.x }];
    for (const [along, across] of o.stops) {
      const s = Math.max(Math.min(lo, home), Math.min(Math.max(hi, home), home + along));
      const side = samples[Math.floor(s)].w / 2 - 0.8;
      path.push({ s, x: Math.max(-side, Math.min(side, o.x + across)) });
    }
    const way = o.round ? [...path, path[0]] : [...path, ...path.slice(0, -1).reverse()];
    const legs = way.slice(1).map((b, i) => ({ a: way[i], b, len: Math.hypot(b.s - way[i].s, b.x - way[i].x) })).filter((l) => l.len > 0.05);
    return { ...o, path, legs, round: o.round, total: legs.reduce((n, l) => n + l.len, 0) };
  }

  // Where a bear is at some moment of the run: on the snow at p, facing f. `aside` is how it is getting out of the
  // way, if it is: { x, up, v, way } (see shoo in physics.js).
  bearAt(o, time, out, aside = null) {
    let d = o.total ? (o.speed * time) % o.total : 0;
    let leg = o.legs[0];
    for (const l of o.legs) { leg = l; if (d <= l.len) break; d -= l.len; }
    const u = leg ? Math.min(1, d / leg.len) : 0;
    out.s = leg ? leg.a.s + (leg.b.s - leg.a.s) * u : o.path[0].s;
    out.x = leg ? leg.a.x + (leg.b.x - leg.a.x) * u : o.path[0].x;
    if (aside) out.x += aside.x;
    const { t, r } = this.spot(out.s, out.x, out);
    if (aside?.up) out.p.addScaledVector(out.n, aside.up);
    if (aside?.v > 0.4) out.f.copy(r).multiplyScalar(aside.way);
    else if (leg) out.f.copy(t).multiplyScalar((leg.b.s - leg.a.s) / leg.len).addScaledVector(r, (leg.b.x - leg.a.x) / leg.len);
    else out.f.copy(t).negate(); // facing whoever comes down
    out.f.addScaledVector(out.n, -out.f.dot(out.n)).normalize();
    return out;
  }

  // A place on top of the snow, s metres along the whole course and x to the right of its middle.
  spot(s, x, out) {
    const i = Math.max(0, Math.min(this.samples.length - 1, Math.floor(s)));
    const a = this.samples[i];
    const next = this.samples[i + 1];
    const b = next && next.run === a.run ? next : a;
    const u = s - i;
    const r = TMP.r.copy(a.r).lerp(b.r, u).normalize();
    out.n.copy(a.n).lerp(b.n, u).normalize();
    out.p.copy(a.p).lerp(b.p, b === a ? 0 : u).addScaledVector(r, x).addScaledVector(out.n, this.topAt(a.piece, s, x)?.h || 0);
    const t = TMP.c.copy(a.t).lerp(b.t, u).normalize();
    const bed = this.bedAt(s, x);
    if (bed) {
      tilt(out.n, bed, t, r);
      t.addScaledVector(out.n, -t.dot(out.n)).normalize();
      r.crossVectors(t, out.n);
    }
    return { t, r };
  }

  static hit() {
    return { i: -1, u: 0, x: 0, h: 0, over: 0, w: 0, wall: false, ice: false, soil: false, guide: false, lift: 0, ramp: false, block: null, depth: 0, n: new Vector3(), r: new Vector3(), t: new Vector3(), c: new Vector3(), flat: { n: new Vector3(), r: new Vector3(), t: new Vector3() } };
  }

  // Finds the piece of ribbon closest above or below a point. Returns false if there is none.
  // x is the sideways offset from the centre line, h the height above the surface. `over` is that height as
  // the walls go up, which is not quite the same where the run curves from side to side; `flat` is how the
  // run lies without that curve. It looks as far as
  // `margin` past the width. There is no snow beyond a wall, though: see inside() for that.
  query(p, out, margin = 0, lo = -1, hi = 3) {
    if (!this.nearest(p, out, margin, lo, hi + this.rise)) return false;
    const a = this.samples[out.i];
    const cell = this.paint.size && this.painted(a.piece, a.m + out.u, out.x);
    if (cell) {
      const ground = groundIn(groundOf(a), cell);
      out.ice = ground === ICE_ON;
      out.soil = ground === SOIL_ON;
    }
    if (this.rise) {
      const top = this.loadAt(a.piece, out.i + out.u, out.x);
      if (top) this.onTop(top, out);
      if (out.h > hi) { out.i = -1; return false; }
    }
    // Up on top of a wall
    if (out.wall && !out.ramp && !out.block && (this.curved ? out.over : out.h + out.lift) > CAP - 0.5 && Math.abs(Math.abs(out.x) - (out.w - WALL_W) / 2) <= WALL_W / 2) {
      out.h += out.lift - CAP;
      out.over = CAP + out.h;
      out.lift = CAP;
      out.ice = out.soil = false;
    }
    return true;
  }

  // The same for the bare ribbon, without the ramps, moguls and paint on it.
  nearest(p, out, margin, lo, hi) {
    const list = this.grid.get(cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL)));
    out.i = -1;
    out.lift = 0;
    out.ramp = false;
    out.block = null;
    if (!list) return false;
    let best = Infinity;
    for (const i of list) {
      if (this.gone !== null && this.gone.has(i)) continue;
      const a = this.samples[i];
      const b = this.samples[i + 1];
      const da = (p.x - a.p.x) * a.t.x + (p.y - a.p.y) * a.t.y + (p.z - a.p.z) * a.t.z;
      const db = (b.p.x - p.x) * b.t.x + (b.p.y - p.y) * b.t.y + (b.p.z - p.z) * b.t.z;
      if (da < 0 || db < 0 || da + db < 1e-6 || da + db > 4) continue;
      const u = da / (da + db);
      TMP.c.copy(a.p).lerp(b.p, u);
      TMP.n.copy(a.n).lerp(b.n, u).normalize();
      TMP.r.copy(a.r).lerp(b.r, u).normalize();
      TMP.d.copy(p).sub(TMP.c);
      const h = TMP.d.dot(TMP.n);
      const x = TMP.d.dot(TMP.r);
      const w = a.w + (b.w - a.w) * u;
      if (Math.abs(x) > w / 2 + margin) continue;
      const over = this.curved ? h - (a.curve + (b.curve - a.curve) * u) * x * x : h;
      if (over < lo || over > hi || Math.abs(over) >= best) continue;
      best = Math.abs(over);
      out.i = i; out.u = u; out.x = x; out.h = out.over = over; out.w = w; out.wall = a.wall; out.ice = a.ice; out.soil = a.soil; out.guide = a.guide;
      out.n.copy(TMP.n); out.r.copy(TMP.r); out.c.copy(TMP.c);
      out.t.copy(a.t).lerp(b.t, u).normalize();
    }
    if (out.i < 0) return false;
    out.flat.n.copy(out.n); out.flat.r.copy(out.r); out.flat.t.copy(out.t);
    const bed = this.bedAt(out.i + out.u, out.x);
    if (bed) {
      out.c.addScaledVector(out.r, out.x).addScaledVector(out.n, bed.h); // a spot on the snow, as in the middle of a flat run
      this.lean(bed, out);
    }
    return true;
  }

  // Which side of the wall this is on, for something close to it.
  static inside(hit) { return Math.abs(hit.x) < (hit.w - WALL_W) / 2; }

  // How deep something is in the wall across the back of the start, where the run begins, if it takes up
  // `room` metres. Below 0 anywhere else.
  static atBack(hit, room = 0) { return hit.h + hit.lift < WALL_H ? WALL_W + room - hit.i - hit.u : -1; }

  // The paint on a spot: 0 for none.
  painted(piece, m, x) {
    const mask = this.paint.get(piece);
    if (!mask) return 0;
    const col = Math.floor(x / PAINT.cell) + PAINT.cols / 2, row = Math.floor(m / PAINT.cell);
    return col >= 0 && col < PAINT.cols ? mask[row * PAINT.cols + col] || 0 : 0;
  }

  // The highest ramp over a spot: its height there, its slope along and across the run, and where on
  // it the spot is. Ramps start out flat and level, and curl up and tilt towards the lip.
  rampAt(piece, s, x) {
    let best = null;
    for (const o of this.rampsOn.get(piece) || []) {
      if (o.gone) continue;
      const dm = s - o.s, dx = x - o.x;
      const l = dm * o.cos + dx * o.sin + o.l / 2, q = dx * o.cos - dm * o.sin;
      if (l < 0 || l > o.l || Math.abs(q) > o.w / 2) continue;
      const h = rampTop(o, l, q);
      if (best && h <= best.h) continue;
      const up = (2 * h) / Math.max(l, 1e-6), over = (-2 * o.e * (l / o.l) ** 2) / o.w;
      best = { o, l, q, h, along: up * o.cos - over * o.sin, across: up * o.sin + over * o.cos };
    }
    return best;
  }

  // How far the run curves up or down at a spot, away from its middle, and its slope along and across there.
  // It is a parabola, so that its slope at the edges is what the piece asks for. Nothing on a flat run.
  bedAt(s, x) {
    if (!this.curved) return null;
    const i = Math.max(0, Math.min(this.samples.length - 1, Math.floor(s)));
    const a = this.samples[i], next = this.samples[i + 1];
    const b = next?.run === a.run ? next : a;
    const u = s - i, c = a.curve + (b.curve - a.curve) * u;
    if (!c && !a.bend && !b.bend) return null;
    return { h: c * x * x, along: (a.bend + (b.bend - a.bend) * u) * x * x, across: 2 * c * x };
  }

  // Everything there is on top of the middle of the run at a spot: its curve, and any ramp or mogul.
  topAt(piece, s, x) {
    const load = this.loadAt(piece, s, x), bed = this.bedAt(s, x);
    return load && bed ? { ...load, h: load.h + bed.h, along: load.along + bed.along, across: load.across + bed.across } : load || bed;
  }

  // Turns a hit the way the snow slopes there.
  lean(top, out) {
    TMP.n.copy(out.n);
    tilt(out.n, top, out.t, out.r);
    out.h *= out.n.dot(TMP.n);
    out.t.addScaledVector(out.n, -out.t.dot(out.n)).normalize();
    out.r.crossVectors(out.t, out.n);
  }

  // The ramp or mogul on top of the run at a spot, if there is one. s counts metres over the whole course.
  loadAt(piece, s, x) {
    const ramp = this.rampsOn.has(piece) ? this.rampAt(piece, s, x) : null;
    const bump = this.bumps && this.bumpAt(s, x);
    return bump && bump.h > (ramp?.h ?? 1e-4) ? bump : ramp;
  }

  // Heights in between the marks are smoothed, so moguls are round.
  bumpAt(s, x) {
    const { bumps } = this;
    const i = Math.round(s), c = Math.round(x);
    const f = s - i, g = x - c;
    const a = [(0.5 - f) ** 2 / 2, 0.75 - f * f, (0.5 + f) ** 2 / 2], da = [f - 0.5, -2 * f, f + 0.5];
    const b = [(0.5 - g) ** 2 / 2, 0.75 - g * g, (0.5 + g) ** 2 / 2], db = [g - 0.5, -2 * g, g + 0.5];
    let h = 0, along = 0, across = 0;
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 3; k++) {
        const col = c + k + 9;
        const v = col < 0 || col >= SNOW.cols ? 0 : bumps[(i + j - 1) * SNOW.cols + col] || 0;
        if (!v) continue;
        h += v * a[j] * b[k];
        along += v * da[j] * b[k];
        across += v * a[j] * db[k];
      }
    }
    return { o: null, h, along, across };
  }

  // Moguls keep clear of edges, walls, gaps, the finish, the skier at the start and the top of a loop.
  mayPile(i, x) {
    const a = this.samples[i];
    if (!a || a.piece === this.track.pieces.length || (a.piece < 0 && a.m < CLEAR + 2) || a.n.y < 0.3) return false;
    const { first, last } = this.runs[a.run];
    return i - first > 1 && last - i > 1 && Math.abs(x) <= a.w / 2 - (a.wall ? 2.45 : 2.05);
  }

  // Heaps a piece up from its saved heights.
  pile(piece, heights) {
    this.startPiling();
    for (const a of this.samples) {
      if (a.piece !== piece) continue;
      for (let c = 0; c < SNOW.cols; c++) {
        const h = heights[a.m * SNOW.cols + c];
        if (h && this.mayPile(a.s, c - 10)) this.bumps[a.s * SNOW.cols + c] = h * SNOW.step;
      }
    }
  }

  startPiling() {
    this.bumps ??= new Float32Array(this.samples.length * SNOW.cols);
    this.rise = Math.max(this.rise, SNOW.most * SNOW.step);
  }

  // The saved form of a piece's heights.
  heights(piece) {
    const out = [];
    for (const a of this.samples) {
      if (a.piece !== piece) continue;
      for (let c = 0; c < SNOW.cols; c++) out[a.m * SNOW.cols + c] = Math.min(SNOW.most, Math.round(this.bumps[a.s * SNOW.cols + c] / SNOW.step));
    }
    return out;
  }

  // Puts a point on top of a ramp or mogul, or finds the way out of the side of a ramp if it is inside.
  onTop(top, out) {
    const over = out.over - top.h;
    const { o } = top;
    if (o && over < -0.35) {
      const back = o.l - top.l, side = o.w / 2 - Math.abs(top.q);
      const s = Math.sign(top.q) || 1;
      const [a, b] = back < side ? [o.cos, o.sin] : [-o.sin * s, o.cos * s];
      out.block = new Vector3().addScaledVector(out.t, a).addScaledVector(out.r, b).normalize();
      out.depth = Math.min(back, side);
      return;
    }
    const bed = this.bedAt(out.i + out.u, out.x);
    if (bed) {
      out.n.copy(out.flat.n); out.t.copy(out.flat.t); out.r.copy(out.flat.r);
      top = { ...top, along: top.along + bed.along, across: top.across + bed.across };
    }
    out.h = over;
    this.lean(top, out);
    out.lift = top.h;
    out.ramp = !!o;
    if (o) out.ice = out.soil = false;
  }

  // Pieces that pass through another part of the run, for the editor to flag.
  overlaps() {
    const bad = new Set();
    const cells = new Map();
    this.samples.forEach((s, i) => {
      if (i % 3) return;
      const cx = Math.floor(s.p.x / 20);
      const cz = Math.floor(s.p.z / 20);
      for (let x = cx - 1; x <= cx + 1; x++) {
        for (let z = cz - 1; z <= cz + 1; z++) {
          for (const j of cells.get(cellKey(x, z)) || []) {
            const o = this.samples[j];
            if (i - j < 30 || o.piece === s.piece) continue;
            if (Math.hypot(s.p.x - o.p.x, s.p.z - o.p.z) < (s.w + o.w) / 2 && Math.abs(s.p.y - o.p.y) < 4.5) {
              bad.add(s.piece);
            }
          }
        }
      }
      const key = cellKey(cx, cz);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(i);
    });
    return bad;
  }

  // Where a skier starts from: the gate, a checkpoint, or any piece (editor test runs).
  spawnAt(i) {
    const s = this.samples[Math.min(i, this.samples.length - 2)];
    return { p: this.stand(s, 0), f: s.t.clone(), n: s.n.clone() };
  }

  // The posts and the crossbar of a finish gate, as boxes: where the middle is, and half of each side along
  // r, n and t. They are drawn like this in course-mesh.js.
  static bars(s) {
    const edge = Course.edge(s, EDGE), up = Math.max(0, edge), w = s.w / 2 + EDGE + 0.36;
    const box = (x, y, ...half) => ({ s, half, p: s.p.clone().addScaledVector(s.r, x).addScaledVector(s.n, up + y) });
    return [...[-w, w].map((x) => box(x, 2.7 - (up - edge) / 2, 0.35, 3.9 + (up - edge) / 2, 0.35)), box(0, 5.15, w, 0.8, 0.2)];
  }

  // How high the edges are, compared to the middle. Below 0 where the sides are lowered.
  static edge(s, out = 0) { return s.curve * (s.w / 2 + out) ** 2; }

  // On top of whatever is at a spot.
  stand(s, x) { return s.p.clone().addScaledVector(s.r, x).addScaledVector(s.n, this.topAt(s.piece, s.s, x)?.h || 0); }
}

const UP = new Vector3(0, 1, 0);
const TMP = { c: new Vector3(), n: new Vector3(), r: new Vector3(), d: new Vector3() };
