// The skier you see: joints posed from the simulation, or handed over to a ragdoll.
import * as T from '../vendor/three.module.min.js';
import { Course, WALL_H } from './course.js';
import { markSkier } from './blur.js';

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const JOINTS = ['pelvis', 'chest', 'head', 'shL', 'shR', 'elL', 'elR', 'haL', 'haR', 'hipL', 'hipR', 'knL', 'knR', 'foL', 'foR', 'tipL', 'tipR', 'talL', 'talR'];
export const newJoints = () => Object.fromEntries(JOINTS.map((n) => [n, V()]));
const LEG = 0.46;
const ARM = 0.29;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function ik(a, c, l, pole, out) {
  const d = V().subVectors(c, a);
  const len = clamp(d.length(), 0.05, l * 1.995);
  d.normalize();
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  out.copy(a).addScaledVector(d, len / 2).addScaledVector(p, Math.sqrt(Math.max(0, l * l - (len * len) / 4)));
}

// Shortest distance between two line segments.
function apart(a, b, c, d) {
  const u = V().subVectors(b, a), v = V().subVectors(d, c), w = V().subVectors(a, c);
  const uu = u.lengthSq(), vv = v.lengthSq(), uv = u.dot(v), uw = u.dot(w), vw = v.dot(w);
  const den = uu * vv - uv * uv;
  let s = den > 1e-9 ? clamp((uv * vw - vv * uw) / den, 0, 1) : 0;
  const t = clamp((uv * s + vw) / (vv || 1e-9), 0, 1);
  s = clamp((uv * t - uw) / (uu || 1e-9), 0, 1);
  return a.clone().addScaledVector(u, s).distanceTo(c.clone().addScaledVector(v, t));
}

// Swings a pole outwards by just enough to miss the torso and both legs.
const POLE = 1.0;
const GRIP = 0.12;
function clearPole(j, side, k, back, right) {
  const hand = j['ha' + side];
  const body = [[j.pelvis, j.chest, 0.27], [j.chest, j.head, 0.25], ...['L', 'R'].flatMap((s) => [[j['hip' + s], j['kn' + s], 0.145], [j['kn' + s], j['fo' + s], 0.115]])];
  const room = (dir) => {
    const a = hand.clone().addScaledVector(dir, -GRIP), b = hand.clone().addScaledVector(dir, POLE);
    return Math.min(...body.map(([c, d, r]) => apart(a, b, c, d) - r));
  };
  const out = V(k, 0, 0).addScaledVector(right, k).normalize();
  const swung = (t) => back.clone().multiplyScalar(Math.cos(t)).addScaledVector(out, Math.sin(t)).normalize();
  // A hand held against the body has to come away from it first.
  const near = () => body.map(([c, d, r]) => apart(hand, hand, c, d) - r);
  for (let i = 0; i < 8 && Math.min(...near()) < 0.01; i++) hand.addScaledVector(out, 0.05).z -= 0.03;
  let best = 0, most = -Infinity;
  for (let t = 0; t <= 1.75; t += 0.07) {
    const r = room(swung(t));
    if (r > most) { most = r; best = t; }
    if (r < 0) continue;
    let lo = Math.max(0, t - 0.07), hi = t;
    for (let i = 0; i < 5; i++) { const m = (lo + hi) / 2; if (room(swung(m)) < 0) lo = m; else hi = m; }
    return swung(hi);
  }
  return swung(best);
}

