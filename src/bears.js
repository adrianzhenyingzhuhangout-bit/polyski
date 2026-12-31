// Bears: how they look, walk and attack. Where they walk is up to the course, and whether they get
// you is up to the simulation. What they do to you after that is only for show.
import * as T from '../vendor/three.module.min.js';
import { Course } from './course.js';
import { DT } from './physics.js';
import { merge, paint } from './scenery.js';

const FUR = 0x6f4526, DARK = 0x4a2d1a, PALE = 0xb08a5e, NOSE = 0x17120f, RED = 0x9c2f2b, TOOTH = 0xf4efe2;
const ball = (r, sx, sy, sz, x, y, z, c, detail = 1) => paint(new T.IcosahedronGeometry(r, detail).scale(sx, sy, sz).translate(x, y, z), c);
const box = (sx, sy, sz, x, y, z, c) => paint(new T.BoxGeometry(sx, sy, sz).translate(x, y, z), c);

// Every part is drawn about the joint it turns on, facing +z, for a bear 1.5 m high at the shoulder.
const PARTS = {
  body: () => [
    ball(0.62, 0.95, 0.9, 1.1, 0, 1.02, -0.45, FUR), ball(0.62, 0.98, 1, 1.05, 0, 1.08, 0.35, FUR),
    ball(0.36, 1, 0.8, 1.1, 0, 1.56, 0.42, DARK), ball(0.14, 1, 1, 1, 0, 1.2, -1.14, DARK, 0),
  ],
  head: () => [
    ball(0.37, 1, 0.95, 1, 0, 0.04, 0.26, FUR), box(0.27, 0.19, 0.42, 0, 0, 0.68, PALE), box(0.14, 0.1, 0.08, 0, 0.09, 0.9, NOSE),
    ...[-1, 1].flatMap((s) => [
      ball(0.12, 1, 1, 0.6, s * 0.27, 0.36, 0.12, DARK, 0), box(0.06, 0.07, 0.05, s * 0.16, 0.14, 0.58, NOSE),
      paint(new T.ConeGeometry(0.03, 0.1, 4).rotateX(Math.PI).translate(s * 0.09, -0.13, 0.84), TOOTH),
    ]),
  ],
  jaw: () => [
    box(0.23, 0.08, 0.42, 0, -0.03, 0.26, PALE), box(0.16, 0.03, 0.34, 0, 0.02, 0.24, RED),
    ...[-1, 1].map((s) => paint(new T.ConeGeometry(0.028, 0.1, 4).translate(s * 0.08, 0.05, 0.42), TOOTH)),
  ],
  leg: () => [
    paint(new T.CylinderGeometry(0.24, 0.17, 0.78, 7).translate(0, -0.34, 0), FUR), box(0.34, 0.16, 0.46, 0, -0.74, 0.07, DARK),
    ...[-1, 0, 1].map((s) => paint(new T.ConeGeometry(0.03, 0.12, 4).rotateX(Math.PI / 2).translate(s * 0.1, -0.78, 0.34), TOOTH)),
  ],
};
const LEGS = [[-0.34, 0.55, 0], [0.34, 0.55, Math.PI], [-0.34, -0.6, Math.PI], [0.34, -0.6, 0]]; // side, along, step
const HIP = 0.82;
const REAR = new T.Matrix4().makeTranslation(0, HIP, -0.6), UNREAR = REAR.clone().invert();

const BITE = 2.1; // seconds of being shaken
const SHAKE = 0.7; // and of each lift and slam

export class Bears {
  constructor(course, ground) {
    this.course = course;
    this.ground = ground;
    this.hit = Course.hit();
    this.group = new T.Group();
    const skin = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const n = course.bears.length;
    this.parts = {};
    if (n) {
      for (const [name, list] of Object.entries(PARTS)) {
        const m = new T.InstancedMesh(merge(list()), skin, name === 'leg' ? n * 4 : n);
        m.castShadow = true;
        m.frustumCulled = false;
        this.group.add(m);
        this.parts[name] = m;
      }
    }
    this.reset();
  }

  reset() {
    this.attacker = null;
    this.slain = null; // which ones are no more, once it is known (see physics.js)
    this.list = this.course.bears.map((o) => ({
      p: new T.Vector3(), n: new T.Vector3(), f: new T.Vector3(), look: null,
      rear: 0, open: 0, yaw: 0, pitch: 0, step: 0, stride: 0, size: o.size,
    }));
  }

