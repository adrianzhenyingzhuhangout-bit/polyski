// Ski tracks pressed into the snow, and the spray thrown up by edges and falls.
import * as T from '../vendor/three.module.min.js';
import { Matter, pick, SOIL } from './matter.js';

// On snow, each stretch of track is a groove with a ridge of pushed-up snow on either side.
// Where a new groove runs over older tracks, or the two skis plough the same snow, the ridges in
// between are pressed flat, so they read as one trail.
// Soil is torn up instead: ragged ruts down to the damp earth, or rows of gouges in a slide, with clods
// left lying beside them.
// On ice nothing gives way: the edges only leave fine, broken scratches.
const POINTS = 5 * 2 * 3;
const CELL = 1.5;
const FLOOR = 0.028; // just clear of the snow, and of anything painted on it
export class Trails {
  constructor(look, max = 1800) {
    this.max = max;
    this.pos = new Float32Array(max * POINTS * 3);
    this.col = new Float32Array(max * POINTS * 3);
    this.g = new T.BufferGeometry();
    for (const [name, a] of [['position', this.pos], ['color', this.col]]) {
      this.g.setAttribute(name, new T.BufferAttribute(a, 3).setUsage(T.DynamicDrawUsage));
    }
    this.snow = new T.Color(look.snow);
    this.ridge = new T.Color(look.snow).lerp(new T.Color(look.snowLow), 0.35);
    this.groove = new T.Color(look.snowLow).lerp(new T.Color(look.slab), 0.3);
    this.tones = [this.snow, this.ridge, this.groove]; // from the outside in
    this.deep = this.groove.clone().multiplyScalar(0.82);
    this.damp = [0x4b301f, 0x553722, 0x432a1a].map((c) => new T.Color(c));
    this.torn = [0x664329, 0x6f4b2f, 0x5e3d25].map((c) => new T.Color(c));
    this.clod = [SOIL[2], SOIL[1], 0xa57f59, SOIL[3], 0x553722].map((c) => new T.Color(c));
    this.ice = new T.Color(look.snow).lerp(new T.Color(0x3cb0ea), 0.75);
    this.frost = new T.Color(look.snow);
    this.tint = new T.Color();
    this.mesh = new T.Mesh(this.g, new T.MeshLambertMaterial({
      vertexColors: true, flatShading: true, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }));
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.clear();
  }

  clear() {
    this.pos.fill(0);
    this.at = 0;
    this.age = 0;
    this.born = new Int32Array(this.max).fill(-1); // which segment each slot holds
    this.cells = new Map();
    this.lift();
    for (const n of ['position', 'color']) {
      this.g.attributes[n].clearUpdateRanges();
      this.g.attributes[n].needsUpdate = true;
    }
  }

  // The next track does not join up with the last. On ice, that can go for one ski alone.
  lift(k = null) {
    if (k !== null) { this.cuts[k] = null; return; }
    this.last = this.rut = this.belt = null;
    this.cuts = [null, null];
  }

  // Takes away the tracks around a spot, where there is nothing left for them to be on.
  wipe(p, room) {
    const { pos } = this;
    for (let seg = 0; seg < this.max; seg++) {
      const k = seg * POINTS * 3;
      if (this.born[seg] < 0 || (pos[k] - p.x) ** 2 + (pos[k + 1] - p.y) ** 2 + (pos[k + 2] - p.z) ** 2 > room * room) continue;
      this.born[seg] = -1;
      pos.fill(0, k, k + POINTS * 3);
      this.dirty(k, POINTS * 3);
    }
  }

  // Claims the oldest slot and returns where its numbers start.
  slot() {
    const seg = this.at;
    this.at = (this.at + 1) % this.max;
    this.born[seg] = ++this.age;
    this.dirty(seg * POINTS * 3, POINTS * 3);
    return seg;
  }

  dirty(from, count) {
    for (const n of ['position', 'color']) {
      this.g.attributes[n].addUpdateRange(from, count);
      this.g.attributes[n].needsUpdate = true;
    }
  }

