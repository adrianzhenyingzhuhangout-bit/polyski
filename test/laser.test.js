import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import { buildCourse, Course } from '../src/course.js';
import { courseMesh } from '../src/course-mesh.js';
import { DT, SkierSim } from '../src/physics.js';
import { Race } from '../src/race.js';
import { LOOKS, Mountain } from '../src/scenery.js';
import { TRACKS } from '../src/tracks.js';

const stageFor = (track) => {
  const course = buildCourse(track), mountain = new Mountain(course), look = LOOKS.day;
  return { course, look, mountain, courseGroup: courseMesh(course, look, mountain.height), land: null, scene: new T.Scene(), camera: new T.PerspectiveCamera(62, 1.6, 0.1, 2000), focus: new T.Vector3() };
};
const riding = (track, events = []) => {
  const stage = stageFor(track), race = new Race(stage, { onEvent: (e) => events.push(e.type) });
  race.mount();
  assert.ok(race.arm(), 'the gun comes out');
  return { stage, race, events, course: stage.course };
};
// Every number the meshes of a course are drawn with
const drawn = (group) => { const all = []; group.traverse((m) => { if (m.isMesh) all.push([m.visible, m.geometry.attributes.position.array.slice(), m.geometry.attributes.color?.array.slice()]); }); return all; };
const woods = TRACKS.find((t) => t.name === 'Bear Woods');

test('the gun is for the snowmobile only, and a run with it never counts', () => {
  const race = new Race(stageFor(TRACKS[0]), { onEvent() {} });
  assert.equal(race.arm(), false);
  race.mount();
  assert.ok(race.arm());
  race.update(DT * 12, {});
  assert.ok(race.rode);
  race.mount();
  assert.equal(race.laser.on, false, 'and it goes away with it');
});

test('it shoots many times a second, at what is under the crosshair', () => {
  const { race, events, course } = riding(TRACKS[0]);
  const goal = course.samples[12];
  for (let i = 0; i < 120; i++) {
    race.update(DT, {});
    const at = goal.p.clone().project(race.stage.camera);
    race.laser.aim.set(at.x, at.y);
  }
  const shots = events.filter((e) => e === 'shot').length;
  assert.ok(shots >= 13 && shots <= 16, `${shots} shots in a second`);
  assert.ok(course.gone?.has(12), 'the track there is gone');
  assert.ok(!course.query(goal.p, Course.hit(), 0, -1, 1), 'and there is nothing to stand on');
});

test('a hole in the track takes what is on it along, and all of it is back after a restart', () => {
  const { race, course, stage } = riding(woods);
  race.update(DT, {});
  const before = drawn(stage.courseGroup);
  const d = new T.Vector3(0, 0, 1);
  for (let c = 0; c < course.samples.length - 3; c += 3) race.laser.blow(c, course.samples[c].p.clone(), d);
  race.laser.step();
  assert.equal(race.sim.mown.size, course.solids.length);
  assert.equal(race.laser.gates.size, course.gates.length + 1);
  assert.equal(race.sim.slain.size, course.bears.length);
  assert.ok(!course.barred);
  assert.notDeepEqual(drawn(stage.courseGroup), before);
  race.restart();
  assert.equal(course.gone, null);
  assert.ok(course.barred);
  assert.equal(race.sim.slain.size, 0);
  assert.deepEqual(drawn(stage.courseGroup), before);
  race.laser.blow(30, course.samples[30].p.clone(), d);
  race.remove();
  assert.equal(course.gone, null, 'leaving puts it back as well');
});

test('whoever goes over a hole falls through, and a bear that was shot bites nobody', () => {
  const course = buildCourse(woods), mountain = new Mountain(course);
  const drop = (gone) => {
    const sim = new SkierSim(course, mountain.height), a = course.samples[30];
    sim.reset({ p: course.stand(a, 0), f: a.t.clone(), n: a.n.clone() }, 2);
    course.gone = gone;
    for (let i = 0; i < 90; i++) sim.step({});
    course.gone = null;
    return sim;
  };
  assert.ok(drop(null).grounded);
  assert.ok(!drop(new Set([27, 28, 29, 30, 31, 32, 33, 34, 35])).grounded);
  const meet = (slain) => {
    const sim = new SkierSim(course, mountain.height), b = course.bearAt(course.bears[0], 0, { p: new T.Vector3(), n: new T.Vector3(), f: new T.Vector3() });
    const { t } = course.samples[course.bears[0].i];
    sim.reset({ p: b.p.clone().addScaledVector(t, -5), f: t.clone(), n: b.n.clone() }, 20);
    if (slain) sim.slain.add(0);
    for (let i = 0; i < 40; i++) sim.step({});
    return sim.events.some((e) => e.type === 'bear');
  };
  assert.ok(meet(false));
  assert.ok(!meet(true));
});

test('the camera comes in close rather than end up in or under the track', () => {
  const inside = (clear) => {
    let bad = 0;
    const hit = Course.hit();
    for (const name of ['Widowmaker', 'Over the Top']) {
      const stage = stageFor(TRACKS.find((t) => t.name === name)), { course } = stage;
      const race = new Race(stage, { onEvent() {} });
      if (!clear) race.clear = () => {};
      let seed = 5;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let k = 0; k < 14; k++) {
        const a = course.samples[5 + Math.floor(rnd() * (course.samples.length - 60))];
        race.restart();
        race.waiting = race.held = false;
        race.sim.reset({ p: course.stand(a, (rnd() - 0.5) * a.w * 0.7), f: a.t.clone(), n: a.n.clone() }, 8 + rnd() * 35);
        race.sim.startRun(99);
        let keys = {};
        for (let i = 0; i < 360; i++) {
          if (i % 25 === 0) keys = { up: rnd() < 0.6, left: rnd() < 0.3, right: rnd() < 0.3, down: rnd() < 0.15 };
          race.update(2 * DT, keys);
          if (i > 20 && course.query(stage.camera.position, hit, 0, -1.35, 0) && (hit.block || hit.h < 0)) bad++;
        }
      }
    }
    return bad;
  };
  assert.ok(inside(false) > 0, 'it would, left alone');
  assert.equal(inside(true), 0);
});
