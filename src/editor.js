// The track editor. A run is a chain of pieces: add one and it snaps onto the end of
// the piece before it, change one and everything after it moves along.
import * as T from '../vendor/three.module.min.js';
import { PIECES, CURVE, THEMES, MAX_PIECES, MAX_ITEMS, MAX_PAINT, MAX_SNOW, MAX_SIGNS, MAX_BEARS, MAX_STOPS, MAX_TEXT, ROCK, TREE, SIGN, BEAR, RAMP, PAINT, SNOW, SNOW_ON, ICE_ON, SOIL_ON, cellFor, groundOf, CLEAR, cleanItem, makePiece, encodeTrack, packMoguls, packPaint, partOf } from './pieces.js';
import { Course } from './course.js';
import { dirOf } from './keys.js';
import { Bears } from './bears.js';
import { Cones } from './cones.js';
import { pieceHighlight, itemRing, brushRing, pathMarks, dispose } from './course-mesh.js';
import { saveCustom } from './store.js';
import { pieceIcon } from './icons.js';
import { lengthOf } from './length.js';
import { remade, reveal } from './motion.js';

const $ = (id) => document.getElementById(id);
const FULL = `A level can have up to ${MAX_ITEMS} cones, rocks, trees, signs, bears and ramps.`;
const CROWDED = `A level can have up to ${MAX_BEARS} bears.`;
const POSTED = `A level can have up to ${MAX_SIGNS} signs.`;
const DETAIL = 'This level has as much paint as it can hold.';
const LUMPY = 'This level has as many moguls as it can hold.';
const TOOLS = ['cone', 'rock', 'tree', 'sign', 'bear', 'ramp', 'texture', 'mogul'];
const BRUSHES = {
  texture: { title: 'Texture brush', width: { label: 'Width', min: 1, max: 20, step: 0.5, unit: ' m' }, ways: ['Ice', 'Soil', 'Snow'], tip: 'Press and hold on the track to paint. Drag beside the track to look around.' },
  mogul: { title: 'Mogul brush', width: { label: 'Width', min: 2, max: 8, step: 0.5, unit: ' m' }, ways: ['Raise', 'Flatten'], tip: 'Press and hold on the track. The longer you hold, the higher the snow. Drag beside the track to look around.' },
};
const sides = (v, text) => (v ? `${v > 0 ? 'Raised' : 'Lowered'} ${text.replace('-', '')}` : 'Flat');
const PILE = 1.1; // metres a second under a held brush
const START = { label: 'Start speed', min: 0, max: 200, step: 5, def: 65, unit: ' km/h' };
const TALL = 0.3; // how high a mogul can get, as a share of its width
const painted = (p) => (p.paint?.length || 0) + (p.paint2?.length || 0);
const copy = (v) => JSON.parse(JSON.stringify(v));

export class Editor {
  constructor(stage, { timer, onTest, onExit }) {
    this.stage = stage;
    this.timer = timer;
    this.onTest = onTest;
    this.orbit = { target: new T.Vector3(), yaw: 0.6, pitch: 0.62, dist: 90 };
    this.goal = { target: new T.Vector3(), dist: 90 };
    this.pointers = new Map();
    this.active = false;
    this.item = null; // the picked cone, rock or ramp: { piece, k }
    this.board = null; // what was copied last, a piece or something on one. Stays when changing levels.
    this.cursor = null; // where the mouse is, if it has moved since the last copy or paste
    this.laying = false; // clicking adds stops to the picked bear's path
    this.clock = 0; // for bears out walking
    this.tool = null; // one of TOOLS while placing or painting
    this.brushes = { texture: { width: 3, way: 0 }, mogul: { width: 4, way: 0 } }; // `way`: which of its ways is picked
    this.stroke = null; // the brush stroke being painted
    this.hit = Course.hit();

    for (const kind of TOOLS) $('place-' + kind).onclick = () => this.setTool(this.tool === kind ? null : kind);
    $('ed-add').append(...Object.entries(PIECES).map(([type, def]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'add-' + type;
      b.innerHTML = pieceIcon({ type, dir: 1 });
      b.append(def.label);
      b.onclick = () => this.add(type);
      return b;
    }));
    $('ed-theme').append(...THEMES.map((t) => new Option(t[0].toUpperCase() + t.slice(1), t)));
    $('ed-name').oninput = () => { this.track.name = $('ed-name').value.trim() || 'Untitled level'; this.save(); };
    $('ed-theme').onchange = () => { this.remember(); this.track.theme = $('ed-theme').value; this.changed(true); };
    $('ed-undo').onclick = () => this.undo();
    $('ed-redo').onclick = () => this.redo();
    $('ed-test').onclick = () => this.onTest(null);
    $('ed-test-here').onclick = () => this.onTest(this.sel, this.speedAt(this.track.pieces[this.sel]) / 3.6);
    this.speeds = new WeakMap(); // km/h to test each piece from
    this.lastSpeed = START.def;
    $('ed-exit').onclick = () => onExit();
    $('ed-share').onclick = () => this.share();
    $('ed-copy').onclick = () => this.copyPiece();
    $('ed-delete').onclick = () => this.remove();
    $('ed-left').onclick = () => this.move(-1);
    $('ed-right').onclick = () => this.move(1);
    this.bindView(stage.renderer.domElement);
  }

  open(track, keepView = false) {
    this.active = true;
    if (this.track?.id !== track.id) { this.past = []; this.future = []; this.sel = track.pieces.length - 1; }
    this.track = track;
    this.item = null;
    this.setTool(null);
    $('ed-name').value = track.name;
    $('ed-theme').value = track.theme;
    this.shown = '';
    reveal($('ed-strip'));
    this.changed(true);
    if (!keepView) this.lookAtPiece(true);
  }

  close() {
    this.active = false;
    clearTimeout(this.later);
    this.drag = this.stroke = this.hover = null;
    this.ring(null);
    this.mark(null);
    this.standCones(false);
  }

  // ---- Changes ----

  shot() {
    const { pieces, theme, start, finish } = this.track;
    return copy({ pieces, theme, start, finish, sel: this.sel });
  }

  remember() {
    this.past.push(this.shot());
    if (this.past.length > 200) this.past.shift();
    this.future = [];
  }

