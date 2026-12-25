// Draws a course: snow ribbon, kerbs, walls, gates, pylons and supports.
import * as T from '../vendor/three.module.min.js';
import { WALL_H, SLAB } from './course.js';
import { merge, paint } from './scenery.js';

const EDGE = 0.55;

export function courseMesh(course, look, height) {
  const group = new T.Group();
  const col = (hex) => new T.Color(hex);
  const snowA = col(look.snow), snowB = col(look.snow).lerp(col(look.snowLow), 0.62);
  const iceA = col(look.snow).lerp(col(0x5cc3ee), 0.5), iceB = col(look.snow).lerp(col(0x3aa9e0), 0.62);
  const accent = col(look.accent), white = col(0xffffff), second = col(look.second);
  const slab = col(look.slab), under = col(look.slab).multiplyScalar(0.7);

  const pos = [], colour = [], faceSample = [];
  const quad = (a, b, c, d, k, i) => {
    for (const v of [a, b, c, a, c, d]) {
      pos.push(v.x, v.y, v.z);
      colour.push(k.r, k.g, k.b);
    }
    faceSample.push(i, i);
  };
  // Outline of the ribbon at one sample.
  const ring = (s) => {
    const at = (x, h) => s.p.clone().addScaledVector(s.r, x).addScaledVector(s.n, h);
    const w = s.w / 2;
    return {
      l: at(-w, 0), le: at(-w + EDGE, 0), re: at(w - EDGE, 0), r: at(w, 0),
      lb: at(-w + 0.3, -SLAB), rb: at(w - 0.3, -SLAB),
      wl: [at(-w, 0), at(-w, WALL_H), at(-w + 0.28, WALL_H), at(-w + 0.28, 0)],
      wr: [at(w - 0.28, 0), at(w - 0.28, WALL_H), at(w, WALL_H), at(w, 0)],
    };
  };
  const { samples } = course;
  let a = ring(samples[0]);
  for (let i = 0; i < samples.length - 1; i++) {
    const s = samples[i], t = samples[i + 1];
    const b = ring(t);
    if (s.run === t.run) {
      const band = Math.floor(i / 8) % 2;
      const top = s.ice ? (band ? iceA : iceB) : band ? snowA : snowB;
      const stripe = Math.floor(i / 3) % 2;
      const edge = s.kerb ? (stripe ? accent : white) : second;
      quad(a.le, a.re, b.re, b.le, top, i);
      quad(a.l, a.le, b.le, b.l, edge, i);
      quad(a.re, a.r, b.r, b.re, edge, i);
      quad(a.lb, a.l, b.l, b.lb, slab, i);
      quad(a.r, a.rb, b.rb, b.r, slab, i);
      quad(a.rb, a.lb, b.lb, b.rb, under, i);
      if (s.wall && t.wall) {
        for (const side of ['wl', 'wr']) {
          const p = a[side], q = b[side];
          const k = s.kerb ? (stripe ? accent : white) : white;
          quad(p[0], p[1], q[1], q[0], k, i);
          quad(p[1], p[2], q[2], q[1], s.kerb ? k : second, i);
          quad(p[2], p[3], q[3], q[2], k, i);
        }
      }
      const last = i === samples.length - 2 || samples[i + 2].run !== t.run;
      if (last) quad(b.lb, b.l, b.r, b.rb, accent, i);
      if (i === 0 || samples[i - 1].run !== s.run) quad(a.rb, a.r, a.l, a.lb, accent, i);
    }
    a = b;
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colour, 3));
  g.computeVertexNormals();
  const ribbon = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide }));
  ribbon.castShadow = ribbon.receiveShadow = true;
  ribbon.userData.faceSample = faceSample;
  group.add(ribbon);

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
  for (const o of course.pylons) {
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), o.n);
    const put = (geo, y, c) => solid.push(paint(geo.translate(0, y, 0).applyQuaternion(q).translate(o.p.x, o.p.y, o.p.z), c));
    put(new T.CylinderGeometry(0.42, o.r, 1.1, 8), 0.55, look.accent);
    put(new T.CylinderGeometry(0.3, 0.42, 0.7, 8), 1.45, 0xffffff);
    put(new T.CylinderGeometry(0.12, 0.3, 0.8, 8), 2.2, look.accent);
  }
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
  group.userData = { ribbon, gates: flags.slice(1) };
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

export function dispose(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose();
    if (o.material) for (const m of [].concat(o.material)) m.dispose();
    o.dispose?.();
  });
}
