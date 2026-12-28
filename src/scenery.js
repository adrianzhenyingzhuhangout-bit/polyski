// Sky, mountain, trees and lights around a course.
import * as T from '../vendor/three.module.min.js';

export const LOOKS = {
  day: {
    top: 0x2f86dd, low: 0xd3ebf9, fog: 0xc9e3f5, sun: 0xfff3dc, sunPower: 1.9, sunDir: [0.55, 0.75, 0.35],
    hemiSky: 0xdcebff, hemiGround: 0x9db8dd, hemi: 1.95, snow: 0xf7fbff, snowLow: 0xdfebf8, rock: 0x76839a,
    trees: [0x2c6e5c, 0x35806a, 0x24594f], accent: 0xe5332a, second: 0x1d6fd1, slab: 0x32567f, peak: 0xb9d3ea, stars: 0,
  },
  sunset: {
    top: 0x5561b8, low: 0xffd2a8, fog: 0xecc6c4, sun: 0xffc58a, sunPower: 2.1, sunDir: [-0.62, 0.52, -0.3],
    hemiSky: 0xe6def8, hemiGround: 0xa79acb, hemi: 1.95, snow: 0xfffaf5, snowLow: 0xe9dfee, rock: 0x7b7196,
    trees: [0x35606a, 0x3f6d72, 0x2b505e], accent: 0xf0562c, second: 0x6a3fb0, slab: 0x54407e, peak: 0xcfa9c0, stars: 0,
  },
  night: {
    top: 0x081036, low: 0x3f66a8, fog: 0x2c4c86, sun: 0xbcd2ff, sunPower: 1.5, sunDir: [0.35, 0.8, -0.5],
    hemiSky: 0x9dbcf5, hemiGround: 0x4a68ab, hemi: 1.35, snow: 0xdbe8ff, snowLow: 0xb4c9ee, rock: 0x4c5d86,
    trees: [0x1d4a5c, 0x245868, 0x183d50], accent: 0xff4b5c, second: 0x27c3d9, slab: 0x263d78, peak: 0x34549a, stars: 1,
  },
};

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise2(seed) {
  const h = (x, z) => {
    let n = Math.imul(x, 374761393) + Math.imul(z, 668265263) + seed * 1013;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  return (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    let fx = x - ix, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx);
    fz = fz * fz * (3 - 2 * fz);
    const a = h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * fx;
    const b = h(ix, iz + 1) + (h(ix + 1, iz + 1) - h(ix, iz + 1)) * fx;
    return a + (b - a) * fz;
  };
}

// There is no run between the two sides of a jump, so these stand in for it: a line of places from the lip
// to the landing, wider than the run and dipping further below it the further out they are.
const FLAT = { y: 0 };
const VALLEY = 14, ROOM = 9; // metres down in the middle, and to either side
function overJumps({ runs, samples }) {
  const out = [];
  for (let i = 1; i < runs.length; i++) {
    const a = samples[runs[i - 1].last], b = samples[runs[i].first];
    const t = b.p.clone().sub(a.p), n = Math.max(2, Math.ceil(t.length() / 3));
    const w = Math.max(a.w, b.w) + ROOM * 2;
    const dir = t.clone().normalize();
    for (let k = 0; k <= n; k++) {
      const p = a.p.clone().addScaledVector(t, k / n);
      p.y -= VALLEY * Math.sin((Math.PI * k) / n);
      out.push({ p, t: dir, r: FLAT, w, curve: 0 });
    }
  }
  return out;
}