  put(v, p, c) {
    this.pos[v * 3] = p.x; this.pos[v * 3 + 1] = p.y; this.pos[v * 3 + 2] = p.z;
    this.col[v * 3] = c.r; this.col[v * 3 + 1] = c.g; this.col[v * 3 + 2] = c.b;
  }

  cell(x, z) {
    const key = (Math.floor(x / CELL) + 16384) * 32768 + Math.floor(z / CELL) + 16384;
    let c = this.cells.get(key);
    if (!c) this.cells.set(key, (c = { grooves: [], edges: [] }));
    return c;
  }

  // ---- Snow ----

  // Both skis at once. Skis in line leave two thin tracks; skis across the travel plough one wide band.
  // `room` is how far the snow goes to either side.
  plough(mid, travel, n, slip, deep = 0, room = WIDE) {
    this.cuts = [null, null];
    this.rut = this.belt = null;
    const old = this.last;
    if (old && old.c.distanceTo(mid) < 0.45) return;
    const across = Math.abs(Math.sin(slip));
    const now = {
      c: mid.clone(), n: n.clone(), side: new T.Vector3().crossVectors(travel, n).normalize(),
      half: 0.07 + 0.7 * across + 0.16 * deep, gap: 0.16 * Math.abs(Math.cos(slip)),
      high: 0.1 + 0.17 * across + 0.16 * deep + Math.random() * 0.04, room,
    };
    this.last = now;
    if (!old || old.c.distanceTo(mid) > 4) return;
    if (now.gap < now.half + 0.05) this.furrow(old, now, 0, old.half + old.gap, now.half + now.gap);
    else for (const k of [-1, 1]) this.furrow(old, now, k, Math.min(old.half, 0.2), now.half);
  }

  furrow(old, now, k, halfA, halfB) {
    const ring = (o, half) => {
      const at = (x, h) => {
        const to = k * o.gap + x, held = Math.max(o.room[0], Math.min(o.room[1], to));
        return o.c.clone().addScaledVector(o.side, held).addScaledVector(o.n, held === to ? h : 0);
      };
      const xs = [-half - 0.1 - o.high, -half - 0.03, -half, half, half + 0.03, half + 0.1 + o.high];
      const hs = [0, o.high, FLOOR, FLOOR, o.high, 0];
      return { points: xs.map((x, i) => at(x, hs[i])), low: xs.map((x) => at(x, FLOOR)), mid: at(0, 0) };
    };
    const a = ring(old, halfA), b = ring(now, halfB);
    const seg = this.slot();
    const born = this.born[seg];
    const v0 = seg * POINTS;
    const edges = [a, b].map((r) => r.points.map((p, i) => ({ seg, born, at: [], low: r.low[i], floor: this.tones[2], ridge: i !== 2 && i !== 3 })));
    for (let i = 0; i < 5; i++) {
      const c = this.tones[i === 2 ? 2 : i % 2];
      [[0, i], [0, i + 1], [1, i + 1], [0, i], [1, i + 1], [1, i]].forEach(([r, e], q) => {
        const v = v0 + i * 6 + q;
        this.put(v, (r ? b : a).points[e], c);
        edges[r][e].at.push(v);
      });
    }
    // Press flat whatever this groove runs over, and whatever of its own ridges fall in an older one.
    const groove = { a: a.mid, b: b.mid, halfA, halfB, n: now.n, born };
    const reach = Math.max(halfA, halfB);
    const cells = new Set();
    for (let x = Math.min(a.mid.x, b.mid.x) - reach; ; x += CELL) {
      const x1 = Math.min(x, Math.max(a.mid.x, b.mid.x) + reach);
      for (let z = Math.min(a.mid.z, b.mid.z) - reach; ; z += CELL) {
        const z1 = Math.min(z, Math.max(a.mid.z, b.mid.z) + reach);
        cells.add(this.cell(x1, z1));
        if (z1 < z) break;
      }
      if (x1 < x) break;
    }
    for (const c of cells) {
      c.edges = c.edges.filter((e) => this.born[e.seg] === e.born && !(this.inside(groove, e.low) && this.flatten(e)));
      c.grooves.push(groove);
    }
    for (const e of edges.flat()) {
      if (!e.ridge) continue;
      const c = this.cell(e.low.x, e.low.z);
      if (c.grooves.some((g) => g !== groove && this.inside(g, e.low))) this.flatten(e);
      else c.edges.push(e);
    }
  }

