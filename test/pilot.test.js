import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMUNITY } from '../src/community.js';
import { TRACKS } from '../src/tracks.js';
import { buildCourse } from '../src/course.js';
import { cleanTrack, decodeTrack, makePiece } from '../src/pieces.js';
import { DT, SkierSim } from '../src/physics.js';
import { Pilot } from '../src/pilot.js';
import { Race } from '../src/race.js';
import { Tape } from '../src/replay.js';
import { Bot } from '../src/bot.js';
import { Timer } from '../src/length.js';
import { LOOKS, Mountain } from '../src/scenery.js';
import * as T from '../vendor/three.module.min.js';

// The plain bot falls on nearly all of these.
const HARD = [
  'POLYSKI1.eyJuYW1lIjoiSGFyZCA0NTI5IiwidGhlbWUiOiJkYXkiLCJwaWVjZXMiOlt7InR5cGUiOiJzdHJhaWdodCIsImxlbiI6NTAsInN0ZWVwIjoyMn0seyJ0eXBlIjoibG9vcCIsImRpciI6LTEsInJhZGl1cyI6OSwic3RlZXAiOjEzfSx7InR5cGUiOiJ0dXJuIiwiZGlyIjotMSwiYW5nbGUiOjYzLCJyYWRpdXMiOjYxLCJiYW5rIjo0Mywic3RlZXAiOjIxLCJ3aWR0aCI6MTAsIml0ZW1zIjpbWyJjb25lIiw5LDMuMTFdLFsiYmVhciIsMTcsMS4zMiwxLDE2LDAsW1szLDNdXV0sWyJ0cmVlIiwzNiwtMS4yLDAuOV1dfSx7InR5cGUiOiJjaGVja3BvaW50Iiwic3RlZXAiOjEwLCJ3aWR0aCI6OX0seyJ0eXBlIjoic3RyYWlnaHQiLCJsZW4iOjMyLCJzdGVlcCI6MjYsIndpZHRoIjoxNCwid2FsbHMiOnRydWV9LHsidHlwZSI6Imp1bXAiLCJsaXAiOjEsImdhcCI6MjgsImRyb3AiOjgsInN0ZWVwIjoxNywid2lkdGgiOjE2fSx7InR5cGUiOiJjaGVja3BvaW50Iiwic3RlZXAiOjEyLCJ3aWR0aCI6MTN9LHsidHlwZSI6ImNoZWNrcG9pbnQiLCJzdGVlcCI6MTMsIndpZHRoIjoxNH1dfQ',
  'POLYSKI1.eyJuYW1lIjoiSGFyZCA0NTI4IiwidGhlbWUiOiJkYXkiLCJwaWVjZXMiOlt7InR5cGUiOiJzdHJhaWdodCIsImxlbiI6NTAsInN0ZWVwIjoyMn0seyJ0eXBlIjoic3RyYWlnaHQiLCJsZW4iOjg3LCJzdGVlcCI6OX0seyJ0eXBlIjoidHVybiIsImRpciI6LTEsImFuZ2xlIjoxODcsInJhZGl1cyI6NDYsImJhbmsiOjIxLCJzdGVlcCI6MjAsIndpZHRoIjoxNiwid2FsbHMiOmZhbHNlLCJpdGVtcyI6W1sicm9jayIsNDYsMS42NywwLjk1XSxbImJlYXIiLDEzNywtNi4zNCwxLDE2LDAsW1stMywzXV1dXX0seyJ0eXBlIjoidHVybiIsImFuZ2xlIjo2OCwicmFkaXVzIjo2MywiYmFuayI6Nywic3RlZXAiOjExLCJ3aWR0aCI6OSwiaWNlIjp0cnVlLCJpdGVtcyI6W1sicm9jayIsNjEsLTEuNjYsMC42N10sWyJ0cmVlIiwxMSwzLjA5LDAuOV1dfSx7InR5cGUiOiJzdHJhaWdodCIsImxlbiI6OTAsInN0ZWVwIjoxNiwid2lkdGgiOjE1LCJ3YWxscyI6dHJ1ZSwiaXRlbXMiOltbInRyZWUiLDEyLC0wLjg5LDAuOV0sWyJjb25lIiw4MSwtNi4yN10sWyJiZWFyIiw1OCw1LjM3LDEsMTMsMCxbWzgsLTZdXV0sWyJyYW1wIiw3OCwtMi43MSwyLjEsMTIuNDcsNi43LDAsMF0sWyJyb2NrIiwxOCwzLjI2LDEuMzldXX0seyJ0eXBlIjoic3RyYWlnaHQiLCJsZW4iOjc2LCJzdGVlcCI6MjYsIndpZHRoIjoxMSwid2FsbHMiOnRydWV9LHsidHlwZSI6InR1cm4iLCJkaXIiOi0xLCJhbmdsZSI6MTI0LCJyYWRpdXMiOjI3LCJiYW5rIjoxMiwic3RlZXAiOjgsIndpZHRoIjoxNSwid2FsbHMiOmZhbHNlfSx7InR5cGUiOiJ0dXJuIiwiYW5nbGUiOjE4MCwicmFkaXVzIjo1MiwiYmFuayI6MjgsInN0ZWVwIjoxOCwid2lkdGgiOjEwLCJ3YWxscyI6ZmFsc2UsIml0ZW1zIjpbWyJiZWFyIiwxNDcsMy4zNiwxLDQsMCxbWy02LDNdXV0sWyJjb25lIiwzNywtMC42N10sWyJjb25lIiwxMjgsLTAuMDldLFsicm9jayIsMTUsMS45NSwwLjY0XV19LHsidHlwZSI6InN0cmFpZ2h0IiwibGVuIjo1Nywic3RlZXAiOjd9XX0',
  'POLYSKI1.eyJuYW1lIjoiSGFyZCA1NTAxIiwidGhlbWUiOiJkYXkiLCJwaWVjZXMiOlt7InR5cGUiOiJzdHJhaWdodCIsImxlbiI6NTAsInN0ZWVwIjoyMn0seyJ0eXBlIjoibG9vcCIsInJhZGl1cyI6OSwic3RlZXAiOjEzfSx7InR5cGUiOiJzdHJhaWdodCIsImxlbiI6NzEsInN0ZWVwIjoxMiwid2lkdGgiOjE1fSx7InR5cGUiOiJ0dXJuIiwiZGlyIjotMSwiYW5nbGUiOjM3LCJyYWRpdXMiOjM4LCJiYW5rIjozMywic3RlZXAiOjExLCJ3aWR0aCI6MTMsIndhbGxzIjpmYWxzZSwiaXRlbXMiOltbImNvbmUiLDE3LDEuNjZdLFsiY29uZSIsMTAsMS4wNF1dfSx7InR5cGUiOiJ0dXJuIiwiYW5nbGUiOjEyNywicmFkaXVzIjozOSwiYmFuayI6MzgsInN0ZWVwIjoxNiwid2lkdGgiOjE0fSx7InR5cGUiOiJzdHJhaWdodCIsImxlbiI6NTksInN0ZWVwIjoyMiwid2lkdGgiOjExLCJ3YWxscyI6dHJ1ZSwiaXRlbXMiOltbInRyZWUiLDI3LDMuOTgsMC45XSxbImNvbmUiLDI3LDIuODddXX0seyJ0eXBlIjoic3RyYWlnaHQiLCJsZW4iOjc0LCJzdGVlcCI6MzIsIml0ZW1zIjpbWyJjb25lIiw1NiwtMi45OF0sWyJjb25lIiwxOSwzLjE1XSxbInRyZWUiLDI0LC0zLjY1LDAuOV0sWyJjb25lIiwyMCwzLjUxXV19LHsidHlwZSI6InR1cm4iLCJhbmdsZSI6ODgsInJhZGl1cyI6NjMsImJhbmsiOjMwLCJzdGVlcCI6MjAsIndpZHRoIjoxM30seyJ0eXBlIjoiY2hlY2twb2ludCIsInN0ZWVwIjoxMCwid2lkdGgiOjE1fSx7InR5cGUiOiJ0dXJuIiwiZGlyIjotMSwiYW5nbGUiOjEyMywicmFkaXVzIjo0MywiYmFuayI6Nywid2lkdGgiOjgsIml0ZW1zIjpbWyJjb25lIiw3NywtMS4yNl0sWyJjb25lIiw2NiwtMS45M10sWyJjb25lIiw2OSwtMC44M10sWyJiZWFyIiw0MCwtMC43OSwxLDE0LDAsW1stMiwwXV1dLFsiY29uZSIsMTcsMC41NF1dfSx7InR5cGUiOiJqdW1wIiwibGlwIjo5LCJnYXAiOjE2LCJkcm9wIjo1LCJzdGVlcCI6MzEsIndpZHRoIjoxMX0seyJ0eXBlIjoiYnVtcHMiLCJjb3VudCI6MiwiaGVpZ2h0IjowLjYzMjc1Mjc4NDgyMjQ4NjgsInN0ZWVwIjoxMSwid2lkdGgiOjEzfSx7InR5cGUiOiJzdHJhaWdodCIsImxlbiI6NDQsInN0ZWVwIjoxMCwid2lkdGgiOjExLCJ3YWxscyI6dHJ1ZX0seyJ0eXBlIjoidHVybiIsImFuZ2xlIjoxMDAsInJhZGl1cyI6MzQsImJhbmsiOjM3LCJzdGVlcCI6MTksIndpZHRoIjoxNSwiaXRlbXMiOltbInNpZ24iLDQzLC02LjE5LDEsMCwiIl0sWyJjb25lIiw1MCw1LjMyXSxbInJvY2siLDM0LDAuNywwLjk0XSxbInNpZ24iLDMxLDUuNzYsMSwwLCIiXSxbInJvY2siLDI3LDIuOSwxLjA4XV19XX0',
  'POLYSKI1.eyJuYW1lIjoiSGFyZCA2NTA3IiwidGhlbWUiOiJkYXkiLCJwaWVjZXMiOlt7InR5cGUiOiJzdHJhaWdodCIsImxlbiI6NTAsInN0ZWVwIjoyMn0seyJ0eXBlIjoidHVybiIsImRpciI6LTEsImFuZ2xlIjo2MiwicmFkaXVzIjo0NSwiYmFuayI6MzMsInN0ZWVwIjoxMywid2lkdGgiOjExLCJ3YWxscyI6ZmFsc2UsIml0ZW1zIjpbWyJyb2NrIiwyMSwtNC4wNywwLjc5XSxbImNvbmUiLDMxLDMuNTRdXX0seyJ0eXBlIjoic3RyYWlnaHQiLCJsZW4iOjUxLCJzdGVlcCI6MTMsIml0ZW1zIjpbWyJjb25lIiwyMiwxLjgyXSxbInNpZ24iLDMxLC00LjE2LDEsMCwiIl0sWyJyYW1wIiwzMywtMC41MiwxLjk2LDEyLjYxLDQuNTYsMCwwXSxbInJvY2siLDQ1LC0yLjE5LDEuMjhdXX0seyJ0eXBlIjoic3RyYWlnaHQiLCJsZW4iOjg3LCJzdGVlcCI6MjUsIndpZHRoIjoxNCwid2FsbHMiOnRydWUsIml0ZW1zIjpbWyJyYW1wIiwzMiwtMS45NywyLjQ1LDEwLjA2LDgsMCwwXSxbInNpZ24iLDIzLC00LjY2LDEsMCwiIl0sWyJyYW1wIiw3OSwtMC4zNiwyLjI5LDguNjksNy40LDAsMF1dfSx7InR5cGUiOiJzdHJhaWdodCIsImxlbiI6NzksInN0ZWVwIjoxMiwid2lkdGgiOjksIml0ZW1zIjpbWyJyb2NrIiw3MiwxLjE5LDEuMzRdLFsiY29uZSIsNDYsMl1dfSx7InR5cGUiOiJzdHJhaWdodCIsImxlbiI6NDQsInN0ZWVwIjo4LCJ3aWR0aCI6MTQsIndhbGxzIjp0cnVlLCJpdGVtcyI6W1siYmVhciIsMTIsMy4yOCwxLDcsMCxbWy01LDNdXV0sWyJyb2NrIiwzNCwzLjM4LDEuMV0sWyJyb2NrIiwzNiwtMS40OCwwLjddLFsiY29uZSIsMTIsLTUuODddLFsidHJlZSIsMTMsMC45MywwLjldXX0seyJ0eXBlIjoidHVybiIsImFuZ2xlIjo4NywicmFkaXVzIjozMSwiYmFuayI6MTYsInN0ZWVwIjoxOSwid2lkdGgiOjE0fSx7InR5cGUiOiJjaGVja3BvaW50Iiwic3RlZXAiOjE0fV19',
].map(decodeTrack);