  restore(from, to) {
    if (!from.length || this.stroke) return;
    to.push(this.shot());
    const { sel, ...was } = from.pop();
    Object.assign(this.track, { start: undefined, finish: undefined }, was);
    this.sel = Math.min(sel, was.pieces.length - 1);
    this.item = null;
    $('ed-theme').value = was.theme;
    this.changed(true);
  }
  undo() { this.restore(this.past, this.future); }
  redo() { this.restore(this.future, this.past); }

  add(type) {
    const { pieces } = this.track;
    this.item = null;
    this.leaveBrush();
    if (pieces.length >= MAX_PIECES) return this.say(`A level can have up to ${MAX_PIECES} pieces.`);
    this.remember();
    const near = pieces[this.sel];
    const over = {};
    if (near) {
      const w = PIECES[type].params.width;
      over.width = Math.min(w.max, Math.max(w.min, near.width));
    }
    pieces.splice(++this.sel, 0, makePiece(type, over));
    this.fresh = pieces[this.sel];
    this.changed(true);
    this.lookAtPiece();
  }

  copyPiece() {
    if (this.track.pieces[this.sel]) this.insertPiece(this.track.pieces[this.sel]);
  }

  // Puts a copy of a piece after the picked one, with everything on it.
  insertPiece(p) {
    const { pieces } = this.track;
    this.item = null;
    this.leaveBrush();
    if (pieces.length >= MAX_PIECES) return this.say(`A level can have up to ${MAX_PIECES} pieces.`);
    const no = this.noRoom(p.items || []);
    if (no) return this.say(no);
    if (this.paintCount() + painted(p) > MAX_PAINT) return this.say(DETAIL);
    if (p.moguls && this.snowCount() + p.moguls.length > MAX_SNOW) return this.say(LUMPY);
    this.remember();
    this.sel = Math.min(this.sel + 1, pieces.length);
    pieces.splice(this.sel, 0, copy(p));
    this.fresh = pieces[this.sel];
    this.changed(true);
    this.lookAtPiece();
  }

  // ---- Copy and paste ----

  copyPicked() {
    const { piece, k } = this.item || {};
    const picked = this.item ? this.itemsOf(piece)[k] : this.track.pieces[this.sel];
    if (!picked) return this.say('Pick something to copy first.');
    this.board = copy(this.item ? { item: picked } : { part: picked });
    this.cursor = null;
    this.say(this.item ? `Copied the ${picked[0]}. Point at the track to choose where to paste it.` : `Copied the ${PIECES[picked.type].label.toLowerCase()}.`);
  }

  paste() {
    if (this.stroke || this.drag) return;
    if (!this.board) return this.say('Copy something first.');
    if (this.board.part) return this.insertPiece(this.board.part);
    const { item } = this.board;
    this.leaveBrush();
    const spot = (this.cursor && this.spotAt(this.cursor)) || this.besides(item);
    if (!spot) return this.say(`There is no room for the ${item[0]} here. Point at the track to choose a place.`);
    if (this.putItem(copy(item), spot)) this.cursor = null;
  }

  // A free spot for a copy: a little further down the run than what is picked, or on the picked piece.
  besides(item) {
    const { samples, cones, solids, bears, ramps } = this.stage.course;
    const [kind] = item;
    const from = this.found();
    const own = samples.filter((s) => s.piece === this.sel);
    const at = from ? samples.findIndex((s) => s.piece === from.piece && s.m === Math.floor(from.m)) : samples.indexOf(own[own.length >> 1]);
    if (at < 0) return null;
    const x = from ? from.x : 0;
    const gap = kind === 'ramp' ? Math.ceil(item[4]) + 1 : kind === 'cone' ? 2 : 4;
    const taken = [...cones, ...solids, ...bears, ...ramps];
    const tries = from ? [] : [at];
    for (let n = 1; n < 30; n++) tries.push(at + n * gap);
    for (let n = 1; n < 30; n++) tries.push(at - n * gap);
    for (const i of tries) {
      const s = samples[i];
      if (!s || this.refuse(kind, s)) continue;
      // All of a ramp has to fit on the straights there
      const fits = (o) => o?.run === s.run && this.track.pieces[o.piece]?.type === 'straight';
      if (kind === 'ramp' && !samples.slice(Math.max(0, Math.floor(i - item[4] / 2)), Math.ceil(i + item[4] / 2)).every(fits)) continue;
      const side = Math.max(0, s.w / 2 - 0.5);
      const spot = { piece: s.piece, m: s.m, x: Math.min(side, Math.max(-side, x)) };
      const near = (o) => o.piece === s.piece && Math.abs(o.m - s.m) < gap * 0.6 && Math.abs(o.x - spot.x) < gap * 0.6;
      if (!taken.some(near)) return spot;
    }
    return null;
  }

  remove() {
    if (this.item) return this.removeItem();
    if (!this.track.pieces[this.sel]) return;
    this.remember();
    this.track.pieces.splice(this.sel, 1);
    this.sel = Math.min(this.sel, this.track.pieces.length - 1);
    if (this.sel < 0 && this.track.pieces.length) this.sel = 0;
    this.changed(true);
    this.lookAtPiece();
  }

  // ---- Cones, rocks and ramps ----

  setTool(kind) {
    this.tool = kind;
    this.laying = false;
    this.ring(null);
    for (const k of TOOLS) $('place-' + k).setAttribute('aria-pressed', String(k === kind));
    this.stage.renderer.domElement.style.cursor = kind ? 'crosshair' : '';
    if (this.brush) {
      this.item = null;
      this.say(BRUSHES[kind].tip);
    } else if (kind === 'ramp') this.say('Click a straight to put down a ramp. Drag one to move it.');
    else if (kind) this.say(`Click the track to put down a ${kind}. Drag one to move it.`);
    this.panel();
    this.mark(this.sel);
  }

  get brush() { return this.brushes[this.tool]; } // the one in use, if any
  leaveBrush() { if (this.brush) this.setTool(null); }

