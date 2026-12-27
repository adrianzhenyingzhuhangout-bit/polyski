// Plays through the same four arrow keys as a person. Used for the menu backdrop,
// and by the tests to prove every built-in run can be finished.
import { Vector3 } from '../vendor/three.module.min.js';
import { TUNE, cornerSpeed } from './physics.js';

export const ROWS = 27; // m/s through cones and rocks
export const ICY = 23; // and when they stand on ice

const A = new Vector3();
const B = new Vector3();
const C = new Vector3();
const SPOT = { p: new Vector3(), n: new Vector3(), f: new Vector3() };

export class Bot {
  constructor(sim, { pace = 1 } = {}) {
    this.sim = sim;
    this.pace = pace;
    this.side = 0; // metres to keep to the right of the usual line
    this.at = 0;
    this.keys = { left: false, right: false, up: false, down: false };
    this.rest = 0;
  }

  progress() {
    const { samples } = this.sim.course;
    let best = Infinity;
    let at = this.at;
    for (let i = Math.max(0, this.at - 6); i < Math.min(samples.length, this.at + 70); i++) {
      const d = samples[i].p.distanceToSquared(this.sim.p);
      if (d < best) { best = d; at = i; }
    }
    this.at = at;
    return at;
  }

  // Top speed the bends ahead can take.
  safeSpeed(i) {
    const { samples } = this.sim.course;
    const v = this.sim.speed;
    let limit = 60;
    for (let j = i; j < Math.min(samples.length - 9, i + 14 + v * 1.7); j += 3) {
      const here = cornerSpeed(samples, j);
      limit = Math.min(limit, Math.sqrt(here * here + 2 * 6 * Math.max(0, j - i - 4)));
    }
    const row = this.sim.course.lanes.find((o) => o.i > i);
    if (row && row.i - i < 110) {
      const past = samples[row.i].ice ? ICY : ROWS;
      limit = Math.min(limit, Math.sqrt(past * past + 2 * 5 * Math.max(0, row.i - i - 12)));
    }
    return limit * this.pace;
  }

  // Aims past a bear that will be in the way by the time the skier gets there.
  dodge(i, v) {
    const { course, time } = this.sim;
    for (const o of course.bears) {
      const { s } = course.bearAt(o, time + Math.max(0, o.i - i) / Math.max(v, 6), SPOT);
      const ahead = s - i;
      if (ahead < 0 || ahead > 14 + v * 1.1) continue;
      const room = course.samples[Math.floor(s)].w / 2 - 1;
      const mine = this.sim.hit.x, wide = 2 + o.size * 1.4;
      if (Math.abs(SPOT.x - mine) > wide) continue;
      let x = SPOT.x + (mine >= SPOT.x ? wide : -wide);
      if (Math.abs(x) > room) x = SPOT.x - (mine >= SPOT.x ? wide : -wide);
      course.spot(s, Math.max(-room, Math.min(room, x)), SPOT);
      A.copy(SPOT.p);
      return;
    }
  }

  think() {
    const { sim, keys } = this;
    const { samples } = sim.course;
    const i = this.progress();
    const v = sim.speed;
    keys.left = keys.right = keys.up = keys.down = false;
    if (sim.mode !== 'ski') return keys;

    const ahead = samples[Math.min(samples.length - 1, i + Math.round(7 + v * 0.55))];
    A.copy(ahead.p);
    // Aim for the gap in the next row of cones or rocks.
    const row = sim.course.lanes.find((o) => o.i > i && o.i - i < 8 + v * 0.75);
    if (row) A.copy(row.p);

    else this.dodge(i, v);
    if (this.side) {
      const room = ahead.w / 2 - 1.2, x = B.copy(A).sub(ahead.p).dot(ahead.r);
      A.addScaledVector(ahead.r, Math.max(-room, Math.min(room, x + this.side)) - x);
    }

    if (!sim.grounded) {
      const land = samples[Math.min(samples.length - 1, i + Math.round(6 + v * 0.4))];
      sim.fwd(A);
      const pitch = Math.asin(A.y);
      const rate = sim.w.dot(B.set(1, 0, 0).applyQuaternion(sim.q));
      const err = Math.asin(land.t.y) - (pitch + rate * 0.5);
      if (err < -0.06) keys.up = true;
      else if (err > 0.06) keys.down = true;
      return keys;
    }

    const n = sim.lastN;
    A.sub(sim.p).addScaledVector(n, -A.dot(n)).normalize();
    B.copy(v > 2 ? sim.v : sim.fwd(B)).addScaledVector(n, -B.dot(n)).normalize();
    // The skis already lead the momentum, so count part of the turn as done.
    const err = Math.atan2(A.dot(C.crossVectors(B, n)), A.dot(B)) - sim.slip * 0.45;
    const over = v - this.safeSpeed(i);
    const want = Math.abs(err) > 0.035 && !sim.hit.guide ? Math.sign(err) : 0;
    if (want) {
      const mayBrake = over > 0 || Math.abs(err) > 0.5;
      if (!mayBrake && sim.hold > TUNE.brakeDelay - 0.05 && sim.holdDir === want) this.rest = 3;
      if (this.rest > 0) this.rest--;
      else if (want > 0) keys.right = true;
      else keys.left = true;
    }
    keys.up = over < -1;
    keys.down = over > 1;
    return keys;
  }
}