const FEW = { tries: [{ pace: 0.92, back: 20, steps: 60000 }, { pace: 0.75, back: 40, steps: 60000 }] };

function plan(track, options) {
  const course = buildCourse(track);
  const sim = new SkierSim(course, new Mountain(course).height);
  sim.startRun();
  const pilot = new Pilot(sim, { known: track.run, ...options });
  while (!pilot.done) pilot.work(50);
  return { pilot, sim };
}

test('a plan gets down runs the plain bot falls on, and playing its keys gives the same run', () => {
  let beaten = 0;
  for (const track of [...HARD, ...TRACKS]) {
    const { name } = track;
    const { pilot, sim } = plan(track);
    const plain = sim.clone();
    const bot = new Bot(plain, { pace: 0.92 });
    for (let i = 0; i < 120 * 90 && !plain.finished && plain.mode !== 'wiped'; i++) plain.step(bot.think());
    if (HARD.includes(track) && !plain.finished) beaten++;
    assert.ok(pilot.made, `${name} has no plan`);
    for (const code of pilot.codes) sim.step(Tape.keys(code));
    assert.ok(sim.finished, name);
    assert.equal(pilot.time, sim.time);
  }
  assert.ok(beaten >= 3, `${beaten} too hard for the plain bot`);
});

test('the planned run holds back only where it has to', () => {
  for (const track of TRACKS.filter((t) => !t.run)) {
    const { pilot, sim } = plan(track);
    let braking = 0;
    for (const code of pilot.codes) {
      const keys = Tape.keys(code);
      sim.step(keys);
      if (sim.grounded && (keys.down || sim.brake > 0.15)) braking += DT;
    }
    assert.ok(braking < 3, `${track.name}: ${braking} s`);
  }
  // Too tight to take flat out: slows down for that, and not before or after
  const track = cleanTrack({ pieces: [makePiece('straight', { len: 120, steep: 25 }), makePiece('straight', { len: 120, steep: 20 }), makePiece('turn', { angle: 170, radius: 14, bank: 0, walls: false, width: 6 }), makePiece('straight', { len: 120, steep: 20 })] });
  const { pilot, sim } = plan(track);
  const { samples } = sim.course;
  const bend = samples.findIndex((s) => s.piece === 2), top = { before: 0, bend: 0, after: 0 };
  assert.ok(pilot.made);
  let first = null;
  for (const code of pilot.codes) {
    const keys = Tape.keys(code), { piece } = samples[sim.sample];
    sim.step(keys);
    const v = sim.speed;
    if (piece === 2) top.bend = Math.max(top.bend, v); else if (sim.sample < bend) top.before = Math.max(top.before, v); else top.after = Math.max(top.after, v);
    if (sim.grounded && (keys.down || sim.brake > 0.15)) first ??= sim.sample;
  }
  assert.ok(first > bend - 110, `brakes ${bend - first} m ahead`);
  assert.ok(top.before > 28 && top.after > 24, JSON.stringify(top));
});

