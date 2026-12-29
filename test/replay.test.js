import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../src/tracks.js';
import { buildCourse } from '../src/course.js';
import { cleanTrack } from '../src/pieces.js';
import { DT } from '../src/physics.js';
import { Race } from '../src/race.js';
import { Bot } from '../src/bot.js';
import { Tape } from '../src/replay.js';
import { LOOKS } from '../src/scenery.js';
import * as T from '../vendor/three.module.min.js';

const stageFor = (course) => ({ course, look: LOOKS.day, mountain: { height: () => -1e4 }, scene: new T.Scene(), camera: new T.PerspectiveCamera(), focus: new T.Vector3() });

// Skis with hands-on keys at an uneven frame rate, going back to the checkpoint once on the way.
function ski(stage, { before = 0 } = {}) {
  let end = null;
  const race = new Race(stage, { onEvent: (e) => { if (e.type === 'finish') end = e.time; } });
  if (before) { // a first attempt that must leave no trace
    for (let i = 0; i < before; i++) race.update(DT * 2, { up: true, left: true });
    race.restart();
  }
  const bot = new Bot(race.sim);
  let back = false;
  let falls = 0;
  for (let i = 0; end === null && i < 20000; i++) {
    race.update(DT * (1 + (i % 4)), race.held && i % 50 ? {} : { ...bot.think(), ...(race.waiting ? { up: true } : {}) });
    if (race.sim.mode === 'tumble') falls++;
    if (!back && race.sim.nextGate === 1 && race.sim.time > 12) {
      back = true;
      bot.at = race.stage.course.gates[0].i;
      assert.ok(race.toCheckpoint());
      assert.equal(race.sim.speed, 0, 'all speed is lost');
      assert.ok(race.sim.p.distanceTo(race.stage.course.gates[0].s.p) < 8);
    }
  }
  return { race, end, falls };
}

// Full-width ramps, so there is no way round them, with painted ice and cones about.
const long = { type: 'straight', len: 120, steep: 14, width: 12, walls: true };
const RAMPS = { ...cleanTrack({ name: 'Ramps', pieces: [
  { ...long, paint: [40 * 60 + 12, 16, ...Array.from({ length: 58 }, (_, i) => (i % 2 ? 16 : 24))] },
  { ...long, items: [['ramp', 30, 0, 1.5, 12, 12, 0], ['ramp', 62, 0, 1.5, 24, 12, 180], ['cone', 100, 0], ['cone', 100, 1]] },
  { type: 'checkpoint' }, long,
] }), id: 'ramps' };

for (const track of [...TRACKS.filter((t) => ['first-snow', 'switchback', 'blue-ice'].includes(t.id)), RAMPS]) {
  const { id } = track;
  test(`a replay of ${id} matches the run exactly, going back to a checkpoint included`, () => {
    const stage = stageFor(buildCourse(track));
    const { race, end } = ski(stage, { before: 700 });
    assert.ok(end, 'finished');
    if (id === 'ramps') assert.ok(race.stage.course.ramps.length === 2 && race.stage.course.paint.size === 1);
    const data = JSON.parse(JSON.stringify(race.tape.data));
    assert.ok(Tape.valid(data));
    let time = null;
    const again = new Race(stage, { tape: new Tape(data), onEvent: (e) => { if (e.type === 'finish') time = e.time; } });
    for (let round = 0; round < 2; round++) {
      time = null;
      for (let i = 0; time === null && i < 20000; i++) again.update(1 / 50, {});
      assert.equal(time, end);
      assert.deepEqual([...again.sim.down].sort(), [...race.sim.down].sort(), 'same cones knocked over');
      again.restart();
    }
  });
}

test('damaged recordings are refused', () => {
  for (const bad of [null, [], [1], [1, 0], [18, 4], [1, 2.5], ['1', 2], [-1, 3]]) assert.ok(!Tape.valid(bad), JSON.stringify(bad));
});

