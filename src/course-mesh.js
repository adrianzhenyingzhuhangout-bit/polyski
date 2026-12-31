// Draws a course: snow ribbon, kerbs, walls, gates, rocks and supports.
import * as T from '../vendor/three.module.min.js';
import { Course, LINE, WALL_H, WALL_W, SLAB, BOARD, EDGE, clods, patchy, rampTop } from './course.js';
import { ICE_ON, PAINT, SNOW, SNOW_ON, SOIL_ON, groundIn, groundOf } from './pieces.js';
import { merge, paint, treeGeometry } from './scenery.js';
import { SOIL } from './matter.js';
import { messages, signs } from './signs.js';

export const BLAST = 3; // metres of track that break off at once (laser.js)
const DEPTH = 0.65; // how deep the snow lies on the board

export function courseMesh(course, look, height) {
  const group = new T.Group();
  const col = (hex) => new T.Color(hex);
  const snowA = col(look.snow), snowB = col(look.snow).lerp(col(look.snowLow), 0.62);
  const iceA = col(look.snow).lerp(col(0x4fbdf0), 0.72), iceB = col(look.snow).lerp(col(0x2c9fe0), 0.82);
  const accent = col(look.accent), white = col(0xffffff), second = col(look.second);
  const slab = col(look.slab), under = col(look.slab).multiplyScalar(0.7);

  const snowSide = col(look.snowLow).lerp(col(look.slab), 0.12);
  const soil = col(SOIL[0]), soilSide = col(SOIL[3]);
  const iceSide = col(0x4aa8d8).lerp(col(look.slab), 0.2);
  const builder = () => {
    const pos = [], colour = [], faceSample = [];
    const quad = (a, b, c, d, k, i) => {
      for (const v of [a, b, c, a, c, d]) {
        pos.push(v.x, v.y, v.z);
        colour.push(k.r, k.g, k.b);
      }
      faceSample.push(i, i);
    };
    // Where the faces of each metre are, as [first corner, how many].
    const where = () => {
      const ranges = [];
      faceSample.forEach((i, k) => {
        const own = (ranges[i] ??= []), last = own.at(-1);
        if (last && last[0] + last[1] === k * 3) last[1] += 3;
        else own.push([k * 3, 3]);
      });
      return ranges;
    };
    const mesh = (material) => {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(colour, 3));
      g.computeVertexNormals();
      const m = new T.Mesh(g, material);
      m.castShadow = m.receiveShadow = true;
      m.userData.faceSample = faceSample;
      Object.defineProperty(m.userData, 'ranges', { get() { return (this.own ??= where()); }, enumerable: false });
      group.add(m);
      return m;
    };
    return { quad, mesh };
  };
  const base = builder(); // kerbs, walls, slab and packed snow
  const ice = builder(); // glossy, so it gets its own material

  // The board under the snow, and the snow lying on it. The top of the snow is the skiing surface.
  const lump = (i, side) => { const v = Math.sin(i * 12.9898 + side * 78.233) * 43758.5; return v - Math.floor(v); };
  const ring = (s, i, wall, icy, strips) => {
    const at = (x, h) => s.p.clone().addScaledVector(s.r, x).addScaledVector(s.n, h + s.curve * x * x);
    const w = s.w / 2;
    const o = {};
    const ends = {};
    for (const [k, d] of [['l', -1], ['r', 1]]) {
      const j = Math.floor(i / 2);
      const soft = lump(j, d) * 0.3;
      o[k] = {
        out: at(d * (w + EDGE), -DEPTH),
        // The edge of the board where there is no wall: a square kerb, straight whatever the snow does
        kerb: [at(d * (w - 0.2), -0.04), at(d * (w + EDGE), -0.04), at(d * (w + EDGE), -DEPTH), at(d * (w + EDGE), -BOARD)],
        low: at(d * (w + EDGE), -BOARD),
        // Snow is flat, then rounds over and ends in soft lumps short of the kerb, or drifts up against a wall.
        flat: at((ends[k] = d * (icy ? w : w - (wall ? 0.6 + soft * 0.3 : 0.5 + soft))), 0),
        lip: icy ? at(d * w, 0) : wall ? at(d * (w - 0.27), 0.16 + soft * 0.7) : at(d * (w - 0.16 - soft * 0.5), -0.02),
        foot: wall && !icy ? at(d * (w - 0.27), 0.16 + soft * 0.7) : at(d * (w - 0.02 - soft * 0.4), -0.07),
        wall: [at(d * w, -DEPTH), at(d * w, WALL_H), at(d * (w - WALL_W), WALL_H), at(d * (w - WALL_W), -DEPTH)],
        cap: [at(d * (w + 0.05), WALL_H), at(d * (w - 0.02), WALL_H + 0.14 + soft * 0.2), at(d * (w - 0.26), WALL_H + 0.14 + soft * 0.2), at(d * (w - 0.33), WALL_H)],
      };
    }
    // From one side to the other in as many strips as it takes to look round where the run is curved.
    const row = (from, to, h) => Array.from({ length: strips + 1 }, (_, n) => at(from + ((to - from) * n) / strips, h));
    o.top = [o.l.flat, ...row(ends.l, ends.r, 0).slice(1, -1), o.r.flat];
    const low = [wall ? o.l.low : o.l.kerb[3], wall ? o.r.low : o.r.kerb[3]];
    o.under = [low[0], ...row(-w - EDGE, w + EDGE, -BOARD).slice(1, -1), low[1]];
    o.deep = [at(-w - EDGE, -DEPTH), ...row(-w - EDGE, w + EDGE, -DEPTH).slice(1, -1), at(w + EDGE, -DEPTH)];
    return o;
  };
  // The snow and the board, seen from the end.
  const shut = ({ quad }, e, s, i, strips, side) => {
    if (strips === 1) {
      quad(e.l.flat, e.r.flat, e.r.foot, e.l.foot, side, i);
      const [l, r] = s.wall ? [e.l.out, e.r.out] : [e.l.kerb[1], e.r.kerb[1]];
      quad(l, r, e.under[1], e.under[0], accent, i);
    } else for (let n = 0; n < strips; n++) {
      quad(e.top[n], e.top[n + 1], e.deep[n + 1], e.deep[n], side, i);
      quad(e.deep[n], e.deep[n + 1], e.under[n + 1], e.under[n], accent, i);
    }
  };
  const { samples } = course;
  const same = (i, j) => samples[i] && samples[j] && samples[i].run === samples[j].run;
  // As many strips everywhere, so that they meet up without gaps.
  const fine = Math.min(28, Math.ceil(Math.max(...samples.map((s) => s.w * Math.sqrt(Math.abs(s.curve) / 0.03)))));
  for (let i = 0; i < samples.length - 1; i++) {
    const s = samples[i], t = samples[i + 1];
    if (s.run !== t.run) continue;
    const strips = s.curve || t.curve ? fine : 1;
    const a = ring(s, i, s.wall, s.ice, strips), b = ring(t, i + 1, s.wall, s.ice, strips);
    const band = Math.floor(i / 8) % 2;
    const stripe = Math.floor(i / 3) % 2;
    const edge = s.kerb ? (stripe ? accent : white) : second;
    for (let n = 0; n < strips; n++) {
      const q = [a.top[n], a.top[n + 1], b.top[n + 1], b.top[n]];
      if (s.ice) ice.quad(...q, Math.floor(i / 5) % 2 ? iceA : iceB, i);
      else base.quad(...q, s.soil ? soil : band ? snowA : snowB, i);
      base.quad(a.under[n + 1], a.under[n], b.under[n], b.under[n + 1], under, i);
    }
    const top = s.soil ? soil : snowA, side = s.ice ? iceSide : s.soil ? soilSide : snowSide;
    for (const k of ['l', 'r']) {
      const p = a[k], q = b[k];
      if (!s.ice) base.quad(p.flat, p.lip, q.lip, q.flat, top, i);
      if (!s.wall || s.ice) base.quad(p.lip, p.foot, q.foot, q.lip, side, i);
      if (s.wall) {
        base.quad(p.foot, p.out, q.out, q.foot, edge, i);
        base.quad(p.out, p.low, q.low, q.out, slab, i);
      } else {
        for (const [n, c] of [[0, edge], [1, edge], [2, slab]]) base.quad(p.kerb[n], p.kerb[n + 1], q.kerb[n + 1], q.kerb[n], c, i);
      }
      if (s.wall) {
        const c = s.kerb ? (stripe ? accent : white) : second;
        for (const n of [0, 1, 2]) base.quad(p.wall[n], p.wall[n + 1], q.wall[n + 1], q.wall[n], c, i);
        for (const n of [0, 1, 2]) base.quad(p.cap[n], p.cap[n + 1], q.cap[n + 1], q.cap[n], snowA, i);
        // Close the ends where a wall starts or stops
        const ends = [];
        if (!same(i, i - 1) || !samples[i - 1].wall) ends.push(p);
        if (!t.wall || !same(i + 1, i + 2)) ends.push(q);
        for (const e of ends) {
          base.quad(e.wall[0], e.wall[1], e.wall[2], e.wall[3], c, i);
          base.quad(e.cap[0], e.cap[1], e.cap[2], e.cap[3], snowSide, i);
          if (!s.ice) base.quad(e.flat, e.lip, e.wall[3], e.wall[3], side, i);
        }
      }
    }
    const face = (e) => shut(base, e, s, i, strips, side);
    if (!same(i, i - 1)) face(a);
    if (!same(i + 1, i + 2)) face(b);
  }
  // The wall across the back of the start, in between the ones down the sides.
  {
    const s = samples[0], w = s.w / 2 - WALL_W;
    const line = (d, h, x = w) => [-x, x].map((q) => s.p.clone().addScaledVector(s.t, d).addScaledVector(s.r, q).addScaledVector(s.n, h));
    const band = (rows, c) => rows.slice(1).forEach((b, i) => base.quad(rows[i][0], rows[i][1], b[1], b[0], c, 0));
    const top = WALL_H + 0.17;
    band([line(-0.02, -DEPTH), line(-0.02, WALL_H), line(WALL_W, WALL_H), line(WALL_W, -DEPTH)], second);
    band([line(-0.05, WALL_H), line(0.02, top), line(0.26, top), line(0.33, WALL_H)], snowA);
    band([line(0.27, 0.26), line(0.7, 0.002)], snowA); // drifted up against it
  }
  const ribbon = base.mesh(new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide }));
  const picks = [ribbon];
  if (samples.some((s) => s.ice)) {
    picks.push(ice.mesh(new T.MeshPhongMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide, specular: 0xffffff, shininess: 60 })));
  }

  const paintwork = new PaintMesh(course, look);
  group.add(paintwork.group);
  const ramps = course.ramps.map((o) => {
    const m = rampMesh(course, o, look);
    group.add(m);
    return m;
  });

  const beside = []; // poles and roadside signs, one by one (see signs.js)
  // Supports down to the snow
  for (let i = 10; i < samples.length; i += 22) {
    const s = samples[i];
    if (s.n.y < 0.75) continue;
    const foot = s.p.clone().addScaledVector(s.n, -SLAB - 0.3);
    const base = height(foot.x, foot.z);
    const blocked = samples.some((o) => o.p.y < s.p.y - 3 && Math.hypot(o.p.x - s.p.x, o.p.z - s.p.z) < o.w / 2 + 1.5);
    if (blocked || foot.y - base < 1) continue;
    const h = foot.y - base + 2;
    const parts = [paint(new T.CylinderGeometry(0.55, 0.95, h, 6).translate(foot.x, foot.y - h / 2, foot.z), look.slab)];
    const m = new T.Matrix4().makeBasis(s.r, s.n, s.t.clone().negate()).setPosition(foot);
    parts.push(paint(new T.BoxGeometry(s.curve < 0 ? Math.min(2, s.w * 0.6) : s.w * 0.6, 0.6, 1.4).applyMatrix4(m), look.slab));
    beside.push({ i, foot: foot.clone().setY(base), mid: foot.clone().setY(foot.y - h / 2), top: foot, parts, board: -1 });
  }
  // Rocks, trees and signs are in a mesh of their own, as the snowmobile can take them out of it (wreckage.js).
  const things = course.solids.map(() => []);
  course.rocks.forEach((o, i) => {
    const m = new T.Matrix4().makeBasis(o.right, o.n, o.t.clone().negate()).setPosition(o.p);
    const put = (geo, c) => things[i].push(paint(geo.applyMatrix4(m), c));
    const tone = col(look.rock).multiplyScalar(0.78 + (i % 3) * 0.12);
    const z = o.size;
    put(new T.DodecahedronGeometry(z, 0).scale(1, 0.98, 0.9).rotateY(o.turn).translate(0, z * 0.32, 0), tone);
    put(new T.DodecahedronGeometry(z * 0.5, 0).rotateY(o.turn * 2).translate(z * 0.72, z * 0.1, z * 0.35), tone.clone().multiplyScalar(0.85));
    put(new T.DodecahedronGeometry(z * 0.62, 0).scale(1, 0.42, 0.9).rotateY(o.turn).translate(0, z * 1.12, 0), look.snow);
  });
  course.trees.forEach((o, i) => {
    const g = treeGeometry(look).rotateY(o.turn).scale(o.size, o.size * (0.92 + (i % 4) * 0.06), o.size).translate(o.p.x, o.p.y - 0.25, o.p.z);
    things[course.rocks.length + i].push(g);
  });
  // One end of a metre of track, for when what came before or after it has been shot away.
  const cap = (i, far) => {
    const o = samples[i], j = far ? i + 1 : i, one = builder();
    const strips = o.curve || samples[i + 1].curve ? fine : 1;
    const e = ring(samples[j], j, o.wall, o.ice, strips);
    shut(one, e, o, i, strips, o.ice ? iceSide : o.soil ? soilSide : snowSide);
    // From the snow down to the board, which is hidden inside otherwise
    const deep = [e.deep[0], e.deep.at(-1)];
    one.quad(e.l.flat, e.r.flat, deep[1], deep[0], o.ice ? iceSide : o.soil ? soilSide : snowSide, i);
    one.quad(deep[0], deep[1], e.under.at(-1), e.under[0], under, i);
    if (o.wall) for (const k of ['l', 'r']) {
      one.quad(...e[k].wall, o.kerb ? accent : second, i);
      one.quad(...e[k].cap, snowSide, i);
    }
    return one.mesh(ribbon.material);
  };
  const firstSign = course.rocks.length + course.trees.length;
  const words = messages(course, look, (g, i) => things[firstSign + i].push(g));
  const faces = signs(course, look, beside);
  for (const boards of [faces, words]) if (boards) group.add(boards);
  const flags = [];
  const arch = (s, main, trim, check) => {
    const m = new T.Matrix4().makeBasis(s.r, s.n, s.t.clone().negate()).setPosition(s.p);
    const list = [];
    const w = s.w / 2 + EDGE + 0.36; // clear of the path
    const box = (x, y, sx, sy, sz, c) => list.push(paint(new T.BoxGeometry(sx, sy, sz).translate(x, y, 0).applyMatrix4(m), c));
    // Where the sides are raised or lowered, the posts still start at the edges, and the beam clears both.
    const edge = Course.edge(s, EDGE), up = Math.max(0, edge);
    m.multiply(new T.Matrix4().makeTranslation(0, up, 0));
    for (const x of [-w, w]) {
      const more = up - edge;
      box(x, 2.4 - more / 2, 0.7, 7.2 + more, 0.7, main);
      box(x, 6.3, 0.95, 0.6, 0.95, trim);
    }
    if (check) {
      const n = Math.round(w * 2);
      const cw = (w * 2) / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) {
        box(-w + (i + 0.5) * cw, 4.75 + j * 0.8, cw, 0.8, 0.4, (i + j) % 2 ? 0x15233a : 0xffffff);
      }
    } else box(0, 5.2, w * 2, 1.2, 0.4, trim);
    const mesh = new T.Mesh(merge(list), new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    mesh.castShadow = true;
    group.add(mesh);
    flags.push({ mesh, i: s.s });
  };
  let line = null;
  arch(samples[8], look.second, look.accent);
  for (const gate of course.gates) {
    if (gate.type === 'finish') { arch(gate.s, look.accent, 0xffffff, true); group.add((line = lineMesh(course, gate.s))); }
    else arch(gate.s, 0xffffff, 0xffb800);
  }
  // Meshes made of many things, each of which can be taken out again
  const together = (list) => {
    if (!list.some((parts) => parts.length)) return null;
    const mesh = new T.Mesh(merge(list.flat()), new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    let at = 0;
    const ranges = list.map((parts) => {
      const count = parts.reduce((n, g) => n + (g.index || g.attributes.position).count, 0);
      return [(at += count) - count, count];
    });
    return { mesh, ranges };
  };
  const standing = together(things), posts = together(beside.map((o) => o.parts));
  group.userData = {
    things: standing && { ...standing, boards: words, signs: firstSign }, roadside: posts && { ...posts, boards: faces, list: beside.map(({ parts, ...o }) => o) },
    picks, ramps, paint: paintwork, arches: flags, line, cap,
  };
  return group;
}

