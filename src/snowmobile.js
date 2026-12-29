// The snowmobile that admins can ride. How it drives is in physics.js (drive), how the rider sits in body.js
// (ride), and the marks it leaves in effects.js (tread). This is what it looks like, and what becomes of it
// once the rider has been thrown off.
import * as T from '../vendor/three.module.min.js';
import { BAR, V } from './body.js';
import { markSkier } from './blur.js';
import { Course, WALL_H, WALL_W } from './course.js';
import { merge, paint } from './scenery.js';

const BODY = 0x1d2736, HOOD = 0xffb800, DARK = 0x12161f, SEAT = 0x262c38, METAL = 0x9aa5b8, GLASS = 0x8fc4ea;
const LUGS = 20;
const LOOP = { front: -0.12, back: 1.16, r: 0.17 }; // the path of the belt, seen from the side

const box = (x, y, z, sx, sy, sz, c) => paint(new T.BoxGeometry(sx, sy, sz).translate(x, y, z), c);
const wheel = (x, y, z, r, w, c) => paint(new T.CylinderGeometry(r, r, w, 9).rotateZ(Math.PI / 2).translate(x, y, z), c);

// A shape through slices from front to back: [z, half its width below, and above, bottom, top].
function loft(slices, c) {
  const pos = [];
  const ring = ([z, low, high, y0, y1]) => [[-low, y0, z], [low, y0, z], [high, y1, z], [-high, y1, z]];
  const quad = (a, b, d, e) => { for (const p of [a, b, d, a, d, e]) pos.push(...p); };
  const rings = slices.map(ring);
  quad(...rings[0].toReversed());
  quad(...rings.at(-1));
  for (let i = 1; i < rings.length; i++) for (let k = 0; k < 4; k++) quad(rings[i - 1][k], rings[i - 1][(k + 1) % 4], rings[i][(k + 1) % 4], rings[i][k]);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  return paint(g, c);
}

