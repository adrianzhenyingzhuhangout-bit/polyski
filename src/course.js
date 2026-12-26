// Turns a track (a list of pieces) into a 3D course: a ribbon sampled every metre,
// plus the queries the physics needs. No rendering in here.
import { Vector3 } from '../vendor/three.module.min.js';

const RAD = Math.PI / 180;
export const WALL_H = 1.1;
export const SLAB = 1.2;
const CELL = 8;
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

function layout(track) {
  const runs = [{ raw: [], gap: 0, drop: 0 }];
  const gates = [];
  const cones = [];
  const rocks = [];
  const lanes = []; // the clear way through each row of cones or rocks
  const spots = []; // for each piece, where each metre of it ended up
  let turnsOver = 0; // full pitch rotations made by loops so far
  const add = (n, piece, p, fn) => {
    const run = runs[runs.length - 1];
    n = Math.max(2, Math.round(n));
    const spot = (spots[piece] ??= []);
    for (let i = 0; i < n; i++) {
      spot.push([runs.length - 1, run.raw.length]);
      run.raw.push({
        m: spot.length - 1, k: 0, pitch: 0, detail: 0, bank: 0, lat: 0, w: p.width, wall: !!p.walls, ice: !!p.ice, piece, kerb: false, guide: false,
        ...fn(i, n),
      });
    }
  };
  const here = () => [runs.length - 1, runs[runs.length - 1].raw.length];
  const slope = (deg) => -deg * RAD + turnsOver;

  // Cones and rocks put down by hand. One past the end of a shortened piece waits there unused.
  const placed = (p, id) => {
    const here = [];
    p.items.forEach(([kind, m, across, size], k) => {
      const at = spots[id][Math.floor(m)];
      if (!at) return;
      const x = Math.max(0.5 - p.width / 2, Math.min(p.width / 2 - 0.5, across));
      const o = { at, x, piece: id, k, f: m % 1, m };
      if (kind === 'cone') cones.push(o);
      else rocks.push(Object.assign(o, { size, turn: k * 2.4 }));
      here.push({ m, x, r: kind === 'cone' ? 0.3 : size * 0.95 });
    });
    // Find the clearest way past each cluster, for the skier on the menu.
    here.sort((a, b) => a.m - b.m);
    let last = 0;
    for (let i = 0, j; i < here.length; i = j) {
      for (j = i + 1; j < here.length && here[j].m - here[j - 1].m < 3; j++);
      const row = here.slice(i, j);
      let best = -Infinity;
      let lane = 0;
      for (let x = 1 - p.width / 2; x <= p.width / 2 - 1; x += 0.5) {
        const room = Math.min(...row.map((o) => Math.abs(o.x - x) - o.r));
        const score = Math.min(room, 1.2) * 10 - Math.abs(x - last);
        if (score > best) { best = score; lane = x; }
      }
      last = lane;
      lanes.push({ at: spots[id][Math.floor(row[Math.floor(row.length / 2)].m)], x: lane });
    }
  };

  add(16, -1, { width: 12, walls: true }, () => ({ pitch: slope(8) }));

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
    } else if (p.type === 'slalom') {
      const n0 = here();
      add((p.count + 0.5) * p.spacing, id, p, () => ({ pitch }));
      for (let i = 0; i < p.count && !p.items; i++) {
        // Each row is a tight fence of cones, a metre apart, reaching just past the middle.
        const at = [n0[0], n0[1] + Math.round((i + 0.75) * p.spacing)];
        const side = i % 2 ? 1 : -1;
        const fence = Math.min(5, Math.floor(p.width / 2 - 1));
        for (let c = 0; c < fence; c++) cones.push({ at, x: side * (0.1 + c), piece: id });
        lanes.push({ at, x: -side * 1.25 });
      }
    } else if (p.type === 'rocks') {
      const n0 = here();
      add((p.count + 0.5) * p.spacing, id, p, () => ({ pitch }));
      const edge = p.width / 2 - 1.6;
      let lane = 0;
      for (let i = 0; i < p.count && !p.items; i++) {
        // Scattered, but the same every time, and never closing off the way through.
        const rand = (k) => { const v = Math.sin((id + 1) * 127.1 + i * 311.7 + k * 74.7) * 43758.5; return v - Math.floor(v); };
        const at = [n0[0], n0[1] + Math.round((i + 0.75) * p.spacing)];
        lane = Math.max(-edge + 1, Math.min(edge - 1, lane + (rand(0) - 0.5) * p.spacing * 0.17));
        lanes.push({ at, x: lane });
        for (let k = 0; k < 3; k++) {
          const size = 0.7 + rand(k + 1) * 0.7;
          const side = k === 0 ? (rand(9) < 0.5 ? -1 : 1) : k === 1 ? -1 : 1;
          const x = lane + side * (1.5 + size + rand(k + 4) * 3.4);
          const near = rocks.at(-1);
          if (Math.abs(x) > edge + 0.6 || (near && near.at[1] === at[1] && Math.abs(near.x - x) < size + near.size)) continue;
          rocks.push({ at, x, size, turn: rand(k + 7) * 6, piece: id });
        }
      }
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
    if (p.items) placed(p, id);
  });

  const end = { width: 14, walls: true };
  add(12, track.pieces.length, end, () => ({ pitch: slope(8) }));
  gates.push({ type: 'finish', at: here() });
  add(100, track.pieces.length, end, (i) => ({ pitch: slope(i < 25 ? 4 : 0) })); // room to stop
  return { runs, gates, cones, rocks, lanes };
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
        w: w[i], wall: r.wall, ice: r.ice, kerb: r.kerb, guide: r.guide, piece: r.piece, m: r.m, run: ri, s: samples.length,
      });
      yaw += k[i];
    });
    pos.addScaledVector(dir, 0.5);
    runs.push({ first, last: samples.length - 1 });
  });

  return new Course(track, samples, runs, gates, things);
}