  inside(g, p) {
    const d = A.subVectors(g.b, g.a);
    const len = d.length() || 1;
    d.divideScalar(len);
    const o = B.subVectors(p, g.a);
    const t = o.dot(d);
    if (t < -0.02 || t > len + 0.02 || Math.abs(o.dot(g.n)) > 0.6) return false;
    const off = o.addScaledVector(d, -t).addScaledVector(g.n, -o.dot(g.n)).length();
    return off < g.halfA + (g.halfB - g.halfA) * (t / len) - 0.02;
  }

  flatten(e) {
    for (const v of e.at) { this.put(v, e.low, e.floor); this.dirty(v * 3, 3); }
    return true;
  }

  // ---- Soil ----

  // Each stretch goes on from the ends of the one before, with edges that wander.
  till(mid, travel, n, slip, deep = 0, room = WIDE) {
    this.cuts = [null, null];
    this.last = this.belt = null;
    const old = this.rut;
    if (old && old.c.distanceTo(mid) < 0.4) return;
    const across = Math.abs(Math.sin(slip)), slide = across > 0.3;
    const half = 0.07 + 0.7 * across + 0.1 * deep, gap = 0.16 * Math.abs(Math.cos(slip));
    const side = new T.Vector3().crossVectors(travel, n).normalize();
    const c = mid.clone(), up = n.clone();
    const at = (x, h) => c.clone().addScaledVector(side, Math.max(room[0], Math.min(room[1], x))).addScaledVector(up, h);
    const rough = (k) => (0.6 + Math.random() * 0.8) * k;
    const level = FLOOR + (this.age % 8) * 0.0015; // so that tracks across each other do not flicker
    const line = (x, wide, h = level) => ({ a: at(x - rough(wide), h), b: at(x + rough(wide), h), on: Math.random() < 0.85 });
    const now = { c, slide, lines: [] };
    if (slide) {
      now.lines.push(line(0, half));
      [-0.8, -0.3, 0.2, 0.7].forEach((x, i) => {
        const drift = Math.max(-0.12, Math.min(0.12, (old?.drift?.[i] ?? 0) + (Math.random() - 0.5) * 0.1));
        (now.drift ??= [])[i] = drift;
        now.lines.push(line((x + drift) * half, 0.05, level + 0.006));
      });
    } else for (const k of [-1, 1]) now.lines.push(line(k * gap, 0.12), line(k * gap, 0.055, level + 0.006));
    this.rut = now;
    if (!old || old.slide !== slide || old.c.distanceTo(mid) > 4) return;
    let v = 0, left = 0;
    const put = (p, tone) => {
      if (!left) { v = this.slot() * POINTS; left = POINTS; }
      this.put(v++, p, tone);
      left--;
    };
    const strip = (i, tone, on = true) => {
      const p = old.lines[i], q = now.lines[i];
      for (const o of on ? [p.a, p.b, q.b, p.a, q.b, q.a] : Array(6).fill(p.a)) put(o, tone);
    };
    // A lump with three sides, lying somewhere along this stretch
    const lump = (x, size) => {
      const back = old.c.clone().sub(c).multiplyScalar(Math.random()), turn = Math.random() * 6;
      const foot = [0, 1, 2].map((i) => at(x + Math.cos(turn + i * 2.1) * size, 0).addScaledVector(travel, Math.sin(turn + i * 2.1) * size).add(back));
      const tip = at(x + (Math.random() - 0.5) * size, x < room[0] || x > room[1] ? 0 : size * 1.1).add(back);
      const tone = pick(this.clod);
      for (const i of [0, 1, 2]) for (const o of [foot[i], foot[(i + 1) % 3], tip]) put(o, tone);
    };
    if (slide) {
      strip(0, pick(this.torn));
      for (const i of [1, 2, 3, 4]) strip(i, pick(this.damp), now.lines[i].on);
      for (const k of [-1, 1, slip > 0 ? -1 : 1]) lump(k * (half + Math.random() * 0.35), 0.05 + Math.random() * 0.09);
    } else {
      for (const k of [0, 1]) {
        strip(k * 2, pick(this.torn));
        strip(k * 2 + 1, pick(this.damp));
        for (const o of [-1, 1]) lump((k ? 1 : -1) * gap + o * (0.13 + Math.random() * 0.2), 0.025 + Math.random() * 0.06);
      }
    }
    while (left) put(c, this.damp[0]);
  }

