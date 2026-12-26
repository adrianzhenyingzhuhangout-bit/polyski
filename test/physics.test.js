import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCourse } from '../src/course.js';
import { makePiece } from '../src/pieces.js';
import { SkierSim, DT } from '../src/physics.js';
import { Vector3 } from '../vendor/three.module.min.js';

const DEG = 180 / Math.PI;
const flat = () => buildCourse({ pieces: Array.from({ length: 6 }, () => makePiece('straight', { len: 120, steep: 0, width: 20 })) });
const hill = () => buildCourse({ pieces: Array.from({ length: 6 }, () => makePiece('straight', { len: 120, steep: 20, width: 20 })) });

function skier(course, speed, at = 40) {
  const sim = new SkierSim(course);
  sim.reset(course.spawnAt(at), speed);
  return sim;
}
const run = (sim, seconds, keys = {}) => { for (let t = 0; t < seconds; t += DT) sim.step(keys); return sim; };

test('a short press carves and keeps almost all speed', () => {
  const sim = run(skier(flat(), 25), 0.45, { right: true });
  const coast = run(skier(flat(), 25), 0.45);
  assert.ok(sim.v.x > 3, 'turned right');
  assert.equal(sim.brake, 0);
  assert.ok(coast.speed - sim.speed < 1.2, `lost ${(coast.speed - sim.speed).toFixed(2)} m/s`);
});

test('left mirrors right', () => {
  const a = run(skier(flat(), 25), 0.9, { right: true });
  const b = run(skier(flat(), 25), 0.9, { left: true });
  assert.ok(Math.abs(a.v.x + b.v.x) < 1e-6);
  assert.ok(Math.abs(a.speed - b.speed) < 1e-6);
});

test('holding past half a second slides: more sideways and faster braking the longer it is held', () => {
  const sim = skier(flat(), 28);
  sim.course.samples.forEach((s) => { s.w = 400; }); // room to slide
  sim.course = Object.assign(sim.course, { query: planeQuery(sim) });
  const log = [];
  for (let i = 0; i < 6; i++) {
    const before = sim.speed;
    run(sim, 0.3, { right: true });
    log.push({ lost: before - sim.speed, slip: sim.slip * DEG });
  }
  for (let i = 2; i < 5; i++) {
    assert.ok(log[i].slip > log[i - 1].slip, `slip grows: ${JSON.stringify(log)}`);
    assert.ok(log[i].lost > log[i - 1].lost, `braking grows: ${JSON.stringify(log)}`);
  }
  assert.ok(log[4].slip > 50, `ends well sideways: ${log[4].slip}`);
});

// An endless flat plane, so a slide is not cut short by the edge of the run.
function planeQuery(sim) {
  const y = sim.p.y;
  return (p, out) => {
    Object.assign(out, { i: 40, u: 0, x: 0, h: p.y - y, w: 400, wall: false, ice: false, guide: false });
    out.n.set(0, 1, 0); out.r.set(1, 0, 0); out.t.set(0, 0, -1); out.c.copy(p);
    return out.h > -1 && out.h < 3;
  };
}

test('up pushes from a standstill, then tucks for a higher top speed', () => {
  const push = run(skier(flat(), 0), 2, { up: true });
  assert.ok(push.speed > 5 && push.speed < 12, `pushed to ${push.speed}`);
  const tuck = run(skier(hill(), 25), 6, { up: true });
  const stand = run(skier(hill(), 25), 6);
  const back = run(skier(hill(), 25), 6, { down: true });
  assert.ok(tuck.speed > stand.speed + 1 && stand.speed > back.speed);
});

test('every arrow leans the skier, on the ground and in the air', () => {
  for (const air of [false, true]) {
    for (const [key, axis, sign] of [['up', 'leanF', 1], ['down', 'leanF', -1], ['right', 'leanS', 1], ['left', 'leanS', -1]]) {
      const sim = skier(flat(), 15);
      if (air) { sim.p.y += 30; run(sim, 0.1); assert.equal(sim.grounded, false); }
      run(sim, 0.4, { [key]: true });
      assert.ok(sim[axis] * sign > 0.7, `${key} ${air ? 'air' : 'ground'}`);
    }
  }
});