// A height grid that follows the course down the valley, always stays clear below it,
// and rises into mountains on either side.
export class Mountain {
  constructor(course) {
    const pts = course.samples.filter((_, i) => i % 4 === 0);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const { p } of pts) {
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
    }
    const pad = 330;
    const cell = Math.max(13, Math.max(x1 - x0, z1 - z0, 1) / 130);
    this.cell = cell;
    this.x0 = x0 - pad;
    this.z0 = z0 - pad;
    this.nx = Math.ceil((x1 - x0 + pad * 2) / cell) + 1;
    this.nz = Math.ceil((z1 - z0 + pad * 2) / cell) + 1;
    this.h = new Float32Array(this.nx * this.nz);
    this.d = new Float32Array(this.nx * this.nz);
    const noise = noise2(pts.length * 7 + 3);
    const { nx, nz, h } = this;
    const few = pts.filter((_, i) => i % 3 === 0 || i === pts.length - 1);
    const jumps = overJumps(course);
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const x = this.x0 + ix * cell;
        const z = this.z0 + iz * cell;
        let sum = 0, wsum = 0, best = Infinity;
        for (const { p } of few) {
          const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
          const w = 1 / (d2 + 300) ** 1.6;
          sum += p.y * w;
          wsum += w;
          if (d2 < best) best = d2;
        }
        for (const { p } of jumps) best = Math.min(best, (p.x - x) ** 2 + (p.z - z) ** 2);
        const dist = Math.sqrt(best);
        const rise = Math.min(1, Math.max(0, (dist - 45) / 260));
        const ridge = 1 - Math.abs(noise(x / 120, z / 120) * 2 - 1);
        h[iz * nx + ix] = sum / wsum - 15 + (noise(x / 38, z / 38) - 0.5) * 13 + (noise(x / 15, z / 15) - 0.5) * 4
          + rise ** 1.4 * (50 + ridge * ridge * 210);
        this.d[iz * nx + ix] = dist;
      }
    }
    this.clear(pts);
    this.clear(jumps);
    this.soften();
    this.height = this.height.bind(this);
  }

  // Keeps the ground below the course. It slopes the way the course does there, so that it can stay
  // close under a steep one without cutting through it.
  clear(pts) {
    const { nx, nz, cell, h } = this;
    for (const { p, t, r, w, curve } of pts) {
      const flat = Math.hypot(t.x, t.z) || 1;
      const slope = flat > 0.5 ? Math.max(-1, Math.min(1, t.y / flat)) : 0; // not in loops
      const under = p.y - 7 - Math.abs(r.y) * w * 0.5 + Math.min(0, curve * (w / 2 + 1) ** 2);
      const near = w / 2 + 2 + cell * 1.5;
      const ix0 = Math.max(0, Math.ceil((p.x - near - this.x0) / cell)), ix1 = Math.min(nx - 1, (p.x + near - this.x0) / cell);
      const iz0 = Math.max(0, Math.ceil((p.z - near - this.z0) / cell)), iz1 = Math.min(nz - 1, (p.z + near - this.z0) / cell);
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const dx = this.x0 + ix * cell - p.x, dz = this.z0 + iz * cell - p.z;
          if (dx * dx + dz * dz > near * near) continue;
          const i = iz * nx + ix;
          h[i] = Math.min(h[i], under + (slope * (dx * t.x + dz * t.z)) / flat);
        }
      }
    }
  }

  // Nothing stands up more steeply than this from what is next to it: gentle by the course, cliffs
  // further out. Works its way over the grid once from each end.
  soften() {
    const { nx, nz, cell, h, d } = this;
    const pull = (i, j, len) => {
      const most = h[j] + len * cell * (0.95 + Math.min(0.75, Math.max(0, d[i] - 50) / 250));
      if (h[i] > most) h[i] = most;
    };
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const i = iz * nx + ix;
        if (ix) pull(i, i - 1, 1);
        if (iz) pull(i, i - nx, 1);
        if (iz && ix) pull(i, i - nx - 1, Math.SQRT2);
        if (iz && ix < nx - 1) pull(i, i - nx + 1, Math.SQRT2);
      }
    }
    for (let iz = nz - 1; iz >= 0; iz--) {
      for (let ix = nx - 1; ix >= 0; ix--) {
        const i = iz * nx + ix;
        if (ix < nx - 1) pull(i, i + 1, 1);
        if (iz < nz - 1) pull(i, i + nx, 1);
        if (iz < nz - 1 && ix < nx - 1) pull(i, i + nx + 1, Math.SQRT2);
        if (iz < nz - 1 && ix) pull(i, i + nx - 1, Math.SQRT2);
      }
    }
  }

  // Matches the two triangles drawn for each cell.
  sample(grid, x, z) {
    const gx = Math.min(this.nx - 1.001, Math.max(0, (x - this.x0) / this.cell));
    const gz = Math.min(this.nz - 1.001, Math.max(0, (z - this.z0) / this.cell));
    const ix = Math.floor(gx), iz = Math.floor(gz);
    const u = gx - ix, v = gz - iz;
    const i = iz * this.nx + ix;
    const a = grid[i], b = grid[i + 1], c = grid[i + this.nx], d = grid[i + this.nx + 1];
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  height(x, z) { return this.sample(this.h, x, z); }

  // How much rock shows in a cell, by how steep it is all around. Going by each triangle would leave a
  // checkerboard wherever the slope is close to the limit.
  bare(ix, iz) {
    const { h, nx, nz, cell } = this;
    const l = Math.max(0, ix - 1), r = Math.min(nx - 1, ix + 2), f = Math.max(0, iz - 1), b = Math.min(nz - 1, iz + 2);
    const gx = (h[iz * nx + r] + h[(iz + 1) * nx + r] - h[iz * nx + l] - h[(iz + 1) * nx + l]) / (2 * (r - l) * cell);
    const gz = (h[b * nx + ix] + h[b * nx + ix + 1] - h[f * nx + ix] - h[f * nx + ix + 1]) / (2 * (b - f) * cell);
    return T.MathUtils.smoothstep(Math.hypot(gx, gz), 0.95, 1.3);
  }

  // Whether it is more rock than snow at some place.
  rocky(x, z) {
    const at = (v, from, n) => Math.min(n - 2, Math.max(0, Math.floor((v - from) / this.cell)));
    return this.bare(at(x, this.x0, this.nx), at(z, this.z0, this.nz)) > 0.5;
  }

  mesh(look) {
    const { nx, nz, cell } = this;
    const count = (nx - 1) * (nz - 1) * 6;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const snow = new T.Color(look.snow), low = new T.Color(look.snowLow), rock = new T.Color(look.rock);
    const c = new T.Color();
    const A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), n = new T.Vector3(), e = new T.Vector3();
    const at = (v, ix, iz) => v.set(this.x0 + ix * cell, this.h[iz * nx + ix], this.z0 + iz * cell);
    const rand = rng(5);
    let k = 0;
    let bare = 0;
    const tri = () => {
      n.subVectors(B, A).cross(e.subVectors(C, A)).normalize();
      c.copy(low).lerp(snow, Math.min(1, Math.max(0, (n.y - 0.7) / 0.24))).lerp(rock, bare);
      c.multiplyScalar(0.97 + rand() * 0.05);
      for (const v of [A, B, C]) {
        pos.set([v.x, v.y, v.z], k);
        col.set([c.r, c.g, c.b], k);
        k += 3;
      }
    };
    for (let iz = 0; iz < nz - 1; iz++) {
      for (let ix = 0; ix < nx - 1; ix++) {
        bare = this.bare(ix, iz);
        at(A, ix, iz); at(B, ix, iz + 1); at(C, ix + 1, iz); tri();
        at(A, ix + 1, iz + 1); at(B, ix + 1, iz); at(C, ix, iz + 1); tri();
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    m.receiveShadow = true;
    return m;
  }

  // Pines and boulders, kept clear of the course.
  props(look, amount = 1) {
    const group = new T.Group();
    const rand = rng(this.nx * 31 + this.nz);
    const groves = noise2(77);
    const spots = [];
    const w = (this.nx - 1) * this.cell, d = (this.nz - 1) * this.cell;
    const want = Math.min(1500, (w * d) / 420) * amount;
    for (let i = 0; i < want * 5 && spots.length < want; i++) {
      const x = this.x0 + rand() * w, z = this.z0 + rand() * d;
      const dist = this.sample(this.d, x, z);
      if (dist < 19 || dist > 230) continue;
      if (groves(x / 60, z / 60) < 0.42 + dist / 900) continue;
      const y = this.height(x, z);
      const steep = Math.hypot(this.height(x + 4, z) - y, this.height(x, z + 4) - y) / 4;
      if (steep > 0.95) continue;
      spots.push([x, y, z]);
    }
    const tree = treeGeometry(look);
    const inst = new T.InstancedMesh(tree, new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }), spots.length);
    const o = new T.Object3D();
    const c = new T.Color();
    spots.forEach(([x, y, z], i) => {
      const s = 0.8 + rand() * 0.9;
      o.position.set(x, y - 0.4, z);
      o.rotation.y = rand() * 6;
      o.scale.set(s, s * (0.9 + rand() * 0.4), s);
      o.updateMatrix();
      inst.setMatrixAt(i, o.matrix);
      inst.setColorAt(i, c.setScalar(0.85 + rand() * 0.3));
    });
    inst.castShadow = true;
    group.add(inst);

    const rocks = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0),
      new T.MeshLambertMaterial({ color: look.rock, flatShading: true }), Math.round(90 * amount));
    for (let i = 0; i < rocks.count; i++) {
      let x, z, tries = 0;
      do { x = this.x0 + rand() * w; z = this.z0 + rand() * d; } while (this.sample(this.d, x, z) < 19 && tries++ < 20);
      const s = this.sample(this.d, x, z) < 19 ? 0 : 1 + rand() * 3;
      o.position.set(x, this.height(x, z), z);
      o.rotation.set(rand() * 3, rand() * 3, 0);
      o.scale.set(s * 1.3, s, s);
      o.updateMatrix();
      rocks.setMatrixAt(i, o.matrix);
    }
    group.add(rocks);
    return group;
  }
}

