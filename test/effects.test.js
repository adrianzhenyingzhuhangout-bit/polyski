import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import { Trails } from '../src/effects.js';
import { Skier } from '../src/skier.js';
import { LOOKS } from '../src/scenery.js';

const UP = new T.Vector3(0, 1, 0);
const line = (trails, x0, z0, x1, z1, slip) => {
  const a = new T.Vector3(x0, 0, z0), b = new T.Vector3(x1, 0, z1);
  const dir = b.clone().sub(a).normalize();
  const n = Math.round(a.distanceTo(b) / 0.5);
  for (let i = 0; i <= n; i++) trails.plough(a.clone().lerp(b, i / n), dir, UP, slip);
};
const used = (t) => t.born.filter((b) => b >= 0).length;
// Raised snow within `half` of the middle of a trail running along z.
const raised = (t, x, half, z0, z1) => {
  let n = 0;
  for (let v = 0; v < t.pos.length; v += 3) if (t.pos[v + 1] > 0.05 && Math.abs(t.pos[v] - x) < half && t.pos[v + 2] > z0 && t.pos[v + 2] < z1) n++;
  return n;
};

test('two thin tracks in a glide, one wide trail in a slide', () => {
  const glide = new Trails(LOOKS.day);
  line(glide, 0, 0, 0, -20, 0);
  const slide = new Trails(LOOKS.day);
  line(slide, 0, 0, 0, -20, 1.3);
  assert.equal(used(glide), 80);
  assert.equal(used(slide), 40);
  assert.equal(raised(slide, 0, 0.7, -20, 0), 0, 'no ridge inside the wide trail');
});

test('trails that cross are pressed into one, whichever came first', () => {
  const t = new Trails(LOOKS.day);
  line(t, 0, 0, 0, -20, 1.2);
  line(t, -8, -10, 8, -10, 1.2);
  assert.equal(raised(t, 0, 0.6, -20, 0), 0, 'the older groove stays clear');
  assert.equal(raised(t, 0, 5, -10.5, -9.5), 0, 'and so does the newer');
  assert.ok(raised(t, 0, 2, -5, 0) > 0, 'ridges remain elsewhere');
});

test('the trail buffer goes round without leaving broken pieces', () => {
  const t = new Trails(LOOKS.day, 50);
  line(t, 0, 0, 0, -100, 1.2);
  line(t, 1, -100, 1, 0, 1.2);
  assert.equal(used(t), 50);
  assert.ok(t.pos.every(Number.isFinite));
});

test('ski poles never pass through the body', () => {
  const skier = new Skier();
  const p = new T.Vector3(), q = new T.Quaternion();
  const near = (a, b, c, d) => {
    let m = 9;
    const bone = new T.Line3(c, d);
    for (let i = 0; i <= 30; i++) { const at = a.clone().lerp(b, i / 30); m = Math.min(m, at.distanceTo(bone.closestPointToPoint(at, true, new T.Vector3()))); }
    return m;
  };
  for (const leanF of [0, 0.5, 1]) for (const leanS of [-1, 0, 1]) for (const slip of [0, 0.3, 1.2]) for (const speed of [3, 25]) for (const walk of [0, 1]) {
    if (walk && speed > 10) continue;
    skier.pose(p, q, { ...skier.s, leanF, leanS, slip: slip * leanS, roll: leanS * 0.5, speed, walk, step: 1, crouch: 0.3 + leanF * 0.6 });
    const j = skier.joints;
    for (const s of ['L', 'R']) {
      const a = j['ha' + s], b = a.clone().addScaledVector(skier.poleDir[s], 1);
      assert.ok(near(a, b, j.pelvis, j.chest) > 0.23, `torso ${JSON.stringify({ leanF, leanS, slip, speed, s })}`);
      for (const k of ['L', 'R']) assert.ok(near(a, b, j['hip' + k], j['kn' + k]) > 0.125, `thigh ${JSON.stringify({ leanF, leanS, slip, speed, s })}`);
    }
  }
});
