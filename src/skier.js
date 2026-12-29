// The skier you see: joints posed from the simulation, or handed over to a ragdoll.
import * as T from '../vendor/three.module.min.js';
import { ARM, JOINTS, LEG, V, clamp, lerp, nearest, newJoints, ride, stance } from './body.js';
import { Course, BOARD, EDGE, SLAB, WALL_H, WALL_W } from './course.js';
import { TUNE } from './physics.js';
import { markSkier } from './blur.js';
import { merge, paint } from './scenery.js';
import { cleanLook } from './looks.js';

export { newJoints };

// Shortest distance between two line segments.
const apart = (a, b, c, d) => nearest(a, b, c, d, NA, NB);
const NA = V(), NB = V();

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
  // A ghost is one pale colour, fading out as it comes close (see Race.playGhost), and without the details.
  constructor({ look = null, ghost = false } = {}) {
    this.group = new T.Group();
    const wear = cleanLook(ghost ? { jacket: '#9fd8ff', pants: '#6fb4ea', hat: '#d8f1ff', skis: '#9fd8ff', gloves: '#6fb4ea', boots: '#6fb4ea' } : look);
    const shape = kit(wear, !ghost);
    const flat = { flatShading: true, transparent: ghost };
    const mark = (m) => (ghost ? m : markSkier(m));
    const material = mark(new T.MeshLambertMaterial({ ...flat, vertexColors: true }));
    const add = (parts, m = material) => {
      const o = new T.Mesh(merge(parts), m);
      o.castShadow = !ghost;
      o.frustumCulled = false;
      this.group.add(o);
      return o;
    };
    this.material = material;
    this.torso = add(shape.torso);
    this.hips = add(shape.hips);
    this.head = add(shape.head);
    this.bibs = !wear.number || ghost ? [] : shape.bibs.map((place) => {
      const o = new T.Mesh(place(new T.PlaneGeometry(0.25, 0.25)), mark(bibMaterial(wear.number)));
      o.frustumCulled = false;
      this.torso.add(o);
      return o;
    });
    this.parts = {};
    for (const s of ['L', 'R']) this.parts[s] = Object.fromEntries(Object.entries(shape.sides).map(([k, make]) => [k, add(make(s === 'L' ? -1 : 1))]));
    this.joints = newJoints();
    this.target = newJoints();
    this.poleDir = { L: V(0, -0.5, 0.86), R: V(0, -0.5, 0.86) };
    this.s = { crouch: 0.35, leanF: 0, leanS: 0, slip: 0, roll: 0, air: 0, push: 0, phase: 0, speed: 0, walk: 0, step: 0, stride: 0, sink: 0, loose: 0 };
    this.unseen = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.body = [this.torso, this.hips, this.head, ...this.bibs, ...['L', 'R'].flatMap((s) => [this.parts[s].upper, this.parts[s].shoulder])].map((o) => [o, o.material]);
  }

  // Through the skier's eyes the head and chest would block the view. They still cast shadows.
  setFirst(on) {
    if (this.s.first === on) return;
    this.s.first = on;
    for (const [o, m] of this.body) o.material = on ? this.unseen : m;
  }

  // Sitting on the snowmobile, with the skis and poles left behind.
  setRide(on) {
    if (!!this.s.sled === on) return;
    this.s.sled = on;
    for (const s of ['L', 'R']) this.parts[s].ski.visible = this.parts[s].pole.visible = !on;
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
    ease('loose', (sim.loose || 0) * clamp(1.4 - Math.abs(sim.slip) * 3, 0, 1), 16);
    ease('push', sim.pushing, 8);
    s.steer = (s.steer || 0) + (sim.steer - (s.steer || 0)) * Math.min(1, 14 * dt);
    // Skis float higher with speed. Landings go in deep, and come back up slowly without a bounce.
    const deep = air || sim.hit.ice || sim.hit.soil || sim.mode !== 'ski' ? 0
      : 0.025 + 0.055 * (1 - clamp(sim.speed / 8, 0, 1)) + 0.05 * Math.abs(Math.sin(sim.slip)) + sim.compress * 0.24;
    ease('sink', deep, deep > s.sink ? 26 : air ? 14 : 4);
    // Walking speed is gone in a moment on a slope, so always finish the strides that were begun.
    s.stride = sim.walking ? 0.5 : air || sim.mode !== 'ski' ? 0 : Math.max(0, s.stride - dt);
    ease('walk', s.stride > 0 ? 1 : 0, s.stride > 0 ? 22 : 7);
    const foot = Math.floor(s.step / Math.PI);
    s.step = s.walk > 0.15 ? s.step + dt * (9 + sim.speed * 1.7) : 0;
    this.stepped = s.walk > 0.3 && Math.floor(s.step / Math.PI) !== foot;
    s.phase += dt * 7.5;
    s.shake = sim.wobble;
  }

  pose(p, q, s = this.s) {
    const j = this.target;
    const { leanF, slip, walk = 0 } = s;
    const push = s.push * (1 - walk), beat = Math.sin(s.phase);
    const { phi, right, face, brace } = (s.sled ? ride : stance)(s, j);
    const back = V(0, lerp(-0.45, -0.12, Math.max(0, leanF)) - push * 0.4 * (1 - beat), 1).normalize();
    if (!s.sled) for (const [side, k] of [['L', -1], ['R', 1]]) {
      const dir = this.poleDir[side].copy(clearPole(j, side, k, back, right));
      if (brace > 0.01) {
        // Reaching the snow in front, by way of the outside.
        const down = clamp(j['ha' + side].y + 0.05, 0.3, 0.96);
        const dug = face.clone().multiplyScalar(Math.sqrt(1 - down * down)).addScaledVector(right, k * 0.16).add(V(0, -down, 0)).normalize();
        dir.lerp(dug, brace).addScaledVector(right, k * 0.5 * Math.sin(Math.PI * brace)).normalize();
      }
      dir.applyQuaternion(q);
    }
    for (const n of JOINTS) this.joints[n].copy(j[n]).applyQuaternion(q).add(p);
    this.face = face.applyQuaternion(q);
    this.frame = q.clone();
    this.skiUp = V(Math.sin(phi * 0.75), Math.cos(phi * 0.75), 0).applyQuaternion(q);
    this.draw(false);
  }

  // `cut` has the loose ends of the limbs that have come off, by the joint they came off at.
  draw(limp, cut = NONE) {
    const j = this.joints;
    const end = (n) => cut[n]?.p || j[n];
    // Limbs that are on turn with what they hang on. One that is off just rolls about by itself.
    const on = (n, part, from) => (cut[n] ? TURN2.copy(part.quaternion).normalize() : from);
    // Limbs only say which way they point. How they are turned about their own length goes by what they
    // hang on, `from`, and never by which way up the world is: a loop has no up.
    const place = (o, a, b, from) => {
      const d = V().subVectors(b, a);
      const len = d.length() || 0.01;
      o.position.copy(a).addScaledVector(d, 0.5);
      d.divideScalar(len).applyQuaternion(TURN.copy(from).invert());
      o.quaternion.setFromUnitVectors(UP, d).premultiply(from);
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
    this.hips.position.copy(j.pelvis);
    basis(this.hips, V().subVectors(j.hipR, j.hipL).normalize(), up);
    this.head.position.copy(j.head);
    const look = limp ? back.clone().negate() : this.face;
    const headUp = V().subVectors(j.head, end('head') === j.head ? j.chest : end('head')).normalize();
    if (cut.head) {
      const was = V(0, 1, 0).applyQuaternion(this.head.quaternion);
      this.head.quaternion.premultiply(TURN.setFromUnitVectors(was, headUp)).normalize();
    } else {
      if (!limp) headUp.lerp(V(0, 1, 0).applyQuaternion(this.frame), 0.6).normalize();
      basis(this.head, V().crossVectors(look, headUp).normalize(), headUp);
    }
    // Reckoned from a limb held half forward, as the other way from that is where none can go.
    const legs = (limp ? this.hips.quaternion : this.frame).clone().multiply(AHEAD);
    const arms = (limp ? this.torso.quaternion : this.frame).clone().multiply(AHEAD);
    for (const s of ['L', 'R']) {
      const p = this.parts[s];
      place(p.thigh, j['kn' + s], end('hip' + s), on('hip' + s, p.thigh, legs));
      place(p.shin, j['fo' + s], end('kn' + s), on('kn' + s, p.shin, p.thigh.quaternion));
      place(p.upper, j['el' + s], end('sh' + s), on('sh' + s, p.upper, arms));
      place(p.fore, j['ha' + s], end('el' + s), on('el' + s, p.fore, p.upper.quaternion));
      p.hand.position.copy(j['ha' + s]);
      p.hand.quaternion.copy(p.fore.quaternion);
      p.shoulder.position.copy(j['sh' + s]);
      p.shoulder.quaternion.copy(cut['sh' + s] ? this.torso.quaternion : p.upper.quaternion);
      p.elbow.position.copy(j['el' + s]);
      p.elbow.quaternion.copy(cut['el' + s] ? p.upper.quaternion : p.fore.quaternion);
      p.knee.position.copy(j['kn' + s]);
      p.knee.quaternion.copy(cut['kn' + s] ? p.thigh.quaternion : p.shin.quaternion);
      const dir = V().subVectors(j['tal' + s], j['tip' + s]).normalize();
      const skiUp = limp ? V().subVectors(end('kn' + s), j['fo' + s]).normalize() : this.skiUp;
      const r = V().crossVectors(skiUp, dir).normalize();
      const m = new T.Matrix4().makeBasis(r, V().crossVectors(dir, r), dir);
      p.ski.quaternion.setFromRotationMatrix(m);
      p.ski.position.copy(j['tip' + s]).lerp(j['tal' + s], 0.55);
      p.boot.position.copy(j['fo' + s]).addScaledVector(dir, 0.03);
      if (limp) {
        const shin = V().subVectors(end('kn' + s), j['fo' + s]).normalize();
        basis(p.boot, cut['hip' + s] || cut['kn' + s] ? V(1, 0, 0).applyQuaternion(p.shin.quaternion) : right, shin);
      } else p.boot.quaternion.copy(p.ski.quaternion);
      const pd = limp ? V().subVectors(j['ha' + s], end('el' + s)).normalize() : this.poleDir[s];
      place(p.pole, j['ha' + s].clone().addScaledVector(pd, limp ? 0.6 : POLE), j['ha' + s].clone().addScaledVector(pd, -GRIP), limp ? p.fore.quaternion : this.frame);
    }
  }
}

