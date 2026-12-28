// Cones that stand until something hits them, then tumble, slide and knock over their neighbours.
import * as T from '../vendor/three.module.min.js';
import { Course, EDGE, WALL_H, WALL_W } from './course.js';
import { DT } from './physics.js';
import { merge, paint } from './scenery.js';

const HALF = 0.27;
const TALL = 0.95;
// Four base corners and the tip. Holding their distances keeps the cone rigid.
const SHAPE = [[-HALF, 0, -HALF], [HALF, 0, -HALF], [HALF, 0, HALF], [-HALF, 0, HALF], [0, TALL, 0]].map((p) => new T.Vector3(...p));
const STICKS = [];
for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) STICKS.push([a, b, SHAPE[a].distanceTo(SHAPE[b])]);

function coneGeometry(look) {
  return merge([
    paint(new T.BoxGeometry(HALF * 2, 0.07, HALF * 2).translate(0, 0.035, 0), look.accent),
    paint(new T.CylinderGeometry(0.14, 0.21, 0.36, 8).translate(0, 0.25, 0), look.accent),
    paint(new T.CylinderGeometry(0.095, 0.14, 0.24, 8).translate(0, 0.55, 0), 0xffffff),
    paint(new T.CylinderGeometry(0.03, 0.095, 0.28, 8).translate(0, 0.81, 0), look.accent),
  ]);
}

export class Cones {
  constructor(course, look, ground) {
    this.course = course;
    this.ground = ground;
    this.hit = Course.hit();
    this.mesh = new T.InstancedMesh(coneGeometry(look), new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }), Math.max(1, course.cones.length));
    this.mesh.count = course.cones.length;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.reset();
  }

  // The same tumbles for the same hits, so a replay matches the run it was recorded from.
  rand() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  reset() {
    this.seed = 20011;
    this.list = this.course.cones.map((o) => {
      const m = new T.Matrix4().makeBasis(o.right, o.n, o.t.clone().negate()).setPosition(o.p);
      return { p: SHAPE.map((v) => v.clone().applyMatrix4(m)), q: null, still: 0, home: o.p };
    });
    this.list.forEach((_, i) => this.place(i));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  // Sends a cone flying. It was hit low, so the base is swept away and the tip lags behind.
  knock(i, velocity, side = 0) {
    const c = this.list[i];
    if (!c) return;
    const o = this.course.cones[i];
    const speed = velocity.length();
    const v = velocity.clone().multiplyScalar(0.85 + this.rand() * 0.25)
      .addScaledVector(o.right, side * speed * (0.1 + this.rand() * 0.22))
      .addScaledVector(o.n, 1.5 + speed * (0.1 + this.rand() * 0.1));
    c.still = 0;
    c.mark = null;
    c.hot = 0.5;
    c.q = c.p.map((p, k) => {
      const w = v.clone().multiplyScalar(k === 4 ? 0.62 : 1);
      w.x += (this.rand() - 0.5) * speed * 0.12;
      w.z += (this.rand() - 0.5) * speed * 0.12;
      return p.clone().addScaledVector(w, -DT);
    });
  }

  step(skier) {
    let any = false;
    this.list.forEach((c, i) => {
      if (!c.q) return;
      any = true;
      let moved = 0;
      const d = D;
      c.p.forEach((p, k) => {
        d.subVectors(p, c.q[k]).multiplyScalar(0.998).clampLength(0, 0.7);
        moved += d.length();
        c.q[k].copy(p);
        p.add(d);
        p.y -= 20 * DT * DT;
      });
      for (let n = 0; n < 5; n++) {
        for (const [a, b, len] of STICKS) {
          d.subVectors(c.p[b], c.p[a]);
          const l = d.length() || 1e-4;
          const m = ((l - len) / l) * 0.5;
          c.p[a].addScaledVector(d, m);
          c.p[b].addScaledVector(d, -m);
        }
      }
      c.p.forEach((p, k) => this.touch(p, c.q[k], k === 4 ? 0.05 : 0.02));
      c.hot -= DT;
      // Into the next cone along
      if (moved > 0.12) {
        const mid = M.copy(c.p[0]).add(c.p[2]).multiplyScalar(0.5);
        this.list.forEach((o, j) => {
          if (o.q || j === i || o.home.distanceToSquared(mid) > 0.3) return;
          const v = c.p[0].clone().sub(c.q[0]).divideScalar(DT);
          this.knock(j, v.multiplyScalar(0.6), this.rand() - 0.5);
          this.fallen?.(j);
        });
      }
      // A skier can push cones that are already lying about
      if (c.hot < 0 && skier) {
        const near = M.copy(c.p[0]).add(c.p[4]).multiplyScalar(0.5);
        if (near.distanceToSquared(skier.p) < 0.4 && skier.v.lengthSq() > 9) this.knock(i, skier.v, this.rand() - 0.5);
      }
      this.place(i);
      // Come to rest once it has stopped getting anywhere for a third of a second
      if (++c.still >= 40) {
        if (c.mark && c.mark.distanceTo(c.p[0]) < 0.06) c.q = c.mark = null;
        else c.mark = c.p[0].clone();
        c.still = 0;
      }
    });
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }

  touch(p, q, r) {
    const h = this.hit;
    const v = V.subVectors(p, q);
    const push = (n, depth, drag, soft = false) => {
      p.addScaledVector(n, depth);
      const into = v.dot(n);
      v.addScaledVector(n, -into).multiplyScalar(1 - drag);
      if (drag > 0.02 && v.length() < 0.008) v.set(0, 0, 0); // grips once it is nearly stopped
      v.addScaledVector(n, Math.max(0, -into) * (soft ? 0.08 : 0.3));
      q.copy(p).sub(v);
    };
    if (this.course.query(p, h, EDGE, -1, 2)) {
      if (h.block) push(h.block, h.depth + 0.02, 0.05);
      else if (h.h < r) push(h.n, r - h.h, h.ice ? 0.008 : 0.14, !h.ice);
      const edge = h.w / 2 - WALL_W;
      if (h.wall && h.h + h.lift < WALL_H && Math.abs(h.x) > edge) push(N.copy(h.r).multiplyScalar(-Math.sign(h.x)), Math.abs(h.x) - edge, 0.05);
      const back = Course.atBack(h);
      if (back > 0) push(N.copy(h.t), back, 0.05);
    }
    const y = this.ground(p.x, p.z) + r;
    if (p.y < y) push(UP, y - p.y, 0.12, true);
  }

  place(i) {
    const { p } = this.list[i];
    const mid = p[0].clone().add(p[1]).add(p[2]).add(p[3]).multiplyScalar(0.25);
    const up = p[4].clone().sub(mid).normalize();
    const x = p[1].clone().sub(p[0]).add(p[2]).sub(p[3]);
    x.addScaledVector(up, -x.dot(up)).normalize();
    this.mesh.setMatrixAt(i, X.makeBasis(x, up, N.crossVectors(x, up)).setPosition(mid));
  }
}

const D = new T.Vector3();
const M = new T.Vector3();
const V = new T.Vector3();
const N = new T.Vector3();
const X = new T.Matrix4();
const UP = new T.Vector3(0, 1, 0);
