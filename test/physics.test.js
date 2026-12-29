import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCourse, Course, BOARD, CAP, EDGE, WALL_W } from '../src/course.js';
import { courseMesh } from '../src/course-mesh.js';
import { cleanTrack, makePiece, SNOW, packMoguls, unpackMoguls } from '../src/pieces.js';
import { SkierSim, DT, TUNE } from '../src/physics.js';
import { Cones } from '../src/cones.js';
import { Ragdoll, Skier } from '../src/skier.js';
import { LOOKS } from '../src/scenery.js';
import { Quaternion, Vector3 } from '../vendor/three.module.min.js';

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

test('air control tips and rolls you well over in a long jump, slows when let go, and does nothing in a tiny hop', () => {
  const turned = (time, keys, after = 0) => {
    const sim = skier(flat(), 20);
    sim.p.y += 60;
    let angle = 0;
    for (let t = 0; t < time + after; t += DT) { sim.step(t < time ? keys : {}); if (!sim.grounded) angle += sim.w.length() * DT * DEG; }
    return { angle, spin: sim.w.length() };
  };
  for (const key of ['up', 'down', 'right']) {
    const { angle } = turned(1.5, { [key]: true });
    assert.ok(angle > 75 && angle < 145, `${key} ${angle}`);
  }
  assert.ok(turned(1.6, {}).angle < 40);
  assert.ok(turned(0.25, { right: true }).angle < 25, `${turned(0.25, { right: true }).angle}`);
  assert.ok(turned(1, { right: true }, 1).spin < turned(1, { right: true }).spin * 0.35);
});

const drop = (height, tilt = 0, axis = [0, 0, 1]) => {
  const sim = skier(flat(), 14);
  sim.p.y += height;
  sim.q.setFromAxisAngle(new Vector3(...axis), tilt / DEG);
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
  assert.ok(drop(2.5, 110).seen.includes('crash'), 'landing on your back is a fall');
  assert.ok(drop(14, 110).seen.includes('wipe'), 'landing on your head from height ends the run');
});

test('coming down askew costs speed, but is no fall', () => {
  const clean = drop(4).sim.speed;
  for (const axis of [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0]]) { // to either side, back and forward
    let before = clean;
    for (const tilt of [30, 55, 75, 90]) {
      const { sim, seen } = drop(4, tilt, axis);
      assert.ok(seen.includes('land') && sim.mode === 'ski', `${tilt} about ${axis}: ${seen}`);
      assert.ok(sim.speed < before + 0.01, `${tilt}: ${sim.speed}`);
      before = sim.speed;
      run(sim, 1);
      assert.ok(sim.mode === 'ski' && sim.grounded && sim.up(new Vector3()).y > 0.99);
    }
    assert.ok(before < clean * 0.75);
  }
  for (const turned of [60, 90, 180]) {
    const { sim, seen } = drop(4, turned, [0, 1, 0]);
    assert.ok(seen.includes('land') && !seen.includes('crash'), `turned ${turned}`);
    assert.equal(run(sim, 1.5).mode, 'ski');
  }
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
  const land = (keys, held = 0.35) => {
    const sim = new SkierSim(course);
    while (sim.time < 20) {
      sim.step(sim.grounded || sim.air > held ? {} : keys);
      const e = sim.events.find((x) => /crash|wipe/.test(x.type) || (x.type === 'land' && x.air > 0.6));
      if (e) return e;
      sim.events.length = 0;
    }
  };
  const [up, none, down] = [land({ up: true }), land({}), land({ down: true })];
  for (const e of [up, none]) assert.equal(e.type, 'land');
  assert.ok(up.rough < none.rough, `${up.rough} ${none.rough}`);
  assert.ok(down.type === 'crash' || down.rough > none.rough + 0.2);
  assert.notEqual(down.type, 'wipe', 'a short press on a medium jump never ends the run');
});

test('slopes are fast, and steeper is faster', () => {
  const after = (steep) => run(skier(buildCourse({ pieces: Array.from({ length: 4 }, () => makePiece('straight', { len: 120, steep, width: 20 })) }), 5), 4, {}).speed * 3.6;
  const [gentle, medium, steep] = [after(10), after(20), after(30)];
  assert.ok(medium > 95, `20 degrees for 4 s gave ${medium.toFixed(0)} km/h`);
  assert.ok(steep > medium + 25 && medium > gentle + 25, `${gentle} ${medium} ${steep}`);
});

test('climbing costs much more speed than the height alone', () => {
  const up = buildCourse({ pieces: Array.from({ length: 4 }, () => makePiece('straight', { len: 120, steep: -10, width: 20 })) });
  const sim = skier(up, 30);
  const { y } = sim.p;
  run(sim, 2);
  const heightOnly = Math.sqrt(900 - 2 * 20 * (sim.p.y - y));
  assert.ok(sim.speed < heightOnly - 6, `${sim.speed} against ${heightOnly}`);
});

test('ice barely lets you turn or brake', () => {
  const lane = (ice) => buildCourse({ pieces: Array.from({ length: 4 }, () => makePiece('straight', { len: 120, steep: 0, width: 20, ice })) });
  const snow = run(skier(lane(false), 25), 0.8, { right: true });
  const ice = run(skier(lane(true), 25), 0.8, { right: true });
  assert.ok(ice.v.x < snow.v.x * 0.25, `${ice.v.x} ${snow.v.x}`);
  assert.ok(ice.speed > snow.speed);
});

const obstacle = (type, key, speed) => {
  const course = buildCourse({ pieces: cleanTrack({ pieces: [makePiece('straight', { steep: 0 }), { type, steep: 0 }, makePiece('straight', { steep: 0 })] }).pieces });
  const o = course[key][0];
  const sim = new SkierSim(course);
  sim.startRun();
  sim.reset({ p: o.p.clone().addScaledVector(o.t, -6), f: o.t.clone(), n: o.n.clone() }, speed);
  const seen = [];
  for (let t = 0; t < 1; t += DT) { sim.step({}); seen.push(...sim.events.map((e) => e.type)); sim.events.length = 0; }
  return { sim, seen };
};

test('cones fall over and slow you a little; rocks knock you down, or worse at speed', () => {
  const cone = obstacle('slalom', 'cones', 25);
  assert.equal(cone.seen.filter((e) => e === 'cone').length, 1);
  assert.equal(cone.sim.mode, 'ski');
  assert.ok(cone.sim.speed > 20);
  const rock = obstacle('rocks', 'rocks', 18);
  assert.ok(rock.seen.includes('crash') && !rock.seen.includes('wipe'));
  assert.ok(obstacle('rocks', 'rocks', 45).seen.includes('wipe'));
});