  parts() { return [this.track.start, ...this.track.pieces, this.track.finish].filter(Boolean); }
  itemCount() { return this.parts().reduce((n, p) => n + (p.items?.length || 0), 0); }
  paintCount() { return this.parts().reduce((n, p) => n + painted(p), 0); }
  countOf(kind) { return this.parts().reduce((n, p) => n + (p.items || []).filter((o) => o[0] === kind).length, 0); }
  snowCount() { return this.parts().reduce((n, p) => n + (p.moguls?.length || 0), 0); }
  itemsOf(piece) { return (partOf(this.track, piece).items ??= []); }

  // Where the pointer meets the track: the piece, metres along it, and metres right of its middle.
  // Piece -1 is the start, and the one after the last piece is the finish.
  spotAt(e, onRamps = true) {
    const { picks, ramps, paint } = this.stage.courseGroup.userData;
    const [hit] = this.ray(e).intersectObjects([...picks, ...paint.group.children, ...(onRamps ? ramps : [])], false);
    const { course } = this.stage;
    if (!hit || !course.query(hit.point, this.hit, 0.5, -1, 6)) return null;
    const { piece, m } = course.samples[this.hit.i];
    return { piece, m: m + this.hit.u, x: this.hit.x, s: this.hit.i + this.hit.u };
  }

  // Why something cannot stand here, or nothing if it can.
  refuse(kind, { piece, m }) {
    const { pieces } = this.track;
    if (kind === 'ramp') return pieces[piece]?.type === 'straight' ? '' : 'Ramps only go on straights.';
    if (piece === pieces.length) return 'Cones, rocks, trees, signs and bears cannot go at the finish.';
    if (piece < 0 && m < CLEAR) return 'The skier starts here, so this spot stays clear.';
    const s = this.stage.course.samples.find((a) => a.piece === piece && a.m === Math.floor(m));
    return !s || s.n.y > 0 ? '' : 'Cones, rocks, trees, signs and bears cannot go on the upside down part of a loop.';
  }

  // The cone, rock or ramp under the pointer, with some slack for fingers.
  itemAt(e) {
    const { camera, course } = this.stage;
    const { picks, ramps } = this.stage.courseGroup.userData;
    const [ground] = this.ray(e).intersectObjects([...picks, ...ramps], false);
    const scale = innerHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    let best = null;
    let near = Infinity;
    // Bears are picked where they are at the moment, and the stops of a picked bear before anything else.
    const stops = (this.bear?.path || []).slice(1).map((q, stop) => {
      const at = { p: new T.Vector3(), n: new T.Vector3() };
      course.spot(q.s, q.x, at);
      return { ...this.item, stop, ...at, size: 0.7 };
    });
    const bears = course.bears.map((o, i) => ({ ...o, p: this.bears.list[i].p, kind: 'bear' }));
    for (const o of [...stops, ...(this.laying ? [] : [...bears, ...course.cones, ...course.solids])]) {
      const v = o.p.clone().addScaledVector(o.up || o.n, o.kind === 'tree' ? o.size * 2.4 : o.kind === 'sign' ? o.mid : o.kind === 'bear' ? o.size : o.stop >= 0 ? 0 : o.size ? o.size * 0.5 : 0.45);
      if (best?.stop >= 0 && !(o.stop >= 0)) break;
      const away = v.distanceTo(camera.position);
      if (ground && away > ground.distance + 4) continue;
      v.project(camera);
      if (v.z > 1) continue;
      const d = Math.hypot(((v.x + 1) / 2) * innerWidth - e.clientX, ((1 - v.y) / 2) * innerHeight - e.clientY);
      const reach = Math.max(e.pointerType === 'touch' ? 20 : 10, ((o.kind === 'tree' ? o.size * 1.5 : o.kind === 'sign' || o.kind === 'bear' ? o.size * 1.1 : o.size || 0.5) * scale) / away);
      if (d < reach && d < near) { near = d; best = { piece: o.piece, k: o.k, stop: o.stop }; }
    }
    // The others can be put on top of a ramp, so their tools do not pick the ramp up.
    if (best || this.laying || (this.tool && this.tool !== 'ramp')) return best;
    return ground?.object.userData.item || null;
  }

  // Why these things cannot be added to the level, or nothing if they can.
  noRoom(items) {
    const more = (kind) => items.filter((o) => o[0] === kind).length;
    if (items.length && this.itemCount() + items.length > MAX_ITEMS) return FULL;
    if (more('sign') && this.countOf('sign') + more('sign') > MAX_SIGNS) return POSTED;
    if (more('bear') && this.countOf('bear') + more('bear') > MAX_BEARS) return CROWDED;
    return '';
  }

  addItem(kind, spot) {
    // The rest takes its default. A bear starts out walking across the run.
    const more = { sign: ['Your message'], bear: [0, [[0, spot.x > 0 ? -7 : 7]]] }[kind] || [];
    // Ready to type, except on phones, where the keyboard would cover the level.
    if (this.putItem([kind, 0, 0, null, null, ...more], spot) && kind === 'sign' && !matchMedia('(pointer: coarse)').matches) $('sign-text').select();
  }

  // Puts something down and picks it. Returns whether there was room.
  putItem(raw, spot) {
    const no = this.refuse(raw[0], spot) || this.noRoom([raw]);
    if (no) { this.say(no); return false; }
    this.remember();
    const items = this.itemsOf(spot.piece);
    items.push(cleanItem([raw[0], spot.m, spot.x, ...raw.slice(3)]));
    this.selectItem({ piece: spot.piece, k: items.length - 1 }, true);
    return true;
  }

  removeItem() {
    const { piece, k } = this.item;
    this.remember();
    this.itemsOf(piece).splice(k, 1);
    this.item = null;
    this.placed();
  }

  // ---- The path of a bear ----

  get bear() { const o = this.item && this.found(); return o?.path ? o : null; } // the picked one

  // Puts a stop of the picked bear where the pointer is, or adds one at the end.
  setStop(j, spot) {
    const { bear } = this;
    const { samples } = this.stage.course;
    if (!bear) return;
    if (samples[Math.floor(spot.s)].run !== samples[bear.i].run) return this.say('A bear cannot cross a gap.');
    const raw = this.itemsOf(bear.piece)[bear.k];
    raw[6][j] = [spot.s - bear.path[0].s, spot.x - bear.x];
    this.itemsOf(bear.piece)[bear.k] = cleanItem(raw);
    this.placed();
  }

