// The track editor. A run is a chain of pieces: add one and it snaps onto the end of
// the piece before it, change one and everything after it moves along.
import * as T from '../vendor/three.module.min.js';
import { PIECES, THEMES, MAX_PIECES, makePiece, encodeTrack } from './pieces.js';
import { pieceHighlight, dispose } from './course-mesh.js';
import { saveCustom } from './store.js';
import { pieceIcon } from './icons.js';

const $ = (id) => document.getElementById(id);
const copy = (v) => JSON.parse(JSON.stringify(v));

export class Editor {
  constructor(stage, { onTest, onExit }) {
    this.stage = stage;
    this.onTest = onTest;
    this.orbit = { target: new T.Vector3(), yaw: 0.6, pitch: 0.62, dist: 90 };
    this.goal = { target: new T.Vector3(), dist: 90 };
    this.pointers = new Map();
    this.active = false;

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
    $('ed-name').oninput = () => { this.track.name = $('ed-name').value.trim() || 'Untitled run'; this.save(); };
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
    $('ed-name').value = track.name;
    $('ed-theme').value = track.theme;
    this.changed(true);
    if (!keepView) this.lookAtPiece(true);
  }

  close() {
    this.active = false;
    clearTimeout(this.later);
    this.mark(null);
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
    $('ed-theme').value = s.theme;
    this.changed(true);
  }
  undo() { this.restore(this.past, this.future); }
  redo() { this.restore(this.future, this.past); }

  add(type) {
    const { pieces } = this.track;
    if (pieces.length >= MAX_PIECES) return this.say(`A run can have up to ${MAX_PIECES} pieces.`);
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
    this.remember();
    this.track.pieces.splice(++this.sel, 0, copy(p));
    this.changed(true);
    this.lookAtPiece();
  }

  remove() {
    if (!this.track.pieces[this.sel]) return;
    this.remember();
    this.track.pieces.splice(this.sel, 1);
    this.sel = Math.min(this.sel, this.track.pieces.length - 1);
    if (this.sel < 0 && this.track.pieces.length) this.sel = 0;
    this.changed(true);
    this.lookAtPiece();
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
    this.bad = this.stage.course.overlaps();
    this.strip();
    this.mark(this.sel);
    this.save();
    $('ed-undo').disabled = !this.past.length;
    $('ed-redo').disabled = !this.future.length;
    const { samples } = this.stage.course;
    $('ed-stats').textContent = `${samples.length} m long, ${Math.round(samples[0].p.y - this.stage.course.finish.s.p.y)} m down`;
    if (this.bad.size) this.say('The red pieces run into another part of the course.', true);
    else if (this.warned) this.say('');
    this.warned = this.bad.size > 0;
  }

  save() { if (!saveCustom(this.track)) this.say('This browser is not saving data. Use Share to keep a copy of this run.', true); }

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
      const out = document.createElement('output');
      const r = Object.assign(document.createElement('input'), { type: 'range', id, min: d.min, max: d.max, step: d.step, value: p[k] });
      const show = () => { out.textContent = +Number(p[k]).toFixed(1) + (d.unit || ''); };
      let first = true;
      r.oninput = () => {
        if (first) { this.remember(); first = false; }
        p[k] = Number(r.value);
        show();
        this.changed(false);
      };
      r.onchange = () => { first = true; };
      show();
      row.append(out, r);
      return row;
    });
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

  mark(i) {
    if (this.glow) { this.stage.scene.remove(this.glow); dispose(this.glow); this.glow = null; }
    if (i === null || !this.track.pieces[i]) return;
    this.glow = pieceHighlight(this.stage.course, i);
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
    });
    el.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!this.active || !p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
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

  pick(e) {
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), this.stage.camera);
    const { ribbon } = this.stage.courseGroup.userData;
    const [hit] = ray.intersectObject(ribbon);
    if (!hit) return;
    const { piece } = this.stage.course.samples[ribbon.userData.faceSample[hit.faceIndex]];
    if (this.track.pieces[piece]) this.select(piece, false);
  }

  key(e) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.shiftKey ? this.redo() : this.undo(); return true; }
    if (mod && e.key.toLowerCase() === 'y') { this.redo(); return true; }
    if (mod && e.key.toLowerCase() === 'd') { this.copyPiece(); return true; }
    if (mod) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') { this.remove(); return true; }
    if (e.key === 'ArrowLeft' && this.sel > 0) { this.select(this.sel - 1); return true; }
    if (e.key === 'ArrowRight' && this.sel < this.track.pieces.length - 1) { this.select(this.sel + 1); return true; }
    if (e.key === 't' || e.key === 'T') { this.onTest(null); return true; }
    return false;
  }

  update(dt) {
    const { orbit: o, goal } = this;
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