export class Snowmobile {
  constructor() {
    this.group = new T.Group();
    const material = markSkier(new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    const add = (parts) => {
      const o = new T.Mesh(merge(parts), material);
      o.castShadow = true;
      o.frustumCulled = false;
      this.group.add(o);
      return o;
    };
    const both = (make) => [-1, 1].flatMap(make);
    add([
      loft([[-1.34, 0.15, 0.1, 0.34, 0.46], [-1.05, 0.35, 0.22, 0.27, 0.67], [-0.55, 0.4, 0.27, 0.25, 0.88], [-0.2, 0.33, 0.19, 0.3, 0.91]], HOOD),
      loft([[-1.3, 0.24, 0.2, 0.22, 0.36], [-0.9, 0.41, 0.41, 0.2, 0.4], [-0.15, 0.4, 0.4, 0.22, 0.42]], BODY),
      loft([[-0.3, 0.27, 0.24, 0.35, 0.52], [1.44, 0.26, 0.22, 0.38, 0.52]], BODY), // over the belt
      loft([[-0.2, 0.15, 0.1, 0.5, 0.74], [0.1, 0.18, 0.14, 0.5, 0.69], [0.85, 0.18, 0.15, 0.5, 0.71], [1.12, 0.16, 0.12, 0.5, 0.8]], SEAT),
      paint(new T.BoxGeometry(0.42, 0.34, 0.02).rotateX(-0.6).translate(0, 1.0, -0.56), GLASS),
      box(0, 0.6, -1.13, 0.24, 0.08, 0.1, 0xfff3c4), box(0, 0.6, 1.46, 0.3, 0.06, 0.03, 0xe5332a),
      box(0, 0.3, 1.5, 0.44, 0.3, 0.02, DARK), box(0, 0.47, 1.52, 0.5, 0.035, 0.035, METAL),
      ...both((k) => [
        box(k * 0.36, 0.28, 0.45, 0.2, 0.03, 1.3, DARK), box(k * 0.45, 0.31, 0.45, 0.02, 0.05, 1.3, METAL),
        box(k * 0.42, 0.33, -0.55, 0.01, 0.05, 0.6, HOOD), box(k * 0.262, 0.44, 0.7, 0.01, 0.06, 1.1, HOOD),
        paint(new T.BoxGeometry(0.3, 0.045, 0.07).rotateZ(k * 0.25).translate(k * 0.38, 0.23, -0.9), METAL),
        paint(new T.BoxGeometry(0.26, 0.035, 0.05).rotateZ(k * 0.45).translate(k * 0.4, 0.3, -1.04), METAL),
        box(k * 0.5, 0.2, -0.95, 0.06, 0.28, 0.07, METAL),
      ]),
      // The belt and its wheels
      box(0, 0.19, (LOOP.front + LOOP.back) / 2, 0.38, LOOP.r * 2 - 0.04, LOOP.back - LOOP.front, DARK),
      ...[LOOP.front, LOOP.back].map((z) => wheel(0, 0.19, z, LOOP.r - 0.02, 0.38, DARK)),
      ...both((k) => [LOOP.front, 0.25, 0.6, 0.9, LOOP.back].map((z) => wheel(k * 0.2, 0.16, z, 0.085, 0.03, METAL))),
    ]);
    this.lugs = new T.InstancedMesh(new T.BoxGeometry(0.4, 0.05, 0.035), markSkier(new T.MeshLambertMaterial({ color: 0x2b303b, flatShading: true })), LUGS);
    this.lugs.frustumCulled = false;
    this.group.add(this.lugs);
    this.skis = [-1, 1].map((k) => {
      const o = add([
        loft([[-0.72, 0.03, 0.03, 0.17, 0.2], [-0.52, 0.07, 0.07, 0.05, 0.08], [-0.35, 0.08, 0.08, 0.01, 0.045], [0.5, 0.08, 0.08, 0.01, 0.045]], HOOD),
        box(0, 0.07, -0.1, 0.03, 0.06, 0.7, DARK), box(0, 0.24, -0.62, 0.09, 0.025, 0.025, DARK),
      ]);
      o.position.set(k * 0.5, 0, -0.95);
      return o;
    });
    this.bar = add([
      box(0, 0, 0, 0.6, 0.035, 0.035, METAL), box(0, -0.09, -0.02, 0.05, 0.18, 0.05, DARK), box(0, 0.02, 0, 0.14, 0.05, 0.07, DARK),
      ...both((k) => [box(k * BAR.wide, 0, 0, 0.16, 0.045, 0.045, DARK), box(k * 0.37, 0.01, -0.07, 0.17, 0.11, 0.02, HOOD)]),
    ]);
    this.bar.position.set(0, BAR.y, BAR.z);
    this.rolled = 0; // metres of belt
    this.steer = 0;
    this.reset();
  }

  reset() {
    this.loose = null;
    this.back = 1; // from 0 to 1 while it comes back to its rider
    this.roll(0);
  }

  // Moves the lugs along with the belt.
  roll(by) {
    this.rolled += by;
    const { front, back, r } = LOOP;
    const flat = back - front, turn = Math.PI * r, all = 2 * (flat + turn);
    for (let i = 0; i < LUGS; i++) {
      let d = (((this.rolled + (i * all) / LUGS) % all) + all) % all;
      let y = 0.19, z, a = 0;
      if (d < flat) { z = front + d; y -= r; } // on the snow, going back
      else if ((d -= flat) < turn) { a = d / r; z = back + Math.sin(a) * r; y -= Math.cos(a) * r; }
      else if ((d -= turn) < flat) { a = Math.PI; z = back - d; y += r; }
      else { a = Math.PI + (d - flat) / r; z = front + Math.sin(a) * r; y -= Math.cos(a) * r; }
      this.lugs.setMatrixAt(i, M.makeRotationX(-a).setPosition(0, y, z));
    }
    this.lugs.instanceMatrix.needsUpdate = true;
  }

  // With someone on it.
  place(p, q, sim, dt) {
    this.steer += (sim.steer - this.steer) * Math.min(1, 14 * dt);
    for (const o of this.skis) o.rotation.y = -this.steer * 0.4;
    this.bar.rotation.y = -this.steer * BAR.turn;
    const along = sim.v.dot(sim.fwd(A));
    this.roll((sim.grounded ? along : along + sim.gas * 14) * dt);
    if (this.loose) {
      this.back = Math.min(1, this.back + dt / 0.5);
      const t = this.back * this.back * (3 - 2 * this.back);
      this.group.position.lerpVectors(this.loose.p, p, t);
      this.group.quaternion.slerpQuaternions(this.loose.q, q, t);
      if (this.back === 1) this.loose = null;
    } else {
      this.group.position.copy(p);
      this.group.quaternion.copy(q);
    }
  }

  // Its rider has come off: from here it slides on by itself.
  leave(v) {
    const { position: p, quaternion: q } = this.group;
    this.back = 0;
    this.loose = { p: p.clone(), q: q.clone(), v: v.clone().multiplyScalar(0.8).add(V(0, 2, 0)), w: V(Math.random() - 0.5, (Math.random() - 0.5) * 3, Math.random() - 0.5).multiplyScalar(2), n: V(0, 1, 0) };
  }

  slide(dt, course, ground) {
    const o = this.loose;
    if (!o || this.back > 0) return;
    o.v.y -= 20 * dt;
    o.p.addScaledVector(o.v, dt);
    const on = course.query(o.p, HIT, 0.4, -1, 2);
    let deep = on ? 0.02 - HIT.h : -1;
    o.n.copy(on ? HIT.n : UP);
    const land = ground(o.p.x, o.p.z);
    if (deep <= 0 && o.p.y < land) { deep = land - o.p.y; o.n.copy(UP); }
    if (on && HIT.wall && HIT.h < WALL_H) {
      const over = Math.abs(HIT.x) - (HIT.w / 2 - WALL_W - 0.45), side = Math.sign(HIT.x);
      if (over > 0 && Course.inside(HIT)) {
        o.p.addScaledVector(HIT.r, -side * over);
        const out = o.v.dot(HIT.r) * side;
        if (out > 0) { o.v.addScaledVector(HIT.r, -side * out * 1.4); o.w.y -= side * out * 0.15; }
      }
    }
    if (deep > 0) {
      o.p.addScaledVector(o.n, deep);
      const into = -o.v.dot(o.n);
      if (into > 0) o.v.addScaledVector(o.n, into * (into > 3 ? 1.25 : 1));
      const speed = o.v.length();
      if (speed > 0.01) o.v.multiplyScalar(Math.max(0, 1 - (13 * dt) / speed));
      o.w.multiplyScalar(1 - Math.min(1, 3 * dt));
      // Falls back onto its belt and skis
      Q.setFromUnitVectors(A.set(0, 1, 0).applyQuaternion(o.q), o.n);
      o.q.premultiply(Q.slerp(NONE, Math.exp(-7 * dt)));
    }
    const turn = o.w.length();
    if (turn > 1e-4) o.q.premultiply(Q.setFromAxisAngle(A.copy(o.w).divideScalar(turn), turn * dt)).normalize();
    this.group.position.copy(o.p);
    this.group.quaternion.copy(o.q);
  }
}

const A = V(), UP = V(0, 1, 0), M = new T.Matrix4(), Q = new T.Quaternion(), NONE = new T.Quaternion(), HIT = Course.hit();
