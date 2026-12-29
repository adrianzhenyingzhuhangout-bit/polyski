import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import { Ragdoll, Skier } from '../src/skier.js';
import { buildCourse } from '../src/course.js';
import { TRACKS } from '../src/tracks.js';

const parts = (k) => [['torso', k.torso], ['hips', k.hips], ['head', k.head],
  ...['L', 'R'].flatMap((s) => Object.entries(k.parts[s]).map(([n, o]) => [n + s, o]))];

test('every part of the skier turns along with the body, whichever way up', () => {
  const pose = { leanF: 0.4, leanS: 0.3, slip: 0.2, roll: 0.2, speed: 20 };
  for (const limp of [false, true]) {
    let level;
    for (const [x, y, z] of [[0, 0, 0], [0, 1.6, 0], [0, Math.PI, 0], [0.7, 0, 0], [1.6, 0, 0], [Math.PI, 0, 0], [-1.6, 0, 0], [0.3, 2, 0.9], [2.5, -1, 0.6]]) {
      const q = new T.Quaternion().setFromEuler(new T.Euler(x, y, z, 'YXZ'));
      const k = new Skier();
      Object.assign(k.s, pose);
      k.pose(new T.Vector3(), q);
      if (limp) k.draw(true);
      const now = parts(k).map(([n, o]) => [n, q.clone().invert().multiply(o.quaternion)]);
      level ??= now;
      now.forEach(([n, r], i) => assert.ok(r.angleTo(level[i][1]) < 0.01, `${n} at ${[x, y, z]}${limp ? ', limp' : ''}: ${r.angleTo(level[i][1])}`));
    }
  }
});

test('limbs come off in a powerful crash, stay in one piece themselves, and keep clear of the ground', () => {
  const course = buildCourse(TRACKS[0]);
  const s = course.samples[60];
  const skier = new Skier();
  const doll = () => {
    skier.pose(s.p.clone(), new T.Quaternion());
    return new Ragdoll(skier.joints, s.t.clone().multiplyScalar(25), course, () => -1e4, { loseSkis: true });
  };
  const weak = doll();
  weak.shatter(20, 'armL');
  assert.deepEqual(weak.cut, {});
  const counts = [35, 45, 60, 90].map((hit) => { const d = doll(); d.shatter(hit, 'armL'); return Object.keys(d.cut).length; });
  assert.deepEqual(counts, [1, 3, 5, 6]);
  const d = doll();
  d.dead = true;
  for (const n of ['head', 'shL', 'elR', 'hipR', 'knL']) assert.ok(d.break(n));
  assert.ok(!d.break('shL'), 'only once');
  for (let i = 0; i < 240; i++) d.step(1 / 120);
  for (const { a, b, len, kind } of d.sticks) if (kind === 'rod') assert.ok(Math.abs(a.p.distanceTo(b.p) - len) < 0.12, `${a.p.distanceTo(b.p)} for ${len}`);
  assert.ok(d.pt.elL.p.distanceTo(d.pt.shL.p) > 0.4, 'the arm has gone its own way');
  d.copyTo(skier.joints);
  skier.draw(true, d.cut);
  skier.group.updateMatrixWorld(true);
  skier.group.traverse((o) => { for (const v of [...o.position, ...o.quaternion]) assert.ok(Number.isFinite(v)); });
});