test('running into a rock slowly only costs speed', () => {
  for (const speed of [7, 9, 11]) {
    const { sim, seen } = obstacle('rocks', 'rocks', speed);
    assert.ok(seen.includes('rock') && !seen.includes('crash') && !seen.includes('wipe'), `at ${speed}: ${seen}`);
    assert.equal(sim.mode, 'ski');
    assert.ok(sim.speed < speed * 0.6, `${speed} to ${sim.speed}`);
  }
});

test('there is always a way through the rocks and cones', () => {
  for (const type of ['rocks', 'slalom']) {
    for (const width of [8, 12, 16, 20]) {
      const c = buildCourse(cleanTrack({ pieces: [makePiece('straight'), { type, count: 10, width }] }));
      for (const lane of c.lanes) {
        assert.ok(Math.abs(lane.x) < width / 2 - 1);
        for (const o of [...c.rocks, ...c.cones]) if (o.i === lane.i) assert.ok(Math.abs(o.x - lane.x) > (o.r ?? 0.3) + 0.7, `${type} ${width}`);
      }
    }
  }
});

test('knocked cones fly, take neighbours with them, and come to rest', () => {
  const course = buildCourse(cleanTrack({ pieces: [makePiece('straight', { steep: 15 }), { type: 'slalom', steep: 15 }, makePiece('straight', { len: 120, steep: 15, width: 14 })] }));
  const cones = new Cones(course, LOOKS.day, () => -1e4);
  cones.knock(0, course.cones[0].t.clone().multiplyScalar(30), 1);
  let steps = 0;
  while (cones.list.some((c) => c.q) && steps < 120 * 12) { cones.step(null); steps++; }
  assert.ok(steps < 120 * 12, 'still moving after 12 s');
  const far = cones.list[0].p[0].distanceTo(cones.list[0].home);
  assert.ok(far > 5 && far < 60, `moved ${far}`);
});

test('walks below 15 km/h with extra push, on the level and uphill, and stands still with nothing held', () => {
  const sim = skier(flat(), 0);
  sim.step({ up: true });
  sim.step({ up: true });
  assert.ok(sim.walking);
  const gain = (v) => { const s = skier(flat(), v); run(s, 0.05); const from = s.speed; s.step({ up: true }); return (s.speed - from) / DT; };
  assert.ok(gain(2) > gain(5) * 1.8, `${gain(2)} against ${gain(5)}`);
  run(sim, 1, { up: true });
  assert.ok(!sim.walking && sim.speed > 15 / 3.6);
  assert.ok(!run(skier(flat(), 0), 0.5).walking);

  const up = buildCourse({ pieces: Array.from({ length: 4 }, () => makePiece('jump', { lip: 20 })) });
  const lip = up.samples.findIndex((s) => s.piece === 1 && s.t.y > 0.25);
  const climb = skier(up, 0, lip);
  climb.step({ up: true });
  run(climb, 0.4, { up: true });
  assert.ok(climb.v.y > 0, 'gets up a ramp from a standstill');
});

test('leaning forward gains far more speed than standing, and leaning back loses it', () => {
  const [up, stand, back] = [{ up: true }, {}, { down: true }].map((k) => run(skier(hill(), 20), 10, k).speed * 3.6);
  assert.ok(up > stand + 45 && back < stand - 25, `${up} ${stand} ${back}`);
});

test('soft snow holds the skis down over a small crest, and a clean landing does not bounce', () => {
  const course = flat();
  const sim = skier(course, 10);
  sim.p.y += 2.5;
  sim.grounded = false;
  sim.air = 0.3;
  run(sim, 0.8);
  const y = [];
  for (let i = 0; i < 60; i++) { sim.step({}); y.push(sim.hit.h); }
  assert.ok(sim.grounded && Math.max(...y) < 0.02, `${Math.max(...y)}`);
});

// A flat run with ramps on it: [along, across, height, length, width, turned].
const ramped = (...ramps) => buildCourse(cleanTrack({ pieces: [
  { ...makePiece('straight', { len: 120, steep: 0, width: 20 }), items: ramps.map((o) => ['ramp', ...o]) },
  makePiece('straight', { len: 120, steep: 0, width: 20 }),
] }));
const ride = (course, speed, x = 0, from = 30, keys = {}, time = 5) => {
  const sim = new SkierSim(course);
  sim.startRun();
  const s = course.samples.find((a) => a.piece === 0 && a.m === from);
  sim.reset({ p: s.p.clone().addScaledVector(s.r, x), f: s.t.clone(), n: s.n.clone() }, speed);
  const seen = [];
  let air = 0, top = 0;
  for (let t = 0; t < time; t += DT) {
    sim.step(keys);
    seen.push(...sim.events);
    sim.events.length = 0;
    if (!sim.grounded) air += DT;
    top = Math.max(top, sim.p.y - s.p.y);
  }
  return { sim, air, top, seen, types: seen.map((e) => e.type), start: s };
};

test('a ramp throws you into the air, and faster means further', () => {
  const course = ramped([50, 0, 2, 12, 6, 0]);
  const slow = ride(course, 14), fast = ride(course, 24), beside = ride(course, 24, 7);
  assert.ok(slow.top > 1.9 && fast.top > slow.top + 0.5, `${slow.top} ${fast.top}`);
  assert.ok(slow.air > 0.4 && fast.air > slow.air, `${slow.air} ${fast.air}`);
  assert.ok(beside.air < 0.05 && beside.top < 0.2 && !beside.types.includes('wall'), 'it is only there where it stands');
});

test('a ramp turned around is a landing, and softer than flat snow', () => {
  const drop = (...landing) => {
    const course = ramped([40, 0, 3, 12, 8, 0], ...landing);
    const r = ride(course, 20, 0, 25);
    return { ...r, impact: Math.max(0, ...r.seen.filter((e) => e.type === 'land').map((e) => e.impact)) };
  };
  const flat = drop(), soft = drop([64, 0, 3, 24, 8, 180]);
  assert.ok(flat.impact > 4, `${flat.impact}`);
  assert.ok(soft.impact < flat.impact * 0.75, `${soft.impact} ${flat.impact}`);
  assert.ok(!soft.types.includes('crash') && !soft.types.includes('wipe'));
});