// The finish line, in checks across the snow.
function lineMesh(course, s) {
  const pos = [], colour = [];
  const w = s.w / 2 - WALL_W, n = 2 * Math.round(w / LINE * 1.5), rows = 3;
  const at = (i, j) => onSnow(course, s.s + (LINE * j) / rows, -w + (2 * w * i) / n, 0.02);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < rows; j++) {
      const k = new T.Color((i + j) % 2 ? 0x15233a : 0xffffff);
      for (const v of [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1)]) { pos.push(v.x, v.y, v.z); colour.push(k.r, k.g, k.b); }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colour, 3));
  g.computeVertexNormals();
  const m = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.receiveShadow = true;
  return m;
}

// Follows the snow: a place along (in metres, over the whole course), across, and above it.
function onSnow(course, s, x, h) {
  const { samples } = course;
  const i = Math.max(0, Math.min(samples.length - 1, Math.floor(s)));
  const a = samples[i], b = samples[i + 1]?.run === a.run ? samples[i + 1] : null;
  const f = s - i;
  h += course.bedAt(s, x)?.h || 0;
  if (!b) return a.p.clone().addScaledVector(a.t, f).addScaledVector(a.r, x).addScaledVector(a.n, h);
  const r = a.r.clone().lerp(b.r, f).normalize(), n = a.n.clone().lerp(b.n, f).normalize();
  return a.p.clone().lerp(b.p, f).addScaledVector(r, x).addScaledVector(n, h);
}