const UP = V(0, 1, 0);
const OVER = 1.4; // how far past the width a body is still brought back from
const AHEAD = new T.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 3);
const TURN = new T.Quaternion(), TURN2 = new T.Quaternion();
const NONE = {};
// Where a skier can come apart: the joint, what is loose beyond it, and how long that is.
const BREAKS = { head: ['head', 'chest', 0.14], ...Object.fromEntries(['L', 'R'].flatMap((s) => [['sh' + s, ['el' + s, 'sh' + s, ARM]], ['el' + s, ['ha' + s, 'el' + s, ARM]], ['hip' + s, ['kn' + s, 'hip' + s, LEG]], ['kn' + s, ['fo' + s, 'kn' + s, LEG]]])) };
const SNAP = 20; // m/s at which one part of a dead body hits something and comes off
const BONES = [['pelvis', 'chest'], ...['L', 'R'].flatMap((s) => [['hip' + s, 'kn' + s], ['kn' + s, 'fo' + s], ['sh' + s, 'el' + s], ['el' + s, 'ha' + s]])];
// The joint that gives when this part takes a blow
const WEAK = { head: 'head', el: 'sh', ha: 'el', kn: 'hip', fo: 'kn' };

// The shapes a skier is built from, painted. In every one, x is to the skier's right, y is up and
// -z is ahead. Arms, legs and poles are one long, and stretched to fit.
function kit(w, detail) {
  const box = (x, y, z, sx, sy, sz, c) => paint(new T.BoxGeometry(sx, sy, sz).translate(x, y, z), c);
  const tube = (y, top, low, h, c, n = 8, flat = 1) => paint(new T.CylinderGeometry(top, low, h, n).scale(1, 1, flat).translate(0, y, 0), c);
  const ball = (x, y, z, r, c, fine = 0) => paint(new T.IcosahedronGeometry(r, fine).translate(x, y, z), c);
  const dim = (c, k) => new T.Color(c).multiplyScalar(k);
  const more = (...list) => (detail ? list : []);
  const DARK = 0x1a2233, METAL = 0x9aa5b8;
  const wide = (y) => 0.2 + (y / 0.56) * 0.06; // the torso narrows towards the waist
  const band = (y, h, c) => tube(y, wide(y + h / 2) + 0.007, wide(y - h / 2) + 0.007, h, c, 8, 0.74);

  const torso = [tube(0, 0.23, 0.17, 0.56, w.jacket, 8, 0.72), ...more(
    band(-0.265, 0.05, w.trim), tube(0.31, 0.095, 0.125, 0.1, w.trim), tube(0.39, 0.062, 0.07, 0.12, w.skin, 6), box(0, 0.02, -0.146, 0.018, 0.46, 0.05, w.trim),
    ...[-1, 1].map((k) => box(k * 0.095, -0.13, -0.128, 0.075, 0.016, 0.03, dim(w.jacket, 0.6))),
    ...(w.pattern === 'stripes' ? [band(-0.12, 0.045, w.trim), band(0.0, 0.045, w.trim), band(0.12, 0.045, w.trim)] : []),
    ...(w.pattern === 'halves' ? [band(-0.12, 0.24, w.trim)] : []),
    ...(w.pattern === 'shoulders' ? [band(0.2, 0.16, w.trim)] : []),
    ...(w.scarfOn ? [paint(new T.TorusGeometry(0.105, 0.042, 5, 9).rotateX(Math.PI / 2).translate(0, 0.335, 0), w.scarf), box(0.07, 0.2, 0.2, 0.085, 0.3, 0.03, w.scarf), box(0.07, 0.055, 0.2, 0.087, 0.03, 0.032, dim(w.scarf, 0.7))] : []),
    ...(w.packOn ? [box(0, 0.04, 0.235, 0.29, 0.4, 0.15, w.pack), box(0, 0.23, 0.235, 0.3, 0.06, 0.165, dim(w.pack, 0.75)), box(0, -0.08, 0.32, 0.2, 0.14, 0.04, dim(w.pack, 0.85)),
      ...[-1, 1].map((k) => box(k * 0.115, 0.06, -0.14, 0.035, 0.38, 0.05, dim(w.pack, 0.7)))] : []),
  )];
  // Bibs on the chest and on the back, or on the backpack.
  const bibs = [(g) => g.rotateY(Math.PI).translate(0, 0.07, -0.18), (g) => g.scale(w.packOn ? 0.8 : 1, w.packOn ? 0.8 : 1, 1).translate(0, 0.07, w.packOn ? 0.345 : 0.18)];

  const hips = [tube(0, 0.17, 0.19, 0.24, w.pants, 8, 0.8), ...more(tube(0.095, 0.182, 0.184, 0.045, DARK, 8, 0.8), box(0, 0.095, -0.15, 0.06, 0.05, 0.02, METAL))];

  const cap = (r, y, tall, c) => paint(new T.SphereGeometry(r, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, tall, 1.06).translate(0, y, 0), c);
  const knit = w.head === 'beanie' || w.head === 'bobble';
  const head = detail ? [
    ball(0, -0.025, -0.012, 0.15, w.skin, 1), box(0, -0.06, -0.165, 0.032, 0.05, 0.045, dim(w.skin, 0.92)), box(0, -0.118, -0.135, 0.065, 0.014, 0.02, dim(w.skin, 0.55)),
    ...(knit ? [cap(0.168, 0.045, 1.12, w.hat), tube(0.04, 0.178, 0.178, 0.065, w.trim, 9, 1.05), ...(w.head === 'bobble' ? [ball(0, 0.265, 0, 0.062, w.trim)] : [])]
      : [cap(0.186, 0.0, 1, w.hat), tube(-0.025, 0.186, 0.182, 0.05, dim(w.hat, 0.82), 9, 1.06), box(0, 0.03, 0.165, 0.2, 0.14, 0.06, w.hat),
        ...[-1, 1].flatMap((k) => [box(k * 0.163, -0.06, 0.02, 0.04, 0.13, 0.13, DARK), box(k * 0.07, 0.165, -0.02, 0.022, 0.03, 0.15, DARK)]),
        ...(w.head === 'mohawk' ? [-0.12, -0.05, 0.02, 0.09, 0.15].map((z, i) => box(0, 0.2 - Math.abs(i - 1.5) * 0.024, z, 0.03, 0.12, 0.065, w.trim)) : [box(0, 0.178, 0.01, 0.04, 0.02, 0.2, w.trim)])]),
    box(0, 0.012, -0.142, 0.262, 0.112, 0.07, DARK), box(0, 0.014, -0.17, 0.228, 0.08, 0.034, w.goggles), box(0.055, 0.034, -0.188, 0.07, 0.014, 0.004, 0xffffff),
    paint(new T.CylinderGeometry(0.191, 0.191, 0.036, 9, 1, true).scale(1, 1, 1.05).translate(0, 0.012, 0), DARK), // the strap
  ] : [ball(0, 0, 0, 0.175, w.hat, 1)];

  const limb = (top, low, c) => tube(0, top, low, 1, c, 7);
  const sleeve = dim(w.jacket, 0.88);
  return {
    torso, bibs, hips, head,
    sides: {
      thigh: () => [limb(0.125, 0.095, w.pants)],
      shin: () => [limb(0.09, 0.075, w.pants), ...more(tube(-0.24, 0.094, 0.1, 0.1, dim(w.pants, 0.75), 7))],
      knee: () => [ball(0, 0, 0, 0.092, dim(w.pants, 0.86)), ...more(box(0, 0, -0.07, 0.09, 0.11, 0.05, dim(w.pants, 0.65)))],
      upper: () => [limb(0.085, 0.07, sleeve), ...more(tube(0.05, 0.087, 0.085, 0.16, w.trim, 7))],
      fore: () => [limb(0.07, 0.055, sleeve)],
      shoulder: () => [ball(0, 0, 0, 0.1, w.pattern === 'shoulders' && detail ? w.trim : w.jacket)],
      elbow: () => [ball(0, 0, 0, 0.074, sleeve)],
      hand: (k) => [ball(0, -0.01, 0, 0.075, w.gloves), ...more(tube(0.075, 0.074, 0.064, 0.07, dim(w.gloves, 0.7), 7), box(-k * 0.055, 0.0, -0.03, 0.035, 0.035, 0.075, w.gloves))],
      boot: (k) => (detail ? [
        box(0, -0.085, -0.005, 0.125, 0.05, 0.36, DARK), box(0, -0.02, -0.02, 0.128, 0.1, 0.29, w.boots), box(0, 0.035, -0.06, 0.11, 0.05, 0.17, dim(w.boots, 0.85)),
        paint(new T.CylinderGeometry(0.092, 0.08, 0.22, 7).rotateX(-0.16).translate(0, 0.13, 0.035), w.boots), paint(new T.CylinderGeometry(0.096, 0.096, 0.03, 7).rotateX(-0.16).translate(0, 0.225, 0.02), DARK),
        ...[[0.0, -0.11], [0.085, -0.055], [0.165, -0.065]].map(([y, z]) => box(k * 0.03, y + 0.02, z, 0.1, 0.018, 0.07, METAL)),
      ] : [box(0, 0, 0, 0.13, 0.24, 0.32, w.boots)]),
      ski: () => [paint(skiGeometry(), w.skis), ...more(
        box(0, 0.0165, -0.4, 0.05, 0.004, 0.36, w.trim), box(0, 0.0165, 0.55, 0.05, 0.004, 0.4, w.trim), box(0, 0.0165, 0.78, 0.09, 0.004, 0.05, DARK),
        box(0, 0.03, -0.185, 0.085, 0.05, 0.1, DARK), box(0, 0.035, 0.235, 0.085, 0.07, 0.11, DARK), box(0, 0.06, -0.15, 0.06, 0.02, 0.05, METAL), box(0, 0.02, 0.02, 0.07, 0.012, 0.34, METAL),
      )],
      pole: () => [tube(0, 0.013, 0.011, 1, METAL, 6), ...more(tube(0.435, 0.022, 0.019, 0.13, DARK, 6), tube(0.503, 0.028, 0.024, 0.014, w.trim, 6), tube(-0.43, 0.012, 0.055, 0.02, w.trim, 7), tube(0.1, 0.0155, 0.0155, 0.2, w.skis, 6))],
    },
  };
}

