// Ski tracks pressed into the snow, and the spray thrown up by edges and falls.
import * as T from '../vendor/three.module.min.js';

export class Trails {
  constructor(look, max = 2600) {
    this.max = max;
    this.pos = new Float32Array(max * 18);
    this.g = new T.BufferGeometry();
    this.g.setAttribute('position', new T.BufferAttribute(this.pos, 3).setUsage(T.DynamicDrawUsage));
    const colour = new T.Color(look.snowLow).multiplyScalar(0.55).lerp(new T.Color(look.slab), 0.25);
    this.mesh = new T.Mesh(this.g, new T.MeshBasicMaterial({
      color: colour, transparent: true, opacity: 0.42, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }));
    this.mesh.frustumCulled = false;
    this.last = [null, null];
    this.clear();
  }

  clear() {
    this.pos.fill(0);
    this.at = 0;
    this.lift();
    this.g.attributes.position.needsUpdate = true;
  }

  lift() { this.last = [null, null]; }

  // Skis across the direction of travel sweep a wide band; skis in line leave two thin tracks.
  add(foot, k, travel, n, slip) {
    const side = new T.Vector3().crossVectors(travel, n).normalize();
    const half = 0.06 + 0.72 * Math.abs(Math.sin(slip));
    const c = foot.clone().addScaledVector(n, 0.015);
    const now = { c, l: c.clone().addScaledVector(side, -half), r: c.clone().addScaledVector(side, half) };
    const old = this.last[k];
    if (old && old.c.distanceTo(c) < 0.45) return;
    this.last[k] = now;
    if (!old || old.c.distanceTo(c) > 3) return;
    const o = this.at * 18;
    [old.l, old.r, now.r, old.l, now.r, now.l].forEach((v, i) => this.pos.set([v.x, v.y, v.z], o + i * 3));
    this.at = (this.at + 1) % this.max;
    this.g.attributes.position.needsUpdate = true;
  }
}

export class Spray {
  constructor(look, max = 420) {
    this.max = max;
    this.mesh = new T.InstancedMesh(new T.TetrahedronGeometry(1, 0), new T.MeshLambertMaterial({ color: new T.Color(look.snow), flatShading: true }), max);
    this.mesh.frustumCulled = false;
    this.p = Array.from({ length: max }, () => ({ p: new T.Vector3(), v: new T.Vector3(), life: 0, max: 1, size: 0, spin: 0 }));
    this.at = 0;
    this.o = new T.Object3D();
    this.due = 0;
    this.update(0);
  }

  emit(p, v, spread, size = 0.09, life = 0.6) {
    const q = this.p[this.at];
    this.at = (this.at + 1) % this.max;
    q.p.copy(p);
    q.v.copy(v).add(new T.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).multiplyScalar(spread));
    q.life = q.max = life * (0.6 + Math.random() * 0.8);
    q.size = size * (0.5 + Math.random());
    q.spin = Math.random() * 9;
  }

  burst(p, v, n, power) {
    for (let i = 0; i < n; i++) this.emit(p, v, power, 0.14, 0.9);
  }

  update(dt) {
    this.p.forEach((q, i) => {
      if (q.life > 0) {
        q.life -= dt;
        q.v.y -= 9 * dt;
        q.v.multiplyScalar(1 - 1.6 * dt);
        q.p.addScaledVector(q.v, dt);
      }
      const s = q.life > 0 ? q.size * Math.min(1, (q.life / q.max) * 1.8) : 0;
      this.o.position.copy(q.p);
      this.o.rotation.set(q.spin + q.life * 7, q.spin * 2, q.life * 5);
      this.o.scale.setScalar(s);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
