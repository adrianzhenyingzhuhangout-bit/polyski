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
  });
}

test('after the finish line the skier goes straight and stops, whatever the speed or angle', () => {
  const course = buildCourse(TRACKS[0]);
  const line = course.finish.s;
  for (const speed of [6, 25, 40, 52]) {
    for (const angle of [-0.25, 0, 0.25]) {
      const sim = new SkierSim(course);
      const f = line.t.clone().applyAxisAngle(line.n, angle);
      sim.startRun(course.gates.length - 1);
      sim.reset({ p: line.p.clone().addScaledVector(line.t, -3).addScaledVector(line.r, angle * 12), f, n: line.n.clone() }, speed);
      const what = `${speed} m/s at ${angle}`;
      let turned = 0;
      for (let i = 0; i < 120 * 14; i++) {
        sim.step({});
        if (sim.finished) turned = Math.max(turned, Math.abs(sim.slip));
        for (const e of sim.events) assert.ok(!/crash|wipe/.test(e.type), `${what}: ${e.type}`);
        sim.events.length = 0;
      }
      assert.ok(sim.finished && sim.speed < 0.1, `${what}: still at ${sim.speed}`);
      assert.ok(turned < 0.35, `${what}: swung ${turned}`);
      assert.ok(sim.sample < course.samples.length - 4, `${what}: ran out of room`);
    }
  }
});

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

test('cones and rocks placed by hand sit where they were put, and survive a share code', () => {
  const track = cleanTrack({ name: 'Mine', pieces: [
    { ...makePiece('straight', { len: 60, width: 14 }), items: [['cone', 10.5, -3], ['rock', 30, 2, 1.4], ['rock', 5000, 99, 50], ['tree', 1, 1], 'x', ['cone', NaN, 0]] },
    { ...makePiece('rocks'), items: [] }, makePiece('rocks'),
  ] });
  assert.deepEqual(track.pieces[0].items, [['cone', 10.5, -3], ['rock', 30, 2, 1.4], ['rock', 700, 10, 2]]);
  assert.deepEqual(decodeTrack(encodeTrack(track)).pieces, track.pieces);
  const course = buildCourse(track);
  assert.equal(course.cones.length, 1);
  assert.equal(course.rocks.filter((o) => o.piece === 0).length, 1, 'one past the end of the piece is left out');
  assert.equal(course.rocks.filter((o) => o.piece === 1).length, 0, 'an emptied row stays empty');
  assert.ok(course.rocks.filter((o) => o.piece === 2).length > 3, 'other rows are still automatic');
  const [cone] = course.cones;
  const out = course.constructor.hit();
  assert.ok(course.query(cone.p.clone().addScaledVector(cone.n, 0.05), out));
  assert.ok(Math.abs(out.x + 3) < 0.05 && Math.abs(course.samples[out.i].m + out.u - 10.5) < 0.05);
  const many = cleanTrack({ name: 'Many', pieces: Array.from({ length: 3 }, () => ({ ...makePiece('straight'), items: Array.from({ length: 400 }, () => ['cone', 5, 0]) })) });
  assert.equal(many.pieces.reduce((n, q) => n + (q.items?.length || 0), 0), 300);
});

test('levels without placed things keep the same code and record key as before', () => {
  const track = cleanTrack({ name: 'Old', pieces: [makePiece('straight'), makePiece('slalom')] });
  assert.ok(track.pieces.every((q) => !('items' in q)));
});