// White cloth with the skier's number. Tests have no canvas to draw on.
function bibMaterial(number) {
  const m = new T.MeshLambertMaterial({ color: 0xffffff });
  if (typeof document === 'undefined') return m;
  const c = Object.assign(document.createElement('canvas'), { width: 128, height: 128 });
  const g = c.getContext('2d');
  g.fillStyle = '#f7faff';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#12263d';
  g.fillRect(0, 0, 128, 14);
  g.fillRect(0, 114, 128, 14);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 92px Saira, Arial, sans-serif';
  g.fillText(number, 64, 71, 116);
  m.map = new T.CanvasTexture(c);
  m.map.colorSpace = T.SRGBColorSpace;
  return m;
}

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
    this.cut = {}; // loose ends of limbs that are off, see break()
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
    // Knocked down by the back of the run: the ski tips may be in it already
    const back = course.nearest(this.centre, this.hit, 0.1, -SLAB - 0.8, -SLAB * 0.8);
    for (const n in this.pt) this.pt[n].back = back;
    this.inner = course.nearest(this.centre, this.hit, OVER, -1, 4) && (!this.hit.wall || Course.inside(this.hit)); // between the walls
    this.hold = null; // { part, at }: a joint something has hold of
    this.impact = 0;
    this.burst = new T.Vector3(0, 1e6, 0); // where it last threw up snow
    this.dead = false; // digs into the snow far more once the run is over
  }

  get centre() { return this.pt.pelvis.p; }

  // Takes a limb off at a joint: that end of it gets a point of its own, and nothing ties it to the body any more.
  break(joint) {
    if (this.cut[joint] || !BREAKS[joint]) return false;
    const [far, near, len] = BREAKS[joint];
    const a = this.pt[near], b = this.pt[far];
    const p = b.p.clone().add(V().subVectors(a.p, b.p).setLength(len));
    const end = { p, q: p.clone().add(b.q).sub(b.p), r: 0.07, back: b.back, top: b.top };
    this.cut[joint] = this.pt['cut ' + joint] = end;
    this.sticks = this.sticks.filter((s) => !((s.a === a && s.b === b) || (s.a === b && s.b === a)));
    this.sticks.push({ a: end, b, len, kind: 'rod' });
    // What still hangs together. Ties between things that do not are gone.
    const loose = new Set([end, b]);
    for (let more = true; more;) {
      more = false;
      for (const s of this.sticks) if (s.kind === 'rod' && loose.has(s.a) !== loose.has(s.b)) { loose.add(s.a).add(s.b); more = true; }
    }
    this.sticks = this.sticks.filter((s) => loose.has(s.a) === loose.has(s.b));
    // Away from the body, and spinning
    const v = V().subVectors(b.p, this.centre).normalize().multiplyScalar(2.5 + Math.random() * 2).add(V(Math.random() - 0.5, 0.6 + Math.random() * 0.6, Math.random() - 0.5).multiplyScalar(3));
    for (const o of loose) o.q.addScaledVector(v, -(o === end ? 0.4 : 1) / 120);
    return true;
  }

  // Comes apart from a powerful crash, more so the harder it was. `limb` is what took it, and goes first.
  shatter(impact, limb, again = false) {
    const least = again ? 24 : TUNE.wipeImpact;
    if (impact < least) return;
    const count = Math.min(6, 1 + Math.floor((impact - least) / 6));
    const side = limb?.slice(3) || (Math.random() < 0.5 ? 'L' : 'R');
    const first = limb === 'head' ? 'head' : /^(arm|leg)/.test(limb) ? { arm: ['sh', 'el'], leg: ['hip', 'kn'] }[limb.slice(0, 3)][Math.random() < 0.5 ? 0 : 1] + side : null;
    const rest = Object.keys(BREAKS).filter((n) => n !== first && (n !== 'head' || count > 3)).sort(() => Math.random() - 0.5);
    [...(first ? [first] : []), ...rest].slice(0, count).forEach((n) => this.break(n));
  }

  // onTop says that whoever this body belongs to is on top of the run. Then no part of it can be
  // underneath, or it would hang there, kicking for ever. The same goes if most of the body is on top.
  // `within` says the same about being between the walls. A fast body is through a wall in one step, so it is
  // this that tells which side of it to go back to, and not where each part happens to be.
  step(dt, tether = null, onTop = false, within = null) {
    if (within !== null) this.inner = within;
    else if (this.course.nearest(this.centre, this.hit, EDGE, -1, 4) && (!this.hit.wall || this.hit.h > WALL_H)) this.inner = !this.hit.wall || Course.inside(this.hit);
    this.onTop = onTop || !!(this.pt.pelvis.top && this.pt.chest.top);
    const d = V();
    this.impact = 0;
    this.struck = null; // what it hit hardest in this step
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
      if (this.hold) this.pt[this.hold.part].p.copy(this.hold.at);
    }
    const { hold } = this;
    if (hold) this.pt[hold.part].p.copy(hold.at);
    this.near = this.course.solids.filter((o, i) => !this.mown?.has(i) && o.p.distanceToSquared(this.centre) < 80);
    for (const [a, b] of BONES) if (this.near.length) this.bone(this.pt[a], this.pt[b]);
    for (const n in this.pt) {
      const hit = this.touch(this.pt[n]);
      // A blow this hard to one part takes it off
      if (this.dead && hit > SNAP && !this.hold) this.weak = WEAK[n.replace(/[LR]$/, '')] && [WEAK[n.replace(/[LR]$/, '')] + (n === 'head' ? '' : n.at(-1))];
    }
    if (this.weak) { this.break(this.weak[0]); this.weak = null; }
    if (hold) {
      const o = this.pt[hold.part];
      o.p.copy(hold.at);
      o.q.copy(hold.was || hold.at);
      hold.was = (hold.was || new T.Vector3()).copy(hold.at);
    }
  }

  // Flung off with a velocity
  fling(v) {
    this.hold = null;
    for (const n in this.pt) {
      const o = this.pt[n];
      o.q.copy(o.p).addScaledVector(v, -(0.85 + Math.random() * 0.3) / 120);
      o.back = false;
    }
  }

  // Keeps the middle of an arm, a leg or the back out of rocks, trunks and posts, which could slip in between two joints.
  bone(a, b) {
    for (const s of this.near) {
      const top = d3.copy(s.p).addScaledVector(s.up, s.h);
      const far = nearest(a.p, b.p, s.p, top, NA, NB);
      const min = s.r + 0.07;
      if (far >= min) continue;
      const n = d2.subVectors(NA, NB);
      n.addScaledVector(s.up, -n.dot(s.up));
      if (n.lengthSq() < 1e-6) continue;
      n.normalize();
      const t = clamp(NA.distanceTo(a.p) / (a.p.distanceTo(b.p) || 1), 0, 1);
      for (const [o, k] of [[a, 1 - t], [b, t]]) {
        const into = -(o.p.x - o.q.x) * n.x - (o.p.y - o.q.y) * n.y - (o.p.z - o.q.z) * n.z;
        const push = Math.min(0.2, min - far) * Math.min(1, k * 1.5);
        o.p.addScaledVector(n, push);
        o.q.addScaledVector(n, push - Math.max(0, into) * k); // stops there
      }
    }
  }

  // How hard it hit anything, in m/s.
  touch(o) {
    let most = 0;
    const h = this.hit;
    const v = V().subVectors(o.p, o.q);
    const land = (kind, normal, depth, rub, soft = false) => {
      const drag = this.dead ? Math.min(0.5, rub * 5) : rub;
      const into = -v.dot(normal);
      most = Math.max(most, into * 120);
      if (into * 120 > this.impact) {
        this.impact = into * 120;
        this.struck = { kind, i: h.i, on: { ice: h.ice, soil: h.soil } };
      }
      o.p.addScaledVector(normal, depth);
      v.subVectors(o.p, o.q);
      const vn = v.dot(normal);
      const slide = v.clone().addScaledVector(normal, -vn);
      o.q.copy(o.p).addScaledVector(slide, -(1 - drag)).addScaledVector(normal, -Math.min(vn, soft ? 0.002 : 0.012));
    };
    // From behind or below, the back of the run is as solid as the front. What starts out behind it
    // stays there until it is well clear.
    // The other way round as well: what was on top is only being pulled through for a moment.
    const near = this.course.nearest(o.p, h, EDGE, -SLAB - 0.6, 0.8);
    o.back = near && !this.onTop && !o.top && (o.back || h.h - v.dot(h.n) < -0.15);
    o.top = near && !o.back;
    if (o.back) {
      const deep = h.h + BOARD + o.r;
      if (deep > 0) land('under', h.n.clone().negate(), deep, 0.05);
    } else if (this.course.query(o.p, h, this.inner ? OVER : EDGE, this.onTop ? -SLAB - 0.6 : -1, 2) && (h.wall || Math.abs(h.x) <= h.w / 2 + EDGE)) {
      const inside = !h.wall || this.inner || Course.inside(h);
      const trunk = o === this.pt.pelvis || o === this.pt.chest;
      const r = h.ice ? o.r : o.r * 0.55; // the body presses into the snow
      const out = h.w / 2 + EDGE - Math.abs(h.x);
      if (this.onTop && !h.wall && h.h < -0.25 && out < -h.h) land('edge', h.r.clone().multiplyScalar(Math.sign(h.x)), out + o.r * 0.6, 0.05); // dangling over the edge
      else if (h.block) land('ramp', h.block, h.depth + 0.02, 0.05);
      else if (h.h < r && (inside || h.lift > WALL_H)) land('ground', h.n, r - h.h, h.ice ? 0.036 : 0.1, !h.ice);
      const high = h.h + h.lift;
      if (h.wall && this.inner && !trunk && high < WALL_H && high > WALL_H - 0.35 && !Course.inside(h)) land('wall', h.n, WALL_H - high, 0.05); // an arm or a leg over the top
      else if (h.wall && (high < WALL_H || (this.inner && trunk))) {
        const deep = inside ? Math.abs(h.x) - (h.w / 2 - WALL_W - o.r * 0.6) : h.w / 2 + o.r * 0.6 - Math.abs(h.x);
        if (deep > 0) land('wall', h.r.clone().multiplyScalar(Math.sign(h.x) * (inside ? -1 : 1)), deep, 0.05);
      }
      const back = Course.atBack(h, o.r * 0.6);
      if (inside && back > 0) land('wall', h.t.clone(), back, 0.05);
    }
    for (const s of this.near) {
      d2.subVectors(o.p, s.p);
      const h = d2.dot(s.up);
      if (h < -0.3 || h > s.h) continue;
      const away = d2.addScaledVector(s.up, -h).length();
      const min = s.r + o.r * 0.6;
      if (away < min && away > 1e-4) land(s.kind, d2.divideScalar(away).clone(), min - away, 0.05);
    }
    // The finish gate
    for (const { s, p, half } of this.course.bars || []) {
      d2.subVectors(o.p, p);
      const at = [d2.dot(s.r), d2.dot(s.n), d2.dot(s.t)];
      const over = at.map((v, i) => half[i] + o.r * 0.6 - Math.abs(v));
      if (Math.min(...over) <= 0) continue;
      const i = over.indexOf(Math.min(...over));
      land('gate', [s.r, s.n, s.t][i].clone().multiplyScalar(Math.sign(at[i]) || 1), over[i], 0.05);
    }
    const y = this.ground(o.p.x, o.p.z) + o.r;
    if (o.p.y < y) land('mountain', UP, y - o.p.y, 0.2, true);
    return most;
  }

  copyTo(joints) { for (const n of JOINTS) joints[n].copy(this.pt[n].p); }
}

const d2 = V(), d3 = V();

export { JOINTS };