export class Skier {
  constructor({ jacket = 0xe5332a, pants = 0x1b2f4b, helmet = 0xffc21a, skis = 0x1d6fd1, ghost = false } = {}) {
    this.group = new T.Group();
    const mat = (color) => {
      const m = new T.MeshLambertMaterial({ color, flatShading: true, transparent: ghost, opacity: ghost ? 0.38 : 1, depthWrite: !ghost });
      return ghost ? m : markSkier(m);
    };
    const M = { jacket: mat(jacket), sleeve: mat(new T.Color(jacket).multiplyScalar(0.86)), pants: mat(pants), helmet: mat(helmet), skis: mat(skis), dark: mat(0x1a2233), lens: mat(0x7fd4ff), white: mat(0xf4f8ff), pole: mat(0x8d99ad) };
    const add = (geo, m) => {
      const o = new T.Mesh(geo, m);
      o.castShadow = !ghost;
      o.frustumCulled = false;
      this.group.add(o);
      return o;
    };
    const limb = (r1, r2, m) => add(new T.CylinderGeometry(r1, r2, 1, 6), m);
    this.torso = add(new T.CylinderGeometry(0.23, 0.17, 0.56, 7).scale(1, 1, 0.72), M.jacket);
    this.bib = add(new T.BoxGeometry(0.26, 0.26, 0.05), M.white);
    this.hips = add(new T.CylinderGeometry(0.17, 0.19, 0.24, 7).scale(1, 1, 0.8), M.pants);
    this.helmet = add(new T.IcosahedronGeometry(0.175, 1), M.helmet);
    this.lens = add(new T.BoxGeometry(0.25, 0.1, 0.12), M.lens);
    this.parts = {};
    for (const s of ['L', 'R']) {
      this.parts[s] = {
        thigh: limb(0.095, 0.125, M.pants), shin: limb(0.075, 0.09, M.pants),
        upper: limb(0.07, 0.085, M.sleeve), fore: limb(0.055, 0.07, M.sleeve),
        hand: add(new T.IcosahedronGeometry(0.075, 0), M.dark),
        boot: add(new T.BoxGeometry(0.13, 0.24, 0.32), M.dark),
        ski: add(skiGeometry(), M.skis), pole: limb(0.014, 0.014, M.pole),
      };
    }
    this.joints = newJoints();
    this.target = newJoints();
    this.poleDir = { L: V(0, -0.5, 0.86), R: V(0, -0.5, 0.86) };
    this.s = { crouch: 0.35, leanF: 0, leanS: 0, slip: 0, roll: 0, air: 0, push: 0, phase: 0, speed: 0, walk: 0, step: 0, stride: 0, sink: 0 };
    this.unseen = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.body = [this.torso, this.bib, this.hips, this.helmet, this.lens].map((o) => [o, o.material]);
    for (const s of ['L', 'R']) this.body.push([this.parts[s].upper, this.parts[s].upper.material]);
  }

  // Through the skier's eyes the head and chest would block the view. They still cast shadows.
  setFirst(on) {
    if (this.s.first === on) return;
    this.s.first = on;
    for (const [o, m] of this.body) o.material = on ? this.unseen : m;
  }

  // Ease the pose toward what the simulation is doing.
  animate(sim, dt) {
    const s = this.s;
    const ease = (k, to, rate) => { s[k] += (to - s[k]) * Math.min(1, rate * dt); };
    const air = sim.grounded ? 0 : 1;
    ease('air', air, 9);
    ease('leanF', sim.leanF, 14);
    ease('leanS', sim.leanS, 14);
    ease('slip', clamp(sim.slip, -1.5, 1.5), 16);
    ease('speed', sim.speed, 10);
    const f = sim.leanF, tuck = Math.max(0, f) * clamp((sim.speed - 6) / 6, 0, 1);
    ease('crouch', clamp(0.3 + tuck * 0.62 + Math.max(0, -f) * 0.3 + Math.abs(sim.slip) * 0.25 - air * 0.12 + sim.compress * 0.55, 0, 1), 12);
    // Stand up a little instead of leaning through a wall.
    const h = sim.hit;
    const room = h.wall && !air && h.x * sim.leanS > 0 ? clamp((h.w / 2 - Math.abs(h.x) - 0.6) / 1.2, 0.15, 1) : 1;
    ease('roll', room * (air ? sim.leanS * 0.3 : sim.leanS * lerp(0.2, 0.62, clamp(sim.speed / 24, 0, 1)) + Math.sin(clamp(sim.slip, -1.4, 1.4)) * 0.32), 10);
    ease('push', sim.pushing, 8);
    // Skis float higher with speed. Landings go in deep, and come back up slowly without a bounce.
    const deep = air || sim.hit.ice || sim.mode !== 'ski' ? 0
      : 0.025 + 0.055 * (1 - clamp(sim.speed / 8, 0, 1)) + 0.05 * Math.abs(Math.sin(sim.slip)) + sim.compress * 0.24;
    ease('sink', deep, deep > s.sink ? 26 : air ? 14 : 4);
    // Walking speed is gone in a moment on a slope, so always finish the strides that were begun.
    s.stride = sim.walking ? 0.5 : air || sim.mode !== 'ski' ? 0 : Math.max(0, s.stride - dt);
    ease('walk', s.stride > 0 ? 1 : 0, s.stride > 0 ? 22 : 7);
    const foot = Math.floor(s.step / Math.PI);
    s.step = s.walk > 0.15 ? s.step + dt * 12.5 : 0;
    this.stepped = s.walk > 0.3 && Math.floor(s.step / Math.PI) !== foot;
    s.phase += dt * 7.5;
    s.shake = sim.wobble;
  }