test('a run that crosses the line sliding after a wipeout counts, and replays exactly', () => {
  const course = buildCourse(cleanTrack({ pieces: [{ type: 'straight', len: 120, steep: 18, width: 20, walls: true, items: [['ramp', 86, 0, 4, 12, 12, 0, 0]] }, { type: 'straight', len: 20, steep: 18, width: 20, walls: true }] }));
  const run = (tape) => {
    const seen = [];
    const race = new Race(stageFor(course), { tape, onEvent: (e) => seen.push({ ...e }) });
    for (let i = 0; i < 4000 && !race.sim.finished && !(tape && tape.done); i++) race.update(DT, race.sim.grounded ? { up: true } : { right: true });
    return { race, wipe: seen.findIndex((e) => e.type === 'wipe'), finish: seen.findIndex((e) => e.type === 'finish'), end: seen.find((e) => e.type === 'finish')?.time };
  };
  const first = run(null);
  assert.ok(first.wipe >= 0 && first.finish > first.wipe, `${first.wipe} ${first.finish}`);
  const again = run(new Tape(JSON.parse(JSON.stringify(first.race.tape.data))));
  assert.equal(again.end, first.end);
});

test('the ghost fades from gone inside the player to solid 20 m away', () => {
  const stage = stageFor(buildCourse(TRACKS[0]));
  const { race } = ski(stage);
  const again = new Race(stage, { ghost: race.frames });
  const seen = [];
  for (let i = 0; i < 600; i++) {
    again.update(DT, { down: true });
    if (again.ghost.group.visible) seen.push([again.p.distanceTo(again.ghostAt), again.ghost.material.opacity]);
  }
  assert.ok(seen.some(([d, o]) => d < 0.5 && o === 0) && seen.some(([d, o]) => d > 20 && o === 1), JSON.stringify(seen.filter((_, i) => i % 60 === 0)));
  assert.ok(seen.every(([d, o]) => d < 0.6 || d > 20 || (o > 0 && o < 1)));
});

test('first person leans with the skier, turns with the body in the air, and stays through a fall', () => {
  const stage = stageFor(buildCourse(cleanTrack({ pieces: [{ type: 'straight', len: 120, width: 20, walls: true }, { type: 'straight', len: 120, width: 20, walls: true }] })));
  const race = new Race(stage);
  race.first = true;
  const side = () => new T.Vector3(1, 0, 0).applyQuaternion(stage.camera.quaternion).y; // below 0: tipped to the right
  const go = (n, keys) => { for (let i = 0; i < n; i++) race.update(DT * 2, keys); };
  go(90, { up: true });
  assert.ok(Math.abs(side()) < 0.05);
  go(20, { right: true });
  assert.ok(side() < -0.1, `${side()}`);
  go(40, {});
  race.sim.p.y += 40;
  race.sim.grounded = false;
  race.sim.air = 1;
  go(70, { right: true });
  assert.ok(side() < -0.5, `${side()}`);
  for (const fall of ['crash', 'wipe']) {
    race.restart();
    go(60, { up: true });
    race.sim[fall](25, 'landing');
    for (let i = 0; i < 150; i++) {
      go(1, {});
      assert.ok(race.skier.s.first && stage.camera.position.distanceTo(race.skier.joints.head) < 0.6);
    }
  }
});

test('a run with any time on the snowmobile is marked, and starting over clears that', () => {
  const stage = stageFor(buildCourse(TRACKS[0]));
  const race = new Race(stage, { admin: true });
  const go = (n, keys = { up: true }) => { for (let i = 0; i < n; i++) race.update(1 / 60, keys); };
  assert.ok(race.mount() && race.mount() && !race.sim.sled);
  go(30);
  assert.ok(!race.rode, 'on and off again before the start is nothing');
  assert.ok(race.mount());
  go(5);
  assert.ok(race.mount() && !race.sim.sled && race.rode, 'back on skis, but it still does not count');
  race.restart();
  assert.ok(!race.rode);
  race.mount();
  go(60, { up: true, left: true });
  for (const v of [...race.sled.group.position, ...race.trails.pos]) assert.ok(Number.isFinite(v));
  race.sim.crash(20, 'tree');
  go(10);
  assert.ok(race.sled.loose && !race.mount(), 'not while lying in the snow');
  const again = new Race(stage, { tape: new Tape([1, 100]) });
  assert.ok(!again.mount(), 'nor in a replay');
});
