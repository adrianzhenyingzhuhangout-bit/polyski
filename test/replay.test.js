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