export class Course {
  constructor(track, samples, runs, gates, { cones, rocks, lanes }) {
    this.track = track;
    this.samples = samples;
    this.runs = runs;
    const index = ([run, i]) => Math.min(runs[run].first + i, runs[run].last);
    this.gates = gates.map((g) => ({ type: g.type, i: index(g.at), s: samples[index(g.at)] }));
    this.checkpoints = this.gates.filter((g) => g.type === 'checkpoint');
    this.finish = this.gates.at(-1);
    const place = (o) => {
      const s = samples[index(o.at)];
      return { m: s.m, ...o, i: s.s, p: s.p.clone().addScaledVector(s.r, o.x).addScaledVector(s.t, o.f || 0), n: s.n, t: s.t, right: s.r };
    };
    this.cones = cones.map(place);
    this.rocks = rocks.map(place).map((o) => ({ ...o, r: o.size * 0.95, h: o.size * 1.15 }));
    this.lanes = lanes.map(place);
    const count = {};
    for (const o of [...this.cones, ...this.rocks]) o.k ??= (count[o.piece] = (count[o.piece] ?? -1) + 1);
    this.grid = new Map();
    const v = new Vector3();
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      if (a.run !== b.run) continue;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const s of [a, b]) {
        for (const side of [-1, 1]) {
          for (const h of [-1.5, 3]) {
            v.copy(s.p).addScaledVector(s.r, side * (s.w / 2 + 1)).addScaledVector(s.n, h);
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

  static hit() {
    return { i: -1, u: 0, x: 0, h: 0, w: 0, wall: false, ice: false, guide: false, n: new Vector3(), r: new Vector3(), t: new Vector3(), c: new Vector3() };
  }

  // Finds the piece of ribbon closest above or below a point. Returns false if there is none.
  // x is the sideways offset from the centre line, h the height above the surface.
  query(p, out, margin = 0, lo = -1, hi = 3) {
    const list = this.grid.get(cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL)));
    out.i = -1;
    if (!list) return false;
    let best = Infinity;
    for (const i of list) {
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
      if (h < lo || h > hi || Math.abs(x) > w / 2 + margin || Math.abs(h) >= best) continue;
      best = Math.abs(h);
      out.i = i; out.u = u; out.x = x; out.h = h; out.w = w; out.wall = a.wall; out.ice = a.ice; out.guide = a.guide;
      out.n.copy(TMP.n); out.r.copy(TMP.r); out.c.copy(TMP.c);
      out.t.copy(a.t).lerp(b.t, u).normalize();
    }
    return out.i >= 0;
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
    return { p: s.p.clone(), f: s.t.clone(), n: s.n.clone() };
  }
}

const TMP = { c: new Vector3(), n: new Vector3(), r: new Vector3(), d: new Vector3() };