test('the hardest levels come with a finished run, and one that no longer works is planned again', () => {
  const hard = TRACKS.filter((t) => t.run);
  assert.ok(hard.some((t) => t.grade === 'single') && hard.some((t) => t.grade === 'double'));
  for (const track of hard) {
    assert.ok(Tape.valid(track.run), track.name);
    const { pilot } = plan(track);
    assert.ok(pilot.made && pilot.spent < 120 * 90, `${track.name} planned for ${pilot.spent} steps`);
  }
  const stale = plan({ ...TRACKS[0], run: [1, 200, 4, 300] }).pilot, fresh = plan(TRACKS[0]).pilot;
  assert.ok(stale.made);
  assert.equal(stale.time, fresh.time);
});

test('a copy of the simulation shares nothing with the original', () => {
  const { sim } = plan(TRACKS[0]);
  const copy = sim.clone();
  const before = JSON.stringify([sim.p, sim.v, sim.q, sim.time, sim.hit, [...sim.down], sim.splits]);
  for (let i = 0; i < 600; i++) copy.step({ up: true, left: i % 90 < 30 });
  assert.equal(JSON.stringify([sim.p, sim.v, sim.q, sim.time, sim.hit, [...sim.down], sim.splits]), before);
});

test('the skier on the menu follows the plan to the finish, lap after lap', () => {
  for (const track of [HARD[0], HARD[1], TRACKS[3]]) {
    const course = buildCourse(track);
    const stage = { course, look: LOOKS.day, mountain: new Mountain(course), scene: new T.Scene(), camera: new T.PerspectiveCamera(), focus: new T.Vector3() };
    let ends = 0;
    const race = new Race(stage, { bot: true, onEvent: (e) => { if (e.type === 'finish') ends++; } });
    for (let lap = 1; lap <= 2; lap++) {
      for (let i = 0; i < 60 * 120 && ends < lap; i++) race.update(1 / 60, {});
      assert.equal(ends, lap);
      race.restart();
    }
  }
});

