// The Skier screen: your skier standing at the start, to look at from all sides while you change them.
import * as T from '../vendor/three.module.min.js';
import { Skier } from './skier.js';
import { skiQuat } from './physics.js';
import { dispose } from './course-mesh.js';

export class Wardrobe {
  constructor(stage) {
    this.stage = stage;
    this.skier = null;
    this.yaw = 0.6; // from straight in front
    this.pitch = 0.12;
    const el = stage.renderer.domElement;
    let from = null;
    el.addEventListener('pointerdown', (e) => { if (this.skier) { from = e; el.setPointerCapture(e.pointerId); } });
    el.addEventListener('pointermove', (e) => {
      if (!this.skier || !from) return;
      this.yaw -= (e.clientX - from.clientX) * 0.01;
      this.pitch = Math.min(1.1, Math.max(-0.05, this.pitch + (e.clientY - from.clientY) * 0.006));
      from = e;
    });
    for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { from = null; });
  }

  wear(look) {
    this.close();
    this.skier = new Skier({ look });
    this.stage.scene.add(this.skier.group);
    this.time = 0;
  }

  close() {
    if (!this.skier) return;
    this.stage.scene.remove(this.skier.group);
    dispose(this.skier.group);
    this.skier = null;
  }

  update(dt) {
    const { camera, course, focus } = this.stage;
    const { p, f, n } = course.spawnAt(4);
    this.time += dt;
    const breath = Math.sin(this.time * 1.9);
    this.skier.pose(p, skiQuat(f, n, new T.Quaternion()), { crouch: 0.3 + breath * 0.02, leanF: 0, leanS: Math.sin(this.time * 0.6) * 0.06, slip: 0, roll: 0, air: 0, push: 0, phase: 0, speed: 0 });
    focus.copy(p).setY(p.y + 0.88);
    const at = Math.atan2(f.x, f.z) + this.yaw;
    const tall = camera.aspect < 1 ? 1.75 : 1;
    camera.position.set(Math.sin(at) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(at) * Math.cos(this.pitch)).multiplyScalar(4.4 * tall).add(focus);
    camera.up.set(0, 1, 0);
    camera.lookAt(focus);
    camera.fov = 38;
    camera.updateProjectionMatrix();
  }
}