  addStop(spot) {
    const { length } = this.bear.stops;
    if (length >= MAX_STOPS) return this.say(`A path can have up to ${MAX_STOPS} stops.`);
    this.remember();
    this.setStop(length, spot);
  }

  // Puts the picked item somewhere else, on another piece if need be.
  moveItem(spot) {
    const { piece, k } = this.item;
    const from = this.itemsOf(piece);
    const now = cleanItem([from[k][0], spot.m, spot.x, ...from[k].slice(3)]);
    const no = this.refuse(now[0], spot);
    if (no) return this.say(no);
    if (spot.piece === piece) from[k] = now;
    else {
      const to = this.itemsOf(spot.piece);
      from.splice(k, 1);
      to.push(now);
      this.item = { piece: spot.piece, k: to.length - 1 };
      this.sel = spot.piece;
    }
    this.placed();
  }

  selectItem(item, rebuilt = false) {
    if (this.item?.piece !== item.piece || this.item.k !== item.k) this.laying = false;
    this.item = item;
    this.sel = item.piece;
    if (rebuilt) return this.placed();
    this.strip();
    this.panel();
    this.mark(this.sel);
  }

  // After cones, rocks or ramps change. The track itself has not, so the mountain can stay.
  placed(panel = true) {
    for (const p of this.parts()) if (p.items && !p.items.length) delete p.items;
    clearTimeout(this.later);
    this.stage.reshape(this.track);
    this.standCones();
    this.mark(this.sel);
    if (panel) this.panel();
    this.stats();
    this.strip();
    this.save();
    this.buttons();
  }

  // ---- Brushes ----

  // A yellow ring where the brush would paint.
  ring(spot) {
    if (this.halo) { this.stage.scene.remove(this.halo); dispose(this.halo); this.halo = null; }
    if (!spot) return;
    const { c, r, n, t } = this.hit;
    const { course } = this.stage;
    if (course.curved) {
      const at = { p: new T.Vector3(), n: new T.Vector3() };
      const { r: right, t: along } = course.spot(spot.s, spot.x, at);
      this.halo = brushRing(this.brush.width / 2, { right, t: along, ...at });
    } else this.halo = brushRing(this.brush.width / 2, { right: r, n, t, p: c.clone().addScaledVector(r, spot.x) });
    this.stage.scene.add(this.halo);
  }

  startStroke(e, spot) {
    this.remember();
    this.stroke = { pointer: e.pointerId, began: performance.now(), last: null, pieces: new Set(), to: spot, piles: this.tool === 'mogul' };
    if (this.stroke.piles) {
      this.stage.course.startPiling();
      this.pile(0.1);
    } else this.paintTo(spot);
  }

  // Heaps up the snow under the brush for a moment, shared out over the way it has moved since the last.
  pile(dt) {
    const { stroke } = this;
    if (!stroke.to) { stroke.last = null; return; }
    this.sweep(stroke.to, 1, (s, x, radius, run, steps) => this.heap(s, x, radius, run, (dt * PILE) / steps));
  }

  heap(s, x, radius, run, by) {
    const { course } = this.stage;
    const { samples, bumps } = course;
    const { cols, step, most } = SNOW;
    const reach = radius + 0.5;
    const top = Math.min(step * most, radius * 2 * TALL);
    for (let i = Math.max(0, Math.ceil(s - reach)); i <= s + reach; i++) {
      if (samples[i]?.run !== run) continue;
      for (let c = 0; c < cols; c++) {
        const near = 1 - ((i - s) ** 2 + (c - 10 - x) ** 2) / reach ** 2;
        if (near <= 0 || !course.mayPile(i, c - 10)) continue;
        const k = i * cols + c;
        const was = bumps[k];
        // Round on top however long it is held, and never lower than it was.
        const now = this.brush.way === 0 ? Math.max(was, Math.min(top * near, was + by * near)) : Math.max(0, was - by * 1.6 * near);
        if (now === was) continue;
        bumps[k] = now;
        this.stroke.pieces.add(samples[i].piece);
      }
    }
  }

  // Paints from the last spot to this one. Goes by distance along the run, so one side of a loop
  // or a crossing never paints the other.
  paintTo(spot) {
    if (!spot) { this.stroke.last = null; return; }
    this.sweep(spot, 0.5, (s, x, radius, run) => this.dab(s, x, radius, run));
  }

  sweep(spot, gap, dab) {
    const { stroke } = this;
    const { course, courseGroup } = this.stage;
    const radius = this.brush.width / 2;
    const run = (at) => course.samples[Math.floor(at.s)].run;
    const near = stroke.last && Math.abs(stroke.last.s - spot.s) < 60 && run(stroke.last) === run(spot);
    const from = near ? stroke.last : spot;
    const steps = Math.max(1, Math.ceil(Math.hypot(spot.s - from.s, spot.x - from.x) / (radius * gap)));
    for (let i = 1; i <= steps; i++) dab(from.s + ((spot.s - from.s) * i) / steps, from.x + ((spot.x - from.x) * i) / steps, radius, run(spot), steps);
    courseGroup.userData.paint.update(Math.min(from.s, spot.s) - radius - 2, Math.max(from.s, spot.s) + radius + 2);
    stroke.last = spot;
  }

  dab(s, x, radius, run) {
    const { samples, paint } = this.stage.course;
    const { cols, rows, cell } = PAINT;
    const ground = [ICE_ON, SOIL_ON, SNOW_ON][this.brush.way];
    for (let row = Math.max(0, Math.floor((s - radius) / cell)); row * cell <= s + radius; row++) {
      const a = samples[row >> 1];
      if (!a || a.run !== run) continue;
      const half = radius ** 2 - ((row + 0.5) * cell - s) ** 2;
      if (half < 0) continue;
      for (let col = 0; col < cols; col++) {
        const across = (col + 0.5) * cell - 10;
        if ((across - x) ** 2 > half || Math.abs(across) > a.w / 2) continue;
        const on = cellFor(groundOf(a), ground);
        let mask = paint.get(a.piece);
        if (!mask) {
          if (!on) continue;
          paint.set(a.piece, (mask = new Uint8Array(cols * rows)));
        }
        const k = (a.m * 2 + (row & 1)) * cols + col;
        if (mask[k] === on) continue;
        mask[k] = on;
        this.stroke.pieces.add(a.piece);
      }
    }
  }

