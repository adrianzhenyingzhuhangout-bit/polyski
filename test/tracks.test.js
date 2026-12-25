import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../src/tracks.js';
import { buildCourse } from '../src/course.js';
import { cleanTrack, decodeTrack, encodeTrack, makePiece, PIECES, trackKey } from '../src/pieces.js';
import { SkierSim } from '../src/physics.js';
import { Bot } from '../src/bot.js';

for (const track of TRACKS) {
  test(`${track.name} can be finished with the arrow keys and no falls`, (t) => {
    const course = buildCourse(track);
    assert.equal(course.overlaps().size, 0, 'pieces overlap');
    const sim = new SkierSim(course);
    sim.startRun();
    const bot = new Bot(sim);
    const falls = [];
    while (!sim.finished && sim.mode !== 'wiped' && sim.time < 120) {
      sim.step(bot.think());
      falls.push(...sim.events.filter((e) => e.type === 'crash' || e.type === 'wipe'));
      sim.events.length = 0;
    }
    assert.ok(sim.finished, `stopped at sample ${bot.at} of ${course.samples.length}`);
    assert.deepEqual(falls, []);
    t.diagnostic(`${track.id}: ${sim.time.toFixed(2)} s`);
    assert.ok(Math.abs(sim.time - track.par) < 0.05, `par should be ${sim.time.toFixed(2)}`);
  });
}

test('share codes survive a round trip', () => {
  for (const track of TRACKS) {
    const back = decodeTrack(encodeTrack(track));
    assert.deepEqual(back.pieces, track.pieces);
    assert.equal(back.name, track.name);
    assert.equal(back.theme, track.theme);
  }
  assert.equal(decodeTrack(encodeTrack({ name: 'Zürich ❄', theme: 'day', pieces: [] })).name, 'Zürich ❄');
});

test('bad data is rejected or clamped', () => {
  for (const bad of ['', 'hello', 'POLYSKI1.', 'POLYSKI1.!!!!', 'POLYSKI1.bnVsbA']) assert.equal(decodeTrack(bad), null);
  const t = cleanTrack({ name: 5, theme: 'x', pieces: [{ type: 'turn', radius: 1e9, angle: 'NaN' }, { type: 'constructor' }, null] });
  assert.equal(t.pieces.length, 1);
  assert.equal(t.pieces[0].radius, PIECES.turn.params.radius.max);
  assert.equal(t.pieces[0].angle, PIECES.turn.params.angle.def);
});

test('every piece builds at its smallest and largest settings', () => {
  for (const type in PIECES) {
    for (const end of ['min', 'max']) {
      const over = {};
      for (const [k, d] of Object.entries(PIECES[type].params)) if (!d.choice) over[k] = d[end];
      const c = buildCourse({ pieces: [makePiece(type, over)] });
      for (const s of c.samples) for (const v of [s.p, s.t, s.n, s.r]) assert.ok(Number.isFinite(v.x + v.y + v.z), type + end);
    }
  }
  assert.ok(buildCourse({ pieces: [] }).samples.length > 20);
});

test('times belong to the exact shape of a run', () => {
  const a = { id: 'x', pieces: [makePiece('straight')] };
  const b = { id: 'x', pieces: [makePiece('straight', { len: 50 })] };
  assert.notEqual(trackKey(a), trackKey(b));
});
