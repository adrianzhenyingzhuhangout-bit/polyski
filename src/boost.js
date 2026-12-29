// The fire behind a boosted snowmobile: a flame that flickers, sparks, and smoke that hangs in the air.
import * as T from '../vendor/three.module.min.js';
import { V } from './body.js';

const FIRE = [[0xff5a1c, 0.34, 2.6, 0.62], [0xffa52e, 0.23, 1.8, 0.75], [0xfff3c9, 0.13, 1.05, 0.95]]; // colour, radius, length, strength
const SPARKS = [0xff7a22, 0xffb43a, 0xffe08a].map((c) => new T.Color(c));
const GLOW = [0xff8a3a, 0xffb866].map((c) => new T.Color(c));
const SMOKE = [0xd9dde4, 0xbfc5cf].map((c) => new T.Color(c));
const BACK = V(0, 0.4, 1.5); // from the seat of the fire to where the rider is

export class Boost {
  constructor() {
    this.group = new T.Group();
    this.on = 0; // from 0 to 1
    this.time = this.due = 0;
    this.flames = FIRE.map(([color, r, long, opacity]) => {
      // Widest a little way out, and pointed at the end
      const g = new T.LatheGeometry([[0.45, 0], [1, 0.16], [0.72, 0.48], [0, 1]].map(([x, y]) => new T.Vector2(x * r, y * long)), 7).rotateX(Math.PI / 2);
      const m = new T.Mesh(g, new T.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, blending: color === FIRE[0][0] ? T.NormalBlending : T.AdditiveBlending, side: T.DoubleSide, fog: false }));
      m.position.copy(BACK);
      m.frustumCulled = false;
      m.renderOrder = 6;
      this.group.add(m);
      return m;
    });
    this.group.visible = false;
  }

  update(sim, p, q, dt, powder, spray, fine) {
    const lit = sim.boosted && sim.mode === 'ski';
    const from = this.on;
    this.on = lit ? Math.min(1, from + dt * 7) : Math.max(0, from - dt * 5);
    this.group.visible = this.on > 0;
    if (!this.on) return;
    this.time += dt;
    this.group.position.copy(p);
    this.group.quaternion.copy(q);
    const t = this.time;
    this.flames.forEach((m, i) => {
      const beat = 1 + 0.13 * Math.sin(t * 61 + i * 2) + 0.1 * Math.sin(t * 97 + i);
      m.scale.set(this.on * (0.9 + 0.1 * beat), this.on * (0.9 + 0.1 * beat), this.on * beat * (0.45 + 0.55 * sim.power) * (0.75 + 0.35 * Math.min(1, sim.speed / 60)));
      m.rotation.z = t * (i % 2 ? -7 : 5);
    });
    if (!lit || !dt) return;
    const back = V(0, 0, 1).applyQuaternion(q), at = BACK.clone().applyQuaternion(q).add(p);
    if (!from) { // whoosh
      powder.burst(at, back.clone().multiplyScalar(5), 26 * fine, 6, GLOW);
      spray.burst(at, sim.v.clone().addScaledVector(back, 7), 26, 7, null, SPARKS);
    }
    for (this.due += dt * 75; this.due >= 1; this.due--) {
      const along = Math.random();
      const v = sim.v.clone().multiplyScalar(0.5).addScaledVector(back, 9 + Math.random() * 6);
      // Spread out over the stretch covered since the last picture
      const s = at.clone().addScaledVector(back, 0.6 + Math.random()).addScaledVector(sim.v, -along * dt);
      if (Math.random() < 0.45) spray.emit(s, v, 3.5, 0.045, 0.45, null, SPARKS);
      else if (Math.random() < fine) {
        if (Math.random() < 0.4) powder.emit(s, v, 1.2, 0.8, 0.5, 0.22, GLOW, 0);
        else powder.emit(s.addScaledVector(back, 1.6), v.multiplyScalar(0.35), 1.6, 1.3, 0.3, 1.5, SMOKE, 0.1);
      }
    }
  }
}
