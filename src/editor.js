// The track editor. A run is a chain of pieces: add one and it snaps onto the end of
// the piece before it, change one and everything after it moves along.
import * as T from '../vendor/three.module.min.js';
import { PIECES, THEMES, MAX_PIECES, MAX_ITEMS, ROCK, cleanItem, hasRows, makePiece, encodeTrack } from './pieces.js';
import { Course } from './course.js';
import { Cones } from './cones.js';
import { pieceHighlight, itemRing, dispose } from './course-mesh.js';
import { saveCustom } from './store.js';
import { pieceIcon } from './icons.js';

const $ = (id) => document.getElementById(id);
const FULL = `A level can have up to ${MAX_ITEMS} placed cones and rocks.`;
const copy = (v) => JSON.parse(JSON.stringify(v));

export class Editor {
  constructor(stage, { onTest, onExit }) {
    this.stage = stage;
    this.onTest = onTest;
    this.orbit = { target: new T.Vector3(), yaw: 0.6, pitch: 0.62, dist: 90 };
    this.goal = { target: new T.Vector3(), dist: 90 };
    this.pointers = new Map();
    this.active = false;
    this.item = null; // the picked cone or rock: { piece, k }
    this.tool = null; // 'cone' or 'rock' while placing
    this.hit = Course.hit();

    for (const kind of ['cone', 'rock']) $('place-' + kind).onclick = () => this.setTool(this.tool === kind ? null : kind);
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
    $('ed-test-here').onclick = () => this.onTest(this.sel);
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
    this.changed(true);
    if (!keepView) this.lookAtPiece(true);
  }

  close() {
    this.active = false;
    clearTimeout(this.later);
    this.drag = null;
    this.mark(null);
    this.standCones(false);
  }

  // ---- Changes ----

  remember() {
    this.past.push(copy({ pieces: this.track.pieces, theme: this.track.theme, sel: this.sel }));
    if (this.past.length > 200) this.past.shift();
    this.future = [];
  }

  restore(from, to) {
    if (!from.length) return;
    to.push(copy({ pieces: this.track.pieces, theme: this.track.theme, sel: this.sel }));
    const s = from.pop();
    this.track.pieces = s.pieces;
    this.track.theme = s.theme;
    this.sel = Math.min(s.sel, s.pieces.length - 1);
    this.item = null;
    $('ed-theme').value = s.theme;
    this.changed(true);
  }
  undo() { this.restore(this.past, this.future); }
  redo() { this.restore(this.future, this.past); }

  add(type) {
    const { pieces } = this.track;
    this.item = null;
    if (pieces.length >= MAX_PIECES) return this.say(`A level can have up to ${MAX_PIECES} pieces.`);
    this.remember();
    const near = pieces[this.sel];
    const over = {};
    if (near) {
      const w = PIECES[type].params.width;
      over.width = Math.min(w.max, Math.max(w.min, near.width));
    }
    pieces.splice(++this.sel, 0, makePiece(type, over));
    this.changed(true);
    this.lookAtPiece();
  }

