// Draws a course: snow ribbon, kerbs, walls, gates, rocks and supports.
import * as T from '../vendor/three.module.min.js';
import { WALL_H, SLAB } from './course.js';
import { merge, paint } from './scenery.js';

const SNOW = 0.65; // how deep the snow lies on the board

export function courseMesh(course, look, height) {
  const group = new T.Group();
  const col = (hex) => new T.Color(hex);
  const snowA = col(look.snow), snowB = col(look.snow).lerp(col(look.snowLow), 0.62);
  const iceA = col(look.snow).lerp(col(0x4fbdf0), 0.72), iceB = col(look.snow).lerp(col(0x2c9fe0), 0.82);
  const accent = col(look.accent), white = col(0xffffff), second = col(look.second);
  const slab = col(look.slab), under = col(look.slab).multiplyScalar(0.7);

  const snowSide = col(look.snowLow).lerp(col(look.slab), 0.12);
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
    const mesh = (material) => {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(colour, 3));
      g.computeVertexNormals();
      const m = new T.Mesh(g, material);
      m.castShadow = m.receiveShadow = true;
      m.userData.faceSample = faceSample;
      group.add(m);
      return m;
    };
    return { quad, mesh };
  };
  const base = builder(); // kerbs, walls, slab and packed snow
  const ice = builder(); // glossy, so it gets its own material

  // The board under the snow, and the snow lying on it. The top of the snow is the skiing surface.
  const lump = (i, side) => { const v = Math.sin(i * 12.9898 + side * 78.233) * 43758.5; return v - Math.floor(v); };
  const ring = (s, i, wall, icy) => {
    const at = (x, h) => s.p.clone().addScaledVector(s.r, x).addScaledVector(s.n, h);
    const w = s.w / 2;
    const o = {};
    for (const [k, d] of [['l', -1], ['r', 1]]) {
      const j = Math.floor(i / 2);
      const soft = lump(j, d) * 0.3;
      o[k] = {
        out: at(d * (w + 0.4), -SNOW), low: at(d * (w + 0.05), -SLAB - 0.15),
        // Snow is flat, then rounds over and drops to the kerb, or drifts up against a wall.
        flat: icy ? at(d * w, 0) : at(d * (w - (wall ? 1 : 0.5) - soft), 0),
        lip: icy ? at(d * w, 0) : wall ? at(d * (w - 0.27), 0.16 + soft * 0.7) : at(d * (w - 0.1 - soft * 0.5), -0.2),
        foot: wall && !icy ? at(d * (w - 0.27), 0.16 + soft * 0.7) : at(d * (w + 0.02), -SNOW),
        wall: [at(d * w, -SNOW), at(d * w, WALL_H), at(d * (w - 0.28), WALL_H), at(d * (w - 0.28), -SNOW)],
        cap: [at(d * (w + 0.05), WALL_H), at(d * (w - 0.02), WALL_H + 0.14 + soft * 0.2), at(d * (w - 0.26), WALL_H + 0.14 + soft * 0.2), at(d * (w - 0.33), WALL_H)],
      };
    }
    return o;
  };
  const { samples } = course;
  const same = (i, j) => samples[i] && samples[j] && samples[i].run === samples[j].run;
  for (let i = 0; i < samples.length - 1; i++) {
    const s = samples[i], t = samples[i + 1];
    if (s.run !== t.run) continue;
    const a = ring(s, i, s.wall, s.ice), b = ring(t, i + 1, s.wall, s.ice);
    const band = Math.floor(i / 8) % 2;
    const stripe = Math.floor(i / 3) % 2;
    const edge = s.kerb ? (stripe ? accent : white) : second;
    if (s.ice) ice.quad(a.l.flat, a.r.flat, b.r.flat, b.l.flat, Math.floor(i / 5) % 2 ? iceA : iceB, i);
    else base.quad(a.l.flat, a.r.flat, b.r.flat, b.l.flat, band ? snowA : snowB, i);
    for (const k of ['l', 'r']) {
      const p = a[k], q = b[k];
      if (!s.ice) base.quad(p.flat, p.lip, q.lip, q.flat, s.wall ? snowA : edge, i); // dyed snow marks an open edge
      if (!s.wall || s.ice) base.quad(p.lip, p.foot, q.foot, q.lip, s.ice ? iceSide : snowSide, i);
      base.quad(p.foot, p.out, q.out, q.foot, edge, i);
      base.quad(p.out, p.low, q.low, q.out, slab, i);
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
          if (!s.ice) base.quad(e.flat, e.lip, e.wall[3], e.wall[3], snowSide, i);
        }
      }
    }
    base.quad(a.r.low, a.l.low, b.l.low, b.r.low, under, i);
    const face = (e) => {
      base.quad(e.l.flat, e.r.flat, e.r.foot, e.l.foot, s.ice ? iceSide : snowSide, i);
      base.quad(e.l.out, e.r.out, e.r.low, e.l.low, accent, i);
    };
    if (!same(i, i - 1)) face(a);
    if (!same(i + 1, i + 2)) face(b);
  }
  const ribbon = base.mesh(new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide }));
  const picks = [ribbon];
  if (samples.some((s) => s.ice)) {
    picks.push(ice.mesh(new T.MeshPhongMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide, specular: 0xffffff, shininess: 60 })));
  }

  const solid = [];
  // Supports down to the snow
  for (let i = 10; i < samples.length; i += 22) {
    const s = samples[i];
    if (s.n.y < 0.75) continue;
    const foot = s.p.clone().addScaledVector(s.n, -SLAB - 0.3);
    const base = height(foot.x, foot.z);
    const blocked = samples.some((o) => o.p.y < s.p.y - 3 && Math.hypot(o.p.x - s.p.x, o.p.z - s.p.z) < o.w / 2 + 1.5);
    if (blocked || foot.y - base < 1) continue;
    const h = foot.y - base + 2;
    solid.push(paint(new T.CylinderGeometry(0.55, 0.95, h, 6).translate(foot.x, foot.y - h / 2, foot.z), look.slab));
    const m = new T.Matrix4().makeBasis(s.r, s.n, s.t.clone().negate()).setPosition(foot);
    solid.push(paint(new T.BoxGeometry(s.w * 0.6, 0.6, 1.4).applyMatrix4(m), look.slab));
  }
  course.rocks.forEach((o, i) => {
    const m = new T.Matrix4().makeBasis(o.right, o.n, o.t.clone().negate()).setPosition(o.p);
    const put = (geo, c) => solid.push(paint(geo.applyMatrix4(m), c));
    const tone = col(look.rock).multiplyScalar(0.78 + (i % 3) * 0.12);
    const z = o.size;
    put(new T.DodecahedronGeometry(z, 0).scale(1, 0.98, 0.9).rotateY(o.turn).translate(0, z * 0.32, 0), tone);
    put(new T.DodecahedronGeometry(z * 0.5, 0).rotateY(o.turn * 2).translate(z * 0.72, z * 0.1, z * 0.35), tone.clone().multiplyScalar(0.85));
    put(new T.DodecahedronGeometry(z * 0.62, 0).scale(1, 0.42, 0.9).rotateY(o.turn).translate(0, z * 1.12, 0), look.snow);
  });
  const flags = [];
  const arch = (s, main, trim, check) => {
    const m = new T.Matrix4().makeBasis(s.r, s.n, s.t.clone().negate()).setPosition(s.p);
    const list = [];
    const w = s.w / 2 + 0.5;
    const box = (x, y, sx, sy, sz, c) => list.push(paint(new T.BoxGeometry(sx, sy, sz).translate(x, y, 0).applyMatrix4(m), c));
    for (const x of [-w, w]) {
      box(x, 2.4, 0.7, 7.2, 0.7, main);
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
    flags.push(mesh);
  };
  arch(samples[8], look.second, look.accent);
  for (const gate of course.gates) {
    if (gate.type === 'finish') arch(gate.s, look.accent, 0xffffff, true);
    else arch(gate.s, 0xffffff, 0xffb800);
  }
  if (solid.length) {
    const m = new T.Mesh(merge(solid), new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  group.userData = { picks, gates: flags.slice(1) };
  return group;
}

// A translucent sheet over one piece, to show what is selected in the editor.
export function pieceHighlight(course, piece) {
  const pos = [];
  const { samples } = course;
  for (let i = 0; i < samples.length - 1; i++) {
    const s = samples[i], t = samples[i + 1];
    if (s.piece !== piece || s.run !== t.run) continue;
    const at = (o, x) => o.p.clone().addScaledVector(o.r, x * (o.w / 2)).addScaledVector(o.n, 0.12);
    const q = [at(s, -1), at(s, 1), at(t, 1), at(t, -1)];
    for (const k of [0, 1, 2, 0, 2, 3]) pos.push(q[k].x, q[k].y, q[k].z);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  return new T.Mesh(g, new T.MeshBasicMaterial({ color: 0xffb800, transparent: true, opacity: 0.55, side: T.DoubleSide, depthWrite: false }));
}

// A ring on the snow around a picked cone or rock.
export function itemRing(o) {
  const m = new T.Mesh(new T.RingGeometry(1, 1.35, 28).rotateX(-Math.PI / 2).scale(o.size || 0.5, 1, o.size || 0.5),
    new T.MeshBasicMaterial({ color: 0xffb800, side: T.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
  m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(o.right, o.n, o.t.clone().negate()));
  m.position.copy(o.p).addScaledVector(o.n, 0.1);
  return m;
}

export function dispose(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose();
    if (o.material) for (const m of [].concat(o.material)) m.dispose();
    o.dispose?.();
  });
}