test('the back and sides of a ramp are solid, and turning a ramp turns the way up it', () => {
  const back = ride(ramped([60, 0, 3, 10, 8, 180]), 15);
  assert.ok(back.types.includes('crash') || back.types.includes('wipe'), back.types.join());
  assert.ok(back.sim.p.clone().sub(back.start.p).dot(back.start.t) < 27, 'stopped by it');
  const course = ramped([60, 0, 2, 10, 6, 90]); // rises to the right
  const out = course.constructor.hit();
  const s = course.samples.find((a) => a.piece === 0 && a.m === 60);
  const lift = (x) => { course.query(s.p.clone().addScaledVector(s.r, x).addScaledVector(s.n, 2), out); return out.lift; };
  assert.ok(lift(4.5) > 1.5 && lift(-4.5) < 0.05 && lift(5.5) === 0);
  assert.ok(ride(ramped([60, 0, 5, 10, 6, 90]), 15, 4.5).types.includes('wall'));
});

test('ramps are made to fit the straight they are on', () => {
  const [o] = buildCourse(cleanTrack({ pieces: [{ ...makePiece('straight', { len: 10, width: 6 }), items: [['ramp', 0, 9, 5, 24, 20, 30]] }] })).ramps;
  assert.ok(o.side <= 3.001 && Math.abs(o.x) + o.side <= 3.001 && o.m - o.reach >= -0.001 && o.m + o.reach <= 10.001);
});

test('leaning back on the snow digs the poles in and slows you down, less so on ice', () => {
  const on = (keys, ice = false) => run(skier(buildCourse({ pieces: Array.from({ length: 4 }, () => makePiece('straight', { len: 120, steep: 0, width: 20, ice })) }), 15), 2, keys).speed;
  const lost = on({}) - on({ down: true });
  assert.ok(lost > 5 && lost < 10, `${lost}`);
  assert.ok(on({}, true) - on({ down: true }, true) < lost * 0.7);
  assert.ok(run(skier(flat(), 5), 4, { down: true }).speed < 0.3, 'comes to a stop');
  const sim = run(skier(flat(), 15), 0.6, { down: true });
  assert.ok(sim.poling > 0.9);
  assert.equal(run(sim, 0.1, {}).poling < 0.9, true);
});

test('a tilted ramp rolls you, to the side it tilts', () => {
  const spin = (tilt) => { const { sim } = ride(ramped([50, 0, 2.5, 12, 8, 0, tilt]), 24, 0, 30, {}, 1.35); assert.ok(!sim.grounded); return sim.w.dot(sim.fwd(new Vector3())); };
  assert.ok(spin(30) > 0.6 && spin(-30) < -0.6 && Math.abs(spin(0)) < 0.05, `${spin(30)} ${spin(-30)} ${spin(0)}`);
});

test('trees stop you, and moguls throw you up', () => {
  const treed = buildCourse(cleanTrack({ pieces: [{ ...makePiece('straight', { len: 120, steep: 0, width: 20 }), items: [['tree', 60, 0, 1]] }] }));
  assert.ok(ride(treed, 15).types.includes('crash'));
  assert.ok(ride(treed, 48).types.includes('wipe'));
  assert.ok(!ride(treed, 15, 2).types.includes('tree'));
  const heights = new Uint8Array(SNOW.cols * SNOW.rows);
  for (let m = 45; m < 50; m++) for (let c = 8; c < 13; c++) heights[m * SNOW.cols + c] = Math.max(0, Math.round(32 * (1 - ((m - 47) ** 2 + (c - 10) ** 2) / 8)));
  const moguls = packMoguls(heights);
  assert.deepEqual(unpackMoguls(moguls), heights);
  const lumpy = buildCourse(cleanTrack({ pieces: [{ ...makePiece('straight', { len: 120, steep: 0, width: 20 }), moguls }] }));
  const over = ride(lumpy, 20, 0), beside = ride(lumpy, 20, 6);
  assert.ok(over.top > 0.7 && over.air > 0.15, `${over.top} ${over.air}`);
  assert.ok(beside.top < 0.05);
  assert.ok(!over.types.includes('crash'));
});

test('the outside of a loop is solid, whichever way up and however fast you hit it', () => {
  const course = buildCourse(cleanTrack({ pieces: [makePiece('straight', { len: 40 }), makePiece('loop', { radius: 10 }), makePiece('straight', { len: 60 })] }));
  const loop = course.samples.filter((s) => s.guide);
  for (const speed of [1, 3, 15, 50]) {
    for (const mode of ['ski', 'tumble', 'wiped']) {
      for (let j = 5; j < loop.length - 5; j += 7) {
        for (const turned of [0, 90, 180]) {
          const s = loop[j];
          const sim = new SkierSim(course);
          sim.reset({ p: s.p.clone().addScaledVector(s.n, -4), f: s.n.clone(), n: s.t.clone().applyAxisAngle(s.n, turned / DEG) }, speed);
          Object.assign(sim, { mode, timer: 9, grounded: false, air: 1 });
          for (let i = 0; i < 4.5 / speed / DT + 40; i++) {
            sim.v.y += TUNE.gravity * DT; // straight at it
            sim.step({});
            const d = sim.p.clone().sub(s.p);
            assert.ok(d.dot(s.n) < 0 || d.length() > 6, `went through at ${speed} m/s, ${mode}, ${j}, ${turned}`);
          }
          if (speed === 50) assert.equal(sim.mode, 'wiped');
        }
      }
    }
  }
});

test('after a wipeout the clock runs on, and the body still hits cones and gates', () => {
  const course = buildCourse(cleanTrack({ pieces: [{ ...makePiece('straight', { len: 60, steep: 20, width: 20 }), items: [['cone', 52, 0], ['cone', 52.6, 0]] }, makePiece('checkpoint')] }));
  const go = (from, up, speed) => {
    const sim = new SkierSim(course);
    sim.startRun();
    const c = course.cones[0];
    sim.reset({ p: c.p.clone().addScaledVector(c.t, from), f: c.t.clone(), n: c.n.clone() }, speed);
    sim.p.y += up;
    if (up) { Object.assign(sim, { grounded: false, air: 1 }); sim.v.y += 10; }
    sim.wipe('landing', 40);
    sim.events.length = 0;
    const types = [];
    for (let i = 0; i < 120 * 5; i++) { sim.step({}); types.push(...sim.events.map((e) => e.type)); sim.events.length = 0; }
    return { sim, types };
  };
  const slid = go(-0.8, 0, 40);
  assert.equal(slid.types.filter((t) => t === 'cone').length, 2);
  assert.ok(slid.sim.time > 4.9 && slid.sim.speed < 0.5);
  const flung = go(8, 3, 34); // through the air over the checkpoint, and down at the finish
  assert.equal(flung.sim.mode, 'wiped');
  assert.ok(flung.types.includes('checkpoint') && flung.types.includes('finish'), flung.types.join());
  assert.ok(!flung.types.includes('wipe'), 'only once');
  assert.ok(flung.sim.time < 4);
  assert.equal(go(8, 3, 34).sim.time, flung.sim.time, 'the same every time');
});

