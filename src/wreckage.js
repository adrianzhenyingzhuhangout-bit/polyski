// What the snowmobile has mown down. Rocks burst, and trees and signs are torn out and thrown aside. How it
// lands is only for show: the simulation just remembers that it is gone (see mow in physics.js).
import * as T from '../vendor/three.module.min.js';
import { V } from './body.js';
import { Course, EDGE, WALL_H, WALL_W } from './course.js';
import { merge, paint } from './scenery.js';

const MOST = 130; // pieces lying about at once
const PER_BOARD = 6; // corners of the picture on a sign

export class Wreckage {
  // `things` is what courseMesh() says about how rocks, trees and signs are drawn.
  constructor(course, things, look, ground) {
    Object.assign(this, { course, things, look, ground, list: [], kept: [] });
    this.group = new T.Group();
    this.material = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  }

  // Everything stands where it did.
  reset() {
    for (const b of this.list) { this.group.remove(b.o); b.o.traverse((m) => m.geometry?.dispose()); }
    for (const [a, from, was] of this.kept) { a.array.set(was, from); a.addUpdateRange(from, was.length); a.needsUpdate = true; }
    this.list = [];
    this.kept = [];
  }

  // Takes a stretch of corners out of a mesh, and returns where they were.
  cut(mesh, from, count) {
    const a = mesh.geometry.attributes.position;
    const was = a.array.slice(from * 3, (from + count) * 3);
    this.kept.push([a, from * 3, was]);
    for (let i = 0; i < count * 3; i++) a.array[from * 3 + i] = was[i % 3];
    a.addUpdateRange(from * 3, count * 3);
    a.needsUpdate = true;
    return was;
  }

  fell(i, v) {
    const o = this.course.solids[i];
    const { mesh, ranges, boards, signs } = this.things || {};
    const speed = v.length(), go = v.clone().divideScalar(speed || 1);
    const side = V().crossVectors(go, o.up).normalize();
    const away = Math.sign(o.x) || (Math.random() < 0.5 ? -1 : 1);
    const throwOut = (k = 1) => v.clone().multiplyScalar(0.55 + Math.random() * 0.45).addScaledVector(side, away * (3 + Math.random() * 4 + speed * 0.06) * k).addScaledVector(o.up, 3.5 + Math.random() * 2 + speed * 0.09);
    const [from, count] = ranges?.[i] || [0, 0];
    if (!count) return;
    const was = this.cut(mesh, from, count);
    if (o.kind === 'rock') {
      const tone = new T.Color().fromArray(mesh.geometry.attributes.color.array, from * 3);
      for (let k = 0; k < 8; k++) {
        const size = o.size * (0.2 + Math.random() * 0.26), snowy = k > 5;
        const g = merge([paint(new T.DodecahedronGeometry(size, 0).scale(1, snowy ? 0.5 : 0.8, 0.85), snowy ? this.look.snow : tone.clone().multiplyScalar(0.8 + Math.random() * 0.35))]);
        const p = o.p.clone().addScaledVector(o.up, o.size * (0.2 + Math.random() * 0.7)).add(V(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(o.size));
        const to = throwOut((Math.random() * 2 - 0.6)).multiplyScalar(0.8 + Math.random() * 0.3);
        this.add(new T.Mesh(g, this.material), p, to, V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(16), size * 0.6, false);
      }
      return;
    }
    // Over it goes, outwards and ahead
    const over = go.clone().multiplyScalar(0.7).addScaledVector(side, away);
    const spin = V().crossVectors(o.up, over).normalize().multiplyScalar(2.6 + Math.random() * 1.5 + speed * 0.03).add(V(0, (Math.random() - 0.5) * 2, 0));
    this.throw(mesh, was, from, o.kind === 'sign' ? boards : null, i - signs, o.p.clone().addScaledVector(o.up, o.kind === 'tree' ? 2.6 * o.size : o.mid * 0.75), throwOut(), spin, o.kind === 'tree' ? 0.95 * o.size : 0.12);
  }

  // Takes one thing out of a mesh of many, with the picture on it if it has one, and throws it.
  tear(mesh, [from, count], boards, board, mid, v, w, r) { this.throw(mesh, this.cut(mesh, from, count), from, boards, board, mid, v, w, r); }

  // `was` is where its corners were. It goes in one piece, about its middle.
  throw(mesh, was, from, boards, board, mid, v, w, r) {
    const count = was.length / 3;
    const lift = (list) => { for (let k = 0; k < list.length; k += 3) { list[k] -= mid.x; list[k + 1] -= mid.y; list[k + 2] -= mid.z; } return new T.BufferAttribute(list, 3); };
    const g = new T.BufferGeometry();
    g.setAttribute('position', lift(was.slice()));
    g.setAttribute('color', new T.BufferAttribute(mesh.geometry.attributes.color.array.slice(from * 3, (from + count) * 3), 3));
    g.computeVertexNormals();
    const body = new T.Group();
    body.add(new T.Mesh(g, this.material));
    if (boards) {
      const at = board * PER_BOARD;
      const face = new T.BufferGeometry();
      face.setAttribute('position', lift(this.cut(boards, at, PER_BOARD).slice()));
      face.setAttribute('uv', new T.BufferAttribute(boards.geometry.attributes.uv.array.slice(at * 2, (at + PER_BOARD) * 2), 2));
      body.add(new T.Mesh(face, boards.material));
    }
    this.add(body, mid.clone(), v, w, r, true);
  }

  // Sends pieces off in all directions from one spot. Each is [geometry, where it is].
  scatter(pieces, from, v) {
    for (const [g, at] of pieces) {
      const o = new T.Mesh(g, this.material), p = V(), q = new T.Quaternion(), size = V();
      at.decompose(p, q, size);
      const mid = g.boundingSphere?.center ?? (g.computeBoundingSphere(), g.boundingSphere.center);
      const off = mid.clone();
      g.translate(-off.x, -off.y, -off.z).scale(size.x, size.y, size.z);
      o.quaternion.copy(q);
      p.add(off.multiply(size).applyQuaternion(q));
      const out = p.clone().sub(from).multiplyScalar(5).add(V(Math.random() - 0.5, 0.6 + Math.random(), Math.random() - 0.5).multiplyScalar(5)).add(v);
      this.add(o, p, out, V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14), 0.3 * size.x, false);
    }
  }

