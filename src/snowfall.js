// Snow falling all around the camera, wherever it goes. One box of flakes repeats itself endlessly:
// a flake that leaves on one side comes back in on the other. All of the moving is done by the GPU.
import * as T from '../vendor/three.module.min.js';

const BOX = 60; // metres
const FALL = [1.6, -3.4, 0.9]; // m/s, with a little wind
const wrap = (v) => ((v % BOX) + BOX) % BOX;

const VERT = `
uniform vec3 shift;
uniform float time, tall;
attribute vec2 kind;
varying float strength;
void main() {
  vec3 sway = vec3(sin(time * kind.y + kind.x * 40.), 0., cos(time * kind.y * .8 + kind.x * 70.)) * .5;
  vec3 at = mod(position + sway + shift, ${BOX}.) - ${BOX / 2}.;
  vec4 p = viewMatrix * vec4(cameraPosition + at, 1.);
  gl_Position = projectionMatrix * p;
  float far = -p.z;
  gl_PointSize = clamp((.07 + kind.x * .11) * tall * projectionMatrix[1][1] / max(far, .1), 1.6, 30.);
  strength = smoothstep(.6, 2.5, far) * (1. - smoothstep(${BOX * 0.36}, ${BOX / 2}., length(at)));
}`;
const FRAG = `
uniform vec3 color;
varying float strength;
void main() {
  float r = length(gl_PointCoord - .5) * 2.;
  float a = (1. - smoothstep(.55, 1., r)) * strength * .92;
  if (a < .01) discard;
  // A cool rim, so that flakes also show up against snow
  gl_FragColor = vec4(mix(color, color * vec3(.70, .80, .93), smoothstep(.3, .9, r)), a);
  #include <colorspace_fragment>
}`;

export class Snowfall {
  constructor(max = 9000) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(Float32Array.from({ length: max * 3 }, () => Math.random() * BOX), 3));
    g.setAttribute('kind', new T.BufferAttribute(Float32Array.from({ length: max * 2 }, (_, i) => (i % 2 ? 0.5 + Math.random() * 1.2 : Math.random())), 2));
    this.max = max;
    this.mesh = new T.Points(g, new T.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      uniforms: { shift: { value: new T.Vector3() }, time: { value: 0 }, tall: { value: 1 }, color: { value: new T.Color(0xffffff) } },
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  setQuality(high) { this.mesh.geometry.setDrawRange(0, high ? this.max : Math.round(this.max * 0.4)); }

  // `seconds` since anything, and the height of the picture in pixels.
  draw(camera, seconds, tall) {
    const { shift, time, tall: t } = this.mesh.material.uniforms;
    const c = camera.position;
    // Kept inside one box here, where numbers are exact enough, however far down the mountain it is.
    shift.value.set(wrap(FALL[0] * seconds - c.x), wrap(FALL[1] * seconds - c.y), wrap(FALL[2] * seconds - c.z));
    time.value = seconds % 6283.185;
    t.value = tall / 2;
  }
}