  endStroke(keep = true) {
    const { pieces, piles } = this.stroke;
    this.stroke = null;
    if (!pieces.size) {
      this.past.pop();
      if (piles && keep && this.brush.way === 0) this.say('Moguls keep clear of the edges, gaps, the finish and the skier at the start.');
      return this.buttons();
    }
    for (const id of pieces) {
      const part = partOf(this.track, id);
      if (piles) {
        part.moguls = packMoguls(this.stage.course.heights(id));
        if (!part.moguls) delete part.moguls;
        continue;
      }
      for (const [k, cell] of [['paint', 1], ['paint2', 2]]) {
        part[k] = packPaint(this.stage.course.paint.get(id), cell);
        if (!part[k].length) delete part[k];
      }
    }
    const full = piles ? this.snowCount() > MAX_SNOW : this.paintCount() > MAX_PAINT;
    if (full || !keep) {
      this.restore(this.past, []);
      if (full) this.say(piles ? LUMPY : DETAIL);
      return;
    }
    if (piles) return this.placed(); // things on the snow move with it
    this.save();
    this.buttons();
  }

  standCones(on = true) {
    if (this.cones) { this.stage.scene.remove(this.cones); dispose(this.cones); this.cones = null; }
    if (this.bears) { this.stage.scene.remove(this.bears.group); dispose(this.bears.group); this.bears = null; }
    if (!on) return;
    this.bears = new Bears(this.stage.course, this.stage.mountain.height);
    this.stage.scene.add(this.bears.group);
    this.walkBears(0);
    this.cones = new Cones(this.stage.course, this.stage.look, this.stage.mountain.height).mesh;
    this.stage.scene.add(this.cones);
  }

  // Bears walk their paths while you build. The picked one waits where it starts.
  walkBears(dt) {
    if (!this.bears) return;
    const picked = this.bear;
    this.bears.draw(this.clock += dt, dt, picked ? this.stage.course.bears.indexOf(picked) : -1);
  }

  buttons() {
    $('ed-undo').disabled = !this.past.length;
    $('ed-redo').disabled = !this.future.length;
  }

  move(by) {
    const { pieces } = this.track;
    const to = this.sel + by;
    if (!pieces[this.sel] || to < 0 || to >= pieces.length) return;
    this.remember();
    [pieces[this.sel], pieces[to]] = [pieces[to], pieces[this.sel]];
    this.sel = to;
    this.changed(true);
    this.lookAtPiece();
  }

  select(i, look = true) {
    this.leaveBrush();
    this.sel = i;
    this.item = null;
    this.panel();
    this.strip();
    this.mark(i);
    if (look) this.lookAtPiece();
  }

  // The ribbon updates at once. The mountain takes longer, so it waits for a pause.
  changed(full) {
    clearTimeout(this.later);
    if (full) { this.stage.load(this.track); this.panel(); } else {
      this.stage.reshape(this.track);
      this.later = setTimeout(() => { this.stage.load(this.track); this.mark(this.sel); }, 260);
    }
    this.standCones();
    this.bad = this.stage.course.overlaps();
    this.strip();
    this.mark(this.sel);
    this.save();
    this.buttons();
    this.stats();
    if (this.bad.size) this.say('The red pieces run into another part of the course.', true);
    else if (this.warned) this.say('');
    this.warned = this.bad.size > 0;
  }

  save() { if (!saveCustom(this.track)) this.say('This browser is not saving data. Use Share to keep a copy of this level.', true); }

  say(text, stay = false) {
    $('ed-note').textContent = text;
    $('ed-note').hidden = !text;
    clearTimeout(this.noteTimer);
    if (text && !stay) this.noteTimer = setTimeout(() => { $('ed-note').hidden = true; }, 3500);
  }

  async share() {
    const code = encodeTrack(this.track);
    $('share-code').value = code;
    $('share').showModal();
    $('share-code').select();
  }

  // ---- Panels ----

  strip() {
    const box = $('ed-strip');
    const items = this.track.pieces.map((p, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = pieceIcon(p);
      b.title = PIECES[p.type].label;
      b.setAttribute('aria-label', `Piece ${i + 1}: ${PIECES[p.type].label}`);
      b.setAttribute('aria-pressed', String(i === this.sel));
      b.classList.toggle('bad', !!this.bad?.has(i));
      b.classList.toggle('ice', p.ice);
      b.classList.toggle('soil', !!p.soil);
      b.classList.toggle('fresh', p === this.fresh);
      b.onclick = () => this.select(i);
      return b;
    });
    this.fresh = null;
    box.replaceChildren(label('Start'), ...items, label('Finish'));
    remade(box);
    const on = items[this.sel];
    if (on) box.scrollLeft = on.offsetLeft - box.clientWidth / 2 + 24;
  }

  panel() {
    if (!this.track) return;
    const p = this.track.pieces[this.sel];
    const ice = !!this.brush;
    $('ed-panel').hidden = !p && !this.item && !ice;
    for (const id of ['ed-left', 'ed-right', 'ed-copy']) $(id).hidden = !!this.item || ice;
    $('ed-delete').hidden = ice;
    $('ed-from').hidden = !!this.item || ice || !p;
    // Slides in for something else than before, not while sliders or the mouse change what is there.
    const now = this.tool && ice ? this.tool : this.item ? `${this.item.piece} ${this.item.k}` : p ? `${this.sel} ${p.type}` : '';
    if (now !== this.shown && now && !this.drag?.moved) reveal($('ed-panel'));
    this.shown = now;
    this.fill(p, ice);
    remade($('ed-params'));
    remade($('ed-speed'));
  }

