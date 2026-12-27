import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCourse } from '../src/course.js';
import { cleanTrack, makePiece } from '../src/pieces.js';
import { DT } from '../src/physics.js';
import { Race } from '../src/race.js';
import { Matter } from '../src/matter.js';
import { LOOKS } from '../src/scenery.js';
import * as T from '../vendor/three.module.min.js';

const straight = (items, o = {}) => cleanTrack({ pieces: [{ ...makePiece('straight', { len: 90, steep: 20, width: 10, ...o }), items }] });

// Skis straight ahead and gives every burst of debris: when, and in which colours.
function bursts(track, { look = LOOKS.day, speed = 22, x = 0, setup = () => {} } = {}) {
  const course = buildCourse(track);
  const stage = { course, look, mountain: { height: () => -1e4 }, scene: new T.Scene(), camera: new T.PerspectiveCamera(), focus: new T.Vector3() };
  const race = new Race(stage);
  const out = [];
  const { debris } = race;
  race.debris = function (...a) { out.push(a.at(-1)); return debris.apply(this, a); };
  const spawn = course.spawnAt(20);
  spawn.p.addScaledVector(course.samples[20].r, x);
  race.sim.reset(spawn, speed);
  setup(race.sim, course);
  for (let i = 0; i < 150; i++) race.update(DT, { up: true });
  return { out, race, of: race.matter.of };
}

test('bits that fly off have the colours of what was hit', () => {
  for (const [kind, item] of [['rock', ['rock', 25, 0, 1.4]], ['tree', ['tree', 25, 0]], ['sign', ['sign', 25, 0, 1, 0, 'Hi']], ['cone', ['cone', 25, 0]], ['bear', ['bear', 25, 0, 1.2, 0]], ['ramp', ['ramp', 28, 0, 2, 8, 6, 180]]]) {
    const { out, of } = bursts(straight([item]));
    assert.equal(out[0], of[kind], kind);
  }
});

test('walls, ice, snow and the underside of the run have their own', () => {
  const side = (sim, course) => sim.v.addScaledVector(course.samples[20].r, 16);
  let r = bursts(straight([], { walls: true }), { x: 3, setup: side });
  assert.equal(r.out[0], r.of.wall);
  const fall = (sim) => { sim.p.y += 14; sim.grounded = false; };
  r = bursts(straight([]), { speed: 5, setup: fall });
  assert.equal(r.out[0], r.of.snow);
  r = bursts(straight([], { ice: true }), { speed: 5, setup: fall });
  assert.equal(r.out[0], r.of.ice);
  const m = new Matter(LOOKS.night);
  assert.equal(m.find('wall', { kerb: true }), m.of.kerb);
  assert.equal(m.find('under'), m.of.board);
  assert.equal(m.find('never heard of it'), m.of.snow);
});

test('lumps and dust are really drawn in those colours', () => {
  const { race, of } = bursts(straight([['bear', 25, 0, 1.2, 0]]));
  const c = new T.Color();
  const lumps = Array.from({ length: race.spray.max }, (_, i) => { race.spray.mesh.getColorAt(i, c); return c.getHex(); });
  const fur = new Set(of.bear.map((o) => o.getHex()));
  assert.ok(lumps.filter((h) => fur.has(h)).length > 60);
  assert.ok(race.powder.col.some((v, i) => i % 3 === 0 && v > 0 && race.powder.col[i + 2] < v * 0.75));
});

test('someone thrown against a ramp stays on top of the run', () => {
  const { out, of } = bursts(straight([['ramp', 28, 0, 2, 8, 6, 180]]));
  assert.ok(!out.includes(of.board) && out.length < 40, `${out.length}`);
});

test('a body never gets caught under the run while the skier lies on top of it', () => {
  // Put under the snow on purpose, as a hard fall could
  const { race } = bursts(straight([['rock', 25, 0, 1.4]]), { speed: 24 });
  assert.ok(race.ragdoll && race.sim.onTop);
  const s = race.stage.course.samples[race.sim.sample];
  for (const o of Object.values(race.ragdoll.pt)) { o.p.addScaledVector(s.n, -2); o.q.copy(o.p); o.back = true; o.top = false; }
  for (let i = 0; i < 60 && race.ragdoll; i++) race.tick({});
  if (race.ragdoll) for (const [n, o] of Object.entries(race.ragdoll.pt)) assert.ok(!o.back && o.p.clone().sub(s.p).dot(s.n) > -0.3, n);
  let sprays = 0;
  const { debris } = race;
  race.debris = function (...a) { sprays++; return debris.apply(this, a); };
  for (let i = 0; i < 360; i++) race.tick({});
  assert.ok(sprays < 6, `${sprays}`);
});

test('soil throws up far more crumbs and dust than snow, in its own colours', () => {
  const run = (o) => {
    const { race } = bursts(straight([], o), { speed: 16 });
    const live = (list) => list.filter((q) => q.life > 0).length;
    return { race, crumbs: live(race.spray.p), dust: live(race.powder.p) };
  };
  const snow = run({}), soil = run({ soil: true });
  assert.ok(soil.crumbs > snow.crumbs * 3 && soil.dust > snow.dust * 3, JSON.stringify([snow.crumbs, soil.crumbs, snow.dust, soil.dust]));
  assert.ok(soil.dust < soil.race.powder.max && soil.crumbs < soil.race.spray.max);
  const own = new Set(soil.race.matter.of.soil.map((c) => c.getHex())), c = new T.Color();
  soil.race.spray.p.forEach((q, i) => { if (q.life > 0) { soil.race.spray.mesh.getColorAt(i, c); assert.ok(own.has(c.getHex())); } });
});