  // ---- Ice ----

  scratch(foot, k, travel, n, slip) {
    this.last = this.rut = this.belt = null;
    const old = this.cuts[k];
    if (old && old.c.distanceTo(foot) < 0.35) return;
    const side = new T.Vector3().crossVectors(travel, n).normalize();
    const now = this.scratches(old, Math.abs(Math.sin(slip)), (x, h) => foot.clone().addScaledVector(side, x).addScaledVector(n, h));
    now.c = foot.clone();
    this.cuts[k] = now;
    if (!old || old.c.distanceTo(foot) > 4) return;
    let v = this.slot() * POINTS;
    for (let i = 0; i < 5; i++) {
      const p = old.lines[i], q = now.lines[i];
      this.tint.copy(this.ice).lerp(this.frost, q.white);
      // A line with a gap in it collapses to nothing.
      for (const o of q.on ? [p.a, p.b, q.b, p.a, q.b, q.a] : [p.a, p.a, p.a, p.a, p.a, p.a]) this.put(v++, o, this.tint);
    }
  }

  // Gliding, only the two edges of a ski mark the ice, faintly. Sideways, the whole edge drags
  // and leaves a spread of streaks that come and go as it chatters.
  scratches(old, across, at) {
    const slide = Math.min(1, across * 1.6);
    const lines = [-0.045, 0.045, -0.62, 0.3, 0.75].map((x, i) => {
      const was = old?.lines?.[i];
      const edge = i < 2;
      const drift = Math.max(-0.12, Math.min(0.12, (was?.drift ?? (Math.random() - 0.5) * 0.2) + (Math.random() - 0.5) * 0.03 * slide));
      const mid = (edge ? x * (1 + slide * 7) : x * across) + drift * slide;
      const thick = 0.007 + slide * (0.006 + Math.random() * 0.016);
      const go = was?.on ? 0.86 : 0.5;
      const on = edge ? slide < 0.25 || Math.random() < go : slide > 0.25 && Math.random() < go;
      return { a: at(mid - thick, FLOOR), b: at(mid + thick, FLOOR), drift, on, white: edge ? 0.35 + slide * 0.5 : 0.3 + Math.random() * 0.6 };
    });
    return { lines };
  }

  // ---- The snowmobile ----