test('landing damage comes from the drop, hardly from forward speed', () => {
  const into = (rise, high, speed) => {
    const sim = skier(flat(), 0);
    const n = new Vector3(0, Math.cos(rise / DEG), Math.sin(rise / DEG));
    sim.sinking = 0;
    sim.v.set(0, -Math.sqrt(2 * TUNE.gravity * high), -speed);
    return sim.drop(n);
  };
  assert.ok(Math.abs(into(0, 5, 45) - into(0, 5, 5)) < 0.01);
  assert.ok(into(20, 3, 45) < into(20, 3, 5) + 3 && into(20, 3, 45) < TUNE.crashImpact);
  assert.ok(into(0, 16, 5) > TUNE.crashImpact, 'a long fall still hurts');
  assert.ok(into(-15, 5, 30) < into(0, 5, 30), 'landing on a downslope is softer');
});

test('a second hit before getting up ends the run, but not the one that knocked you down', () => {
  const at = (items, speed, from = 30) => {
    const course = buildCourse(cleanTrack({ pieces: [{ ...makePiece('straight', { len: 120, steep: 10, width: 20 }), items }] }));
    const s = course.samples.find((a) => a.piece === 0 && a.m === from);
    const sim = new SkierSim(course);
    sim.startRun();
    sim.reset({ p: s.p.clone(), f: s.t.clone(), n: s.n.clone() }, speed);
    return sim;
  };
  const seen = (sim) => { const out = []; for (let t = 0; t < 4; t += DT) { sim.step({}); out.push(...sim.events); sim.events.length = 0; } return out; };
  const alone = seen(at([['rock', 40, 0, 1]], 20));
  assert.equal(alone.filter((e) => e.type === 'crash').length, 1);
  assert.ok(!alone.some((e) => e.type === 'wipe') && alone.some((e) => e.type === 'rise'));
  const down = at([['tree', 33, 0, 1]], 30);
  down.crash(10, 'landing');
  const [end] = seen(down).filter((e) => e.type === 'wipe');
  assert.ok(end && end.again && end.cause === 'tree');
  const slow = at([['tree', 32, 0, 1]], 15); // has all but stopped by the time it gets there
  slow.crash(10, 'landing');
  assert.ok(!seen(slow).some((e) => e.type === 'wipe'));
});

test('a body stops almost where it lands, sooner than one that will get up again', () => {
  const slide = (how) => { const sim = skier(flat(), 25); const from = sim.p.clone(); sim[how](20, 'landing'); run(sim, 0.9); return sim.p.distanceTo(from); };
  const [dead, down] = [slide('wipe'), slide('crash')];
  assert.ok(dead > 0.3 && dead < 2 && down > 2.5 && down < 6, `${dead} ${down}`);
});

// Someone thrown at the run: where they are across it and above it, and how fast across and up.
const thrown = (o, x, h, across, up, time = 0.5) => {
  const course = buildCourse(cleanTrack({ pieces: [makePiece('straight', { len: 120, steep: 0, width: 12, ...o }), makePiece('straight', { len: 120, steep: 0, width: 12, ...o })] }));
  const s = course.samples.find((a) => a.piece === 0 && a.m === 40);
  const sim = new SkierSim(course);
  sim.startRun();
  sim.reset({ p: s.p.clone().addScaledVector(s.r, x).addScaledVector(s.n, h), f: s.t.clone(), n: s.n.clone() }, 5);
  sim.v.addScaledVector(s.r, across).addScaledVector(s.n, up);
  sim.grounded = false;
  sim.air = 0.3;
  const at = [];
  const seen = [];
  for (let t = 0; t < time; t += DT) {
    sim.step({});
    seen.push(...sim.events); sim.events.length = 0;
    const d = sim.p.clone().sub(s.p);
    at.push({ x: d.dot(s.r), h: d.dot(s.n) });
  }
  return { sim, at, end: at.at(-1), seen: seen.map((e) => `${e.type} ${e.of || e.cause || ''}`) };
};

test('the path holds you as far as it is drawn, and no further', () => {
  const half = 6 + EDGE;
  for (const side of [-1, 1]) {
    assert.ok(Math.abs(thrown({ walls: false }, side * (half - 0.03), 0.3, 0, 0).end.h) < 0.02, 'held on the very edge');
    assert.ok(thrown({ walls: false }, side * (half + 0.03), 0.3, 0, 0, 1).end.h < -2, 'nothing past it');
  }
  // What is drawn: the outermost points of the board
  const course = buildCourse(cleanTrack({ pieces: [makePiece('straight', { len: 60, steep: 0, width: 12, walls: false })] }));
  const mesh = courseMesh(course, LOOKS.day, () => -100).userData.picks[0].geometry.attributes.position;
  const s = course.samples.find((a) => a.piece === 0 && a.m === 30);
  let wide = 0, low = 0;
  for (let i = 0; i < mesh.count; i++) {
    const d = s.p.clone().set(mesh.getX(i), mesh.getY(i), mesh.getZ(i)).sub(s.p);
    if (Math.abs(d.dot(s.t)) < 0.6) { wide = Math.max(wide, Math.abs(d.dot(s.r))); low = Math.min(low, d.dot(s.n)); }
  }
  assert.ok(Math.abs(wide - half) < 0.01 && Math.abs(low + BOARD) < 0.01, `${wide} ${low}`);
});

test('the board is solid from the side and from below', () => {
  const side = thrown({ walls: false }, 8, -0.4, -10, 1);
  assert.ok(side.at.every((o) => o.x > 6 + EDGE - 0.01), `got in to ${Math.min(...side.at.map((o) => o.x))}`);
  assert.ok(side.seen.includes('wall edge'), side.seen.join());
  const below = thrown({ walls: false }, 6.3, -4.2, 0, 14);
  assert.ok(below.at.every((o) => o.h < -BOARD - 1), `${Math.max(...below.at.map((o) => o.h))}`);
});

test('walls are solid from both sides, and on top', () => {
  const inside = thrown({ walls: true }, 3, 0.05, 9, 0);
  const reach = Math.max(...inside.at.map((o) => o.x));
  assert.ok(Math.abs(reach - (6 - WALL_W - 0.3)) < 0.1, `${reach}`);
  const outside = thrown({ walls: true }, 9, 0.3, -12, 3);
  assert.ok(outside.at.every((o) => o.x > 6 + EDGE - 0.1), `got in to ${Math.min(...outside.at.map((o) => o.x))}`);
  const top = thrown({ walls: true }, 6 - WALL_W / 2, 2, 0, 0, 0.6);
  assert.ok(Math.abs(top.end.h - CAP) < 0.03, `${top.end.h}`);
});