// A ramp: packed snow on top, boards down the sides, and a bright lip.
const STEPS = 10;
function rampMesh(course, o, look) {
  const col = (hex) => new T.Color(hex);
  const snow = [col(look.snow), col(look.snow).lerp(col(look.snowLow), 0.45)];
  const side = col(look.second), lip = col(look.accent), white = col(0xffffff);
  const first = o.i - Math.floor(o.m); // where its piece begins
  const at = (l, q, h) => {
    const d = l - o.l / 2;
    return onSnow(course, first + o.m + d * o.cos - q * o.sin, o.x + d * o.sin + q * o.cos, h);
  };
  const pos = [], colour = [];
  const quad = (a, b, c, d, k) => { for (const v of [a, b, c, a, c, d]) { pos.push(v.x, v.y, v.z); colour.push(k.r, k.g, k.b); } };
  const w = o.w / 2;
  for (let i = 0; i < STEPS; i++) {
    const a = (o.l * i) / STEPS, b = (o.l * (i + 1)) / STEPS;
    const ha = (q) => rampTop(o, a, q) + 0.012, hb = (q) => rampTop(o, b, q) + 0.012;
    const last = i === STEPS - 1;
    // Cut across as well, so a turned ramp still lies on a bending run.
    for (let k = 0; k < 4; k++) {
      const q0 = -w + (o.w * k) / 4, q1 = q0 + o.w / 4;
      quad(at(a, q0, ha(q0)), at(a, q1, ha(q1)), at(b, q1, hb(q1)), at(b, q0, hb(q0)), last ? (k % 2 ? white : lip) : snow[i % 2]);
    }
    for (const q of [-w, w]) quad(at(a, q, ha(q)), at(b, q, hb(q)), at(b, q, -0.2), at(a, q, -0.2), side);
  }
  for (let k = 0; k < 4; k++) {
    const q0 = -w + (o.w * k) / 4, q1 = q0 + o.w / 4;
    quad(at(o.l, q0, rampTop(o, o.l, q0) + 0.012), at(o.l, q1, rampTop(o, o.l, q1) + 0.012), at(o.l, q1, -0.2), at(o.l, q0, -0.2), side.clone().multiplyScalar(k % 2 ? 1 : 0.86));
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colour, 3));
  g.computeVertexNormals();
  const m = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide }));
  m.castShadow = m.receiveShadow = true;
  m.userData.item = { piece: o.piece, k: o.k };
  return m;
}