  // Where they all are at some moment of the run. `still` is one to leave at the start of its path, and `shy` how
  // they are getting out of someone's way.
  draw(time, dt, still = -1, shy = null) {
    this.course.bears.forEach((o, i) => {
      const b = this.list[i];
      if (this.slain?.has(i)) return this.vanish(i);
      if (this.attacker?.b !== b) {
        const g = shy?.[i];
        this.course.bearAt(o, i === still ? 0 : time - (g ? g.late : 0), b, g);
        const runs = g?.v > 0.4;
        const walks = o.total > 0 && o.speed > 0 && i !== still;
        // Turns around bends in its path instead of snapping
        if (!b.look || !dt) b.look = b.f.clone();
        else turnTo(b.look, b.f, b.n, dt * (runs ? 12 : 4 + o.speed));
        b.stride = walks ? Math.min(0.75, 0.3 + o.speed * 0.05) : 0;
        b.step = walks ? (time * o.speed * 2.6) / (o.size * (1 + o.speed * 0.12)) : 0;
        b.yaw = walks ? 0 : Math.sin(time * 0.7 + i) * 0.5;
        if (g && (runs || g.x)) { // legs go by how fast it runs
          b.stride = runs ? Math.min(0.85, 0.35 + g.v * 0.08) : 0;
          b.trot = (b.trot || 0) + (dt * g.v * 2.4) / o.size;
          b.step = b.trot;
        }
        b.pitch = 0.12 + Math.sin(walks ? b.step * 2 : time * 1.3) * 0.05;
      }
      this.place(b, i);
    });
    for (const m of Object.values(this.parts)) m.instanceMatrix.needsUpdate = true;
  }

  place(b, i) {
    const root = basis(b, new T.Matrix4());
    const bob = b.stride * Math.abs(Math.sin(b.step)) * 0.07;
    const body = root.clone().multiply(M.makeTranslation(0, bob, 0)).multiply(REAR).multiply(M.makeRotationX(-b.rear * 1.15)).multiply(UNREAR);
    b.head = body.clone().multiply(M.makeTranslation(0, 1.28, 0.86)).multiply(M.makeRotationY(b.yaw)).multiply(M.makeRotationX(b.pitch + b.rear * 0.95));
    if (!this.parts.body) return;
    this.parts.body.setMatrixAt(i, body);
    this.parts.head.setMatrixAt(i, b.head);
    this.parts.jaw.setMatrixAt(i, N.copy(b.head).multiply(M.makeTranslation(0, -0.12, 0.42)).multiply(M.makeRotationX(b.open * 0.75)));
    LEGS.forEach(([x, z, late], k) => {
      const front = k < 2;
      const swing = Math.sin(b.step + late) * b.stride - (front ? b.rear * (0.9 + Math.sin(b.step * 0.5 + late) * 0.5) : 0);
      N.copy(front ? body : root).multiply(M.makeTranslation(x, HIP, z)).multiply(M.makeRotationX(swing));
      this.parts.leg.setMatrixAt(i * 4 + k, N);
    });
  }

  vanish(i) {
    if (!this.parts.body) return;
    M.makeScale(0, 0, 0);
    for (const name of ['body', 'head', 'jaw']) this.parts[name].setMatrixAt(i, M);
    for (let k = 0; k < 4; k++) this.parts.leg.setMatrixAt(i * 4 + k, M);
  }

  // The parts of one bear and where they are now, as [geometry, matrix].
  pieces(i) {
    if (!this.parts.body) return [];
    const of = (name, k) => { const m = new T.Matrix4(); this.parts[name].getMatrixAt(k, m); return [this.parts[name].geometry.clone(), m]; };
    return [of('body', i), of('head', i), of('jaw', i), ...[0, 1, 2, 3].map((k) => of('leg', i * 4 + k))];
  }

  attack(i, ragdoll) {
    this.attacker = { b: this.list[i], i, t: 0, phase: 'rear', ragdoll, slams: 0, walk: 0 };
    const { b } = this.attacker;
    if (!b.look) this.course.bearAt(this.course.bears[i], 0, b);
    (b.look ??= b.f.clone());
  }