  pose(p, q, s = this.s) {
    const j = this.target;
    const { roll, leanF, leanS, slip, air, walk = 0, step = 0 } = s;
    const push = s.push * (1 - walk);
    const c = lerp(s.crouch, 0.16, walk);
    const beat = Math.sin(s.phase);
    const swing = push * beat;
    // The body sways after a hit, but not when looking through its eyes.
    const wob = (s.first ? 0 : s.shake || 0) * Math.sin(s.phase * 2.3) * 0.25;
    const height = lerp(0.96, 0.52, c) - push * 0.05 * (1 + beat) + walk * 0.03 * Math.cos(step * 2);
    const phi = roll + wob + walk * 0.07 * Math.sin(step);
    j.pelvis.set(Math.sin(phi) * height, 0.1 + Math.cos(phi) * height,
      c * 0.26 - leanF * 0.14 * (1 + air) + (leanF < 0 ? -leanF * 0.16 : 0));

    const pitch = 0.42 * (1 - walk * 0.45) + Math.max(0, leanF) * (1 - walk * 0.6) * lerp(0.35, 0.72, clamp(s.speed / 14, 0, 1)) + Math.min(0, leanF) * 0.75 + push * 0.35 * (1 - beat) * 0.6;
    const qt = new T.Quaternion().setFromAxisAngle(V(0, 0, 1), -phi * 0.55)
      .multiply(new T.Quaternion().setFromAxisAngle(V(0, 1, 0), slip * 0.62))
      .multiply(new T.Quaternion().setFromAxisAngle(V(1, 0, 0), -pitch));
    const up = V(0, 1, 0).applyQuaternion(qt), right = V(1, 0, 0).applyQuaternion(qt), front = V(0, 0, -1).applyQuaternion(qt);
    j.chest.copy(j.pelvis).addScaledVector(up, 0.5);
    j.head.copy(j.chest).addScaledVector(up, 0.24).addScaledVector(front, 0.05 + c * 0.05);
    const face = V(0, 0, -1).applyAxisAngle(V(0, 1, 0), slip * 0.85);

    const wide = 0.15 + Math.abs(slip) * 0.07 + air * 0.03;
    for (const [side, k] of [['L', -1], ['R', 1]]) {
      const sh = j['sh' + side].copy(j.chest).addScaledVector(right, 0.21 * k).addScaledVector(up, -0.04);
      const hip = j['hip' + side].copy(j.pelvis).addScaledVector(V(1, 0, 0), 0.1 * k);
      const lead = -k * leanS * 0.1 + push * beat * k * 0.22;
      const foot = j['fo' + side].set(wide * k, 0.1 + push * Math.max(0, beat * k) * 0.08, lead);
      // Walking: each foot swings forward while lifted, then stays planted as the body passes over it.
      const swingUp = Math.max(0, Math.sin(step) * k) * walk;
      foot.y += swingUp * 0.26;
      foot.z += Math.cos(step) * k * 0.31 * walk;
      ik(hip, foot, LEG, V(k * 0.12, 0.1, -1), j['kn' + side]);
      const splay = (push * 0.25 + walk * 0.16) * k;
      const ski = V(Math.sin(splay), air * leanF * -0.12 + swingUp * 0.1, -Math.cos(splay)).normalize();
      j['tip' + side].copy(foot).addScaledVector(ski, 0.95).add(V(0, -0.085, 0));
      j['tal' + side].copy(foot).addScaledVector(ski, -0.75).add(V(0, -0.085, 0));

      const tuck = Math.max(0, leanF) * clamp((s.speed - 6) / 6, 0, 1);
      const spread = air * 0.24 + Math.abs(slip) * 0.16 + Math.max(0, -leanF) * 0.12;
      const hand = j['ha' + side].copy(sh)
        .addScaledVector(right, k * (lerp(0.14, -0.1, tuck) + spread))
        .addScaledVector(face, lerp(0.36, 0.42, tuck) + swing * 0.12 - push * 0.1)
        .add(V(0, lerp(-0.26, -0.02, tuck) + air * 0.2 - k * leanS * lerp(0.2, 0.05, tuck) + push * beat * 0.16, 0))
        .addScaledVector(face, -Math.cos(step) * k * 0.24 * walk); // arms swing against the legs
      if (s.first) hand.addScaledVector(face, 0.16).add(V(k * 0.1, 0.12, 0));
      const d = V().subVectors(hand, sh);
      if (d.length() > ARM * 1.9) hand.copy(sh).addScaledVector(d.normalize(), ARM * 1.9);
      ik(sh, hand, ARM, V(k * 0.7, -0.8, 0.5), j['el' + side]);
    }
    const back = V(0, lerp(-0.45, -0.12, Math.max(0, leanF)) - push * 0.4 * (1 - beat), 1).normalize();
    for (const [side, k] of [['L', -1], ['R', 1]]) this.poleDir[side].copy(clearPole(j, side, k, back, right)).applyQuaternion(q);
    for (const n of JOINTS) this.joints[n].copy(j[n]).applyQuaternion(q).add(p);
    this.face = face.applyQuaternion(q);
    this.skiUp = V(Math.sin(phi * 0.75), Math.cos(phi * 0.75), 0).applyQuaternion(q);
    this.draw(false);
  }