function paint(g, hex) {
  const c = new T.Color(hex);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new T.BufferAttribute(a, 3));
  return g;
}

export function merge(list) {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const out = new T.BufferGeometry();
  for (const name of ['position', 'color']) {
    const total = parts.reduce((s, g) => s + g.attributes[name].array.length, 0);
    const a = new Float32Array(total);
    let at = 0;
    for (const g of parts) { a.set(g.attributes[name].array, at); at += g.attributes[name].array.length; }
    out.setAttribute(name, new T.BufferAttribute(a, 3));
  }
  out.computeVertexNormals();
  return out;
}

export function treeGeometry(look) {
  const parts = [paint(new T.CylinderGeometry(0.28, 0.36, 1.6, 5).translate(0, 0.8, 0), 0x6b4a3a)];
  for (const [r, h, y, c] of [[2.1, 3, 2.6, 0], [1.65, 2.7, 4.3, 1], [1.1, 2.4, 5.9, 2]]) {
    parts.push(paint(new T.ConeGeometry(r, h, 6).translate(0, y, 0), look.trees[c]));
    parts.push(paint(new T.ConeGeometry(r * 0.56, h * 0.52, 6).translate(0, y + h * 0.27, 0), look.snow));
  }
  return merge(parts);
}

const SKY_VERT = 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const SKY_FRAG = `varying vec3 d;uniform vec3 top,low,sun,sunDir;uniform float stars;
float h(vec3 p){return fract(sin(dot(p,vec3(12.98,78.23,45.16)))*43758.5);}
void main(){vec3 n=normalize(d);float t=pow(clamp(n.y*1.15+.03,0.,1.),.62);vec3 c=mix(low,top,t);
float s=dot(n,sunDir);c=mix(c,sun,smoothstep(.9982,.9986,s));c+=sun*pow(max(s,0.),24.)*.16*(1.-stars*.6);
if(stars>0.){vec3 g=floor(n*170.);float r=h(g);c+=vec3(smoothstep(.9965,1.,r)*smoothstep(.02,.3,n.y))*.9;}
gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}`;