// Moguls, soil, and whatever is painted on a piece, as thin sheets over the run. Built in blocks, so
// that a brush stroke only has to redraw what it touches.
const BLOCK = 32; // metres
const speck = (i, j) => { const v = Math.sin(i * 41.3 + j * 289.1) * 9301.7; return v - Math.floor(v); };
export class PaintMesh {
  constructor(course, look) {
    this.course = course;
    const col = (hex) => new T.Color(hex);
    this.tones = {
      [ICE_ON]: [col(look.snow).lerp(col(0x2c9fe0), 0.82), col(look.snow).lerp(col(0x4fbdf0), 0.72)],
      [SNOW_ON]: [col(look.snow), col(look.snow).lerp(col(look.snowLow), 0.62)],
      [SOIL_ON]: SOIL.slice(0, 3).map(col),
    };
    const both = { vertexColors: true, flatShading: true, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 };
    const dull = new T.MeshLambertMaterial(both);
    this.material = { [ICE_ON]: new T.MeshPhongMaterial({ ...both, specular: 0xffffff, shininess: 60 }), [SNOW_ON]: dull, [SOIL_ON]: dull };
    this.shade = new T.Color();
    this.group = new T.Group();
    this.blocks = new Map();
    if (course.paint.size || course.bumps || course.samples.some((s) => s.soil)) for (let b = 0; b * BLOCK < course.samples.length; b++) this.draw(b);
  }