  copyPiece() {
    const p = this.track.pieces[this.sel];
    if (!p || this.track.pieces.length >= MAX_PIECES) return;
    this.item = null;
    if (p.items && this.itemCount() + p.items.length > MAX_ITEMS) return this.say(FULL);
    this.remember();
    this.track.pieces.splice(++this.sel, 0, copy(p));
    this.changed(true);
    this.lookAtPiece();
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

  // ---- Cones and rocks placed by hand ----

  setTool(kind) {
    this.tool = kind;
    for (const k of ['cone', 'rock']) $('place-' + k).setAttribute('aria-pressed', String(k === kind));
    this.stage.renderer.domElement.style.cursor = kind ? 'crosshair' : '';
    if (kind) this.say(`Click the track to put down a ${kind}. Drag one to move it.`);
  }

  itemCount() { return this.track.pieces.reduce((n, p) => n + (p.items?.length || 0), 0); }

  // The list of things on a piece. Automatic rows are written out the first time one is changed.
  itemsOf(piece) {
    const p = this.track.pieces[piece];
    if (!p.items) {
      const { cones, rocks } = this.stage.course;
      p.items = !hasRows(p) ? [] : [...cones, ...rocks].filter((o) => o.piece === piece).sort((a, b) => a.k - b.k)
        .map((o) => cleanItem([o.size ? 'rock' : 'cone', o.m, o.x, o.size]));
    }
    return p.items;
  }

  // Where the pointer meets the track, as a place on a piece.
  spotAt(e) {
    const [hit] = this.ray(e).intersectObjects(this.stage.courseGroup.userData.picks, false);
    const { course } = this.stage;
    if (!hit || !course.query(hit.point, this.hit, 0.5, -1, 2)) return null;
    const { piece, m } = course.samples[this.hit.i];
    return this.track.pieces[piece] ? { piece, m: m + this.hit.u, x: this.hit.x } : null;
  }

  // The cone or rock under the pointer, with some slack for fingers.
  itemAt(e) {
    const { camera, course } = this.stage;
    const [ground] = this.ray(e).intersectObjects(this.stage.courseGroup.userData.picks, false);
    const scale = innerHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    let best = null;
    let near = Infinity;
    for (const o of [...course.cones, ...course.rocks]) {
      const v = o.p.clone().addScaledVector(o.n, o.size ? o.size * 0.5 : 0.45);
      const away = v.distanceTo(camera.position);
      if (ground && away > ground.distance + 4) continue;
      v.project(camera);
      if (v.z > 1) continue;
      const d = Math.hypot(((v.x + 1) / 2) * innerWidth - e.clientX, ((1 - v.y) / 2) * innerHeight - e.clientY);
      const reach = Math.max(e.pointerType === 'touch' ? 20 : 10, ((o.size || 0.5) * scale) / away);
      if (d < reach && d < near) { near = d; best = { piece: o.piece, k: o.k }; }
    }
    return best;
  }

  addItem(kind, spot) {
    const p = this.track.pieces[spot.piece];
    const rows = p.items || !hasRows(p) ? 0 : this.stage.course.cones.concat(this.stage.course.rocks).filter((o) => o.piece === spot.piece).length;
    if (this.itemCount() + rows >= MAX_ITEMS) return this.say(FULL);
    this.remember();
    const items = this.itemsOf(spot.piece);
    items.push(cleanItem([kind, spot.m, spot.x, ROCK.def]));
    this.selectItem({ piece: spot.piece, k: items.length - 1 }, true);
  }

  removeItem() {
    const { piece, k } = this.item;
    this.remember();
    this.itemsOf(piece).splice(k, 1);
    this.item = null;
    this.placed();
  }

  // Puts the picked item somewhere else, on another piece if need be.
  moveItem(spot) {
    const { piece, k } = this.item;
    const from = this.itemsOf(piece);
    const it = from[k];
    const now = cleanItem([it[0], spot.m, spot.x, it[3]]);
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
    this.item = item;
    this.sel = item.piece;
    if (rebuilt) return this.placed();
    this.strip();
    this.panel();
    this.mark(this.sel);
  }

  // After cones or rocks change. The track itself has not, so the mountain can stay.
  placed(panel = true) {
    for (const p of this.track.pieces) if (p.items && !p.items.length && !hasRows(p)) delete p.items;
    clearTimeout(this.later);
    this.stage.reshape(this.track);
    this.standCones();
    this.mark(this.sel);
    if (panel) this.panel();
    this.strip();
    this.save();
    this.buttons();
  }

  standCones(on = true) {
    if (this.cones) { this.stage.scene.remove(this.cones); dispose(this.cones); this.cones = null; }
    if (!on) return;
    this.cones = new Cones(this.stage.course, this.stage.look, this.stage.mountain.height).mesh;
    this.stage.scene.add(this.cones);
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
    const { samples } = this.stage.course;
    $('ed-stats').textContent = `${samples.length} m long, ${Math.round(samples[0].p.y - this.stage.course.finish.s.p.y)} m down`;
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
      b.onclick = () => this.select(i);
      return b;
    });
    box.replaceChildren(label('Start'), ...items, label('Finish'));
    const on = items[this.sel];
    if (on) box.scrollLeft = on.offsetLeft - box.clientWidth / 2 + 24;
  }

  panel() {
    const p = this.track.pieces[this.sel];
    $('ed-panel').hidden = !p;
    if (!p) return;
    for (const id of ['ed-left', 'ed-right', 'ed-copy', 'ed-test-here']) $(id).hidden = !!this.item;
    if (this.item) return this.itemPanel();
    const def = PIECES[p.type];
    $('ed-title').textContent = def.label;
    const byHand = hasRows(p) && p.items;
    const rows = Object.entries(def.params).filter(([k]) => !byHand || (k !== 'count' && k !== 'spacing')).map(([k, d]) => {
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
    if (byHand) {
      const b = Object.assign(document.createElement('button'), { type: 'button', id: 'ed-rows', textContent: 'Back to automatic rows' });
      b.onclick = () => { this.remember(); delete p.items; this.placed(); };
      rows.push(b);
    }
    for (const [k, text] of [['walls', 'Side walls'], ['ice', 'Ice']]) {
      const row = document.createElement('label');
      row.className = 'check';
      const c = Object.assign(document.createElement('input'), { type: 'checkbox', id: 'param-' + k, checked: p[k] });
      c.onchange = () => { this.remember(); p[k] = c.checked; this.changed(true); };
      row.append(c, text);
      rows.push(row);
    }
    $('ed-params').replaceChildren(...rows);
    $('ed-left').disabled = this.sel <= 0;
    $('ed-right').disabled = this.sel >= this.track.pieces.length - 1;
  }

  slider(id, d, value, set) {
    const row = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = d.label;
    const out = document.createElement('output');
    const r = Object.assign(document.createElement('input'), { type: 'range', id, min: d.min, max: d.max, step: d.step, value });
    const show = (v) => { out.textContent = +Number(v).toFixed(1) + (d.unit || ''); };
    let first = true;
    r.oninput = () => {
      if (first) { this.remember(); first = false; }
      show(r.value);
      set(Number(r.value));
    };
    r.onchange = () => { first = true; };
    show(value);
    row.append(name, out, r);
    return row;
  }

  itemPanel() {
    const o = this.found();
    if (!o) return;
    const s = this.stage.course.samples.filter((a) => a.piece === o.piece);
    const half = s[0].w / 2 - 0.5;
    const place = (part) => {
      const now = this.found();
      const items = this.itemsOf(this.item.piece);
      items[this.item.k] = cleanItem([o.size ? 'rock' : 'cone', now.m, now.x, now.size].map((v, i) => part[i] ?? v));
      this.placed(false);
    };
    $('ed-title').textContent = o.size ? 'Rock' : 'Cone';
    const rows = [
      this.slider('item-along', { label: 'Along the piece', min: 0, max: s.at(-1).m, step: 0.1, unit: ' m' }, o.m, (v) => place({ 1: v })),
      this.slider('item-across', { label: 'Left or right', min: -half, max: half, step: 0.1, unit: ' m' }, o.x, (v) => place({ 2: v })),
    ];
    if (o.size) rows.push(this.slider('item-size', { label: 'Size', min: ROCK.min, max: ROCK.max, step: 0.1, unit: ' m' }, o.size, (v) => place({ 3: v })));
    $('ed-params').replaceChildren(...rows);
  }

  // The picked item as it stands in the course.
  found() {
    const { cones, rocks } = this.stage.course;
    return this.item && [...cones, ...rocks].find((o) => o.piece === this.item.piece && o.k === this.item.k);
  }

  mark(i) {
    if (this.glow) { this.stage.scene.remove(this.glow); dispose(this.glow); this.glow = null; }
    if (i === null || !this.track.pieces[i]) return;
    const o = this.found();
    this.glow = o ? itemRing(o) : pieceHighlight(this.stage.course, i);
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
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey });
      if (this.pointers.size === 1) moved = 0;
      pinch = 0;
      this.drag = null;
      const item = this.pointers.size === 1 && e.button === 0 && !e.shiftKey && this.itemAt(e);
      if (item) {
        this.drag = { pointer: e.pointerId, to: null, moved: false };
        this.selectItem(item);
      }
    });
    el.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!this.active || !p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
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
      if (this.drag) { this.follow(); this.drag = null; return; }
      if (e.type === 'pointerup' && moved < 6 && e.button === 0) this.pick(e);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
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
    const spot = drag?.to && this.spotAt(drag.to);
    if (drag) drag.to = null;
    if (!spot) return;
    if (!drag.moved) { this.remember(); drag.moved = true; }
    this.moveItem(spot);
  }

  ray(e) {
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), this.stage.camera);
    return ray;
  }

  pick(e) {
    if (this.tool) {
      const spot = this.spotAt(e);
      if (spot) this.addItem(this.tool, spot);
      else this.say('Click on the track, between the start and the finish.');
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
    if (mod) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') { this.remove(); return true; }
    if (e.key === 'Escape') { if (this.item) this.select(this.sel, false); else this.setTool(null); return true; }
    const nudge = this.item && { ArrowLeft: [0, -0.25], ArrowRight: [0, 0.25], ArrowUp: [0.5, 0], ArrowDown: [-0.5, 0] }[e.key];
    if (nudge) {
      const o = this.found();
      const end = this.stage.course.samples.findLast((s) => s.piece === o.piece);
      const half = end.w / 2 - 0.5;
      if (!e.repeat) this.remember();
      this.moveItem({ piece: o.piece, m: Math.min(end.m, Math.max(0, o.m + nudge[0])), x: Math.min(half, Math.max(-half, o.x + nudge[1])) });
      return true;
    }
    if (e.key === 'ArrowLeft' && this.sel > 0) { this.select(this.sel - 1); return true; }
    if (e.key === 'ArrowRight' && this.sel < this.track.pieces.length - 1) { this.select(this.sel + 1); return true; }
    if (e.key === 't' || e.key === 'T') { this.onTest(null); return true; }
    return false;
  }

  update(dt) {
    const { orbit: o, goal } = this;
    if (this.drag?.to) this.follow();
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