test('a level that cannot be done ends the plan instead of planning forever', () => {
  const { pilot } = plan(cleanTrack({ pieces: [makePiece('straight', { len: 20, steep: -15 }), makePiece('jump', { gap: 60, lip: 0 }), makePiece('straight')] }), FEW);
  assert.equal(pilot.made, false);
  assert.equal(pilot.time, null);
  assert.ok(pilot.codes.length > 60, 'what there is can still be watched');
});

test('levels are timed by a whole run, changed ones again, and impossible ones have no time', () => {
  const seen = [];
  const timer = new Timer((t) => seen.push(t.name), FEW);
  const cannot = cleanTrack({ name: 'No', pieces: [makePiece('straight', { len: 20, steep: -15 }), makePiece('jump', { gap: 60, lip: 0 }), makePiece('straight')] });
  const all = [HARD[0], TRACKS[0], cannot];
  timer.want(all);
  assert.equal(timer.of(all[0]), undefined);
  for (let i = 0; i < 4000 && timer.of(cannot) === undefined; i++) timer.work(20);
  assert.deepEqual(seen, all.map((t) => t.name));
  assert.equal(timer.of(cannot), null);
  for (const t of all.slice(0, 2)) assert.equal(timer.of(t), plan(t, FEW).pilot.time);
  // Very short and very long ones, and a climb
  const times = [[], Array.from({ length: 60 }, () => makePiece('turn', { angle: 270, radius: 80 })), Array.from({ length: 4 }, () => makePiece('straight', { len: 120, steep: -15 }))]
    .map((pieces) => plan(cleanTrack({ pieces }), FEW).pilot.time);
  assert.ok(times[0] < 10 && times[1] > 240 && times[2] > 60, times.join());
  const longer = cleanTrack({ ...TRACKS[0], pieces: [...TRACKS[0].pieces, makePiece('straight')] });
  assert.equal(timer.of(longer), undefined);
});