  // Two narrow grooves from its skis, and between them the wide bed its belt packs down, with the print of
  // every lug across it. `marks` are the left ski, the right one and the belt, each { c, n, side, room, on } or
  // null where it is not on the ground. `on` is what it runs on: snow, ice or soil.
  tread(marks) {
    this.last = this.rut = null;
    this.cuts = [null, null];
    const old = this.belt;
    const gone = old ? Math.max(...marks.map((m, i) => (m && old.marks[i] ? m.c.distanceTo(old.marks[i].c) : 0))) : 1;
    if (gone < 0.5) return;
    const now = this.belt = { marks, along: 0 };
    if (!old) return;
    const quads = [];
    marks.forEach((b, i) => {
      const a = old.marks[i];
      if (!a || !b || a.on !== b.on || a.c.distanceTo(b.c) > 4) return;
      const belt = i === 2, half = belt ? 0.2 : 0.075;
      const at = (t, x, h) => {
        const side = A.copy(a.side).lerp(b.side, t), held = Math.max(b.room[0], Math.min(b.room[1], x));
        return a.c.clone().lerp(b.c, t).addScaledVector(side, held).addScaledVector(B.copy(a.n).lerp(b.n, t), h);
      };
      const strip = (t0, t1, x0, x1, h0, h1, tone) => quads.push([at(t0, x0, h0), at(t0, x1, h0), at(t1, x1, h1), at(t1, x0, h1), tone]);
      const level = FLOOR + (this.age % 8) * 0.0015;
      if (b.on === 'snow') {
        const high = belt ? 0.1 : 0.06;
        this.furrow({ ...a, gap: 0, high }, { ...b, gap: 0, high: high + Math.random() * 0.025 }, 0, half, half);
        if (!belt) strip(0, 1, -0.012, 0.012, FLOOR + 0.006, FLOOR + 0.006, this.deep); // the runner under the ski
      } else if (b.on === 'soil') {
        strip(0, 1, -half - 0.03, half + 0.03, level, level, pick(this.torn));
        if (!belt) strip(0, 1, -0.04, 0.04, level + 0.006, level + 0.006, pick(this.damp));
      } else if (!belt) strip(0, 1, -0.012, 0.012, level, level, this.frost);
      if (!belt) return;
      const len = a.c.distanceTo(b.c);
      let d = LUG - old.along;
      for (; d < len; d += LUG) {
        const t = d / len, up = Math.min(1, t + 0.075 / len), end = Math.min(1, up + 0.03 / len);
        if (b.on === 'ice') { // only scuffed, here and there
          const x = (Math.random() - 0.5) * 0.2, wide = 0.04 + Math.random() * 0.12;
          if (Math.random() < 0.75) strip(t, Math.min(1, t + 0.02 / len), x - wide, x + wide, level, level, this.frost);
          continue;
        }
        const soil = b.on === 'soil', floor = soil ? level + 0.006 : FLOOR + 0.004, high = floor + (soil ? 0.045 : 0.035);
        strip(t, up, -0.185, 0.185, floor, high, soil ? pick(this.torn) : this.ridge);
        strip(up, end, -0.185, 0.185, high, floor, soil ? pick(this.damp) : this.deep);
      }
      now.along = LUG - (d - len);
    });
    for (let i = 0; i < quads.length; i += 5) {
      let v = this.slot() * POINTS;
      for (let k = 0; k < 5; k++) {
        const [a, b, c, d, tone] = quads[i + k] || [quads[i][0], quads[i][0], quads[i][0], quads[i][0], this.deep];
        for (const o of [a, b, c, a, c, d]) this.put(v++, o, tone);
      }
    }
  }
}

const LUG = 0.17; // metres from one print to the next

const WIDE = [-Infinity, Infinity];
const A = new T.Vector3();
const B = new T.Vector3();
const TINT = new T.Color();

