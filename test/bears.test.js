import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../src/tracks.js';
import { buildCourse } from '../src/course.js';
import { cleanTrack, decodeTrack, encodeTrack, makePiece, trackKey, MAX_BEARS, MAX_STOPS } from '../src/pieces.js';
import { SkierSim, DT } from '../src/physics.js';
import { Race } from '../src/race.js';
import { Bot } from '../src/bot.js';
import { estimate, lengthOf } from '../src/length.js';
import { LOOKS } from '../src/scenery.js';
import * as T from '../vendor/three.module.min.js';

const spot = () => ({ p: new T.Vector3(), n: new T.Vector3(), f: new T.Vector3() });
const hill = (items, o = {}) => cleanTrack({ pieces: [{ ...makePiece('straight', { len: 90, steep: 16, width: 16, ...o }), items }] });

test('levels are labelled by how long they take', () => {
  assert.deepEqual([0, 9.9, 10, 29.9, 30, 59.9, 60, 119, 120, 239, 240, 5000].map(lengthOf),
    ['Very short', 'Very short', 'Short', 'Short', 'Medium', 'Medium', 'Long', 'Long', 'Extra long', 'Extra long', 'Marathon', 'Marathon']);
  for (const track of TRACKS) {
    const sim = new SkierSim(buildCourse(track));
    sim.startRun();
    const bot = new Bot(sim);
    while (!sim.finished && sim.time < 120) sim.step(bot.think());
    const guess = estimate(track);
    assert.ok(Math.abs(guess / sim.time - 1) < 0.15, `${track.id}: ${guess} against ${sim.time}`);
    assert.equal(lengthOf(guess), lengthOf(sim.time));
  }
  const long = cleanTrack({ pieces: Array.from({ length: 120 }, () => makePiece('turn', { angle: 270, radius: 80 })) });
  assert.equal(lengthOf(estimate(long)), 'Marathon');
  assert.equal(lengthOf(estimate(cleanTrack({ pieces: [] }))), 'Very short');
  const climb = cleanTrack({ pieces: Array.from({ length: 4 }, () => makePiece('straight', { len: 120, steep: -15 })) });
  assert.ok(Number.isFinite(estimate(climb)) && estimate(climb) > 60);
});

test('bears from a code are tidied, and keep their paths', () => {
  const track = hill([['bear', 20, 2, 1.2, 12, 1, [[0, -5], [10, 'x'], [1e9, -99], 7]], ['bear', 30, 0, 'big', 900]]);
  assert.deepEqual(track.pieces[0].items, [['bear', 20, 2, 1.2, 12, 1, [[0, -5], [90, -20]]], ['bear', 30, 0, 1, 40, 0, []]]);
  assert.deepEqual(decodeTrack(encodeTrack(track)).pieces, track.pieces);
  assert.equal(hill(Array.from({ length: 50 }, () => ['bear', 20, 0])).pieces[0].items.length, MAX_BEARS);
  assert.equal(hill([['bear', 20, 0, 1, 5, 0, Array(99).fill([1, 1])]]).pieces[0].items[0][6].length, MAX_STOPS);
  assert.notEqual(trackKey({ ...track, id: 'a' }), trackKey({ ...hill([]), id: 'a' }));
});

test('a bear walks its path at its speed, on the snow, and never over a gap, a loop or the finish', () => {
  const track = cleanTrack({ pieces: [makePiece('jump'), { ...makePiece('straight', { len: 60, width: 14 }), items: [['bear', 30, 0, 1, 18, 1, [[-90, 20], [90, -20]]]] }, makePiece('loop')] });
  const course = buildCourse(track);
  const [bear] = course.bears;
  const run = course.samples[bear.i].run;
  let last = null;
  for (let time = 0; time < 60; time += DT) {
    const at = course.bearAt(bear, time, spot());
    const s = course.samples[Math.floor(at.s)];
    assert.ok(s.run === run && s.n.y > 0.55 && Math.abs(at.x) < s.w / 2);
    if (last) assert.ok(at.p.distanceTo(last.p) < 0.09, `jumped ${at.p.distanceTo(last.p)} at ${time}`);
    last = at;
  }
  const near = buildCourse(hill([['bear', 80, 0, 1, 40, 0, [[90, 0]]], ['bear', 2, 0, 1, 40, 0, [[-90, 0]]]]));
  for (const o of near.bears) assert.ok(o.path.every(({ s }) => s >= 7 && s < near.finish.i));
});