  // One step of the attack. Returns what just happened: 'slam', 'throw' or nothing.
  tick() {
    const a = this.attacker;
    if (!a) return '';
    const { b, ragdoll } = a;
    const prey = ragdoll.centre;
    const to = V.copy(prey).sub(b.p);
    const up = to.dot(b.n);
    to.addScaledVector(b.n, -up);
    const far = to.length();
    const ease = (k, v, rate) => { b[k] += (v - b[k]) * (1 - Math.exp(-rate * DT)); };
    const pass = (phase) => { a.phase = phase; a.t = 0; };
    let did = '';
    a.t += DT;
    b.stride = Math.max(0, b.stride - DT * 2);
    if (a.phase === 'rear') { // up on its hind legs with a roar
      ease('rear', 0.95, 12); ease('open', 1, 14); ease('yaw', 0, 10); ease('pitch', -0.25, 10);
      b.step += DT * 14;
      if (far > 0.3) turnTo(b.look, to, b.n, DT * 9);
      if (a.t > 0.5) pass('charge');
    } else if (a.phase === 'charge') {
      ease('rear', 0, 12); ease('pitch', 0.35, 8);
      if (far > 0.3) turnTo(b.look, to, b.n, DT * 12);
      const reach = 1.45 * b.size;
      if (far > reach) {
        const move = Math.min(far - reach, Math.min(13, 4 + a.t * 22) * DT);
        b.p.addScaledVector(to, move / far);
        b.step += (move * 2.2) / b.size;
        b.stride = 0.8;
        this.land(b);
      }
      if (Math.abs(up) > 4 || a.t > 2.4) pass('stand'); // it fell too far down to follow
      else if (far <= reach + 0.25) {
        pass('bite');
        a.from = prey.clone();
        ragdoll.hold = { part: 'pelvis', at: prey.clone() };
      }
    } else if (a.phase === 'bite') {
      // Lifted, shaken from side to side, and slammed into the snow, over and over
      const beat = (a.t % SHAKE) / SHAKE;
      const lift = beat < 0.68;
      ease('rear', lift ? 0.75 : -0.05, lift ? 11 : 24);
      ease('pitch', lift ? -0.35 : 0.75, lift ? 10 : 24);
      ease('open', 0.35, 20);
      b.yaw = Math.sin(a.t * 19) * (lift ? 0.95 : 0.35);
      b.step += DT * 9;
      this.place(b, a.i);
      const mouth = new T.Vector3(0, -0.12, 0.8).applyMatrix4(b.head);
      ragdoll.hold.at.copy(a.from).lerp(mouth, Math.min(1, a.t / 0.12));
      this.above(ragdoll.hold.at, 0.16);
      if (a.t >= SHAKE * (a.slams + 0.88)) { a.slams++; did = 'slam'; }
      if (a.t > BITE + SHAKE * 0.6) {
        const side = V.crossVectors(b.n, b.look).multiplyScalar(Math.sign(Math.cos(a.t * 19)) || 1);
        ragdoll.fling(side.multiplyScalar(6).addScaledVector(b.look, 8).addScaledVector(b.n, 8));
        did = 'throw';
        pass('stand');
      }
    } else { // a last roar over what is left
      const roar = a.t < 1.7;
      ease('rear', roar ? 1 : 0, roar ? 7 : 4); ease('open', roar ? 1 : 0.1, 9); ease('pitch', roar ? -0.3 : 0.2, 6);
      b.yaw = Math.sin(a.t * 7) * (roar ? 0.25 : 0.05);
      if (roar) b.step += DT * 5;
      if (far > 0.5) turnTo(b.look, to, b.n, DT * 4);
    }
    return did;
  }

  // Keeps a bear off its path on top of the snow, on the run or the mountain.
  land(b) {
    const { hit } = this;
    if (this.course.query(V.copy(b.p).addScaledVector(b.n, 0.5), hit, 0.2, -1.5, 3)) {
      b.p.copy(V).addScaledVector(hit.n, -hit.h);
      b.n.lerp(hit.n, 0.15).normalize();
    } else {
      b.p.y = Math.max(this.ground(b.p.x, b.p.z), b.p.y - 9 * DT);
      b.n.lerp(UP, 0.1).normalize();
    }
    b.look.addScaledVector(b.n, -b.look.dot(b.n)).normalize();
  }

  above(p, room) {
    const { hit } = this;
    if (this.course.query(p, hit, 0.1, -1, 2) && hit.h < room) p.addScaledVector(hit.n, room - hit.h);
    p.y = Math.max(p.y, this.ground(p.x, p.z) + room);
  }
}

function basis({ p, n, look, size }, out) {
  X.crossVectors(n, look).normalize();
  return out.makeBasis(X, n, Z.crossVectors(X, n)).scale(S.setScalar(size)).setPosition(p);
}

// Turns a heading towards another by at most some angle.
function turnTo(look, to, n, most) {
  const flat = W.copy(to).addScaledVector(n, -to.dot(n)).normalize();
  look.addScaledVector(n, -look.dot(n)).normalize();
  const angle = Math.atan2(X.crossVectors(look, flat).dot(n), look.dot(flat));
  look.applyAxisAngle(n, Math.max(-most, Math.min(most, angle)));
}

const UP = new T.Vector3(0, 1, 0);
const V = new T.Vector3(), W = new T.Vector3(), X = new T.Vector3(), Z = new T.Vector3(), S = new T.Vector3();
const M = new T.Matrix4(), N = new T.Matrix4();
