// Owns the renderer and whatever course is currently standing in the world.
import * as T from '../vendor/three.module.min.js';
import { buildCourse } from './course.js';
import { courseMesh, dispose } from './course-mesh.js';
import { Haze, SpeedBlur } from './blur.js';
import { Snowfall } from './snowfall.js';
import { Backdrop, LOOKS, Mountain } from './scenery.js';

export class Stage {
  constructor(canvas) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(65, 1, 0.1, 2600);
    this.high = true;
    this.blur = new SpeedBlur();
    this.snowfall = new Snowfall();
    this.clock = 0; // seconds of snowfall
    this.scene.add(this.snowfall.mesh);
    this.focus = new T.Vector3();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  setQuality(high) {
    this.high = high;
    this.snowfall.setQuality(high);
    if (this.backdrop) this.backdrop.sun.castShadow = high;
    this.resize();
  }

  resize() {
    const w = innerWidth || 1, h = innerHeight || 1;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.high ? 2 : 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.inset();
  }

  // Centres the view on the part of the window that panels leave open.
  inset(left = this.side || 0, bottom = this.under || 0) {
    this.side = left;
    this.under = bottom;
    const w = innerWidth || 1, h = innerHeight || 1;
    if (left || bottom) this.camera.setViewOffset(w, h, -left / 2, bottom / 2, w, h);
    else this.camera.clearViewOffset();
  }

  load(track) {
    this.track = track;
    this.look = LOOKS[track.theme];
    this.course = buildCourse(track);
    this.mountain = new Mountain(this.course);
    this.clear('courseGroup');
    this.clear('land');
    if (this.theme !== track.theme) {
      this.theme = track.theme;
      if (this.backdrop) { this.scene.remove(this.backdrop.group); dispose(this.backdrop.group); }
      this.backdrop = new Backdrop(this.look, this.high);
      this.scene.add(this.backdrop.group);
      this.scene.fog = this.backdrop.fog;
    }
    this.land = new T.Group();
    this.land.add(this.mountain.mesh(this.look), this.mountain.props(this.look, this.high ? 1 : 0.45));
    this.courseGroup = courseMesh(this.course, this.look, this.mountain.height);
    this.scene.add(this.land, this.courseGroup);
  }

  // Fast path while a slider is moving: new ribbon, old mountain.
  reshape(track) {
    this.track = track;
    this.course = buildCourse(track);
    this.clear('courseGroup');
    this.courseGroup = courseMesh(this.course, this.look, this.mountain.height);
    this.scene.add(this.courseGroup);
  }

  clear(key) {
    if (!this[key]) return;
    this.scene.remove(this[key]);
    dispose(this[key]);
    this[key] = null;
  }

  // Give a velocity to draw with speed blur. `hazy` draws everything out of focus instead.
  render(velocity = null, hazy = false) {
    this.backdrop.follow(this.camera, this.focus);
    this.snowfall.draw(this.camera, this.clock, this.renderer.domElement.height);
    if (hazy) (this.haze ??= new Haze()).render(this.renderer, this.scene, this.camera);
    else if (velocity) this.blur.render(this.renderer, this.scene, this.camera, velocity, this.high ? 4 : 0);
    else this.renderer.render(this.scene, this.camera);
  }
}