test('a wall that starts beside you takes you in, not out', () => {
  const course = buildCourse(cleanTrack({ pieces: [makePiece('straight', { len: 40, steep: 0, width: 12, walls: false }), makePiece('straight', { len: 120, steep: 0, width: 12, walls: true })] }));
  const s = course.samples.find((a) => a.piece === 0 && a.m === 20);
  const sim = new SkierSim(course);
  sim.startRun();
  sim.reset({ p: s.p.clone().addScaledVector(s.r, 6.3), f: s.t.clone(), n: s.n.clone() }, 25);
  run(sim, 2);
  assert.ok(sim.grounded && sim.mode === 'ski' && Math.abs(sim.hit.x) < 6 && sim.hit.wall);
});

test('a ramp can stand across the joint of two straights', () => {
  const two = (m, piece = 0, more = {}) => buildCourse(cleanTrack({ pieces: [0, 1].map((i) => ({ ...makePiece('straight', { len: 60, steep: 0, width: 14, ...(i ? more : {}) }), items: i === piece ? [['ramp', m, 0, 2, 12, 6, 0]] : [] })) }));
  for (const course of [two(60), two(0, 1)]) {
    const [o] = course.ramps;
    const joint = course.samples.find((a) => a.piece === 1 && a.m === 0).s;
    assert.ok(Math.abs(o.s - joint) < 1.01, `${o.s} ${joint}`);
    const r = ride(course, 22, 0, 30);
    assert.ok(r.top > 1.9 && r.air > 0.4, `${r.top}`);
    // Its height just before and after the joint is one slope
    const out = Course.hit();
    const lift = (s, f) => { course.query(course.samples[s].p.clone().addScaledVector(course.samples[s].t, f).addScaledVector(course.samples[s].n, 1), out); return out.lift; };
    assert.ok(Math.abs(lift(joint - 1, 0.95) - lift(joint, 0.05)) < 0.05 && lift(joint, 0.05) > 0.2);
  }
  const { ramps: [narrow] } = two(60, 0, { width: 5 });
  assert.ok(narrow.side <= 2.501, 'fits the narrower straight');
  const [before] = buildCourse(cleanTrack({ pieces: [{ ...makePiece('straight', { len: 60 }), items: [['ramp', 60, 0, 2, 12, 6, 0]] }, makePiece('turn')] })).ramps;
  assert.ok(Math.abs(before.m - 54) < 0.01, 'but not onto a turn');
});

test('soil holds less than snow and more than ice, and drags the most', () => {
  const lane = (on, steep = 0) => buildCourse({ pieces: Array.from({ length: 4 }, () => makePiece('straight', { len: 120, steep, width: 20, ...on })) });
  const [snow, soil, ice] = [{}, { soil: true }, { ice: true }].map((on) => run(skier(lane(on), 25), 0.8, { right: true }));
  assert.ok(soil.v.x < snow.v.x * 0.8 && soil.v.x > ice.v.x * 2, `${snow.v.x} ${soil.v.x} ${ice.v.x}`);
  const coast = (on, steep) => run(skier(lane(on, steep), 15), 3, {}).speed;
  assert.ok(coast({ soil: true }) < coast({}) - 5);
  for (const steep of [0, 20, 40]) assert.ok(run(skier(lane({ soil: true }, steep), 25), 5, {}).speed < 0.3, 'nobody slides on for long, whatever the slope');
  // Stuck, whether the up arrow is held or not. All that is left is to walk out, uphill as well.
  for (const steep of [-15, 0, 20, 40]) {
    const off = run(skier(lane({ soil: true }, steep), 25), 6, { up: true });
    assert.ok(off.walking && off.speed > 1 && off.speed < 15 / 3.6, `on foot at ${steep}: ${off.speed}`);
  }
  // A short stretch only costs some speed, and on snow it is all forgotten.
  const patch = buildCourse({ pieces: [makePiece('straight', { len: 20, steep: 15 }), makePiece('straight', { len: 12, steep: 15, soil: true }), makePiece('straight', { len: 120, steep: 15 })] });
  const over = run(skier(patch, 20), 3, {});
  assert.ok(over.speed > 14 && over.mire === 0, `${over.speed}`);
  const off = run(skier(lane({ soil: true }), 0), 3, { up: true });
  const hit = off.course.constructor.hit();
  off.course.query(off.p, hit);
  assert.ok(hit.soil && !hit.ice);
});

test('a piece can have its sides raised or lowered', () => {
  for (const curve of [45, 20, -20, -45]) {
    for (const type of ['straight', 'turn', 'loop', 'bumps']) {
      const course = buildCourse({ pieces: [makePiece('straight'), makePiece(type, { curve, width: 12 }), makePiece('straight', { curve }), makePiece('straight')] });
      const out = course.constructor.hit();
      const at = { p: new Vector3(), n: new Vector3() };
      for (const s of course.samples.filter((a) => a.piece >= 0 && a.piece < 4 && a.s % 7 === 3)) {
        for (const x of [-0.45, -0.2, 0, 0.3, 0.45].map((k) => k * s.w)) {
          course.spot(s.s, x, at);
          assert.ok(course.query(at.p.clone().addScaledVector(at.n, 0.01), out, 0.5), `${type} ${curve} at ${s.s}, ${x}`);
          assert.ok(Math.abs(out.h) < 0.06 && out.n.angleTo(at.n) < 0.06, `${type} ${curve} at ${s.s}, ${x}: ${out.h} ${out.n.angleTo(at.n)}`);
        }
      }
      const mid = course.samples.filter((a) => a.piece === 2)[20];
      const side = course.stand(mid, mid.w / 2).sub(mid.p).dot(mid.n);
      assert.ok(Math.abs(side - (Math.tan((curve * Math.PI) / 180) * mid.w) / 4) < 0.05, `${side}`);
    }
  }
  // Raised sides lead back to the middle, and lowered ones away from it.
  const slide = (curve) => {
    const course = buildCourse({ pieces: Array.from({ length: 3 }, () => makePiece('straight', { len: 120, steep: 20, width: 20, curve })) });
    const s = course.samples[60];
    const at = { p: new Vector3(), n: new Vector3() };
    const f = course.spot(60, 5, at).t.clone();
    const sim = new SkierSim(course);
    sim.reset({ p: at.p, n: at.n, f }, 15);
    const xs = [];
    for (let i = 0; i < 360; i++) { sim.step({}); assert.equal(sim.mode, 'ski'); xs.push(sim.p.clone().sub(s.p).dot(s.r)); if (Math.abs(xs.at(-1)) > 9.5) break; }
    return xs;
  };
  assert.ok(Math.min(...slide(30)) < 4 && Math.max(...slide(30)) < 5.3, 'in ' + Math.min(...slide(30)));
  assert.ok(slide(-30).at(-1) > 6.5, 'out ' + slide(-30).at(-1));
});

