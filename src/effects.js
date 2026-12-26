// Ski tracks pressed into the snow, and the spray thrown up by edges and falls.
import * as T from '../vendor/three.module.min.js';

// On snow, each stretch of track is a groove with a ridge of pushed-up snow on either side.
// On ice nothing gives way: the edges only leave fine, broken scratches.
const POINTS = 5 * 2 * 3;
export class Trails {
  constructor(look, max = 1500) {
    this.max = max;
    this.pos = new Float32Array(max * POINTS * 3);
    this.col = new Float32Array(max * POINTS * 3);
    this.g = new T.BufferGeometry();
    for (const [name, a] of [['position', this.pos], ['color', this.col]]) {
      this.g.setAttribute(name, new T.BufferAttribute(a, 3).setUsage(T.DynamicDrawUsage));
    }
    this.snow = new T.Color(look.snow);
    this.ridge = new T.Color(look.snow).lerp(new T.Color(look.snowLow), 0.35);
    this.groove = new T.Color(look.snowLow).lerp(new T.Color(look.slab), 0.3);
    this.ice = new T.Color(look.snow).lerp(new T.Color(0x3cb0ea), 0.75);
    this.frost = new T.Color(look.snow);
    this.tint = new T.Color();
    this.mesh = new T.Mesh(this.g, new T.MeshLambertMaterial({
      vertexColors: true, flatShading: true, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }));
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.clear();
  }

  clear() {
    this.pos.fill(0);
    this.at = 0;
    this.lift();
    for (const n of ['position', 'color']) {
      this.g.attributes[n].clearUpdateRanges();
      this.g.attributes[n].needsUpdate = true;
    }
  }

  lift() { this.last = [null, null]; }

  // Skis across the direction of travel plough a wide band; skis in line leave two thin tracks.
  add(foot, k, travel, n, slip, ice) {
    const old = this.last[k];
    if (old && old.ice === ice && old.c.distanceTo(foot) < (ice ? 0.35 : 0.5)) return;
    const side = new T.Vector3().crossVectors(travel, n).normalize();
    const across = Math.abs(Math.sin(slip));
    const at = (x, h) => foot.clone().addScaledVector(side, x).addScaledVector(n, h);
    const now = ice ? this.scratches(old, across, at) : { ring: this.groovePoints(across, at) };
    now.c = foot.clone();
    now.ice = ice;
    this.last[k] = now;
    if (!old || old.ice !== ice || old.c.distanceTo(foot) > 4) return;
    let o = this.at * POINTS * 3;
    const start = o;
    const quad = (a, b, c, d, col) => {
      for (const v of [a, b, c, a, c, d]) {
        this.pos[o] = v.x; this.pos[o + 1] = v.y; this.pos[o + 2] = v.z;
        this.col[o] = col.r; this.col[o + 1] = col.g; this.col[o + 2] = col.b;
        o += 3;
      }
    };
    for (let i = 0; i < 5; i++) {
      if (ice) {
        const p = old.lines[i], q = now.lines[i];
        // A line with a gap in it collapses to nothing.
        const [c, d] = q.on ? [q.b, q.a] : [p.a, p.a];
        quad(p.a, q.on ? p.b : p.a, c, d, this.tint.copy(this.ice).lerp(this.frost, q.white));
      } else quad(old.ring[i], old.ring[i + 1], now.ring[i + 1], now.ring[i], i === 2 ? this.groove : i === 1 || i === 3 ? this.ridge : this.snow);
    }
    for (const name of ['position', 'color']) {
      this.g.attributes[name].addUpdateRange(start, POINTS * 3);
      this.g.attributes[name].needsUpdate = true;
    }
    this.at = (this.at + 1) % this.max;
  }

  groovePoints(across, at) {
    const half = 0.065 + 0.7 * across;
    const high = 0.07 + across * 0.16 + Math.random() * 0.03;
    return [at(-half - 0.1 - high, 0), at(-half - 0.03, high), at(-half, 0.012), at(half, 0.012), at(half + 0.03, high), at(half + 0.1 + high, 0)];
  }

  // Gliding, only the two edges of a ski mark the ice, faintly. Sideways, the whole edge drags
  // and leaves a spread of streaks that come and go as it chatters.
  scratches(old, across, at) {
    const slide = Math.min(1, across * 1.6);
    const lines = [-0.045, 0.045, -0.62, 0.3, 0.75].map((x, i) => {
      const was = old?.lines?.[i];
      const edge = i < 2;
      const drift = Math.max(-0.12, Math.min(0.12, (was?.drift ?? (Math.random() - 0.5) * 0.2) + (Math.random() - 0.5) * 0.03 * slide));
      const mid = (edge ? x * (1 + slide * 7) : x * across) + drift * slide;
      const thick = 0.007 + slide * (0.006 + Math.random() * 0.016);
      const go = was?.on ? 0.86 : 0.5;
      const on = edge ? slide < 0.25 || Math.random() < go : slide > 0.25 && Math.random() < go;
      return { a: at(mid - thick, 0.006), b: at(mid + thick, 0.006), drift, on, white: edge ? 0.35 + slide * 0.5 : 0.3 + Math.random() * 0.6 };
    });
    return { lines };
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