  fill(p, ice) {
    if (ice) return this.brushPanel();
    if (this.item) return this.itemPanel();
    if (!p) return;
    const def = PIECES[p.type];
    $('ed-title').textContent = def.label;
    const rows = Object.entries(def.params).map(([k, d]) => {
      const row = document.createElement('label');
      const id = 'param-' + k;
      const name = document.createElement('span');
      name.textContent = d.label;
      row.append(name);
      if (d.choice) {
        const s = document.createElement('select');
        s.id = id;
        for (const [v, text] of d.choice) s.append(new Option(text, v));
        s.value = p[k];
        s.onchange = () => { this.remember(); p[k] = Number(s.value); this.changed(true); };
        row.append(s);
        return row;
      }
      return this.slider(id, d, p[k], (v) => { p[k] = v; this.changed(false); });
    });
    rows.push(this.slider('param-curve', { ...CURVE, text: sides }, p.curve || 0, (v) => { if (v) p.curve = v; else delete p.curve; this.changed(false); }));
    for (const [k, text] of [['walls', 'Side walls'], ['ice', 'All ice'], ['soil', 'All soil']]) {
      const row = document.createElement('label');
      row.className = 'check';
      const c = Object.assign(document.createElement('input'), { type: 'checkbox', id: 'param-' + k, checked: !!p[k] });
      c.onchange = () => {
        this.remember();
        if (k === 'walls') p.walls = c.checked;
        else {
          // The boxes cover the whole piece, and it can only be one of them
          p.ice = k === 'ice' && c.checked;
          if (k === 'soil' && c.checked) p.soil = true; else delete p.soil;
          delete p.paint;
          delete p.paint2;
        }
        this.changed(true);
      };
      row.append(c, text);
      rows.push(row);
    }
    if (p.type === 'turn' || p.type === 'jump') {
      const alike = this.track.pieces.filter((o) => o.type === p.type);
      for (const [id, text, these] of [['signs', p.type === 'turn' ? 'Turn signs' : 'Jump sign', [p]], ['all-signs', `On all ${p.type}s`, alike]]) {
        const row = document.createElement('label');
        row.className = 'check';
        const c = Object.assign(document.createElement('input'), { type: 'checkbox', id: 'param-' + id, checked: these.every((o) => o.signs !== false) });
        c.onchange = () => {
          this.remember();
          for (const o of these) if (c.checked) delete o.signs; else o.signs = false;
          this.changed(true);
        };
        row.append(c, text);
        rows.push(row);
      }
    }
    $('ed-params').replaceChildren(...rows);
    // Not part of the level, so there is nothing to undo
    $('ed-speed').replaceChildren(this.slider('test-speed', START, this.speedAt(p), (v) => { this.speeds.set(p, v); this.lastSpeed = v; }, false));
    $('ed-left').disabled = this.sel <= 0;
    $('ed-right').disabled = this.sel >= this.track.pieces.length - 1;
  }

  // The length shows up a little after the last change, once the level has been timed.
  stats() {
    const { samples, finish } = this.stage.course;
    const time = this.timer.of(this.track);
    this.untimed = time === undefined ? performance.now() : 0;
    $('ed-stats').textContent = `${time ? `${lengthOf(time)}, ` : ''}${samples.length} m long, ${Math.round(samples[0].p.y - finish.s.p.y)} m down`;
  }

  // Whether it is time to have the level timed.
  settled(now) {
    if (!this.untimed || this.drag || this.stroke || now - this.untimed < 700) return false;
    if (!this.timer.now) this.timer.want([this.track]);
    return true;
  }

  // How fast to be going when testing from a piece: what it was set to there, or else anywhere.
  speedAt(p) { return this.speeds.get(p) ?? this.lastSpeed; }

  slider(id, d, value, set, undo = true) {
    const row = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = d.label;
    const out = document.createElement('output');
    const r = Object.assign(document.createElement('input'), { type: 'range', id, min: d.min, max: d.max, step: d.step, value });
    const show = (v) => { const text = +Number(v).toFixed(1) + (d.unit || ''); out.textContent = d.text ? d.text(+v, text) : text; };
    let first = true;
    r.oninput = () => {
      if (first && undo) { this.remember(); first = false; }
      show(r.value);
      set(Number(r.value));
    };
    r.onchange = () => { first = true; };
    show(value);
    row.append(name, out, r);
    return row;
  }