  add(o, p, v, w, r, long) {
    o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
    o.position.copy(p);
    this.group.add(o);
    this.list.push({ o, v, w, r, long, still: 0 });
    if (this.list.length > MOST) { const b = this.list.shift(); this.group.remove(b.o); b.o.traverse((m) => m.geometry?.dispose()); }
  }

  step(dt) {
    for (const b of this.list) {
      if (b.still > 0.4) continue;
      const { v, w, r } = b, p = b.o.position, q = b.o.quaternion;
      v.y -= 20 * dt;
      p.addScaledVector(v, dt);
      const on = this.course.query(p, HIT, EDGE, -1, 3);
      let deep = on ? r - HIT.h : -1;
      N.copy(on ? HIT.n : UP);
      const land = this.ground(p.x, p.z) + r * 0.7;
      if (deep <= 0 && p.y < land) { deep = land - p.y; N.copy(UP); }
      if (on && HIT.wall && HIT.h < WALL_H && Course.inside(HIT)) {
        const s = Math.sign(HIT.x), past = Math.abs(HIT.x) - (HIT.w / 2 - WALL_W - Math.min(r, 0.5)), out = v.dot(HIT.r) * s;
        if (past > 0) { p.addScaledVector(HIT.r, -s * Math.min(past, 0.2)); if (out > 0) v.addScaledVector(HIT.r, -s * out * 1.3); }
      }
      if (deep > 0) {
        p.addScaledVector(N, deep);
        const into = -v.dot(N);
        if (into > 0) v.addScaledVector(N, into * (into > 2.5 ? 1.25 : 1));
        const speed = v.length();
        v.multiplyScalar(Math.max(0, 1 - (13 * dt) / (speed || 1)));
        w.multiplyScalar(Math.max(0, 1 - 4 * dt));
        if (b.long) { // ends up lying down
          A.set(0, 1, 0).applyQuaternion(q);
          B.copy(A).addScaledVector(N, -A.dot(N));
          if (B.lengthSq() > 1e-4) q.premultiply(Q.setFromUnitVectors(A, B.normalize()).slerp(NONE, Math.exp(-5 * dt)));
        }
        b.still = speed < 0.4 && w.lengthSq() < 0.3 ? b.still + dt : 0;
      }
      const turn = w.length();
      if (turn > 1e-3) q.premultiply(Q.setFromAxisAngle(A.copy(w).divideScalar(turn), turn * dt)).normalize();
    }
  }
}

const A = V(), B = V(), N = V(), UP = V(0, 1, 0), Q = new T.Quaternion(), NONE = new T.Quaternion(), HIT = Course.hit();