  draw(limp) {
    const j = this.joints;
    const place = (o, a, b) => {
      const d = V().subVectors(b, a);
      const len = d.length() || 0.01;
      o.position.copy(a).addScaledVector(d, 0.5);
      o.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
      o.scale.y = len;
    };
    const basis = (o, right, up) => {
      const z = V().crossVectors(right, up).normalize();
      const r = V().crossVectors(up, z).normalize();
      o.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(r, up, z));
    };
    const right = V().subVectors(j.shR, j.shL).normalize();
    const up = V().subVectors(j.chest, j.pelvis).normalize();
    const back = V().crossVectors(right, up).normalize();
    this.torso.position.copy(j.pelvis).lerp(j.chest, 0.62);
    basis(this.torso, right, up);
    this.bib.position.copy(this.torso.position).addScaledVector(back, 0.155).addScaledVector(up, 0.06);
    this.bib.quaternion.copy(this.torso.quaternion);
    this.hips.position.copy(j.pelvis);
    basis(this.hips, V().subVectors(j.hipR, j.hipL).normalize(), up);
    this.helmet.position.copy(j.head);
    const look = limp ? back.clone().negate() : this.face;
    const headUp = V().subVectors(j.head, j.chest).normalize().lerp(UP, limp ? 0 : 0.6).normalize();
    basis(this.helmet, V().crossVectors(look, headUp).normalize(), headUp);
    this.lens.position.copy(j.head).addScaledVector(look, 0.12).addScaledVector(headUp, 0.01);
    this.lens.quaternion.copy(this.helmet.quaternion);
    for (const s of ['L', 'R']) {
      const p = this.parts[s];
      place(p.thigh, j['kn' + s], j['hip' + s]);
      place(p.shin, j['fo' + s], j['kn' + s]);
      place(p.upper, j['el' + s], j['sh' + s]);
      place(p.fore, j['ha' + s], j['el' + s]);
      p.hand.position.copy(j['ha' + s]);
      const dir = V().subVectors(j['tal' + s], j['tip' + s]).normalize();
      const skiUp = limp ? V().subVectors(j['kn' + s], j['fo' + s]).normalize() : this.skiUp;
      const r = V().crossVectors(skiUp, dir).normalize();
      const m = new T.Matrix4().makeBasis(r, V().crossVectors(dir, r), dir);
      p.ski.quaternion.setFromRotationMatrix(m);
      p.ski.position.copy(j['tip' + s]).lerp(j['tal' + s], 0.55);
      p.boot.position.copy(j['fo' + s]).addScaledVector(dir, 0.03);
      if (limp) {
        const shin = V().subVectors(j['kn' + s], j['fo' + s]).normalize();
        basis(p.boot, right, shin);
      } else p.boot.quaternion.copy(p.ski.quaternion);
      const pd = limp ? V().subVectors(j['ha' + s], j['el' + s]).normalize() : this.poleDir[s];
      place(p.pole, j['ha' + s].clone().addScaledVector(pd, limp ? 0.6 : POLE), j['ha' + s].clone().addScaledVector(pd, -GRIP));
    }
  }
}