test('the wall behind the start stops whoever goes back up, and hurts at speed', () => {
  const course = buildCourse({ pieces: [makePiece('straight', { len: 60, steep: 8 })] });
  const run = (speed, keys, steps = 600) => {
    const sim = new SkierSim(course, () => -1e4);
    const at = course.spawnAt(5);
    at.f.negate(); // facing uphill
    sim.reset(at, speed);
    sim.startRun();
    const events = [];
    let least = Infinity;
    for (let i = 0; i < steps; i++) {
      sim.step(keys);
      events.push(...sim.events.splice(0));
      least = Math.min(least, sim.p.clone().sub(course.samples[0].p).dot(course.samples[0].t));
    }
    return { sim, events, least };
  };
  const walk = run(2, { up: true });
  assert.ok(walk.least > 0.5 && walk.least < 2.5, `got to ${walk.least} m`);
  assert.equal(walk.sim.mode, 'ski');
  const fast = run(20, {}, 120);
  assert.ok(fast.least > 0.2, `got to ${fast.least} m`);
  assert.ok(fast.events.some((e) => e.type === 'crash' || e.type === 'wipe'));
  // Nothing is different where the run starts
  const sim = new SkierSim(course);
  sim.reset(course.spawnAt(4));
  sim.startRun();
  for (let i = 0; i < 60; i++) sim.step({});
  assert.ok(!sim.events.some((e) => e.type === 'wall') && sim.p.clone().sub(course.samples[4].p).dot(course.samples[4].t) >= 0);
});

test('someone going over the edge tips off it, without a ski or a leg in the board', () => {
  const course = buildCourse({ pieces: [makePiece('straight', { len: 120, steep: 15, width: 10, walls: false })] });
  const a = course.samples.find((s) => s.piece === 0 && s.m === 30);
  const parts = [[-0.16, 0, -0.9], [-0.16, 0, 0.75], [0.16, 0, 0], [-0.2, 0.5, 0], [-0.2, 0.95, 0]];
  const go = (edges, speed, slide, steer = {}) => {
    const sim = new SkierSim(course);
    sim.reset({ p: course.stand(a, a.w / 2 + EDGE - 0.12), f: a.t.clone(), n: a.n.clone() }, speed);
    sim.rules = edges ? 1 : 0;
    sim.startRun();
    sim.v.addScaledVector(a.r, slide);
    let deep = 0, loose = 0;
    for (let t = 0; t < 1.2; t += DT) {
      sim.step(steer);
      loose = Math.max(loose, sim.loose);
      for (const p of parts) {
        const d = new Vector3(...p).applyQuaternion(sim.q).add(sim.p).sub(a.p);
        const x = d.dot(a.r), h = d.dot(a.n);
        if (sim.p.clone().sub(a.p).dot(a.r) > a.w / 2 + EDGE) deep = Math.max(deep, Math.min(a.w / 2 + EDGE - x, -0.04 - h, h + BOARD));
      }
    }
    return { sim, deep, loose, tilt: Math.acos(new Vector3(0, 1, 0).applyQuaternion(sim.q).dot(a.n)) * DEG, h: sim.p.clone().sub(a.p).dot(a.n) };
  };
  for (const speed of [4, 12, 25]) {
    const now = go(true, speed, 0.4);
    assert.ok(now.deep < 0.03, `${now.deep.toFixed(2)} m into the board at ${speed} m/s`);
    assert.ok(now.h < -1 && now.tilt > 20 && now.loose > 0.5, `h ${now.h} tilt ${now.tilt} loose ${now.loose}`);
    assert.ok(go(false, speed, 0.4).deep > 0.05, 'as it was in runs recorded before');
  }
  // One ski out is not the end of it
  const saved = go(true, 12, 0, { left: true });
  assert.ok(saved.sim.grounded && saved.loose > 0.3 && saved.sim.loose === 0);
});

test('a body thrown at a wall stays on its side of it, however fast', () => {
  const course = buildCourse({ pieces: [makePiece('straight', { len: 120, steep: 15, width: 12, walls: true })] });
  const a = course.samples.find((s) => s.piece === 0 && s.m === 30);
  const skier = new Skier();
  for (const side of [-1, 1]) for (const speed of [15, 30, 45, 60]) for (const out of [0.3, 0.7, 1]) {
    const sim = new SkierSim(course);
    const f = a.t.clone().multiplyScalar(Math.sqrt(1 - out * out)).addScaledVector(a.r, side * out);
    sim.reset({ p: course.stand(a, side * 3), f, n: a.n.clone() }, speed);
    sim.startRun();
    skier.pose(sim.p, sim.q);
    const body = new Ragdoll(skier.joints, sim.v.clone(), course, () => -1e4);
    sim.crash(25, 'landing');
    for (let i = 0; i < 240; i++) {
      sim.step({});
      body.step(DT, sim.mode === 'ski' ? null : sim.p.clone().addScaledVector(sim.lastN, 0.3), sim.onTop, sim.within);
      for (const n of ['pelvis', 'chest']) {
        const x = body.pt[n].p.clone().sub(a.p).dot(a.r) * side;
        assert.ok(x < 6, `${n} at ${x.toFixed(2)} m, ${speed} m/s`);
      }
    }
  }
});

// ---- The finish, and what each part of the body hits ----

const plainRun = (pieces) => buildCourse(cleanTrack({ pieces: [makePiece('straight', { len: 60, steep: 15 }), ...pieces] }));
// Set off `from` metres past the finish line (before it if below 0), `across` from the middle and `up` in the air.
function toLine(course, { from = -8, across = 0, up = 0, speed = 15, gates = course.gates.length - 1, way = 1, steps = 240, keys = {} } = {}) {
  const { s } = course.finish;
  const sim = new SkierSim(course);
  const f = s.t.clone().multiplyScalar(way);
  sim.reset({ p: s.p.clone().addScaledVector(s.t, from).addScaledVector(s.r, across).addScaledVector(s.n, up + 0.02), f, n: s.n.clone() }, speed);
  sim.startRun(gates);
  if (up) Object.assign(sim, { grounded: false, air: 1 });
  const events = [];
  for (let i = 0; i < steps; i++) { sim.step(keys); events.push(...sim.events.splice(0)); }
  return { sim, events, finish: events.find((e) => e.type === 'finish'), missed: events.find((e) => e.type === 'missed') };
}

