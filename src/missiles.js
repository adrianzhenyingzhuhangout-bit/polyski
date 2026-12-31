// Missiles from the snowmobile. Each goes for the nearest thing there is, be it something standing on the run or a
// piece of track other than the one underneath, and what it hits is gone until the run starts over (see laser.js).
import * as T from '../vendor/three.module.min.js';
import { V } from './body.js';
import { BLAST } from './course-mesh.js';
import { merge, paint } from './scenery.js';

const WAVE = 130; // metres a second at which a piece of track comes apart, from where it was hit
const LONGEST = 4; // seconds in the air
const NEAR = 7; // metres from which it goes off as soon as it gets no nearer
const FIRE = [0xff7a22, 0xffb43a, 0xffe08a].map((c) => new T.Color(c));
const GLOW = [0xff8a3a, 0xffb866].map((c) => new T.Color(c));
const SMOKE = [0xd9dde4, 0xbfc5cf].map((c) => new T.Color(c));

export class Missiles {
  constructor(race, laser) {
    Object.assign(this, { race, laser, course: race.stage.course, flying: [], breaking: [], balls: [], under: null });
    this.group = new T.Group();
    const turned = (g, z) => g.rotateX(Math.PI / 2).translate(0, 0, z);
    this.shape = merge([
      paint(turned(new T.CylinderGeometry(0.13, 0.13, 0.9, 7), 0), 0xf2f5f9),
      paint(turned(new T.ConeGeometry(0.13, 0.34, 7), 0.62), 0xe5332a),
      paint(turned(new T.CylinderGeometry(0.135, 0.135, 0.1, 7), 0.25), 0x12263d),
      ...[0, 1, 2, 3].map((i) => paint(new T.BoxGeometry(0.03, 0.24, 0.26).translate(0, 0.2, -0.34).rotateZ((i * Math.PI) / 2), 0xe5332a)),
    ]);
    this.paintwork = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.flame = new T.ConeGeometry(0.11, 0.9, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.9);
    this.hot = new T.MeshBasicMaterial({ color: 0xffb43a, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
    this.ball = new T.IcosahedronGeometry(1, 1);
  }

  // None in the air, and nothing coming apart.
  clear() {
    for (const { o } of [...this.flying, ...this.balls]) o.removeFromParent();
    for (const { o } of this.balls) o.material.dispose();
    this.flying = [];
    this.breaking = [];
    this.balls = [];
    this.under = null;
  }

  // The geometry waits here for the next one, out of sight of whoever clears up the scene.
  dispose() { this.clear(); for (const o of [this.shape, this.flame, this.ball, this.paintwork, this.hot]) o.dispose(); }

  // What is nearest: { key, kind, i, at }, with at() saying where it is now. Not the piece underneath, nor anything
  // that is already as good as gone.
  nearest() {
    const { race, course } = this;
    const { sim } = race, { p } = sim;
    const busy = new Set([...this.flying.map((m) => m.goal.key), ...this.breaking.map((b) => b.key)]);
    let best = null, least = Infinity;
    const offer = (d, kind, i, at, sample) => {
      const key = `${kind}:${i}`;
      if (d < least && !busy.has(key)) { least = d; best = { key, kind, i, at, sample }; }
    };
    const stands = (list, kind, gone, high) => list.forEach((o, i) => {
      if (gone(o, i)) return;
      const at = high(o, i);
      offer(p.distanceTo(at()), kind, i, at);
    });
    stands(course.solids, 'solid', (o, i) => sim.mown.has(i), (o) => () => V().copy(o.p).addScaledVector(o.up, (o.kind === 'rock' ? 0.4 : 1.5) * o.size));
    stands(course.cones, 'cone', (o, i) => sim.down.has(i), (o) => () => V().copy(o.p).addScaledVector(o.n, 0.4));
    stands(course.bears, 'bear', (o, i) => sim.slain.has(i), (o, i) => () => { const b = race.bears.list[i]; return V().copy(b.p).addScaledVector(b.n, b.size); });
    const { hit } = sim, on = sim.grounded && hit.ramp ? course.rampAt(course.samples[hit.i].piece, hit.i + hit.u, hit.x)?.o : null;
    stands(course.ramps, 'ramp', (o) => o.gone || o === on, (o) => () => V().copy(o.p).addScaledVector(o.n, o.h * 0.4));
    const { samples } = course;
    const pieces = new Map(); // the nearest spot of each
    samples.forEach((s, i) => {
      if (s.piece === this.under || samples[i + 1]?.run !== s.run || course.gone?.has(i)) return;
      const d = A.copy(p).sub(s.p), x = Math.max(-s.w / 2, Math.min(s.w / 2, d.dot(s.r)));
      const far = d.addScaledVector(s.r, -x).length();
      const own = pieces.get(s.piece);
      if (!own || far < own.far) pieces.set(s.piece, { far, i, spot: V().copy(s.p).addScaledVector(s.r, x * 0.6) });
    });
    for (const [id, { far, i, spot }] of pieces) offer(far, 'piece', id, () => spot, i);
    return best;
  }

  // True if there was anything to shoot at.
  launch() {
    const { race } = this;
    const { sim } = race;
    this.look();
    const goal = this.nearest();
    if (!goal) return false;
    const o = new T.Mesh(this.shape, this.paintwork);
    const fire = new T.Mesh(this.flame, this.hot);
    o.castShadow = true;
    for (const m of [o, fire]) m.frustumCulled = false;
    o.add(fire);
    const up = sim.up(V()), side = V().crossVectors(sim.fwd(V()), up).multiplyScalar(this.flying.length % 2 ? 0.35 : -0.35);
    o.position.copy(race.p).addScaledVector(up, 1.1).add(side);
    const dir = sim.fwd(V()).addScaledVector(up, 0.45).normalize();
    o.lookAt(A.copy(o.position).add(dir));
    this.group.add(o);
    this.flying.push({ o, fire, goal, dir, carried: sim.v.clone(), time: 0, due: 0, least: Infinity });
    race.powder.burst(o.position, sim.v.clone().addScaledVector(dir, -4), 10 * race.fine, 2, SMOKE);
    race.onEvent({ type: 'missile' });
    return true;
  }

  // Which piece of track you are on. In the air it is still the one you left.
  look() {
    const { sim } = this.race;
    if (sim.grounded || this.under === null) this.under = this.course.samples[sim.grounded ? sim.hit.i : sim.sample]?.piece ?? null;
  }

  update(dt) {
    this.look();
    if (!dt) return;
    const { race } = this;
    this.flying = this.flying.filter((m) => {
      m.time += dt;
      const { o, dir } = m, to = m.goal.at(), way = V().copy(to).sub(o.position), far = way.length();
      dir.lerp(way.divideScalar(far || 1), 1 - Math.exp(-(3 + m.time * 34) * dt)).normalize(); // ever sharper, so none goes round in circles
      const v = V().copy(dir).multiplyScalar(Math.min(150, 34 + m.time * 90)).addScaledVector(m.carried, Math.exp(-2.5 * m.time));
      const step = v.length() * dt;
      const past = far < NEAR && far > m.least;
      m.least = Math.min(m.least, far);
      if (far < Math.max(1.3, step * 1.1) || past || m.time > LONGEST) {
        o.removeFromParent();
        this.hit(m.goal, to, dir);
        return false;
      }
      const was = o.position.clone();
      o.position.addScaledVector(v, dt);
      o.lookAt(A.copy(o.position).add(v));
      m.fire.scale.set(1, 1, 0.8 + Math.random() * 0.6);
      for (m.due += dt * 90; m.due >= 1; m.due--) { // spread out over the way it came
        const at = was.clone().lerp(o.position, Math.random()).addScaledVector(dir, -1);
        if (Math.random() < 0.3) race.spray.emit(at, V().copy(dir).multiplyScalar(-6), 2.5, 0.05, 0.4, null, FIRE);
        else if (Math.random() < race.fine) race.powder.emit(at, V().copy(dir).multiplyScalar(-1.5), 0.7, 0.8, 0.45, 0.9, SMOKE, 0.05);
      }
      return true;
    });
    for (const b of this.breaking) {
      b.reach += WAVE * dt;
      while (b.left.length && Math.abs(b.left[0] - b.from) <= b.reach) {
        const c = b.left.shift();
        this.laser.blow(c, this.course.samples[c].p.clone(), b.dir, true);
      }
    }
    this.breaking = this.breaking.filter((b) => b.left.length);
    this.balls = this.balls.filter((b) => {
      b.time += dt;
      const t = b.time / b.long;
      if (t < 1) {
        b.o.scale.setScalar(b.size * (1 - (1 - t) ** 3));
        b.o.material.opacity = 0.9 * (1 - t) ** 1.5;
        return true;
      }
      b.o.removeFromParent();
      b.o.material.dispose();
      return false;
    });
  }

  hit({ kind, i, sample, key }, at, dir) {
    const { race, laser } = this;
    const { sim } = race;
    const v = laser.shove(dir, 12);
    if (kind === 'piece') {
      const chunks = new Set();
      this.course.samples.forEach((s, k) => { if (s.piece === i) chunks.add(Math.floor(k / BLAST) * BLAST); });
      this.breaking.push({ key, dir: dir.clone(), from: sample, reach: BLAST, left: [...chunks].sort((a, b) => Math.abs(a - sample) - Math.abs(b - sample)) });
    } else if (kind === 'solid') { if (!sim.mown.has(i)) laser.fell(i, v); }
    else if (kind === 'cone') { if (!sim.down.has(i)) laser.cone(i, v); }
    else if (kind === 'bear') { if (!sim.slain.has(i)) laser.slay(i, v); }
    else laser.ramp(i, dir);
    for (const [color, size, long] of [[0xff7a22, 4.6, 0.42], [0xfff0c0, 2.8, 0.26]]) {
      const o = new T.Mesh(this.ball, new T.MeshBasicMaterial({ color, transparent: true, depthWrite: false, fog: false }));
      o.position.copy(at);
      o.scale.setScalar(0.1);
      this.group.add(o);
      this.balls.push({ o, size, long, time: 0 });
    }
    const out = V(0, 3, 0);
    race.spray.burst(at, out, 46, 13, null, FIRE);
    race.powder.burst(at, out, 14 * race.fine, 5, GLOW);
    race.powder.burst(at, out, 30 * race.fine, 6, SMOKE);
    race.onEvent({ type: 'blast', what: 'missile' });
  }
}

const A = V();
