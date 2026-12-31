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

test('it shoots many times a second, at what is in the middle of the picture, where the snowmobile faces', () => {
  const { race, events, course, stage } = riding(TRACKS[0]);
  for (let i = 0; i < 120; i++) race.update(DT, { left: i > 20 });
  const shots = events.filter((e) => e === 'shot').length;
  assert.ok(shots >= 13 && shots <= 16, `${shots} shots in a second`);
  const look = stage.camera.getWorldDirection(new T.Vector3()), f = race.sim.fwd(new T.Vector3());
  look.y = f.y = 0;
  assert.ok(look.angleTo(f) < 0.12, 'it looks where the snowmobile does');
  race.laser.arm(false);
  // Pointed at the snow until it gives way
  const goal = course.samples[60];
  for (let i = 0; i < 3; i++) {
    stage.camera.position.copy(goal.p).addScaledVector(goal.n, 6).addScaledVector(goal.t, -3);
    stage.camera.lookAt(goal.p);
    stage.camera.updateMatrixWorld();
    race.p.copy(stage.camera.position);
    const at = race.laser.sight();
    assert.equal(at.kind, 'track');
    race.laser.strike(at);
  }
  assert.ok(course.gone?.size >= 3, 'the track there is gone');
  assert.ok(!course.query(course.samples[[...course.gone][1]].p, Course.hit(), 0, -1, 1), 'and there is nothing to stand on');
});

test('getting off with the booster on leaves none of it on the skis', () => {
  const race = new Race(stageFor(TRACKS[0]), { onEvent() {} });
  race.mount();
  for (let i = 0; i < 200; i++) race.update(DT, { boost: true });
  assert.ok(race.sim.boosted && race.boost.group.visible && !race.sim.grounded);
  race.mount();
  const up = race.sim.v.y;
  for (let i = 0; i < 30; i++) {
    race.update(DT, { boost: true });
    assert.ok(!race.sim.boosted && !race.sim.flying && !race.boost.group.visible);
  }
  assert.ok(race.sim.v.y < up - 1, 'and down it goes');
});

test('a missile takes out the nearest thing, but never the piece underneath', () => {
  const at = (sample) => {
    const { race, course, events } = riding(woods);
    race.laser.arm(false);
    const s = course.samples[sample];
    race.sim.reset({ p: course.stand(s, 0), f: s.t.clone(), n: s.n.clone() }, 0);
    race.sim.sled = true;
    race.waiting = false;
    race.update(DT, {});
    return { race, course, events, s };
  };
  const { race, course, events, s } = at(20);
  const goal = race.missiles.nearest();
  assert.ok(goal.kind !== 'piece' || goal.i !== s.piece);
  for (let i = 0; i < 60; i++) {
    race.launch();
    for (let k = 0; k < 900 && race.missiles.flying.length + race.missiles.breaking.length; k++) race.update(DT * 2, {});
  }
  assert.ok(events.filter((e) => e === 'missile').length > course.track.pieces.length - 2);
  assert.ok(race.rode);
  assert.equal(race.sim.mown.size, course.solids.length, 'everything goes in the end');
  assert.equal(race.sim.slain.size, course.bears.length);
  assert.equal(race.missiles.nearest(), null);
  assert.equal(race.launch(), false, 'and then there is nothing to shoot at');
  assert.ok(race.sim.grounded && race.sim.mode === 'ski', 'you are still standing');
  const left = course.samples.filter((o, i) => course.samples[i + 1]?.run === o.run && !course.gone.has(i));
  assert.ok(left.length && left.every((o) => o.piece === s.piece), 'on the only piece there is');
  race.launch();
  race.restart();
  assert.equal(course.gone, null);
  assert.equal(race.missiles.flying.length + race.missiles.breaking.length, 0);
  // From the middle of a piece with nothing about, the next one goes as a whole
  const two = at(20);
  two.race.sim.mown = new Set(two.course.solids.keys());
  two.race.sim.slain = new Set(two.course.bears.keys());
  const next = two.race.missiles.nearest();
  assert.equal(next.kind, 'piece');
  two.race.launch();
  for (let k = 0; k < 400; k++) two.race.update(DT * 2, {});
  const own = two.course.samples.map((o, i) => [o, i]).filter(([o, i]) => o.piece === next.i && two.course.samples[i + 1]?.run === o.run);
  assert.ok(own.length > 5 && own.every(([, i]) => two.course.gone.has(i)));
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