  // Redraws the blocks around these metres of the course.
  update(from, to) {
    for (let b = Math.max(0, Math.floor((from - 1) / BLOCK)); b <= Math.floor((to + 1) / BLOCK); b++) this.draw(b);
  }

  // A metre of soil with nothing on it, in lumps twice the size.
  plain(i, s, { pos, colour }) {
    const lim = s.w / 2 - (s.wall ? 0.7 : 0.55);
    const xs = [-lim];
    for (let x = Math.ceil(0.4 - lim); x < lim - 0.3; x++) xs.push(x);
    xs.push(lim);
    const line = (j) => xs.map((x, k) => {
      const end = k === 0 || k === xs.length - 1;
      if (end) return onSnow(this.course, j + 0.25 + (j > i ? 0.01 : 0), x, 0.014);
      const across = x + (speck(j, k) - 0.5) * 0.6, along = j + 0.25 + (speck(k, j + 0.5) - 0.5) * 0.6;
      return onSnow(this.course, along, across, 0.014 + clods(along, across));
    });
    const a = line(i), b = line(i + 1);
    for (let k = 0; k < xs.length - 1; k++) {
      const q = (i + k) % 2 ? [a[k], a[k + 1], b[k + 1], b[k]] : [a[k + 1], b[k + 1], b[k], a[k]];
      [[0, 1, 2], [0, 2, 3]].forEach((face, n) => {
        const c = this.earth(i * 2, (xs[k] + 10) * 2, n);
        for (const f of face) { pos.push(q[f].x, q[f].y, q[f].z); colour.push(c.r, c.g, c.b); }
      });
    }
  }

