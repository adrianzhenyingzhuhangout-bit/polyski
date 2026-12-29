import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../src/tracks.js';
import { COMMUNITY } from '../src/community.js';
import { LENGTHS } from '../src/length.js';
import { buildCourse } from '../src/course.js';
import { cleanTrack, decodeTrack, encodeTrack, makePiece, PIECES, trackKey, GRADES, PAINT, packPaint, unpackPaint } from '../src/pieces.js';
import { SkierSim } from '../src/physics.js';
import { Skier } from '../src/skier.js';
import { cleanLook, randomLook } from '../src/looks.js';
import { jumpSigns, turnSigns } from '../src/signs.js';
import { Bot } from '../src/bot.js';
import { Pilot } from '../src/pilot.js';
import { Tape } from '../src/replay.js';
import { Mountain } from '../src/scenery.js';
import { dirOf } from '../src/keys.js';

for (const track of TRACKS) {
  test(`${track.name} can be finished with the four keys and no falls`, (t) => {
    const course = buildCourse(track);
    assert.equal(course.overlaps().size, 0, 'pieces overlap');
    const sim = new SkierSim(course, new Mountain(course).height);
    sim.startRun();
    const pilot = new Pilot(sim, { known: track.run });
    while (!pilot.done) pilot.work(50);
    const falls = [];
    for (const code of pilot.codes) {
      sim.step(Tape.keys(code));
      falls.push(...sim.events.filter((e) => e.type === 'crash' || e.type === 'wipe'));
      sim.events.length = 0;
    }
    assert.ok(sim.finished, `stopped at sample ${sim.sample} of ${course.samples.length}`);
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
    assert.deepEqual(back.pieces, cleanTrack(track).pieces); // codes hold places to the centimetre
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

test('a record key does not depend on the order things were added in', () => {
  const p = makePiece('straight');
  const add = { items: [['cone', 5, 0]], paint: [10, 5], moguls: '900A' };
  const pieces = [{ ...p, moguls: add.moguls, paint: add.paint, items: add.items }];
  assert.equal(trackKey({ id: 'x', pieces }), trackKey({ id: 'x', pieces: cleanTrack({ pieces }).pieces }));
});

test('cones and rocks placed by hand sit where they were put, and survive a share code', () => {
  const track = cleanTrack({ name: 'Mine', pieces: [
    { ...makePiece('straight', { len: 60, width: 14 }), items: [['cone', 10.5, -3], ['rock', 30, 2, 1.4], ['rock', 5000, 99, 50], ['bush', 1, 1], 'x', ['cone', NaN, 0]] },
    { type: 'rocks', items: [] }, { type: 'rocks' },
  ] });
  assert.deepEqual(track.pieces[0].items, [['cone', 10.5, -3], ['rock', 30, 2, 1.4], ['rock', 700, 10, 2]]);
  assert.deepEqual(decodeTrack(encodeTrack(track)).pieces, track.pieces);
  const course = buildCourse(track);
  assert.equal(course.cones.length, 1);
  assert.equal(course.rocks.filter((o) => o.piece === 0).length, 1, 'one past the end of the piece is left out');
  assert.equal(course.rocks.filter((o) => o.piece === 1).length, 0, 'an emptied row stays empty');
  assert.ok(course.rocks.filter((o) => o.piece >= 2).length > 3, 'rows from an older level are spelled out');
  const [cone] = course.cones;
  const out = course.constructor.hit();
  assert.ok(course.query(cone.p.clone().addScaledVector(cone.n, 0.05), out));
  assert.ok(Math.abs(out.x + 3) < 0.05 && Math.abs(course.samples[out.i].m + out.u - 10.5) < 0.05);
  const many = cleanTrack({ name: 'Many', pieces: Array.from({ length: 3 }, () => ({ ...makePiece('straight'), items: Array.from({ length: 400 }, () => ['cone', 5, 0]) })) });
  assert.equal(many.pieces.reduce((n, q) => n + (q.items?.length || 0), 0), 300);
});

test('rows of cones and rocks in older levels become straights of the same length', () => {
  const track = cleanTrack({ name: 'Old', pieces: [{ type: 'straight', len: 40 }, { type: 'slalom', count: 12, spacing: 50 }, { type: 'rocks', count: 4, spacing: 30, ice: true }] });
  assert.ok(track.pieces.every((q) => q.type === 'straight'));
  assert.equal(track.pieces.reduce((n, q) => n + q.len, 0), 40 + 625 + 135);
  assert.equal(track.pieces.flatMap((q) => q.items || []).filter((o) => o[0] === 'cone').length, 60);
  assert.ok(track.pieces.at(-1).ice && !track.pieces[1].ice);
  assert.deepEqual(decodeTrack(encodeTrack(track)).pieces, track.pieces);
  for (const t of TRACKS) assert.deepEqual(cleanTrack(t).pieces.map((q) => q.type), t.pieces.map((q) => q.type));
});

test('the start takes cones and rocks past the skier, the finish takes none, and loops only where upright', () => {
  const items = [['cone', 2, 0], ['rock', 12, 3, 1], ['ramp', 12, 0]];
  const loop = { ...makePiece('loop'), items: Array.from({ length: 80 }, (_, i) => ['cone', i, 0]) };
  const track = cleanTrack({ name: 'Ends', pieces: [loop, { ...makePiece('checkpoint'), items }, { ...makePiece('turn'), items }], start: { items }, finish: { items } });
  assert.deepEqual(track.start.items, [['rock', 12, 3, 1]]);
  assert.ok(!track.finish);
  assert.ok(track.pieces.slice(1).every((q) => q.items.length === 2), 'ramps stay on straights');
  const course = buildCourse(track);
  assert.equal(course.rocks.filter((o) => o.piece === -1).length, 1);
  const inLoop = course.cones.filter((o) => o.piece === 0);
  assert.ok(inLoop.length > 40 && inLoop.length < 78 && inLoop.every((o) => o.n.y > 0));
  assert.deepEqual(decodeTrack(encodeTrack(track)).start, track.start);
  assert.notEqual(trackKey(track), trackKey({ ...track, start: undefined }));
});

test('painted ice is only where it was painted, and survives a share code', () => {
  const mask = new Uint8Array(PAINT.cols * PAINT.rows);
  for (let row = 20; row < 40; row++) mask.fill(1, row * PAINT.cols + 20, row * PAINT.cols + 26); // 10 to 20 m along, 0 to 3 m right
  const paint = packPaint(mask);
  assert.deepEqual(unpackPaint(paint), mask);
  const track = cleanTrack({ name: 'Ice', pieces: [{ ...makePiece('straight'), paint }, { ...makePiece('straight', { ice: true }), paint }], finish: { paint } });
  assert.deepEqual({ ...decodeTrack(encodeTrack(track)), id: track.id }, track);
  const course = buildCourse(track);
  const icy = (piece, m, x) => {
    const s = course.samples.find((a) => a.piece === piece && a.m === m);
    const out = course.constructor.hit();
    assert.ok(course.query(s.p.clone().addScaledVector(s.r, x).addScaledVector(s.t, 0.3), out));
    return out.ice;
  };
  assert.deepEqual([icy(0, 15, 1), icy(0, 15, -1), icy(0, 25, 1), icy(0, 15, 4)], [true, false, false, false]);
  assert.deepEqual([icy(1, 15, 1), icy(1, 15, -1)], [false, true], 'snow painted on an icy piece');
  assert.ok(icy(2, 15, 1));
  for (const bad of [[1], [-1, 5], [0.5, 2], ['a', 2], [3, 0], [0, 1e9], [NaN, 1], 'x']) assert.ok(!cleanTrack({ pieces: [{ type: 'straight', paint: bad }] }).pieces[0].paint);
});

test('snow, ice and soil can each be painted on the others', () => {
  const mask = new Uint8Array(PAINT.cols * PAINT.rows);
  for (let row = 20; row < 40; row++) { mask.fill(1, row * PAINT.cols + 20, row * PAINT.cols + 24); mask.fill(2, row * PAINT.cols + 24, row * PAINT.cols + 28); }
  const load = { paint: packPaint(mask), paint2: packPaint(mask, 2) };
  assert.deepEqual(unpackPaint(load.paint, load.paint2), mask);
  const track = cleanTrack({ name: 'All', pieces: [{}, { ice: true }, { soil: true }].map((o) => ({ ...makePiece('straight', o), ...load })), start: { paint2: load.paint2 } });
  assert.deepEqual({ ...decodeTrack(encodeTrack(track)), id: track.id }, track);
  assert.notEqual(trackKey(track), trackKey({ ...track, pieces: track.pieces.map(({ paint2, ...p }) => p) }));
  const course = buildCourse(track);
  const under = (piece, x) => {
    const s = course.samples.find((a) => a.piece === piece && a.m === 15);
    const out = course.constructor.hit();
    assert.ok(course.query(s.p.clone().addScaledVector(s.r, x).addScaledVector(s.t, 0.3), out));
    return out.ice ? 'ice' : out.soil ? 'soil' : 'snow';
  };
  assert.deepEqual([-1, 1, 3].map((x) => under(0, x)), ['snow', 'ice', 'soil']);
  assert.deepEqual([-1, 1, 3].map((x) => under(1, x)), ['ice', 'snow', 'soil']);
  assert.deepEqual([-1, 1, 3].map((x) => under(2, x)), ['soil', 'snow', 'ice']);
  assert.ok(!('soil' in makePiece('straight')), 'so that times on older levels stay');
  assert.ok(!cleanTrack({ pieces: [{ type: 'turn', ice: true, soil: true }] }).pieces[0].soil, 'never both');
});

test('moguls survive a share code, and keep off edges, gaps, the finish and the start', () => {
  const all = 'z'.repeat(21 * 60);
  const track = cleanTrack({ name: 'Bumpy', start: { moguls: all }, pieces: [{ ...makePiece('straight', { len: 60, width: 14 }), moguls: all }, { ...makePiece('jump'), moguls: all }], finish: { moguls: all } });
  assert.ok(!track.finish);
  assert.deepEqual(decodeTrack(encodeTrack(track)).pieces, track.pieces);
  assert.deepEqual(decodeTrack(encodeTrack(track)).start, track.start);
  assert.notEqual(trackKey(track), trackKey({ ...track, start: undefined }));
  const course = buildCourse(track);
  const h = (piece, m, x) => { const s = course.samples.find((a) => a.piece === piece && a.m === m); return course.bumpAt(s.s, x).h; };
  assert.ok(h(0, 30, 0) > 2 && h(-1, 14, 0) > 1);
  assert.ok(h(0, 30, 7) === 0 && h(-1, 5, 0) === 0 && h(2, 10, 0) === 0 && h(1, 16, 0) === 0);
  for (const bad of ['a b', '-3A', 5, ['A'], 'A'.repeat(20001), '<b>']) assert.ok(!cleanTrack({ pieces: [{ type: 'straight', moguls: bad }] }).pieces[0].moguls);
  assert.ok(!cleanTrack({ pieces: [{ type: 'straight', moguls: '99999999A' }] }).pieces[0].moguls, 'past the end is dropped');
});

test('difficulty follows ski signs, and levels graded the old way are moved over', () => {
  const grade = (g) => cleanTrack({ pieces: [], grade: g }).grade;
  assert.deepEqual(['green', 'blue', 'single', 'double', 'red', 'black', 'constructor', 7].map(grade), ['green', 'blue', 'single', 'double', 'single', 'double', 'custom', 'custom']);
  assert.ok(TRACKS.every((t) => Object.hasOwn(GRADES, t.grade)));
});

test('a skier look is always complete and safe', () => {
  const look = cleanLook({ jacket: 'red; x', hat: '#ABCDEF', head: 'constructor', number: '123', scarfOn: 'yes' });
  assert.deepEqual([look.jacket, look.hat, look.head, look.number, look.scarfOn], ['#e5332a', '#abcdef', 'helmet', '', false]);
  for (let i = 0; i < 40; i++) { const r = randomLook(); assert.deepEqual(cleanLook(r), r); new Skier({ look: r }); }
});

test('turns have signs with way, speed and slope unless switched off, which does not touch records', () => {
  const turn = (o) => makePiece('turn', { angle: 90, radius: 40, bank: 20, steep: 14, ...o });
  const track = cleanTrack({ pieces: [turn({ dir: -1 }), makePiece('straight'), turn({ dir: 1, ice: true }), turn({ signs: false })] });
  assert.ok(!('signs' in track.pieces[0]) && track.pieces[3].signs === false);
  const [a, b, ...rest] = turnSigns(buildCourse(track));
  assert.equal(rest.length, 0);
  assert.deepEqual([a.dir, a.angle, a.steep, b.dir], [-1, 90, 14, 1]);
  assert.ok(a.kmh % 5 === 0 && a.kmh > 80 && a.kmh < 140 && b.kmh < a.kmh - 20, `${a.kmh} ${b.kmh}`);
  assert.deepEqual(decodeTrack(encodeTrack(track)).pieces, track.pieces);
  assert.equal(trackKey(track), trackKey({ ...track, pieces: track.pieces.map(({ signs, ...p }) => p) }));
});

test('jumps have a sign with the least speed that gets across, unless switched off or impossible', () => {
  const straight = makePiece('straight', { len: 60, steep: 20 });
  for (const o of [{}, { lip: 2, gap: 10, drop: 4 }, { lip: 8, gap: 44, drop: 20, steep: 34 }, { lip: -4, gap: 30, drop: 14, steep: 32 }, { lip: 12, gap: 45, drop: 12, soil: true }]) {
    const course = buildCourse(cleanTrack({ pieces: [straight, makePiece('jump', o), straight] }));
    const [sign] = jumpSigns(course);
    assert.equal(sign.kmh % 5, 0);
    const lands = (kmh) => {
      const sim = new SkierSim(course), { at } = sign;
      sim.reset({ p: course.stand(at, 0), f: at.t.clone(), n: at.n.clone() }, kmh / 3.6);
      for (let i = 0; i < 700; i++) {
        sim.step({});
        if (sim.events.some((e) => e.type === 'crash' || e.type === 'wipe')) return false;
        if (sim.grounded && course.samples[sim.sample].run > at.run) return true;
      }
      return false;
    };
    assert.ok(lands(sign.kmh + 2), `${sign.kmh} km/h is enough for ${JSON.stringify(o)}`);
    assert.ok(!lands(sign.kmh * 0.85 - 5), `much less than ${sign.kmh} km/h is not for ${JSON.stringify(o)}`);
  }
  const track = cleanTrack({ pieces: [makePiece('jump', { lip: -30, gap: 60, drop: -5 }), makePiece('jump', { signs: false }), makePiece('jump')] });
  assert.deepEqual(jumpSigns(buildCourse(track)).map((o) => o.piece), [2], 'none where no speed will do, or switched off');
  assert.deepEqual(decodeTrack(encodeTrack(track)).pieces, track.pieces);
  assert.equal(trackKey(track), trackKey({ ...track, pieces: track.pieces.map(({ signs, ...p }) => p) }), 'keeps records');
});

test('signs carry a message, stand upright, and changing the words keeps records', () => {
  const at = (...items) => cleanTrack({ pieces: [{ ...makePiece('straight', { len: 60, width: 14 }), items }] });
  const track = at(['sign', 20, 3, 1.5, 45, 'Slow down!\nBig jump \u00e9\u6ed1'], ['sign', 30, 0], ['sign', 40, 0, 99, 'x', 7]);
  assert.deepEqual(track.pieces[0].items, [['sign', 20, 3, 1.5, 45, 'Slow down!\nBig jump \u00e9\u6ed1'], ['sign', 30, 0, 1, 0, ''], ['sign', 40, 0, 2.5, 0, '']]);
  assert.deepEqual(decodeTrack(encodeTrack(track)).pieces, track.pieces);
  const text = (raw) => at(['sign', 20, 3, 1, 0, raw]).pieces[0].items[0][5];
  assert.equal(text('a\u0000b\u202ec\r\nd'), 'abc\nd');
  assert.equal([...text('\u{1f3bf}'.repeat(200))].length, 80);
  assert.equal(at(...Array.from({ length: 60 }, () => ['sign', 20, 0, 1, 0, 'x'])).pieces[0].items.length, 40);
  const course = buildCourse(track);
  assert.equal(course.signs.length, 3);
  assert.ok(course.solids.filter((o) => o.kind === 'sign').every((o) => o.up.y === 1 && o.r > 0 && o.mid > 2.5));
  const key = (words, x = 3) => trackKey({ id: 'x', pieces: at(['sign', 20, x, 1, 0, words]).pieces });
  assert.equal(key('one'), key('two'));
  assert.notEqual(key('one'), key('one', 2));
});

test('arrows and WASD both ski, whatever the keyboard layout', () => {
  const key = (code, k) => dirOf({ code, key: k });
  assert.deepEqual(['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'].map((k) => key(k, k)), ['up', 'left', 'down', 'right']);
  assert.deepEqual([['KeyW', 'w'], ['KeyA', 'a'], ['KeyS', 's'], ['KeyD', 'd']].map((k) => key(...k)), ['up', 'left', 'down', 'right']);
  assert.equal(key('KeyW', 'W'), 'up', 'with Shift or Caps Lock');
  assert.deepEqual([['KeyW', 'z'], ['KeyA', 'q'], ['KeyQ', 'a'], ['KeyZ', 'w']].map((k) => key(...k)), ['up', 'left', undefined, undefined], 'on a French keyboard');
  assert.equal(key('Numpad4', 'ArrowLeft'), 'left');
  assert.equal(key('', 'a'), 'left', 'on a phone');
  for (const k of [['KeyR', 'r'], ['KeyT', 't'], ['KeyC', 'c'], ['Escape', 'Escape']]) assert.equal(key(...k), undefined);
});

test('community levels that come with the game load as they were shared', () => {
  assert.ok(COMMUNITY.length >= 10);
  const all = [...TRACKS, ...COMMUNITY];
  assert.equal(new Set(all.map((t) => t.id)).size, all.length);
  for (const t of COMMUNITY) {
    assert.ok(t.name && t.by && t.tab === 'community' && Object.hasOwn(GRADES, t.grade) && LENGTHS.some(([, l]) => l === t.length), t.id);
    assert.equal(buildCourse(t).overlaps().size, 0, t.name);
    assert.deepEqual(decodeTrack(encodeTrack(t)).pieces, t.pieces);
    assert.equal(trackKey(t), trackKey(Object.assign(decodeTrack(encodeTrack(t)), { id: t.id })), 'keeps its best times');
  }
});

test('the curve of a piece is kept in codes, and only there when it is not flat', () => {
  const track = cleanTrack({ name: 'Pipe', pieces: [makePiece('straight', { curve: 30 }), makePiece('turn', { curve: -99 }), makePiece('straight')] });
  assert.deepEqual(track.pieces.map((p) => p.curve), [30, -45, undefined]);
  assert.deepEqual(decodeTrack(encodeTrack(track)).pieces, track.pieces);
  const key = trackKey({ ...track, id: 'a' });
  const flat = cleanTrack({ ...track, pieces: track.pieces.map(({ curve, ...p }) => p) });
  assert.notEqual(trackKey({ ...flat, id: 'a' }), key);
  assert.ok(!('curve' in makePiece('straight')) && !('curve' in cleanTrack({ pieces: [{ type: 'straight', curve: 0 }] }).pieces[0]));
});