test('only touching the line or the gate finishes a level', () => {
  const course = plainRun([makePiece('checkpoint')]);
  const over = toLine(course, {});
  assert.equal(over.finish?.by, 'line');
  assert.ok(Math.abs(over.finish.time - 8 / 15) < 0.05, `${over.finish.time}`);
  const flying = toLine(course, { from: -5, up: 2, speed: 30 });
  assert.ok(!flying.finish && flying.missed.index === null, 'over the line and under the bar');
  assert.ok(!toLine(course, { from: -5, up: 9, speed: 30 }).finish, 'over the bar');
  assert.equal(toLine(course, { from: 5, way: -1, speed: 12 }).finish?.by, 'line', 'coming back for it');
  for (const speed of [8, 30, 60]) {
    assert.equal(toLine(course, { from: -4, up: 4.3, speed }).finish?.by, 'gate', `the bar at ${speed} m/s`);
    assert.equal(toLine(course, { from: -4, up: 2, across: course.finish.s.w / 2 + 0.7, speed }).finish?.by, 'gate', `a post at ${speed} m/s`);
  }
  assert.ok(toLine(course, { from: -4, up: 4.3, speed: 50 }).events.some((e) => e.type === 'wipe' && e.limb === 'head'), 'it is solid');
});

test('the finish does not count with a checkpoint missing', () => {
  const course = plainRun([makePiece('checkpoint')]);
  const { finish, missed, sim } = toLine(course, { gates: 0 });
  assert.ok(!finish && !sim.finished);
  assert.equal(missed.index, 0);
  assert.ok(!toLine(course, { gates: 0, from: -4, up: 4.3, speed: 30 }).finish, 'nor by the gate');
});

test('each part of the body hits things by itself', () => {
  const course = buildCourse(cleanTrack({ pieces: [{ ...makePiece('straight', { len: 80, steep: 10, width: 20 }), items: [['tree', 40, 0, 1]] }] }));
  const [tree] = course.trees;
  const pass = (across, speed = 14) => {
    const sim = new SkierSim(course);
    sim.reset({ p: tree.p.clone().addScaledVector(tree.t, -5).addScaledVector(tree.right, across).addScaledVector(tree.n, 0.02), f: tree.t.clone(), n: tree.n.clone() }, speed);
    const seen = [];
    for (let i = 0; i < 100; i++) { sim.step({}); seen.push(...sim.events.splice(0)); }
    return { sim, seen, hit: seen.find((e) => e.type === 'tree'), fell: seen.some((e) => e.type === 'crash' || e.type === 'wipe') };
  };
  const head = pass(0);
  assert.ok(head.fell);
  const arm = pass(0.72);
  assert.match(arm.hit?.limb || '', /^arm/, 'only the arm is in the way');
  assert.ok(!arm.fell && arm.sim.speed > 9, `${arm.sim.speed}`);
  assert.equal(arm.hit.limb, 'armL');
  assert.equal(pass(-0.72).hit?.limb, 'armR');
  assert.ok(!pass(1.3).hit);
});

test('landing upside down is on the head, not the skis', () => {
  const course = buildCourse(cleanTrack({ pieces: [makePiece('straight', { len: 80, steep: 10 })] }));
  const s = course.samples[60];
  const sim = new SkierSim(course);
  sim.reset({ p: s.p.clone().addScaledVector(s.n, 4), f: s.t.clone(), n: s.n.clone().negate() }, 10);
  Object.assign(sim, { grounded: false, air: 1 });
  let crash = null, high = 0;
  for (let i = 0; i < 200 && !crash; i++) {
    sim.step({});
    crash = sim.events.find((e) => e.type === 'crash' || e.type === 'wipe');
    high = course.query(sim.p, course.constructor.hit(), 1, -1, 6)?.h ?? high;
  }
  assert.ok(crash && ['head', 'armL', 'armR'].includes(crash.limb), JSON.stringify(crash));
});

// ---- The snowmobile ----

const sledOn = (piece, speed = 0) => {
  const course = buildCourse(cleanTrack({ pieces: [{ ...makePiece('straight', { len: 120, steep: 0, width: 24 }), ...piece }, makePiece('straight', { len: 120, steep: 0, width: 24 })] }));
  const sim = new SkierSim(course);
  const s = course.samples[20];
  sim.reset({ p: s.p.clone(), f: s.t.clone(), n: s.n.clone() }, speed);
  sim.startRun(99);
  sim.sled = true;
  return sim;
};
const hold = (sim, keys, secs) => { for (let i = 0; i < secs * 120; i++) sim.step(keys); return sim; };

test('the snowmobile pulls away, stops and turns far harder than skis, and stays where it is left', () => {
  const sled = hold(sledOn({}), { up: true }, 1).speed;
  const skis = sledOn({});
  skis.sled = false;
  assert.ok(sled > 24 && sled > hold(skis, { up: true }, 1).speed * 2, `${sled}`);
  const stop = hold(sledOn({}, 30), { down: true }, 0.7);
  assert.ok(stop.v.dot(stop.fwd(stop.v.clone())) < 1, 'stops from 108 km/h in 0.7 s');
  assert.ok(hold(stop, { down: true }, 1).v.dot(stop.fwd(stop.v.clone())) < -4, 'and backs up');
  const turn = sledOn({}, 20), was = turn.v.clone().normalize();
  const skid = sledOn({}, 20);
  skid.sled = false;
  hold(turn, { right: true }, 0.5);
  hold(skid, { right: true }, 0.5);
  const bend = (sim) => Math.acos(sim.v.clone().normalize().dot(was)) * 57.3;
  assert.ok(bend(turn) > bend(skid) * 1.2 && bend(turn) < 50 && turn.speed > 16, `${bend(turn)} degrees, on skis ${bend(skid)}`);
  hold(turn, { right: true }, 0.5);
  assert.ok(turn.slip > 0.05 && turn.slip < 0.3, `slews a little: ${turn.slip}`);
  assert.equal(turn.brake, 0);
  const hill = sledOn({ steep: 40 });
  const at = hill.p.clone();
  hold(hill, {}, 2);
  assert.ok(hill.p.distanceTo(at) < 0.5, `${hill.p.distanceTo(at)}`);
  const soil = hold(sledOn({ soil: true }), { up: true }, 3);
  assert.ok(soil.speed > 30 && !soil.walking, 'soil does not hold it');
});