test('air control rotates the body but only weakly', () => {
  const pitch = (keys) => {
    const sim = skier(flat(), 20);
    sim.p.y += 60;
    run(sim, 1, keys);
    return Math.asin(sim.fwd(new Vector3()).y) * DEG;
  };
  const none = pitch({});
  const fwd = pitch({ up: true });
  const back = pitch({ down: true });
  assert.ok(fwd < none - 8 && back > none + 8, `${back} ${none} ${fwd}`);
  assert.ok(back - fwd < 60, 'a nudge, not a flip');
});

const drop = (height, tilt = 0) => {
  const sim = skier(flat(), 14);
  sim.p.y += height;
  sim.q.setFromAxisAngle(new Vector3(0, 0, 1), tilt / DEG);
  sim.air = 1;
  sim.grounded = false;
  const seen = [];
  for (let t = 0; t < 4 && !seen.some((e) => /land|crash|wipe/.test(e)); t += DT) {
    sim.step({});
    seen.push(...sim.events.map((e) => e.type));
    sim.events.length = 0;
  }
  return { sim, seen };
};

test('landings get worse with height and tilt', () => {
  assert.ok(drop(2).seen.includes('land'));
  assert.ok(drop(14).seen.includes('crash'), 'a big flat drop is a fall');
  assert.ok(drop(40).seen.includes('wipe'), 'a huge drop ends the run');
  assert.ok(drop(2.5, 80).seen.includes('crash'), 'landing on your side is a fall');
  assert.ok(drop(14, 100).seen.includes('wipe'), 'landing on your head from height ends the run');
});

test('a fall costs speed and time, then you get up', () => {
  const { sim } = drop(14);
  assert.equal(sim.mode, 'tumble');
  const { speed } = sim;
  assert.ok(speed < 8);
  run(sim, 1, { up: true });
  assert.notEqual(sim.mode, 'ski', 'no control while down');
  run(sim, 1.6);
  assert.equal(sim.mode, 'ski');
});

test('over a jump, leaning forward matches the landing and leaning back costs speed', () => {
  const course = buildCourse({ pieces: [makePiece('straight', { len: 60, steep: 24 }), makePiece('jump', { lip: 12, gap: 20, drop: 7, steep: 26 }), makePiece('straight', { len: 60, steep: 26 })] });
  const land = (keys) => {
    const sim = new SkierSim(course);
    while (sim.time < 20) {
      sim.step(sim.grounded ? {} : keys);
      const e = sim.events.find((x) => /crash|wipe/.test(x.type) || (x.type === 'land' && x.air > 0.6));
      if (e) return e;
      sim.events.length = 0;
    }
  };
  const [up, none, down] = [land({ up: true }), land({}), land({ down: true })];
  for (const e of [up, none]) assert.equal(e.type, 'land');
  assert.ok(up.rough < none.rough, `${up.rough} ${none.rough}`);
  assert.ok(down.type === 'crash' || down.rough > none.rough + 0.2);
  assert.notEqual(down.type, 'wipe', 'one held key on a medium jump never ends the run');
});

test('slopes are fast, and steeper is faster', () => {
  const after = (steep) => run(skier(buildCourse({ pieces: Array.from({ length: 4 }, () => makePiece('straight', { len: 120, steep, width: 20 })) }), 5), 4, {}).speed * 3.6;
  const [gentle, medium, steep] = [after(10), after(20), after(30)];
  assert.ok(medium > 95, `20 degrees for 4 s gave ${medium.toFixed(0)} km/h`);
  assert.ok(steep > medium + 25 && medium > gentle + 25, `${gentle} ${medium} ${steep}`);
});