test('narrow tracks can be skied, and what stands on them stays on', () => {
  const thin = { width: 3 };
  const track = cleanTrack({ pieces: [makePiece('straight', { ...thin, len: 60 }), makePiece('turn', { ...thin, angle: 60, radius: 60, bank: 20 }), makePiece('jump', { ...thin, gap: 12, drop: 8 }), makePiece('bumps', { ...thin, height: 0.5 }), makePiece('checkpoint', thin), makePiece('loop', thin),
    { ...makePiece('straight', thin), items: [['rock', 20, 9, 2], ['ramp', 25, 0, 1, 8, 8, 40, 0], ['bear', 10, 0, 1, 9, 0, [[5, 9]]]] }] });
  assert.ok(track.pieces.every((p) => p.width === 3));
  const course = buildCourse(track);
  for (const o of [...course.cones, ...course.solids]) assert.ok(Math.abs(o.x) <= 1.5);
  for (const o of course.bears) for (const q of o.path) assert.ok(Math.abs(q.x) <= 0.71);
  assert.ok(plan(cleanTrack({ pieces: track.pieces.slice(0, 6) })).pilot.made);
});

test('a test run starts from a piece at the speed that was asked for, also after a restart', () => {
  const course = buildCourse(TRACKS[0]);
  const stage = { course, look: LOOKS.day, mountain: new Mountain(course), scene: new T.Scene(), camera: new T.PerspectiveCamera(), focus: new T.Vector3() };
  for (const [piece, speed] of [[2, 0], [2, 40], [null, 0]]) {
    const race = new Race(stage, { startPiece: piece, startSpeed: speed || 0 });
    for (let k = 0; k < 2; k++) { assert.ok(Math.abs(race.sim.speed - (piece === null ? 0 : speed)) < 1e-6); race.restart(); }
  }
});