test('nothing but leaving the run ends a ride on the snowmobile', () => {
  const items = [['tree', 60, 0, 1.2], ['rock', 60, 3, 1.4], ['sign', 60, -3], ['cone', 50, 0], ['cone', 50, 3]];
  for (const x of [0, 3, -3]) {
    const sim = sledOn({ items, walls: true });
    const s = sim.course.samples[30];
    sim.reset({ p: sim.course.stand(s, x), f: s.t.clone(), n: s.n.clone() }, 40);
    sim.startRun(99);
    for (let i = 0; i < 150; i++) { sim.step({ up: true }); assert.equal(sim.mode, 'ski'); }
    assert.ok(sim.speed > 38 && sim.sample > 80, `straight through at ${x}`);
    assert.equal(sim.events.filter((e) => e.type === 'mow').length, 1);
    if (x >= 0) assert.equal(sim.down.size, 1);
    // What is gone is gone for skis as well, until starting over
    sim.sled = false;
    Object.assign(sim, { events: [] });
    sim.p.copy(sim.course.stand(s, x)); sim.v.copy(s.t).multiplyScalar(12); sim.q.copy(sledOn({}).q); sim.grounded = true;
    for (let i = 0; i < 600; i++) sim.step({});
    assert.ok(sim.mode === 'ski' && !sim.events.some((e) => ['tree', 'rock', 'sign'].includes(e.type)));
    assert.equal(sim.reset(sim.course.spawnAt(4)).mown.size, 0);
  }
  for (const turned of [0, 1.6, Math.PI]) { // dropped from 40 m, on its belt, its side and its back
    const sim = sledOn({});
    sim.p.y += 40;
    sim.q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), turned));
    Object.assign(sim, { grounded: false, air: 1 });
    hold(sim, {}, 4);
    assert.ok(sim.mode === 'ski' && sim.grounded && sim.up(sim.v.clone()).y > 0.99);
  }
  const off = sledOn({ walls: false });
  off.ground = () => off.course.samples[60].p.y - 30;
  hold(off, { up: true, right: true }, 6);
  assert.equal(off.mode, 'wiped');
  assert.equal(off.events.find((e) => e.type === 'wipe').cause, 'off');
});

test('bears get out of the way of the snowmobile and then go back', () => {
  for (const [width, walls] of [[20, false], [8, true], [4, false]]) for (const speed of [8, 30, 58]) for (const x of [0, 1]) {
    const course = buildCourse(cleanTrack({ pieces: [...Array(3).fill(makePiece('straight', { len: 120, steep: 5, width, walls })), makePiece('straight', { len: 120, width, walls })].map((p, i) => (i === 1 ? { ...p, items: [['bear', 60, x, 1.2, 0]] } : p)) }));
    const sim = new SkierSim(course, () => course.finish.s.p.y - 20);
    const s = course.samples[20];
    sim.reset({ p: s.p.clone(), f: s.t.clone(), n: s.n.clone() }, speed);
    sim.startRun(99);
    sim.sled = true;
    const [bear] = course.bears;
    let least = Infinity;
    for (let i = 0; i < 120 * 40 && sim.sample < bear.path[0].s + 60; i++) {
      sim.step({ up: sim.speed < speed });
      least = Math.min(least, sim.bearNow(bear, 0).p.distanceTo(sim.p));
    }
    const what = `${width} m wide at ${speed} m/s: ${least}`;
    assert.ok(sim.mode === 'ski' && !sim.events.some((e) => e.type === 'bear' || e.type === 'wall'), what);
    assert.ok(least > 1.3, what);
    for (let i = 0; i < 120 * 6; i++) sim.step({ down: sim.speed > 1 });
    if (width === 20) assert.ok(Math.abs(sim.shy[0].x) < 0.05, `${sim.shy[0].x}`);
  }
});

test('the boost pushes the snowmobile the way it faces, and the keys point it', () => {
  const dir = (sim) => sim.fwd(sim.v.clone());
  const along = (sim) => sim.v.dot(dir(sim)) / sim.speed;
  const go = sledOn({}), f = dir(go);
  // It builds up rather than kicking in
  const soft = hold(sledOn({}, 20), { boost: true }, 0.4), first = soft.speed - 20;
  hold(soft, { boost: true }, 1.2);
  const before = soft.speed;
  hold(soft, { boost: true }, 0.4);
  assert.ok(first > 1 && first < 7 && soft.speed - before > first * 1.3, `${first} ${soft.speed - before}`);
  hold(go, { boost: true }, 2);
  assert.ok(go.v.dot(f) > 40 && go.v.y > 8 && go.v.y < go.v.dot(f) * 0.6, 'ahead more than up');
  assert.ok(along(go) > 0.98);
  hold(go, { boost: true, right: true }, 0.8);
  const right = f.clone().cross({ x: 0, y: 1, z: 0 });
  assert.ok(dir(go).dot(right) > 0.7 && go.v.dot(right) > 20);
  hold(go, { boost: true, down: true }, 1);
  hold(go, { boost: true }, 1);
  assert.ok(dir(go).y > 0.85 && along(go) > 0.95, 'nose up, so up it goes');
  hold(go, { boost: true, up: true }, 1.6);
  hold(go, { boost: true }, 1);
  assert.ok(dir(go).y < -0.4 && go.v.y < -15, 'nose down, and down');
  assert.equal(go.mode, 'ski');
  // Banked, it stays that way and goes on turning until it is brought level
  const sky = hold(sledOn({}), { boost: true }, 1.5);
  const lean = () => sky.up(sky.v.clone()).y;
  const turned = (keys, secs) => { const was = dir(sky).setY(0).normalize(); hold(sky, { boost: true, ...keys }, secs); return was.angleTo(dir(sky).setY(0).normalize()); };
  turned({ right: true }, 0.4);
  const { bank } = sky;
  turned({}, 0.2);
  const over = lean();
  assert.ok(over < 0.8 && turned({}, 1) > 1 && Math.abs(lean() - over) < 0.05 && sky.bank === bank, `${over} ${lean()}`);
  hold(sky, {}, 0.2);
  assert.ok(turned({}, 0.5) > 0.3 && lean() < 0.85, 'and when the boost comes back on');
  for (let i = 0; i < 200 && sky.bank > 0.05; i++) sky.step({ boost: true, left: true });
  turned({}, 0.6);
  assert.ok(turned({}, 1) < 0.1 && lean() > 0.9);
  // Leaning forward keeps it on the snow, only faster
  const low = hold(sledOn({}), { boost: true, up: true }, 1.5);
  assert.ok(low.grounded && low.speed > hold(sledOn({}), { up: true }, 1.5).speed + 5, `${low.speed} ${low.air}`);
  // Down again: lands on the run without harm
  const drop = hold(sledOn({}), { boost: true }, 1.2);
  hold(drop, {}, 4);
  assert.ok(drop.mode === 'ski' && drop.grounded && !drop.flying && !drop.boosted);
  const skis = sledOn({}), plain = sledOn({});
  skis.sled = plain.sled = false;
  hold(skis, { up: true, boost: true }, 2); hold(plain, { up: true }, 2);
  assert.deepEqual(skis.p, plain.p, 'nothing on skis');
});