test('touching a bear ends the run, fast, slow or already down, unless you jump over it', () => {
  const course = buildCourse(hill([['bear', 60, 0, 1, 0]]));
  const at = course.bearAt(course.bears[0], 0, spot());
  const go = (speed, { up = 0, mode = 'ski', from = 5 } = {}) => {
    const sim = new SkierSim(course);
    sim.startRun();
    sim.reset({ p: at.p.clone().addScaledVector(at.f, from).addScaledVector(at.n, up), f: at.f.clone().negate(), n: at.n.clone() }, speed);
    Object.assign(sim, { mode, timer: 9 });
    if (up) Object.assign(sim, { grounded: false, air: 1 });
    const seen = [];
    for (let i = 0; i < 90; i++) { sim.step({}); seen.push(...sim.events); sim.events.length = 0; }
    return { sim, seen: seen.filter((e) => e.type === 'bear' || e.type === 'wipe') };
  };
  for (const [speed, more] of [[30], [6], [12, { mode: 'tumble', from: 2 }]]) {
    const { sim, seen } = go(speed, more);
    assert.equal(sim.mode, 'wiped');
    assert.deepEqual(seen.map((e) => e.type), ['wipe', 'bear'], `at ${speed}`);
    assert.equal(seen[0].cause, 'bear');
  }
  assert.equal(go(30, { up: 4 }).seen.some((e) => e.type === 'bear'), false);
  // One that is standing where you start is let off until you are clear of it.
  assert.equal(go(8, { from: 0.5 }).seen.length, 0);
});

test('a bear that walks into you gets you too', () => {
  const course = buildCourse(hill([['bear', 40, -6, 1, 20, 0, [[0, 12]]]], { steep: 0 }));
  const sim = new SkierSim(course);
  sim.startRun();
  sim.reset(course.spawnAt(56));
  for (let i = 0; i < 600 && sim.mode === 'ski'; i++) sim.step({});
  assert.equal(sim.mode, 'wiped');
});

test('the attack grabs the body, slams it about, throws it, and is gone after a restart', () => {
  const course = buildCourse(hill([['bear', 60, 0, 1.3, 9, 0, [[0, 3]]]]));
  const stage = { course, look: LOOKS.day, mountain: { height: () => -1e4 }, scene: new T.Scene(), camera: new T.PerspectiveCamera(), focus: new T.Vector3() };
  const seen = [];
  const race = new Race(stage, { onEvent: (e) => { if (e.type === 'maul') seen.push(e.what); if (e.type === 'bear') seen.push('bear'); } });
  let held = 0, far = 0;
  for (let i = 0; i < 120 * 12; i++) {
    race.update(DT, { up: true });
    if (!race.ragdoll) continue;
    for (const { p } of Object.values(race.ragdoll.pt)) assert.ok(Number.isFinite(p.x + p.y + p.z));
    if (!race.ragdoll.hold) continue;
    held++;
    far = Math.max(far, race.ragdoll.centre.distanceTo(race.bears.attacker.b.p));
  }
  assert.equal(seen[0], 'bear');
  assert.ok(seen.filter((e) => e === 'slam').length >= 2 && seen.at(-1) === 'throw', seen.join());
  assert.ok(held > 200 && far < 5, `${held} ${far}`);
  race.restart();
  assert.equal(race.bears.attacker, null);
});

test('the skier on the menu mostly gets past bears', () => {
  let past = 0;
  for (let k = 0; k < 10; k++) {
    const sim = new SkierSim(buildCourse(hill([['bear', 60, -5 + k, 1, 6 + k, 0, [[k - 5, 6]]]])));
    sim.startRun();
    const bot = new Bot(sim);
    while (!sim.finished && sim.mode !== 'wiped' && sim.time < 60) sim.step(bot.think());
    if (sim.finished) past++;
  }
  assert.ok(past >= 8, `${past} of 10`);
});
