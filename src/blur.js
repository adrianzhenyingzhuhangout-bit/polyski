// Speed blur. Each pixel is smeared along the path it really took across the screen,
// worked out from its depth and how the camera is moving: snow at your feet streaks,
// the mountains stay sharp. The skier is marked in the alpha channel and left alone.
import * as T from '../vendor/three.module.min.js';

// Shared by every skier material. 0 marks the pixel as "skier" while drawing off screen.
export const MARK = { value: 1 };
export function markSkier(material) {
  material.onBeforeCompile = (s) => {
    s.uniforms.skierMark = MARK;
    s.fragmentShader = 'uniform float skierMark;\n' + s.fragmentShader.replace(/\}\s*$/, 'gl_FragColor.a *= skierMark;\n}');
  };
  return material;
}

const FRAG = `
uniform sampler2D image, depth;
uniform mat4 proj, unproj;
uniform vec3 move;
varying vec2 at;
void main() {
  vec4 here = texture2D(image, at);
  vec4 p = unproj * vec4(vec3(at, texture2D(depth, at).r) * 2. - 1., 1.);
  p.xyz /= p.w;
  vec3 was = p.xyz + move;
  was.z = min(was.z, -.25);
  vec4 c = proj * vec4(was, 1.);
  vec2 path = (c.xy / c.w * .5 + .5) - at;
  float len = length(path);
  path *= min(1., .2 / max(len, 1e-5));
  vec4 sum = vec4(here.rgb, 1.) * max(here.a, .001);
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
  if (len > .0006) for (int i = 0; i < 18; i++) {
    vec4 s = texture2D(image, at + path * ((float(i) + .5 + jitter) / 18. - .5));
    sum += vec4(s.rgb, 1.) * s.a;
  }
  gl_FragColor = vec4(mix(here.rgb, sum.rgb / sum.a, here.a), 1.);
  #include <colorspace_fragment>
}`;

// Draws a scene out of focus: small first, then smoothed across and down on the way to the screen. Costs less
// than drawing it sharp.
const SMOOTH = `
uniform sampler2D image;
uniform vec2 way;
varying vec2 at;
void main() {
  vec3 sum = texture2D(image, at).rgb * .1633;
  for (int i = 1; i <= 7; i++) sum += (texture2D(image, at + way * float(i)).rgb + texture2D(image, at - way * float(i)).rgb) * .1633 * exp(-float(i * i) / 12.);
  gl_FragColor = vec4(sum, 1.);
  #include <colorspace_fragment>
}`;

export class Haze {
  constructor(lines = 200) {
    this.lines = lines; // how many the small picture has
    this.scene = new T.Scene();
    this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.material = new T.ShaderMaterial({
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: SMOOTH, depthTest: false, depthWrite: false, uniforms: { image: { value: null }, way: { value: new T.Vector2() } },
    });
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  render(renderer, scene, camera) {
    const h = this.lines, w = Math.max(1, Math.round(h * camera.aspect));
    if (this.small?.width !== w) {
      this.small?.dispose();
      this.across?.dispose();
      this.small = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples: 4 });
      this.across = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false });
    }
    const { image, way } = this.material.uniforms;
    renderer.setRenderTarget(this.small);
    renderer.render(scene, camera);
    renderer.setRenderTarget(this.across);
    image.value = this.small.texture;
    way.value.set(1 / w, 0);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
    image.value = this.across.texture;
    way.value.set(0, 1 / h);
    renderer.render(this.scene, this.camera);
  }
}

export class SpeedBlur {
  constructor() {
    this.scene = new T.Scene();
    this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.material = new T.ShaderMaterial({
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: FRAG, depthTest: false, depthWrite: false,
      uniforms: { image: { value: null }, depth: { value: null }, proj: { value: new T.Matrix4() }, unproj: { value: new T.Matrix4() }, move: { value: new T.Vector3() } },
    });
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
    this.size = new T.Vector2();
    this.turn = new T.Matrix3();
  }

  // Seconds of travel smeared into each frame: none up to 70 km/h, then more and more.
  static shutter(speed) {
    const over = speed * 3.6 - 70;
    return over <= 0 ? 0 : 0.055 * Math.min(1.3, over / 110) ** 1.15;
  }

  render(renderer, scene, camera, velocity, samples) {
    renderer.getDrawingBufferSize(this.size);
    const { x, y } = this.size;
    if (!this.target || this.target.width !== x || this.target.height !== y || this.target.samples !== samples) {
      this.target?.dispose();
      this.target = new T.WebGLRenderTarget(x, y, { type: T.HalfFloatType, samples, depthTexture: new T.DepthTexture(x, y, T.UnsignedIntType) });
    }
    MARK.value = 0;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    MARK.value = 1;
    const u = this.material.uniforms;
    u.image.value = this.target.texture;
    u.depth.value = this.target.depthTexture;
    u.proj.value.copy(camera.projectionMatrix);
    u.unproj.value.copy(camera.projectionMatrixInverse);
    u.move.value.copy(velocity).multiplyScalar(SpeedBlur.shutter(velocity.length())).applyMatrix3(this.turn.setFromMatrix4(camera.matrixWorldInverse));
    renderer.render(this.scene, this.camera);
  }
}