  // Soil goes from light to dark in broad patches, with a little difference from one lump to the next.
  earth(row, c, i) {
    const [mid, dark, light] = this.tones[SOIL_ON];
    const patch = patchy(row / 9 + 400, c / 9);
    const k = Math.min(1, patch * 1.5) + (speck(row * 2 + i, c) - 0.5) * 0.5;
    return this.shade.copy(mid).lerp(k > 0.4 ? dark : light, Math.min(1, Math.abs(k - 0.4) * 1.3));
  }

  draw(b) {
    const old = this.blocks.get(b);
    for (const m of old || []) { this.group.remove(m); m.geometry.dispose(); }
    this.blocks.delete(b);
    const { samples, paint, bumps } = this.course;
    const sheets = [SNOW_ON, ICE_ON, SOIL_ON].map(() => ({ pos: [], colour: [] }));
    const n = PAINT.cols;
    for (let row = b * BLOCK * 2; row < (b + 1) * BLOCK * 2; row++) {
      const s = samples[row >> 1], t = samples[(row + 1) >> 1];
      if (!s || !t || s.run !== t.run || this.course.gone?.has(row >> 1)) continue;
      const ma = paint.get(s.piece), mb = paint.get(t.piece);
      const from = Math.max(0, ((row >> 1) - 1) * SNOW.cols);
      const hilly = !!bumps && bumps.subarray(from, ((row >> 1) + 3) * SNOW.cols).some((h) => h > 0);
      if (!ma && !mb && !hilly && !s.soil && !t.soil) continue;
      const next = samples[(row >> 1) + 1];
      if (s.soil && !ma && !hilly && row % 2 === 0 && next?.run === s.run && next.soil && !paint.has(next.piece)) {
        this.plain(row >> 1, s, sheets[SOIL_ON]);
        row++;
        continue;
      }
      const lim = s.w / 2 - (s.ice ? 0.02 : s.wall ? 0.7 : 0.55);
      const on = (o, mask, r, c) => groundIn(groundOf(o), mask?.[(o.m * 2 + (r & 1)) * n + c]);
      // Middles of the cells across this row, with the outer ones stretched to the edge.
      const cells = [];
      for (let c = 0; c < n; c++) { const x = (c + 0.5) * PAINT.cell - 10; if (Math.abs(x) < lim) cells.push([x, on(s, ma, row, c), on(t, mb, row + 1, c)]); }
      if (!cells.length) continue;
      cells.unshift([-lim, cells[0][1], cells[0][2]]);
      cells.push([lim, cells.at(-1)[1], cells.at(-1)[2]]);
      const hill = (r, x) => (hilly ? this.course.bumpAt((r + 0.5) / 2, x).h : 0);
      const at = (r, x, more = 0) => onSnow(this.course, (r + 0.5) / 2 + (r > row ? 0.02 : 0), x, 0.014 + hill(r, x) + more); // overlapping, so no seams show
      // The same for soil, with its clods, and the corners pushed about so that it does not look tiled.
      const dirt = (r, k) => {
        const [x] = cells[k];
        if (k === 0 || k === last) return at(r, x);
        const r1 = r + (speck(k, r + 0.5) - 0.5) * 0.68, x1 = x + (speck(r, k) - 0.5) * 0.34;
        return at(r1, x1, clods((r1 + 0.5) / 2, x1));
      };
      const last = cells.length - 1;
      const up = cells.map(([x]) => hill(row, x) + hill(row + 1, x) > 0);
      sheets.forEach(({ pos, colour }, ground) => {
        const same = groundOf(s) === ground && groundOf(t) === ground; // the run already looks like that
        const rough = ground === SOIL_ON; // but does not have the clods
        if (same && !hilly && !rough) return;
        if (!cells.some((k) => k[1] === ground || k[2] === ground)) return;
        const tones = this.tones[ground];
        const fan = (p, tone, c) => {
          for (let i = 1; i < p.length - 1; i++) {
            const k = rough ? this.earth(row, c, i) : tone;
            for (const v of [p[0], p[i], p[i + 1]]) { pos.push(v.x, v.y, v.z); colour.push(k.r, k.g, k.b); }
          }
        };
        const band = tones[Math.floor((row >> 1) / (ground === ICE_ON ? 5 : 8)) % 2];
        const clear = (k) => cells[k][1] === ground && cells[k][2] === ground && !up[k];
        for (let c = 0; c < last; c++) {
          if (same && !rough && !up[c] && !up[c + 1]) continue;
          if (!rough && !s.curve && !t.curve && clear(c) && clear(c + 1)) { // a whole stretch at once
            let e = c + 1;
            while (e < last && clear(e + 1)) e++;
            fan([at(row, cells[c][0]), at(row, cells[e][0]), at(row + 1, cells[e][0]), at(row + 1, cells[c][0])], band);
            c = e - 1;
            continue;
          }
          // Corners in or out: the edge runs through the middles of the sides between them.
          const q = [[row, c, 1], [row, c + 1, 1], [row + 1, c + 1, 2], [row + 1, c, 2]].map(([r, k, j]) => ({ r, k, in: cells[k][j] === ground }));
          if (!q.some((o) => o.in)) continue;
          const p = [];
          q.forEach((o, i) => {
            const next = q[(i + 1) % 4];
            const x = cells[o.k][0];
            if (o.in) p.push(rough ? dirt(o.r, o.k) : at(o.r, x));
            if (o.in !== next.in) p.push(at(o.r, x).lerp(at(next.r, cells[next.k][0]), 0.5));
          });
          if (rough && (row + c) % 2) p.push(p.shift()); // cut the other way every other time
          fan(p, band, c);
        }
      });
    }
    const made = [];
    for (const kind in sheets) {
      const { pos, colour } = sheets[kind];
      if (!pos.length) continue;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(colour, 3));
      g.computeVertexNormals();
      const m = new T.Mesh(g, this.material[kind]);
      m.receiveShadow = true;
      made.push(m);
    }
    if (!made.length) return;
    this.blocks.set(b, made);
    this.group.add(...made);
  }
}