// Shadows reach `half` metres every way from a spot `ahead` of the skier: 160 m down the run in all,
// and 130 on phones, where the shadow map is smaller.
const SHADOW = globalThis.matchMedia?.('(pointer: coarse)').matches
  ? { half: 78, ahead: 52, sun: 330, size: 2048 }
  : { half: 100, ahead: 60, sun: 330, size: 3072 };

// Things that stay around the camera: sky, far peaks, clouds, sunlight.
export class Backdrop {
  constructor(look, shadows) {
    this.group = new T.Group();
    this.sunDir = new T.Vector3(...look.sunDir).normalize();
    const sky = new T.Mesh(new T.SphereGeometry(1800, 24, 16), new T.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: T.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new T.Color(look.top) }, low: { value: new T.Color(look.low) },
        sun: { value: new T.Color(look.sun) }, sunDir: { value: this.sunDir }, stars: { value: look.stars },
      },
    }));
    sky.renderOrder = -10;
    this.far = new T.Group();
    this.far.add(sky, ...peaks(look), clouds(look));
    this.sun = new T.DirectionalLight(look.sun, look.sunPower);
    this.sun.castShadow = shadows;
    this.sun.shadow.mapSize.set(SHADOW.size, SHADOW.size);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -SHADOW.half;
    cam.right = cam.top = SHADOW.half;
    cam.near = 1;
    cam.far = SHADOW.sun * 2;
    // The coarser the shadow, the more it takes to keep stripes off slopes the sun grazes.
    const grain = (SHADOW.half * 2) / SHADOW.size;
    this.sun.shadow.bias = (-7.5 * grain) / cam.far;
    // The two ways across the light, as three.js turns the shadow box
    this.wide = new T.Vector3(0, 1, 0).cross(this.sunDir).normalize();
    this.tall = this.sunDir.clone().cross(this.wide);
    this.sun.shadow.normalBias = 3 * grain;
    this.group.add(this.far, this.sun, this.sun.target, new T.HemisphereLight(look.hemiSky, look.hemiGround, look.hemi));
    this.fog = new T.Fog(look.fog, 160, 900);
  }

  follow(camera, focus) {
    this.far.position.copy(camera.position);
    const t = this.sun.target.position;
    camera.getWorldDirection(t).setY(0);
    t.setLength(t.lengthSq() > 1e-6 ? SHADOW.ahead : 0).add(focus);
    // Snap the shadow box to its own grid so edges do not shimmer as it moves.
    const g = (SHADOW.half * 2) / SHADOW.size;
    for (const way of [this.wide, this.tall]) {
      const at = t.dot(way);
      t.addScaledVector(way, Math.round(at / g) * g - at);
    }
    this.sun.position.copy(t).addScaledVector(this.sunDir, SHADOW.sun);
  }
}