test('the ground stays under steep courses without spikes in it', () => {
  const steep = (n, make) => cleanTrack({ pieces: Array.from({ length: n }, make).flat() });
  for (const track of [steep(8, () => makePiece('straight', { len: 90, steep: 40, width: 20 })),
    steep(6, (_, i) => [makePiece('straight', { len: 70, steep: 38 }), makePiece('turn', { dir: i % 2 ? 1 : -1, angle: 150, radius: 30, steep: 30, bank: 45, width: 20 })]), ...HARD, ...TRACKS]) {
    const course = buildCourse(track);
    const m = new Mountain(course);
    for (const s of course.samples) {
      for (const x of [-1, -0.5, 0, 0.5, 1]) {
        const p = s.p.clone().addScaledVector(s.r, x * (s.w / 2 + 1));
        assert.ok(p.y - m.height(p.x, p.z) > 3, `${track.name}: ${p.y - m.height(p.x, p.z)}`);
      }
    }
    for (let i = 0; i < m.h.length - m.nx - 1; i++) {
      if (i % m.nx < m.nx - 1) assert.ok(Math.abs(m.h[i] - m.h[i + 1]) < m.cell * 1.75 && Math.abs(m.h[i] - m.h[i + m.nx]) < m.cell * 1.75);
    }
  }
});

test('no hill, tree or boulder comes between the two sides of a jump', () => {
  const jumps = (gap, drop, lip, dir) => cleanTrack({ pieces: [makePiece('straight', { len: 60, steep: 30 }), makePiece('jump', { gap, drop, lip }),
    makePiece('turn', { dir, angle: 160, radius: 30, steep: 12 }), makePiece('jump', { gap, drop, lip, width: 20 }), makePiece('straight')] });
  const made = [];
  for (const gap of [10, 35, 60]) for (const drop of [2, 20, 40]) for (const lip of [-10, 18]) for (const dir of [-1, 1]) made.push(jumps(gap, drop, lip, dir));
  for (const track of [...made, ...TRACKS, ...COMMUNITY]) {
    const course = buildCourse(track), m = new Mountain(course);
    for (let i = 1; i < course.runs.length; i++) {
      const a = course.samples[course.runs[i - 1].last], b = course.samples[course.runs[i].first];
      for (let k = 0; k <= 20; k++) {
        for (const x of [-1, -0.5, 0, 0.5, 1]) {
          const p = a.p.clone().lerp(b.p, k / 20).addScaledVector(a.r, x * (a.w / 2 + 6));
          assert.ok(p.y - m.height(p.x, p.z) > 4, `${track.name} at ${k / 20}: ${p.y - m.height(p.x, p.z)}`);
          assert.ok(m.sample(m.d, p.x, p.z) < 19, `${track.name}: trees could grow there`);
        }
      }
    }
  }
});