  brushPanel() {
    const { brush, tool } = this;
    const { title, width, ways } = BRUSHES[tool];
    $('ed-title').textContent = title;
    const kinds = ways.map((text, i) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', id: 'brush-' + text.toLowerCase(), textContent: text });
      b.className = 'half';
      b.setAttribute('aria-pressed', String(brush.way === i));
      b.onclick = () => { brush.way = i; this.panel(); };
      return b;
    });
    const row = Object.assign(document.createElement('div'), { className: 'ways' });
    row.append(...kinds);
    $('ed-params').replaceChildren(this.slider('brush-width', width, brush.width, (v) => { brush.width = v; }, false), row);
  }

  itemPanel() {
    const o = this.found();
    if (!o) return;
    const s = this.stage.course.samples.filter((a) => a.piece === o.piece);
    const half = s[0].w / 2 - 0.5;
    const raw = this.itemsOf(o.piece)[o.k];
    const kind = raw[0];
    const place = (i, v, panel = false) => {
      const now = this.found();
      const items = this.itemsOf(this.item.piece);
      const next = [kind, now.m, now.x, ...items[this.item.k].slice(3)];
      next[i] = v;
      const no = this.refuse(kind, { piece: this.item.piece, m: next[1] });
      if (no) return this.say(no);
      items[this.item.k] = cleanItem(next);
      this.placed(panel);
    };
    $('ed-title').textContent = kind[0].toUpperCase() + kind.slice(1);
    const rows = [
      this.slider('item-along', { label: 'Along the piece', min: o.piece < 0 ? CLEAR : 0, max: s.at(-1).m + (kind === 'ramp' ? 1 : 0), step: 0.1, unit: ' m' }, o.m, (v) => place(1, v)),
      this.slider('item-across', { label: 'Left or right', min: -half, max: half, step: 0.1, unit: ' m' }, o.x, (v) => place(2, v)),
    ];
    const size = { rock: { ...ROCK, unit: ' m' }, tree: TREE }[kind];
    if (size) rows.push(this.slider('item-size', { label: 'Size', step: 0.1, ...size }, o.size, (v) => place(3, v)));
    if (kind === 'sign') {
      const label = document.createElement('label');
      const box = Object.assign(document.createElement('textarea'), { id: 'sign-text', rows: 3, maxLength: MAX_TEXT, value: raw[5] });
      let first = true;
      box.oninput = () => {
        if (first) { this.remember(); first = false; }
        place(5, box.value);
      };
      box.onblur = () => { first = true; };
      const name = document.createElement('span');
      name.textContent = 'Message';
      label.append(name, box);
      rows.unshift(label);
      Object.entries(SIGN).forEach(([k, d], i) => rows.push(this.slider('sign-' + k, d, raw[3 + i], (v) => place(3 + i, v))));
    }
    if (kind === 'bear') {
      const button = (id, text, onclick, on) => {
        const b = Object.assign(document.createElement('button'), { type: 'button', id, textContent: text, className: 'half', onclick });
        if (on !== undefined) b.setAttribute('aria-pressed', String(on));
        return b;
      };
      const ways = ['There and back', 'Round'].map((text, i) => button(i ? 'bear-round' : 'bear-back', text, () => { this.remember(); place(5, i, true); }, raw[5] === i));
      const add = button('bear-add', 'Add stops', () => {
        this.laying = !this.laying;
        if (this.laying) this.say('Click the track to add stops to the path. Drag a stop to move it.');
        this.panel();
      }, this.laying);
      const less = button('bear-less', 'Remove stop', () => { this.remember(); place(6, raw[6].slice(0, -1), true); });
      less.disabled = !raw[6].length;
      rows.unshift(...ways, add, less);
      Object.entries(BEAR).forEach(([k, d], i) => rows.push(this.slider('bear-' + k, d, raw[3 + i], (v) => place(3 + i, v))));
    }
    if (kind === 'ramp') {
      const most = { length: o.room, width: s[0].w };
      const sizes = Object.entries(RAMP).map(([k, d], i) => (
        this.slider('ramp-' + k, { ...d, max: Math.min(d.max, most[k] ?? d.max) }, raw[3 + i] ?? d.def, (v) => {
          place(3 + i, v);
          if (k === 'turned') for (const b of ways) b.setAttribute('aria-pressed', String(Math.abs(v) === Number(b.value)));
        })));
      const ways = [['Jump', 0], ['Landing', 180]].map(([text, turned]) => {
        const b = Object.assign(document.createElement('button'), { type: 'button', id: 'ramp-' + text.toLowerCase(), textContent: text, className: 'half' });
        b.value = turned;
        b.setAttribute('aria-pressed', String(Math.abs(raw[6]) === turned));
        b.onclick = () => { this.remember(); place(6, turned, true); };
        return b;
      });
      rows.unshift(...ways, ...sizes.slice(3), ...sizes.slice(0, 3)); // the angles first
    }
    $('ed-params').replaceChildren(...rows);
  }

  // The picked item as it stands in the course.
  found() {
    const { cones, solids, bears, ramps } = this.stage.course;
    return this.item && [...cones, ...solids, ...bears, ...ramps].find((o) => o.piece === this.item.piece && o.k === this.item.k);
  }

  mark(i) {
    if (this.glow) { this.stage.scene.remove(this.glow); dispose(this.glow); this.glow = null; }
    if (i === null || this.brush) return;
    const o = this.found();
    if (!o && !this.track.pieces[i]) return;
    this.glow = o?.path ? pathMarks(this.stage.course, o) : o ? itemRing(o) : pieceHighlight(this.stage.course, i);
    this.stage.scene.add(this.glow);
  }

  // ---- View ----

  lookAtPiece(snap = false) {
    const list = this.stage.course.samples.filter((s) => s.piece === this.sel);
    const s = list[Math.floor(list.length / 2)] || this.stage.course.samples[8];
    this.goal.target.copy(s.p);
    this.goal.dist = Math.min(150, Math.max(55, list.length * 1.1));
    if (snap) {
      this.orbit.target.copy(s.p);
      this.orbit.dist = this.goal.dist;
      this.orbit.yaw = Math.atan2(-s.t.x, -s.t.z) + 0.7;
    }
  }

  bindView(el) {
    let moved = 0;
    let pinch = 0;
    el.addEventListener('contextmenu', (e) => this.active && e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      if (document.activeElement?.id === 'sign-text') document.activeElement.blur();
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey });
      if (this.pointers.size === 1) moved = 0;
      pinch = 0;
      this.drag = null;
      // A second finger turns a stroke that has only just begun into a zoom.
      if (this.stroke) this.endStroke(performance.now() - this.stroke.began > 400);
      if (this.brush && this.pointers.size === 1 && e.button === 0 && !e.shiftKey) {
        const spot = this.spotAt(e);
        this.ring(spot);
        if (spot) this.startStroke(e, spot);
        return;
      }
      const item = this.pointers.size === 1 && e.button === 0 && !e.shiftKey && this.itemAt(e);
      if (item) {
        this.drag = { pointer: e.pointerId, to: null, moved: false, stop: item.stop };
        if (item.stop >= 0) return;
        this.selectItem({ piece: item.piece, k: item.k });
        // Ramps are big, so they move by the spot they were picked up at.
        const o = this.found();
        const spot = o?.l && this.spotAt(e, false);
        if (o?.l) this.drag.ramp = spot ? [o.s - spot.s, o.x - spot.x] : [0, 0];
      }
    });
    el.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!this.active) return;
      if (e.pointerType !== 'touch') this.cursor = { clientX: e.clientX, clientY: e.clientY };
      if (this.brush && (this.stroke ? this.stroke.pointer === e.pointerId : !p && e.pointerType !== 'touch')) this.hover = { clientX: e.clientX, clientY: e.clientY };
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (this.stroke) return;
      if (this.drag) {
        if (moved > 5) this.drag.to = { clientX: e.clientX, clientY: e.clientY };
        return;
      }
      const o = this.orbit;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.zoom(pinch / d);
        pinch = d;
        this.pan(dx / 2, dy / 2);
      } else if (p.pan) this.pan(dx, dy);
      else {
        o.yaw -= dx * 0.006;
        o.pitch = Math.min(1.5, Math.max(0.05, o.pitch + dy * 0.005));
      }
    });
    const up = (e) => {
      if (!this.pointers.delete(e.pointerId) || !this.active) return;
      if (this.stroke) {
        this.brushAlong();
        this.endStroke();
        if (e.pointerType === 'touch') this.ring(null);
        return;
      }
      if (this.drag) { this.follow(); this.drag = null; return; }
      if (e.type === 'pointerup' && moved < 6 && e.button === 0) this.pick(e);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { this.hover = this.cursor = null; if (!this.stroke) this.ring(null); });
    el.addEventListener('wheel', (e) => {
      if (!this.active) return;
      e.preventDefault();
      this.zoom(Math.exp(Math.sign(e.deltaY) * Math.min(80, Math.abs(e.deltaY)) * 0.0022));
    }, { passive: false });
  }

  zoom(by) { this.goal.dist = this.orbit.dist = Math.min(600, Math.max(12, this.orbit.dist * by)); }

  pan(dx, dy) {
    const { orbit: o, stage } = this;
    const k = (o.dist / innerHeight) * 1.25;
    const right = new T.Vector3().setFromMatrixColumn(stage.camera.matrix, 0);
    const fwd = new T.Vector3(-Math.sin(o.yaw), 0, -Math.cos(o.yaw));
    o.target.addScaledVector(right, -dx * k).addScaledVector(fwd, dy * k);
    this.goal.target.copy(o.target);
  }

  // Moves a dragged item to the pointer, once a frame at most.
  follow() {
    const { drag } = this;
    const spot = drag?.to && this.spotAt(drag.to, !drag.ramp);
    if (drag) drag.to = null;
    if (!spot) return;
    if (drag.ramp) {
      // Its middle may be on another piece than the pointer. It stops where the straights do.
      const { samples } = this.stage.course;
      const s = spot.s + drag.ramp[0];
      const on = samples[Math.floor(s)];
      if (on?.run === samples[Math.floor(spot.s)].run && this.track.pieces[on.piece]?.type === 'straight') {
        spot.piece = on.piece;
        spot.m = on.m + s - Math.floor(s);
      } else spot.m = Math.max(0, spot.m + drag.ramp[0]);
      spot.x += drag.ramp[1];
    }
    if (!drag.moved) { this.remember(); drag.moved = true; }
    if (drag.stop >= 0) return this.setStop(drag.stop, spot);
    this.moveItem(spot);
  }

  // Brings the brush to the pointer, once a frame at most.
  brushAlong() {
    const at = this.hover;
    this.hover = null;
    if (!at) return;
    const spot = this.spotAt(at);
    this.ring(spot);
    if (this.stroke?.piles) this.stroke.to = spot;
    else if (this.stroke) this.paintTo(spot);
  }

  ray(e) {
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), this.stage.camera);
    return ray;
  }

  pick(e) {
    if (this.brush) return; // painting happens while the pointer is down
    if (this.laying && this.bear) {
      const spot = this.spotAt(e);
      if (spot) this.addStop(spot);
      return;
    }
    if (this.tool) {
      const spot = this.spotAt(e);
      if (spot) this.addItem(this.tool, spot);
      else this.say('Click on the track.');
      return;
    }
    const [hit] = this.ray(e).intersectObjects(this.stage.courseGroup.userData.picks, false);
    if (!hit) return;
    const { piece } = this.stage.course.samples[hit.object.userData.faceSample[hit.faceIndex]];
    if (this.track.pieces[piece]) this.select(piece, false);
  }

  key(e) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.shiftKey ? this.redo() : this.undo(); return true; }
    if (mod && e.key.toLowerCase() === 'y') { this.redo(); return true; }
    if (mod && e.key.toLowerCase() === 'd') { this.copyPiece(); return true; }
    if (mod && !e.shiftKey && !e.altKey && !e.repeat) {
      if (e.key.toLowerCase() === 'c') { this.copyPicked(); return true; }
      if (e.key.toLowerCase() === 'v') { this.paste(); return true; }
    }
    if (mod) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') { if (!this.brush) this.remove(); return true; }
    if (e.key === 'Escape' && this.laying) { this.laying = false; this.panel(); return true; }
    if (e.key === 'Escape') { if (this.item) this.select(this.sel, false); else this.setTool(null); return true; }
    const dir = e.altKey ? null : dirOf(e);
    const nudge = this.item && { left: [0, -0.25], right: [0, 0.25], up: [0.5, 0], down: [-0.5, 0] }[dir];
    if (nudge) {
      const o = this.found();
      const end = this.stage.course.samples.findLast((s) => s.piece === o.piece);
      const half = end.w / 2 - 0.5;
      if (!e.repeat) this.remember();
      const low = o.piece < 0 ? CLEAR : 0;
      this.moveItem({ piece: o.piece, m: Math.min(end.m, Math.max(low, o.m + nudge[0])), x: Math.min(half, Math.max(-half, o.x + nudge[1])) });
      return true;
    }
    if (dir === 'left' && this.sel > 0) { this.select(this.sel - 1); return true; }
    if (dir === 'right' && this.sel < this.track.pieces.length - 1) { this.select(this.sel + 1); return true; }
    if (e.key === 't' || e.key === 'T') { this.onTest(null); return true; }
    return false;
  }

  update(dt) {
    const { orbit: o, goal } = this;
    if (this.drag?.to) this.follow();
    if (this.hover) this.brushAlong();
    this.walkBears(dt);
    if (this.stroke?.piles) this.pile(Math.min(dt, 0.1));
    const k = 1 - Math.exp(-7 * dt);
    o.target.lerp(goal.target, k);
    o.dist += (goal.dist - o.dist) * k;
    const { camera } = this.stage;
    camera.position.set(Math.sin(o.yaw) * Math.cos(o.pitch), Math.sin(o.pitch), Math.cos(o.yaw) * Math.cos(o.pitch)).multiplyScalar(o.dist).add(o.target);
    const floor = this.stage.mountain.height(camera.position.x, camera.position.z) + 2;
    if (camera.position.y < floor) camera.position.y = floor;
    camera.up.set(0, 1, 0);
    camera.lookAt(o.target);
    camera.fov = 55;
    camera.updateProjectionMatrix();
    this.stage.focus.copy(o.target);
  }
}

function label(text) {
  const s = document.createElement('span');
  s.textContent = text;
  return s;
}
