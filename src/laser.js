// The laser gun on the snowmobile. It fires all the time at whatever is in the middle of the picture, which faces the
// way the snowmobile does (see moveCamera in race.js), and what it hits is
// gone until the run starts over: the track itself, everything standing on it or beside it, and bears.
import * as T from '../vendor/three.module.min.js';
import { V, nearest } from './body.js';
import { BOARD, CAP, Course, EDGE, WALL_H, WALL_W } from './course.js';
import { BLAST } from './course-mesh.js';
import { SOIL } from './matter.js';
import { merge, paint } from './scenery.js';

const RATE = 15; // shots a second
const RANGE = 520; // metres
const TOUGH = 3; // hits until a stretch of track gives way
const GLOW = 0.075; // seconds a shot can be seen
const RED = 0xff1f3d;
const SPARKS = [0xff4a3a, 0xffa04a, 0xffe2b0].map((c) => new T.Color(c));

export class Laser {
  constructor(race) {
    const { stage } = race;
    const { course, courseGroup, land } = stage;
    Object.assign(this, { race, course, on: false, due: 0, kick: 0 });
    this.drawn = courseGroup?.userData || {};
    this.props = (land?.children[1]?.children || []).filter((m) => m.isInstancedMesh);
    this.group = new T.Group();
    const flat = (color, opacity) => new T.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, fog: false });
    const bolt = (r) => new T.CylinderGeometry(r, r, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    this.shots = Array.from({ length: 3 }, () => {
      const o = new T.Group();
      o.add(new T.Mesh(bolt(0.075), flat(RED, 0.6)), new T.Mesh(bolt(0.028), flat(0xffffff, 1)));
      o.visible = false;
      this.group.add(o);
      return { o, to: V(), left: 0 };
    });
    this.flash = new T.Mesh(new T.IcosahedronGeometry(0.16, 0), flat(0xff7a7a, 0.9));
    this.flash.visible = false;
    this.group.add(this.flash);
    for (const m of [this.flash, ...this.shots.flatMap((s) => s.o.children)]) m.frustumCulled = false;

    // The gun, on the hood. Its barrels point along +z, so that lookAt() turns them.
    const box = (x, y, z, sx, sy, sz, c) => paint(new T.BoxGeometry(sx, sy, sz).translate(x, y, z), c);
    const dark = 0x232a36, steel = 0x8d99a8;
    const paintwork = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mount = new T.Group();
    this.mount.position.set(0, 0.72, -0.98);
    this.mount.add(new T.Mesh(merge([paint(new T.CylinderGeometry(0.1, 0.15, 0.16, 8).translate(0, 0.04, 0), dark)]), paintwork));
    this.gun = new T.Mesh(merge([
      box(0, 0, 0, 0.2, 0.15, 0.34, steel), box(0, 0.085, -0.03, 0.09, 0.03, 0.22, dark),
      ...[-1, 1].flatMap((k) => [
        paint(new T.CylinderGeometry(0.026, 0.032, 0.46, 6).rotateX(Math.PI / 2).translate(k * 0.055, 0.01, 0.38), dark),
        box(k * 0.108, 0, 0.02, 0.02, 0.07, 0.2, RED),
      ]),
    ]), paintwork);
    this.gun.position.y = 0.2;
    this.mount.add(this.gun);
    this.mount.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
    this.mount.visible = false;
    race.sled.group.add(this.mount);
    this.clear();
  }

  // Nothing broken yet.
  clear() {
    this.hits = new Map(); // on each stretch of track
    this.caps = new Map(); // over the ends of what is left
    this.kept = []; // how things were before
    this.gates = new Set();
    this.boards = new Set();
    this.grown = this.props.map(() => new Set());
  }

  // Puts everything back.
  reset() {
    const { course, drawn } = this;
    for (const undo of this.kept.reverse()) undo();
    for (const m of this.caps.values()) { m.removeFromParent(); m.geometry.dispose(); }
    const gone = course.gone;
    course.gone = null;
    for (const i of gone || []) if (i % BLAST === 0) drawn.paint?.update(i, i + BLAST);
    for (const s of this.shots) { s.left = 0; s.o.visible = false; }
    this.clear();
  }

  arm(on) {
    this.on = on;
    this.mount.visible = on;
    this.due = 0;
  }

  // Shooting right now
  get live() { const { sim } = this.race; return this.on && sim.sled && sim.mode === 'ski'; }

  update(dt) {
    const { race } = this;
    const { camera } = race.stage;
    this.mount.visible = this.on;
    for (const s of this.shots) s.left -= dt;
    if (this.live && dt) {
      camera.updateMatrixWorld();
      race.sled.group.updateMatrixWorld();
      let at = this.sight();
      this.gun.lookAt(at.p);
      this.kick = Math.max(0, this.kick - dt * 14);
      this.gun.position.z = this.kick * 0.05;
      this.gun.updateMatrixWorld();
      this.due = Math.min(3, this.due + dt * RATE);
      for (let n = 0; this.due >= 1; n++) {
        this.due--;
        if (n) at = this.sight();
        this.kick = 1;
        const s = this.shots.reduce((a, b) => (b.left < a.left ? b : a));
        s.to.copy(at.p);
        s.left = GLOW;
        race.rode = true;
        race.onEvent({ type: 'shot' });
        this.strike(at);
      }
    }
    const from = this.gun.localToWorld(MUZZLE.set(0, 0.01, 0.62));
    for (const s of this.shots) {
      s.o.visible = s.left > 0;
      if (!s.o.visible) continue;
      s.o.position.copy(from);
      s.o.lookAt(s.to);
      const thin = s.left / GLOW;
      s.o.scale.set(thin, thin, from.distanceTo(s.to));
    }
    this.flash.visible = this.kick > 0.5 && this.live;
    this.flash.position.copy(from);
    this.flash.scale.setScalar((0.6 + this.kick) * (race.first ? 0.3 : 1)); // it is right in front of you there
    this.flash.rotation.set(this.due * 9, this.due * 7, 0);
  }

  // What is under the crosshair: where, and what it is.
  sight() {
    const { race, course } = this;
    const { camera, mountain } = race.stage;
    const o = V().setFromMatrixPosition(camera.matrixWorld);
    const d = camera.getWorldDirection(V());
    const start = Math.max(0, V().copy(race.p).sub(o).dot(d)) + 1.3; // not the snowmobile itself
    const out = { t: RANGE, kind: null, d, p: V() };
    const a = o.clone().addScaledVector(d, start), b = V();
    const try_ = (low, high, r, kind, i) => {
      if (low.distanceToSquared(o) > (out.t + r + 12) ** 2) return;
      const far = nearest(a, b.copy(o).addScaledVector(d, out.t), low, high, SA, SB);
      if (far > r) return;
      const t = SA.sub(o).dot(d) - Math.sqrt(r * r - far * far);
      if (t < out.t) Object.assign(out, { t: Math.max(start, t), kind, i });
    };
    const { sim } = race;
    course.solids.forEach((q, i) => {
      if (sim.mown.has(i)) return;
      const up = (h) => V().copy(q.p).addScaledVector(q.up, h * q.size);
      if (q.kind === 'rock') try_(up(0.4), up(0.5), 1.15 * q.size, 'solid', i);
      else if (q.kind === 'tree') try_(up(1.6), up(5.6), 1.25 * q.size, 'solid', i);
      else { try_(q.p, up(2), 0.3, 'solid', i); try_(up(q.mid / q.size - 0.1), up(q.mid / q.size + 0.1), 1.2 * q.size, 'solid', i); }
    });
    course.cones.forEach((q, i) => { if (!sim.down.has(i)) try_(q.p, V().copy(q.p).addScaledVector(q.n, 0.8), 0.42, 'cone', i); });
    course.bears.forEach((q, i) => {
      if (sim.slain.has(i)) return;
      const { p, n, f } = race.bears.list[i];
      const mid = V().copy(p).addScaledVector(n, 0.95 * q.size);
      try_(V().copy(mid).addScaledVector(f, -0.6 * q.size), V().copy(mid).addScaledVector(f, 0.8 * q.size), 0.85 * q.size, 'bear', i);
    });
    this.drawn.roadside?.list.forEach((q, i) => { if (!this.boards.has(i)) try_(q.foot, q.top || q.mid, q.top ? 0.8 : q.board < 0 ? 0.6 : 1.3, 'board', i); });
    this.props.forEach((m, k) => {
      const list = m.instanceMatrix.array;
      for (let i = 0; i < m.count; i++) {
        const j = i * 16, x = list[j + 12] - o.x, z = list[j + 14] - o.z;
        const near = x * d.x + z * d.z;
        if (near < 0 || near > out.t || (x * d.z - z * d.x) ** 2 > 25 || this.grown[k].has(i)) continue; // nowhere near, seen from above
        const size = Math.hypot(list[j], list[j + 1], list[j + 2]), low = V(list[j + 12], list[j + 13], list[j + 14]);
        if (!size) continue;
        if (k === 0) try_(low.clone().setY(low.y + 1.6 * size), low.clone().setY(low.y + 5.6 * size), 1.25 * size, 'prop', [k, i]);
        else try_(low, low.clone().setY(low.y + 0.1), size, 'prop', [k, i]);
      }
    });
    RAY.set(o, d);
    this.drawn.arches?.forEach(({ mesh }, i) => {
      if (this.gates.has(i)) return;
      const [hit] = RAY.intersectObject(mesh, false);
      if (hit && hit.distance > start && hit.distance < out.t) Object.assign(out, { t: hit.distance, kind: 'gate', i });
    });
    // The track and the mountains, in short steps
    const p = V();
    for (let t = start; t < out.t; t += t < 160 ? 0.5 : 0.9) {
      p.copy(o).addScaledVector(d, t);
      if (course.query(p, HIT, EDGE, -BOARD - 0.2, 1.4) && this.solid(HIT)) {
        const ramp = (HIT.ramp || HIT.block) && course.rampAt(course.samples[HIT.i].piece, HIT.i + HIT.u, HIT.x)?.o;
        Object.assign(out, ramp ? { t, kind: 'ramp', i: course.ramps.indexOf(ramp) } : { t, kind: 'track', i: HIT.i });
        break;
      }
      if (p.y < mountain.height(p.x, p.z)) { Object.assign(out, { t, kind: 'ground' }); break; }
    }
    out.p.copy(o).addScaledVector(d, out.t);
    return out;
  }

  solid(h) {
    if (h.block) return true;
    if (h.h <= 0.05 && h.h >= -BOARD - h.lift) return true;
    return h.wall && Math.abs(h.x) > h.w / 2 - WALL_W && h.h + h.lift < CAP;
  }

  strike({ kind, i, p, d }) {
    const { race, course } = this;
    if (!kind) return;
    race.spray.burst(p, V().copy(d).multiplyScalar(-3), 4, 5, null, SPARKS);
    if (kind === 'ground') race.debris(p, V().copy(d).multiplyScalar(-2), 5, 4, 3, 2, race.stuff('mountain', 0, undefined, p));
    else if (kind === 'track') {
      const c = Math.floor(i / BLAST) * BLAST;
      const n = (this.hits.get(c) || 0) + 1;
      this.hits.set(c, n);
      if (n >= TOUGH) this.blow(c, p, d);
      else this.scorch(c);
    } else if (kind === 'solid') {
      this.fell(i, this.shove(d, 13));
    } else if (kind === 'cone') this.cone(i, this.shove(d, 14));
    else if (kind === 'bear') this.slay(i, this.shove(d, 9));
    else if (kind === 'ramp') this.ramp(i, d);
    else if (kind === 'gate') this.gate(i, d);
    else if (kind === 'board') this.board(i, d);
    else if (kind === 'prop') this.prop(...i, d);
  }

  shove(d, speed) { return V().copy(d).multiplyScalar(speed).add(V((Math.random() - 0.5) * 3, 2, (Math.random() - 0.5) * 3)); }

  // Runs through the corners that belong to these metres of track.
  faces(c, act) {
    for (const mesh of this.drawn.picks || []) {
      const { ranges } = mesh.userData;
      for (let i = c; i < c + BLAST; i++) for (const [from, count] of ranges[i] || []) act(mesh.geometry, from * 3, count * 3);
    }
  }

  // Swaps some numbers of a mesh for others, until the run starts over.
  swap(a, from, count, change) {
    const was = a.array.slice(from, from + count);
    change(a.array, was);
    const send = () => { a.addUpdateRange(from, count); a.needsUpdate = true; };
    send();
    this.kept.push(() => { a.array.set(was, from); send(); });
  }

  scorch(c) {
    this.faces(c, (g, from, count) => this.swap(g.attributes.color, from, count, (to, was) => {
      for (let k = 0; k < count; k += 3) { to[from + k] = was[k] * 0.62 + 0.07; to[from + k + 1] = was[k + 1] * 0.5; to[from + k + 2] = was[k + 2] * 0.46; }
    }));
  }

  // A stretch of track falls to pieces, and takes what is on it along. `many` if it is one of a whole row of them.
  blow(c, p, d, many = false) {
    const { race, course, drawn } = this;
    const { samples } = course;
    const there = (i) => samples[i] && samples[i + 1]?.run === samples[i].run;
    const gone = (course.gone ??= new Set());
    const own = [c, c + 1, c + 2].slice(0, BLAST).filter((i) => there(i) && !gone.has(i));
    if (!own.length) return;
    for (const i of own) gone.add(i);
    this.faces(c, (g, from, count) => this.swap(g.attributes.position, from, count, (to, was) => { for (let k = 0; k < count; k++) to[from + k] = was[k % 3]; }));
    for (const i of own) for (const far of [0, 1]) {
      const m = this.caps.get(`${i}:${far}`);
      m?.removeFromParent();
      m?.geometry.dispose();
      this.caps.delete(`${i}:${far}`);
    }
    for (const [i, far] of [[own[0] - 1, 1], [own.at(-1) + 1, 0]]) {
      if (!there(i) || gone.has(i) || (far ? !there(i + 1) : samples[i - 1]?.run !== samples[i].run) || !drawn.cap) continue;
      const m = drawn.cap(i, far);
      race.stage.courseGroup.add(m);
      this.caps.set(`${i}:${far}`, m);
    }
    drawn.paint?.update(c, c + BLAST);
    if (drawn.line && own.some((i) => Math.abs(i - course.finish.i) <= BLAST)) this.hide(drawn.line);

    const s = samples[own[Math.floor(own.length / 2)]];
    race.trails.wipe(s.p, s.w / 2 + 1.5);
    this.shatter(s, own.length, d, many ? 2 : 5);
    race.debris(p, V().copy(d).multiplyScalar(2), many ? 9 : 26, 7, many ? 6 : 16, 4, race.stuff('ground', s.s, { ice: s.ice, soil: s.soil }));
    if (!many) race.spray.burst(p, V(0, 3, 0), 12, 9, null, SPARKS);
    if (!many) race.onEvent({ type: 'blast', what: 'track' });

    const from = own[0] - 0.6, to = own.at(-1) + 1.6;
    const on = (o) => o.i + (o.f || 0) > from && o.i + (o.f || 0) < to;
    course.solids.forEach((o, i) => { if (on(o) && !race.sim.mown.has(i)) { race.sim.mown.add(i); race.wrecks.fell(i, this.shove(d, 4)); } });
    course.cones.forEach((o, i) => { if (on(o) && !race.sim.down.has(i)) this.cone(i, this.shove(d, 4)); });
    course.ramps.forEach((o, i) => { if (o.s + o.reach > from && o.s - o.reach < to) this.ramp(i, d); });
    drawn.arches?.forEach((o, i) => { if (o.i > from && o.i < to) this.gate(i, d); });
    drawn.roadside?.list.forEach((o, i) => { if (o.i > from && o.i < to) this.board(i, d); });
  }

  // Slabs of a broken stretch of track, `long` metres of it around a sample, and `most` of them across.
  shatter(s, long, d, most) {
    const { look } = this.race.stage;
    const top = s.ice ? 0x7fcdf2 : s.soil ? SOIL[0] : look.snow;
    const n = Math.max(2, Math.min(most, Math.round(s.w / 3)));
    const turn = new T.Quaternion().setFromRotationMatrix(M.makeBasis(s.r, s.n, V().copy(s.t).negate()));
    const piece = (parts, x, h, r) => {
      const v = V().copy(d).multiplyScalar(3 + Math.random() * 4).addScaledVector(s.n, 1 + Math.random() * 6).addScaledVector(s.r, Math.sign(x) * Math.random() * 4);
      const o = new T.Mesh(merge(parts), this.race.wrecks.material);
      o.quaternion.copy(turn);
      this.race.wrecks.add(o, V().copy(s.p).addScaledVector(s.r, x).addScaledVector(s.n, h), v, V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(7), r, false);
    };
    const box = (sx, sy, sz, y, c) => paint(new T.BoxGeometry(sx, sy, sz).translate(0, y, 0), c);
    for (let k = 0; k < n; k++) {
      const w = (s.w / n) * (0.7 + Math.random() * 0.28), l = long * (0.6 + Math.random() * 0.35);
      piece([box(w, 0.55, l, 0.2, top), box(w * 0.94, 0.5, l * 0.94, -0.32, look.slab)], ((k + 0.5) / n - 0.5) * s.w, -0.5, 0.5);
    }
    if (s.wall) for (const k of [-1, 1]) piece([box(WALL_W, WALL_H + 0.6, long * 0.9, 0, s.kerb ? look.accent : look.second), box(WALL_W * 1.3, 0.14, long * 0.92, WALL_H / 2 + 0.35, look.snow)], (k * s.w) / 2, 0.4, 0.3);
  }

  hide(o) {
    if (!o.visible) return;
    o.visible = false;
    this.kept.push(() => { o.visible = true; });
  }

  fell(i, v) {
    const o = this.course.solids[i];
    this.race.sim.mown.add(i);
    this.race.handle({ type: 'mow', index: i, kind: o.kind, at: o, v });
  }

  cone(i, v) {
    this.race.sim.down.add(i);
    this.race.handle({ type: 'cone', index: i, v, away: Math.random() - 0.5 });
  }

  slay(i, v) {
    const { race } = this;
    race.sim.slain.add(i);
    const b = race.bears.list[i], at = V().copy(b.p).addScaledVector(b.n, b.size);
    race.wrecks.scatter(race.bears.pieces(i), at, v);
    race.debris(at, V().copy(v).multiplyScalar(0.4), 34, 7, 18, 4, FUR);
    race.onEvent({ type: 'blast', what: 'bear' });
  }

  ramp(i, d) {
    const o = this.course.ramps[i];
    if (o.gone) return;
    o.gone = true;
    this.kept.push(() => { o.gone = false; });
    const mesh = this.drawn.ramps?.[i];
    if (mesh) this.hide(mesh);
    const { look } = this.race.stage;
    const at = V().copy(o.p).addScaledVector(o.n, o.h * 0.4);
    for (let k = 0; k < 6; k++) {
      const g = merge([paint(new T.BoxGeometry(o.w * 0.4, 0.3, o.l * 0.28), k % 2 ? look.snow : look.accent)]);
      this.race.wrecks.add(new T.Mesh(g, this.race.wrecks.material), at.clone().addScaledVector(o.right, (Math.random() - 0.5) * o.w).addScaledVector(o.t, (Math.random() - 0.5) * o.l), this.shove(d, 5 + Math.random() * 6).addScaledVector(o.n, 3), V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(9), 0.3, false);
    }
    this.race.debris(at, V(), 30, 7, 18, 4, this.race.stuff('ground', o.i, { ice: false, soil: false }));
    this.race.onEvent({ type: 'blast', what: 'track' });
  }

  // A start, checkpoint or finish gate goes over in one piece.
  gate(i, d) {
    if (this.gates.has(i)) return;
    this.gates.add(i);
    const { mesh, i: at } = this.drawn.arches[i];
    if (at === this.course.finish.i) this.course.barred = false;
    this.kept.push(() => { this.course.barred = true; });
    this.hide(mesh);
    const s = this.course.samples[at], mid = V().copy(s.p).addScaledVector(s.n, 3.4);
    const g = mesh.geometry.clone().translate(-mid.x, -mid.y, -mid.z);
    this.race.wrecks.add(new T.Mesh(g, this.race.wrecks.material), mid, this.shove(d, 7), V().crossVectors(s.n, d).normalize().multiplyScalar(1.6), 0.4, true);
    this.race.spray.burst(mid, this.shove(d, 4), 20, 8, null, SPARKS);
    this.race.onEvent({ type: 'blast', what: 'gate' });
  }

  // One of the yellow boards beside the track, or a pole under it.
  board(i, d) {
    if (this.boards.has(i)) return;
    this.boards.add(i);
    const { mesh, boards, ranges, list } = this.drawn.roadside;
    const pole = !!list[i].top, over = V().crossVectors(UP, d).normalize();
    this.race.wrecks.tear(mesh, ranges[i], list[i].board < 0 ? null : boards, list[i].board, list[i].mid, this.shove(d, pole ? 3 : 9), over.multiplyScalar(pole ? 0.8 : 3.5), pole ? 0.7 : 0.12);
    this.race.spray.burst(list[i].mid, this.shove(d, 4), 10, 6, null, SPARKS);
    this.race.onEvent({ type: 'blast', what: pole ? 'track' : 'sign' });
  }

  // Trees and rocks on the mountain.
  prop(k, i, d) {
    const mesh = this.props[k], a = mesh.instanceMatrix, { race } = this;
    this.grown[k].add(i);
    mesh.getMatrixAt(i, M);
    const was = M.clone();
    mesh.setMatrixAt(i, NOTHING);
    a.needsUpdate = true;
    this.kept.push(() => { mesh.setMatrixAt(i, was); a.needsUpdate = true; });
    const p = V(), q = new T.Quaternion(), size = V();
    was.decompose(p, q, size);
    if (k === 0) {
      const mid = 3.4 * size.y;
      const o = new T.Mesh(mesh.geometry.clone().scale(size.x, size.y, size.z).translate(0, -mid, 0), race.wrecks.material);
      o.quaternion.copy(q);
      p.y += mid;
      race.wrecks.add(o, p, this.shove(d, 11), V().crossVectors(UP, d).normalize().multiplyScalar(2.6), 0.9 * size.x, true);
      race.debris(p, this.shove(d, 4), 26, 6, 14, 4, race.stuff('tree'));
    } else race.debris(p, this.shove(d, 5), 40, 8, 20, 4, race.stuff('rock'));
    race.onEvent({ type: 'blast', what: 'tree' });
  }

  // Bears with nothing left to stand on
  step() {
    const { course, race } = this;
    if (!course.gone?.size) return;
    race.bears.list.forEach((b, i) => { if (!race.sim.slain.has(i) && course.gone.has(Math.floor(b.s ?? -1))) this.slay(i, V(0, -2, 0)); });
  }
}

const SA = V(), SB = V(), MUZZLE = V(), UP = V(0, 1, 0), M = new T.Matrix4(), RAY = new T.Raycaster(), HIT = Course.hit();
const NOTHING = new T.Matrix4().makeScale(0, 0, 0);
const FUR = [0x6f4526, 0x4a2d1a, 0xb08a5e, 0x5d3a20].map((c) => new T.Color(c));