// A translucent sheet over one piece, to show what is selected in the editor.
export function pieceHighlight(course, piece) {
  const pos = [];
  const { samples } = course;
  for (let i = 0; i < samples.length - 1; i++) {
    const s = samples[i], t = samples[i + 1];
    if (s.piece !== piece || s.run !== t.run) continue;
    const at = (o, x) => o.p.clone().addScaledVector(o.r, x * (o.w / 2)).addScaledVector(o.n, 0.12 + o.curve * (x * o.w / 2) ** 2);
    const strips = s.curve || t.curve ? 16 : 1;
    for (let n = 0; n < strips; n++) {
      const l = -1 + (2 * n) / strips, r = -1 + (2 * (n + 1)) / strips;
      const q = [at(s, l), at(s, r), at(t, r), at(t, l)];
      for (const k of [0, 1, 2, 0, 2, 3]) pos.push(q[k].x, q[k].y, q[k].z);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  return new T.Mesh(g, new T.MeshBasicMaterial({ color: 0xffb800, transparent: true, opacity: 0.55, side: T.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }));
}

// A ring on the snow around a picked cone, rock or ramp.
export function itemRing(o) {
  const [x, z, turn] = o.l ? [o.w * 0.72, o.l * 0.72, -Math.atan2(o.sin, o.cos)] : [o.size || 0.5, o.size || 0.5, 0];
  return ring(o.l ? 1.08 : 1.35, x, z, turn, o.right, o.n, o.t, o.p);
}

// The path of a picked bear: a line of dashes on the snow, and a disc at each stop.
export function pathMarks(course, o) {
  const at = { p: new T.Vector3(), n: new T.Vector3() };
  const g = new T.Group();
  g.add(itemRing({ ...o, size: o.size * 1.1 }));
  const paintOn = () => new T.MeshBasicMaterial({ color: 0xffb800, side: T.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const mark = (geo, s, x, along, across) => {
    const { t, r } = course.spot(s, x, at);
    const f = t.clone().multiplyScalar(along).addScaledVector(r, across).normalize();
    const m = new T.Mesh(geo, paintOn());
    m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(at.n.clone().cross(f).normalize(), at.n, f));
    m.position.copy(at.p).addScaledVector(at.n, 0.1);
    g.add(m);
  };
  const dash = new T.PlaneGeometry(0.22, 0.8).rotateX(-Math.PI / 2);
  const legs = o.round ? o.legs : o.legs.slice(0, o.legs.length / 2);
  for (const { a, b, len } of legs) {
    const n = Math.max(1, Math.round(len / 1.4));
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      mark(dash, a.s + (b.s - a.s) * u, a.x + (b.x - a.x) * u, b.s - a.s, b.x - a.x);
    }
  }
  const disc = new T.CircleGeometry(0.7, 20).rotateX(-Math.PI / 2);
  for (const { s, x } of o.path.slice(1)) mark(disc, s, x, 1, 0);
  return g;
}

// Shows how much a brush will cover.
export function brushRing(radius, { right, n, t, p }) { return ring(1 + 0.12 / radius, radius, radius, 0, right, n, t, p); }

function ring(outer, x, z, turn, right, n, t, p) {
  const m = new T.Mesh(new T.RingGeometry(1, outer, 36).rotateX(-Math.PI / 2).scale(x, 1, z).rotateY(turn),
    new T.MeshBasicMaterial({ color: 0xffb800, side: T.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
  m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(right, n, t.clone().negate()));
  m.position.copy(p).addScaledVector(n, 0.1);
  return m;
}

export function dispose(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose();
    if (o.material) for (const m of [].concat(o.material)) { m.map?.dispose(); m.dispose(); }
    o.dispose?.();
  });
}