function peaks(look) {
  const rand = rng(11);
  const near = new T.Color(look.peak), fog = new T.Color(look.low), snow = new T.Color(look.snow);
  return [[1450, 0.62, 30, 420], [1150, 0.32, 24, 300]].map(([r, haze, n, size]) => {
    const parts = [];
    for (let i = 0; i < n; i++) {
      const a = ((i + rand() * 0.7) / n) * Math.PI * 2;
      const h = size * (0.55 + rand() * 0.75);
      const w = h * (0.8 + rand() * 0.5);
      const spin = rand() * 3;
      const place = (g) => g.rotateY(spin).translate(Math.sin(a) * r, -170 + h / 2, Math.cos(a) * r);
      parts.push(paint(place(new T.ConeGeometry(w, h, 5)), near.clone().lerp(fog, haze)));
      parts.push(paint(new T.ConeGeometry(w * 0.4, h * 0.4, 5).rotateY(spin)
        .translate(Math.sin(a) * (r - 4), -170 + h * 0.805, Math.cos(a) * (r - 4)), snow.clone().lerp(fog, haze * 0.7)));
    }
    return new T.Mesh(merge(parts), new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false }));
  });
}

function clouds(look) {
  const rand = rng(23);
  const parts = [];
  const c = new T.Color(look.low).lerp(new T.Color(0xffffff), look.stars ? 0.08 : 0.6);
  for (let i = 0; i < 16; i++) {
    const a = rand() * 6.28, r = 700 + rand() * 500, y = 230 + rand() * 260;
    const lumps = 3 + Math.floor(rand() * 3);
    for (let j = 0; j < lumps; j++) {
      const s = 22 + rand() * 26;
      const g = new T.IcosahedronGeometry(s, 0).scale(1.7, 0.55, 1).translate((j - lumps / 2) * 38, rand() * 10, rand() * 20);
      parts.push(paint(g.rotateY(-a).translate(Math.sin(a) * r, y, Math.cos(a) * r), c));
    }
  }
  return new T.Mesh(merge(parts), new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false }));
}

export { paint };