const UP = V(0, 1, 0);

function skiGeometry() {
  const g = new T.BoxGeometry(0.105, 0.03, 1.72, 1, 1, 8);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    if (z < -0.6) {
      p.setY(i, p.getY(i) + ((-0.6 - z) / 0.26) ** 2 * 0.09);
      p.setX(i, p.getX(i) * (1 - (-0.6 - z) * 1.6));
    }
  }
  g.computeVertexNormals();
  return g;
}

// Loose joints with weight, held together by sticks. Used for falls.
export class Ragdoll {
  constructor(joints, velocity, course, ground, { loseSkis = false } = {}) {
    this.course = course;
    this.ground = ground;
    this.hit = Course.hit();
    this.pt = {};
    const low = joints.foL.clone().lerp(joints.foR, 0.5);
    const axis = V().crossVectors(UP, velocity).normalize();
    for (const n of JOINTS) {
      const p = joints[n].clone();
      // Skis catch, everything above them keeps going.
      const v = velocity.clone().multiplyScalar(/^(fo|tip|tal)/.test(n) && loseSkis === false ? 0.72 : 1);
      v.addScaledVector(V().crossVectors(axis, V().subVectors(p, low)), Math.min(7, velocity.length() * 0.28));
      v.add(V(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(1.6));
      this.pt[n] = { p, q: p.clone().addScaledVector(v, -1 / 120), r: /^(tip|tal)/.test(n) ? 0.04 : n === 'head' ? 0.18 : /pelvis|chest/.test(n) ? 0.17 : 0.08 };
    }
    const stick = (a, b, len, kind = 'rod') => ({ a: this.pt[a], b: this.pt[b], len: len ?? this.pt[a].p.distanceTo(this.pt[b].p), kind });
    this.sticks = [
      stick('pelvis', 'chest', 0.5), stick('chest', 'head', 0.27), stick('chest', 'shL', 0.215), stick('chest', 'shR', 0.215), stick('shL', 'shR', 0.42),
      stick('shL', 'pelvis', 0.52), stick('shR', 'pelvis', 0.52), stick('hipL', 'hipR', 0.2), stick('pelvis', 'hipL', 0.1), stick('pelvis', 'hipR', 0.1),
      stick('hipL', 'shL', 0.5, 'loose'), stick('hipR', 'shR', 0.5, 'loose'), stick('head', 'pelvis', 0.6, 'min'), stick('head', 'shL', 0.22, 'min'), stick('head', 'shR', 0.22, 'min'),
      stick('knL', 'knR', 0.18, 'min'), stick('foL', 'foR', 0.2, 'min'), stick('haL', 'pelvis', 0.25, 'min'), stick('haR', 'pelvis', 0.25, 'min'),
    ];
    for (const s of ['L', 'R']) {
      this.sticks.push(stick('hip' + s, 'kn' + s, LEG), stick('kn' + s, 'fo' + s, LEG), stick('sh' + s, 'el' + s, ARM), stick('el' + s, 'ha' + s, ARM),
        stick('fo' + s, 'pelvis', 0.4, 'min'), stick('kn' + s, 'chest', 0.4, 'min'), stick('tip' + s, 'tal' + s, 1.7));
      if (!loseSkis) this.sticks.push(stick('fo' + s, 'tip' + s, 0.955), stick('fo' + s, 'tal' + s, 0.755), stick('kn' + s, 'tip' + s, 0.75, 'min'));
    }
    this.impact = 0;
  }

  get centre() { return this.pt.pelvis.p; }

  step(dt, tether = null) {
    const d = V();
    this.impact = 0;
    if (tether) {
      for (const n of ['pelvis', 'chest']) {
        const { p, q } = this.pt[n];
        d.subVectors(tether, p).multiplyScalar(0.05);
        p.add(d);
        q.addScaledVector(d, 0.6);
      }
    }
    for (const n in this.pt) {
      const o = this.pt[n];
      d.subVectors(o.p, o.q).multiplyScalar(0.9992).clampLength(0, 0.6);
      o.q.copy(o.p);
      o.p.add(d);
      o.p.y -= 20 * dt * dt;
    }
    for (let k = 0; k < 6; k++) {
      for (const s of this.sticks) {
        d.subVectors(s.b.p, s.a.p);
        const len = d.length() || 1e-4;
        if (s.kind === 'min' && len >= s.len) continue;
        const move = ((len - s.len) / len) * 0.5 * (s.kind === 'loose' ? 0.25 : 1);
        s.a.p.addScaledVector(d, move);
        s.b.p.addScaledVector(d, -move);
      }
    }
    for (const n in this.pt) this.touch(this.pt[n]);
  }

  touch(o) {
    const h = this.hit;
    const v = V().subVectors(o.p, o.q);
    const land = (normal, depth, drag, soft = false) => {
      const into = -v.dot(normal);
      this.impact = Math.max(this.impact, into * 120);
      o.p.addScaledVector(normal, depth);
      v.subVectors(o.p, o.q);
      const vn = v.dot(normal);
      const slide = v.clone().addScaledVector(normal, -vn);
      o.q.copy(o.p).addScaledVector(slide, -(1 - drag)).addScaledVector(normal, -Math.min(vn, soft ? 0.002 : 0.012));
    };
    if (this.course.query(o.p, h, 0.1, -1, 2)) {
      const r = h.ice ? o.r : o.r * 0.55; // the body presses into the snow
      if (h.block) land(h.block, h.depth + 0.02, 0.05);
      else if (h.h < r) land(h.n, r - h.h, h.ice ? 0.012 : 0.035, !h.ice);
      const edge = h.w / 2 - 0.35;
      if (h.wall && h.h < WALL_H && Math.abs(h.x) > edge) {
        const side = Math.sign(h.x);
        land(h.r.clone().multiplyScalar(-side), Math.abs(h.x) - edge, 0.05);
      }
    }
    const y = this.ground(o.p.x, o.p.z) + o.r;
    if (o.p.y < y) land(UP, y - o.p.y, 0.07, true);
  }

  copyTo(joints) { for (const n of JOINTS) joints[n].copy(this.pt[n].p); }
}

export { JOINTS };