// Lumps of snow. They fly, land, and lie where they fell for a while.
export class Spray {
  constructor(look, max = 1000) {
    this.max = max;
    this.mesh = new T.InstancedMesh(new T.TetrahedronGeometry(1, 0), new T.MeshLambertMaterial({ flatShading: true }), max);
    this.snow = new Matter(look).of.snow;
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, this.snow[0]);
    this.mesh.frustumCulled = false;
    this.p = Array.from({ length: max }, () => ({ p: new T.Vector3(), v: new T.Vector3(), n: new T.Vector3(), floor: 0, life: 0, max: 1, size: 0, spin: 0, turn: 0, down: false }));
    this.at = 0;
    this.o = new T.Object3D();
    this.due = 0;
    this.update(0);
  }

  // With a surface point and its normal, the lump lands on the snow there. Snow unless given other colours.
  emit(p, v, spread, size = 0.09, life = 0.6, ground = null, colours = this.snow) {
    const q = this.p[this.at];
    this.mesh.setColorAt(this.at, pick(colours));
    this.mesh.instanceColor.needsUpdate = true;
    this.at = (this.at + 1) % this.max;
    q.p.copy(p);
    q.v.copy(v).add(A.set(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).multiplyScalar(spread));
    q.life = q.max = life * (0.6 + Math.random() * 0.8);
    q.size = size * (0.5 + Math.random());
    q.spin = Math.random() * 9;
    q.turn = 0;
    q.down = false;
    if (ground) { q.n.copy(ground.n); q.floor = ground.p.dot(ground.n); } else q.floor = -Infinity;
  }

  burst(p, v, n, power, ground = null, colours = this.snow) {
    for (let i = 0; i < n; i++) this.emit(p, v, power, i % 4 ? 0.1 : 0.2, ground ? 2.2 : 0.9, ground, colours);
  }

  update(dt) {
    this.p.forEach((q, i) => {
      if (q.life > 0) {
        q.life -= dt;
        if (!q.down) {
          q.turn += dt * 6;
          q.v.y -= 13 * dt;
          q.v.multiplyScalar(1 - 1.3 * dt);
          q.p.addScaledVector(q.v, dt);
          const h = q.floor === -Infinity ? 1 : q.p.dot(q.n) - q.floor;
          if (h < q.size * 0.3 && q.v.dot(q.n) < 0) { q.p.addScaledVector(q.n, q.size * 0.3 - h); q.down = true; }
        }
      }
      const s = q.life > 0 ? q.size * Math.min(1, (q.life / q.max) * 2.5) : 0;
      this.o.position.copy(q.p);
      this.o.rotation.set(q.spin + q.turn, q.spin * 2, q.turn * 0.7);
      this.o.scale.setScalar(s);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// A soft round blob, shared by every powder cloud.
const PUFF = (() => {
  const n = 32;
  const d = new Uint8Array(n * n * 4).fill(255);
  for (let i = 0; i < n * n; i++) {
    const r = Math.hypot((i % n) + 0.5 - n / 2, Math.floor(i / n) + 0.5 - n / 2) / (n / 2);
    d[i * 4 + 3] = 255 * Math.max(0, 1 - r * r) ** 2;
  }
  const t = new T.DataTexture(d, n, n);
  t.magFilter = t.minFilter = T.LinearFilter;
  t.needsUpdate = true;
  return t;
})();

// Fine snow that hangs in the air, spreads out and fades.
export class Powder {
  constructor(look, max = 800) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.look = new Float32Array(max * 2); // size and strength
    this.col = new Float32Array(max * 3);
    this.snow = [new T.Color(look.snow).lerp(new T.Color(look.snowLow), 0.15)];
    // Dry soil. The clouds are drawn without lights, and brown would glow at night, so the light goes in here.
    const light = new T.Color(look.hemiSky).multiplyScalar(look.hemi / Math.PI).add(new T.Color(look.sun).multiplyScalar((look.sunPower * 0.75) / Math.PI));
    this.dust = [[0, 0.3], [2, 0.4], [1, 0.15]].map(([i, dry]) => new T.Color(SOIL[i]).lerp(TINT.set(0xc99f70), dry).multiply(light));
    this.grit = [0x5a3a23, 0x6b4a30, 0x4b301f].map((c) => new T.Color(c).multiply(light));
    this.grain = new Float32Array(max); // 0 for the soft clouds of snow. Dirt is speckled, each cloud in its own way
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(this.pos, 3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('puff', new T.BufferAttribute(this.look, 2).setUsage(T.DynamicDrawUsage));
    g.setAttribute('color', new T.BufferAttribute(this.col, 3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('grain', new T.BufferAttribute(this.grain, 1).setUsage(T.DynamicDrawUsage));
    const m = new T.PointsMaterial({ vertexColors: true, map: PUFF, transparent: true, depthWrite: false, size: 1 });
    m.onBeforeCompile = (s) => {
      s.vertexShader = 'attribute vec2 puff;\nattribute float grain;\nvarying float strength;\nvarying float speck;\n' + s.vertexShader
        .replace('gl_PointSize = size;', 'gl_PointSize = size * puff.x;')
        // Thin out right in front of the camera instead of filling the view.
        .replace(/\}\s*$/, 'strength = puff.y * smoothstep(.8, 3.5, -mvPosition.z);\nspeck = grain;\n}');
      s.fragmentShader = 'varying float strength;\nvarying float speck;\n' + s.fragmentShader.replace('#include <map_particle_fragment>', `#include <map_particle_fragment>
        if (speck > .5) {
          // Specks in the shape of triangles, turned differently in each cloud
          vec2 at = mat2(cos(speck), -sin(speck), sin(speck), cos(speck)) * gl_PointCoord * 11.;
          at.x -= at.y * .577;
          at.y *= 1.155;
          vec2 on = floor(at), inside = at - on;
          float tint = fract(sin(dot(on + step(1., inside.x + inside.y) * 37., vec2(12.99, 78.23))) * 43758.5);
          diffuseColor.a = min(1., diffuseColor.a * 2.4) * smoothstep(.42, .6, tint);
          diffuseColor.rgb *= .75 + tint * .5;
        }
        diffuseColor.a *= strength;`);
    };
    this.mesh = new T.Points(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.p = Array.from({ length: max }, () => ({ v: new T.Vector3(), life: 0, max: 1, size: 0, thick: 0, sink: 0 }));
    this.at = 0;
    this.due = 0;
  }

  // `sink` is how fast it settles: dust hangs about for longer than snow.
  emit(p, v, spread, size, thick, life, colours = this.snow, sink = 0.7) {
    const i = this.at;
    const q = this.p[i];
    this.at = (i + 1) % this.max;
    p.toArray(this.pos, i * 3);
    const dirt = colours === this.dust || colours === this.grit;
    this.grain[i] = dirt ? 1 + Math.random() * 40 : 0;
    this.mesh.geometry.attributes.grain.needsUpdate = true;
    // A little paler than what it came off
    TINT.copy(pick(colours)).lerp(this.snow[0], dirt ? 0 : 0.18).toArray(this.col, i * 3);
    this.mesh.geometry.attributes.color.needsUpdate = true;
    q.v.copy(v).add(A.set(Math.random() - 0.5, Math.random() * 0.7, Math.random() - 0.5).multiplyScalar(spread));
    q.life = q.max = life * (0.7 + Math.random() * 0.6);
    q.size = size * (0.7 + Math.random() * 0.6);
    q.thick = thick;
    q.sink = sink;
  }

  burst(p, v, n, power, colours = this.snow) {
    for (let i = 0; i < n; i++) this.emit(p, v, power, 0.9, 0.5, 1.1, colours);
  }

  update(dt) {
    this.p.forEach((q, i) => {
      q.life = Math.max(0, q.life - dt);
      const t = 1 - q.life / q.max;
      q.v.multiplyScalar(Math.max(0, 1 - 2.6 * dt));
      q.v.y -= q.sink * dt;
      this.pos[i * 3] += q.v.x * dt; this.pos[i * 3 + 1] += q.v.y * dt; this.pos[i * 3 + 2] += q.v.z * dt;
      this.look[i * 2] = q.life ? q.size * (0.45 + 1.5 * Math.sqrt(t)) : 0;
      this.look[i * 2 + 1] = q.life ? q.thick * (1 - t) ** 1.4 * Math.min(1, t * 10) : 0;
    });
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.puff.needsUpdate = true;
  }
}
