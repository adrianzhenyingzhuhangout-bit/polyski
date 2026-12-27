import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import { Skier } from '../src/skier.js';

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
