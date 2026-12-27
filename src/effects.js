// Ski tracks pressed into the snow, and the spray thrown up by edges and falls.
import * as T from '../vendor/three.module.min.js';
import { Matter, pick, SOIL } from './matter.js';

// On snow, each stretch of track is a groove with a ridge of pushed-up snow on either side.
// Where a new groove runs over older tracks, or the two skis plough the same snow, the ridges in
// between are pressed flat, so they read as one trail.
// Soil is cut the same way, only shallower.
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
    this.onSnow = [this.snow, this.ridge, this.groove]; // from the outside in
    this.onSoil = [SOIL[0], SOIL[1], SOIL[3]].map((c) => new T.Color(c));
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

  lift() { this.last = null; this.cuts = [null, null]; }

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
  plough(mid, travel, n, slip, deep = 0, soil = false) {
    this.cuts = [null, null];
    const old = this.last;
    if (old && old.c.distanceTo(mid) < 0.45) return;
    const across = Math.abs(Math.sin(slip));
    const now = {
      c: mid.clone(), n: n.clone(), side: new T.Vector3().crossVectors(travel, n).normalize(),
      half: 0.07 + 0.7 * across + 0.16 * deep, gap: 0.16 * Math.abs(Math.cos(slip)),
      high: (0.1 + 0.17 * across + 0.16 * deep + Math.random() * 0.04) * (soil ? 0.6 : 1), tones: soil ? this.onSoil : this.onSnow,
    };
    this.last = now;
    if (!old || old.c.distanceTo(mid) > 4) return;
    if (now.gap < now.half + 0.05) this.furrow(old, now, 0, old.half + old.gap, now.half + now.gap);
    else for (const k of [-1, 1]) this.furrow(old, now, k, Math.min(old.half, 0.2), now.half);
  }

  furrow(old, now, k, halfA, halfB) {
    const ring = (o, half) => {
      const at = (x, h) => o.c.clone().addScaledVector(o.side, k * o.gap + x).addScaledVector(o.n, h);
      const xs = [-half - 0.1 - o.high, -half - 0.03, -half, half, half + 0.03, half + 0.1 + o.high];
      const hs = [0, o.high, FLOOR, FLOOR, o.high, 0];
      return { points: xs.map((x, i) => at(x, hs[i])), low: xs.map((x) => at(x, FLOOR)), mid: at(0, 0) };
    };
    const a = ring(old, halfA), b = ring(now, halfB);
    const seg = this.slot();
    const born = this.born[seg];
    const v0 = seg * POINTS;
    const edges = [a, b].map((r) => r.points.map((p, i) => ({ seg, born, at: [], low: r.low[i], floor: now.tones[2], ridge: i !== 2 && i !== 3 })));
    for (let i = 0; i < 5; i++) {
      const c = now.tones[i === 2 ? 2 : i % 2];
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

  // ---- Ice ----

  scratch(foot, k, travel, n, slip) {
    this.last = null;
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
}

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
    this.dust = [[0, 0.65], [2, 0.75], [1, 0.4]].map(([i, dry]) => new T.Color(SOIL[i]).lerp(TINT.set(0xd9b88f), dry).multiply(light));
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(this.pos, 3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('puff', new T.BufferAttribute(this.look, 2).setUsage(T.DynamicDrawUsage));
    g.setAttribute('color', new T.BufferAttribute(this.col, 3).setUsage(T.DynamicDrawUsage));
    const m = new T.PointsMaterial({ vertexColors: true, map: PUFF, transparent: true, depthWrite: false, size: 1 });
    m.onBeforeCompile = (s) => {
      s.vertexShader = 'attribute vec2 puff;\nvarying float strength;\n' + s.vertexShader
        .replace('gl_PointSize = size;', 'gl_PointSize = size * puff.x;')
        // Thin out right in front of the camera instead of filling the view.
        .replace(/\}\s*$/, 'strength = puff.y * smoothstep(.8, 3.5, -mvPosition.z);\n}');
      s.fragmentShader = 'varying float strength;\n' + s.fragmentShader.replace('#include <map_particle_fragment>', '#include <map_particle_fragment>\ndiffuseColor.a *= strength;');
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
    // A little paler than what it came off
    TINT.copy(pick(colours)).lerp(this.snow[0], colours === this.dust ? 0 : 0.18).toArray(this.col, i * 3);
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
