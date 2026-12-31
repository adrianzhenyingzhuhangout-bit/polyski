// Boards beside turns. A big one where the turn begins says which way and how far round it goes, how
// fast skis can hold it, and how steep it is. Arrow boards then follow the outside of the bend.
// Before a jump, a board says how fast to be going there to get across, and how wide the gap is.
// They stand beyond the edge of the run, so nobody can hit them. Signs put up by hand are here too.
import * as T from '../vendor/three.module.min.js';
import { cornerSpeed, jumpSpeed } from './physics.js';
import { Course, SLAB } from './course.js';
import { paint } from './scenery.js';

const W = 384, H = 256; // pixels of one board
const PER_ROW = 5;
const UP = new T.Vector3(0, 1, 0);
const BIG = { w: 3.6, h: 2.4, y: 3.5 };
const SPACING = 13; // metres between arrow boards
const INK = '#12263d', SUN = '#ffb800';
const FONT = 'Saira, "Arial Narrow", Arial, sans-serif';

// What the board of every turn says.
export function turnSigns(course) {
  const list = [];
  course.track.pieces.forEach((p, id) => {
    if (p.type !== 'turn' || p.signs === false) return;
    const mine = course.samples.filter((s) => s.piece === id);
    const speed = Math.min(...mine.map((s) => cornerSpeed(course.samples, s.s))) * 3.6;
    list.push({ piece: id, dir: p.dir, angle: p.angle, steep: Math.round(p.steep), kmh: Math.max(10, Math.floor(speed / 5 + 0.01) * 5), mine });
  });
  return list;
}

// And of every jump that can be made at all: the least speed to pass the board with, rounded up.
export function jumpSigns(course) {
  const list = [];
  course.track.pieces.forEach((p, id) => {
    if (p.type !== 'jump' || p.signs === false) return;
    const speed = jumpSpeed(course, id);
    if (speed !== null) list.push({ jump: true, piece: id, gap: p.gap, kmh: Math.max(10, Math.ceil((speed * 3.6) / 5) * 5), at: course.samples.find((s) => s.piece === id) });
  });
  return list;
}

// Lists the posts and arrow boards in `list`, each as { i, foot, mid, parts, board }: the sample it stands at, where
// it is, and the number of its big board if it has one. Returns the mesh of the big boards, if any.
export function signs(course, look, list) {
  const all = [...turnSigns(course), ...jumpSigns(course)];
  if (!all.length || typeof document === 'undefined') return null;
  const boards = sheet(all, faceKey, W, H, PER_ROW, drawFace);
  let big = 0;
  const one = (at, s, y, board) => {
    const foot = new T.Vector3().setFromMatrixPosition(at.m), parts = [];
    list.push({ i: s.s, foot, mid: foot.clone().setY(foot.y + y), parts, board });
    return parts;
  };
  for (const o of all) {
    const out = 0.6 + BIG.w / 2;
    const at = o.jump ? stand(course, o.at, 1, out) || stand(course, o.at, -1, out) : stand(course, o.mine[0], -o.dir, out);
    if (at) {
      const parts = one(at, o.jump ? o.at : o.mine[0], BIG.y, big++);
      post(parts, at, BIG.y, look, 0.16);
      boards.put(o, at.m, BIG.w, BIG.h, BIG.y, 0.14);
      parts.push(paint(new T.BoxGeometry(BIG.w + 0.16, BIG.h + 0.16, 0.12).translate(0, BIG.y, 0.06).applyMatrix4(at.m), INK));
    }
    for (let i = SPACING; !o.jump && i < o.mine.length - 2; i += SPACING) {
      const a = stand(course, o.mine[i], -o.dir, 1.35);
      if (!a) continue;
      const parts = one(a, o.mine[i], 2.1, -1);
      post(parts, a, 2.1, look, 0.1);
      parts.push(paint(new T.BoxGeometry(1.7, 1.2, 0.1).translate(0, 2.1, 0.05).applyMatrix4(a.m), SUN));
      for (const k of [-1, 1]) parts.push(paint(new T.BoxGeometry(0.62, 0.24, 0.05).rotateZ(-k * o.dir * 0.75).translate(o.dir * 0.05, 2.1 + k * 0.2, 0.12).applyMatrix4(a.m), INK));
    }
  }
  return boards.mesh();
}

// Signs put up by hand, with a message on them.
const NOTE = { w: 3, h: 1.5 }; // metres at size 1
// `put` takes each part, with the number of the sign it belongs to.
export function messages(course, look, put) {
  const all = course.signs;
  if (!all.length || typeof document === 'undefined') return null;
  const boards = sheet(all, (o) => o.text, 512, 256, 4, drawText);
  for (const [i, o] of all.entries()) {
    const back = o.t.clone().setY(0).normalize().negate().applyAxisAngle(UP, (-o.turn * Math.PI) / 180);
    const m = new T.Matrix4().makeBasis(UP.clone().cross(back), UP, back).setPosition(o.p);
    const w = NOTE.w * o.size, h = NOTE.h * o.size;
    const box = (g, c) => put(paint(g.applyMatrix4(m), c), i);
    box(new T.CylinderGeometry(o.r, o.r, o.mid + 0.5, 6).translate(0, (o.mid - 0.5) / 2, -0.06 - o.r), look.slab);
    box(new T.BoxGeometry(w + 0.14, h + 0.14, 0.12).translate(0, o.mid, 0), INK);
    boards.put(o, m, w, h, o.mid, 0.08);
  }
  return boards.mesh();
}

// All the pictures on one texture, each drawn once however many boards show it.
function sheet(all, key, w, h, perRow, draw) {
  const faces = [...new Map(all.map((o) => [key(o), o])).values()];
  const cells = new Map(faces.map((o, i) => [key(o), i]));
  const rows = Math.ceil(faces.length / perRow), cols = Math.min(perRow, faces.length);
  const pos = [], uv = [];
  return {
    put(o, m, wide, high, mid, front) {
      const c = cells.get(key(o)), x = c % perRow, y = Math.floor(c / perRow);
      for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
        const q = new T.Vector3((i - 0.5) * wide, mid + (j - 0.5) * high, front).applyMatrix4(m);
        pos.push(q.x, q.y, q.z);
        uv.push((x + i) / cols, 1 - (y + 1 - j) / rows);
      }
    },
    mesh() {
      if (!pos.length) return null;
      const canvas = Object.assign(document.createElement('canvas'), { width: cols * w, height: rows * h });
      const map = new T.CanvasTexture(canvas);
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = 8;
      const all = () => faces.forEach((o, i) => draw(canvas.getContext('2d'), (i % perRow) * w, Math.floor(i / perRow) * h, o));
      all();
      // The font may still be on its way the first time.
      const font = `800 90px ${FONT}`;
      if (document.fonts && !document.fonts.check(font)) document.fonts.load(font).then(() => { all(); map.needsUpdate = true; }, () => {});
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return new T.Mesh(g, new T.MeshBasicMaterial({ map }));
    },
  };
}

// As large as the message allows, on as many lines as that takes.
function drawText(g, x, y, { text }) {
  const w = 512, h = 256, room = [w - 56, h - 44];
  g.save();
  g.translate(x, y);
  g.fillStyle = '#f7faff';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = g.fillStyle = INK;
  g.lineWidth = 6;
  g.strokeRect(11, 11, w - 22, h - 22);
  let size = 130, lines;
  for (; ; size -= 4) {
    g.font = `800 ${size}px ${FONT}`;
    lines = text.trim().split('\n').flatMap((line) => {
      const out = [''];
      for (const word of line.split(/\s+/)) {
        const longer = out.at(-1) ? `${out.at(-1)} ${word}` : word;
        if (out.at(-1) && g.measureText(longer).width > room[0]) out.push(word);
        else out[out.length - 1] = longer;
      }
      return out;
    });
    if (size <= 22 || (lines.length * size * 1.02 <= room[1] && lines.every((l) => g.measureText(l).width <= room[0]))) break;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.beginPath();
  g.rect(14, 14, w - 28, h - 28);
  g.clip();
  lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.02 + size * 0.04, room[0]));
  g.restore();
}

const faceKey = (o) => (o.jump ? ['jump', o.kmh, o.gap] : [o.dir, bend(o.angle), o.kmh, o.steep]).join();
const bend = (angle) => (angle <= 50 ? 45 : angle <= 120 ? 90 : 180);

// A spot beyond the edge of the run, facing whoever comes down it. None where that is in the way of
// another part of the run.
function stand(course, s, side, out) {
  const back = s.t.clone().setY(0).normalize().negate();
  const across = new T.Vector3(-back.z, 0, back.x).negate(); // to the right of someone looking at the board
  const edge = s.p.clone().addScaledVector(s.r, side * (s.w / 2 + 0.3)).addScaledVector(s.n, Course.edge(s, 0.3));
  const foot = edge.clone().addScaledVector(across.clone().setY(0).normalize(), side * out);
  const near = course.samples.some((o) => Math.abs(o.s - s.s) > 12 && Math.abs(o.p.y - foot.y) < 7
    && Math.hypot(o.p.x - foot.x, o.p.z - foot.z) < o.w / 2 + 2);
  return near ? null : { m: new T.Matrix4().makeBasis(across, new T.Vector3(0, 1, 0), back).setPosition(foot), side, out };
}

function post(solid, { m, side, out }, top, look, r) {
  solid.push(paint(new T.CylinderGeometry(r, r, top + SLAB, 5).translate(0, (top - SLAB) / 2, -0.05 - r).applyMatrix4(m), look.slab));
  solid.push(paint(new T.BoxGeometry(out + 0.6, 0.22, 0.22).translate((-side * out) / 2, 0.11 - SLAB, -0.05 - r).applyMatrix4(m), look.slab));
}

function drawFace(g, x, y, o) {
  const { dir, angle, kmh, steep } = o;
  g.save();
  g.translate(x, y);
  g.fillStyle = SUN;
  g.fillRect(0, 0, W, H);
  g.fillStyle = g.strokeStyle = INK;
  g.lineWidth = 8;
  g.strokeRect(10, 10, W - 20, H - 20);

  if (o.jump) { drawJump(g, o); g.restore(); return; }

  // The arrow is on the side the turn goes to.
  g.save();
  g.translate(dir > 0 ? 292 : 92, 0);
  g.scale(dir, 1);
  g.lineWidth = 26;
  g.lineJoin = 'round';
  g.beginPath();
  const tip = { 45: [22, 82, -45], 90: [18, 100, 0], 180: [30, 138, 90] }[bend(angle)];
  if (bend(angle) === 45) { g.moveTo(-32, 214); g.lineTo(-32, 136); g.lineTo(tip[0], tip[1]); }
  if (bend(angle) === 90) { g.moveTo(-38, 214); g.lineTo(-38, 130); g.arcTo(-38, 100, -8, 100, 30); g.lineTo(tip[0], tip[1]); }
  if (bend(angle) === 180) { g.moveTo(-38, 214); g.lineTo(-38, 94); g.arc(-4, 94, 34, Math.PI, 0); g.lineTo(tip[0], tip[1]); }
  g.stroke();
  g.translate(tip[0], tip[1]);
  g.rotate((tip[2] * Math.PI) / 180);
  g.beginPath();
  g.moveTo(-4, -38);
  g.lineTo(44, 0);
  g.lineTo(-4, 38);
  g.fill();
  g.restore();

  // Speed above, slope below.
  const mid = dir > 0 ? 122 : 262;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `800 96px ${FONT}`;
  g.fillText(kmh, mid, 106, 170);
  g.font = `800 32px ${FONT}`;
  g.fillText('km/h', mid, 140);
  g.fillRect(mid - 80, 154, 160, 5);
  g.beginPath(); // a slope, seen from the side
  const up = steep < 0;
  g.moveTo(mid - 84, 220);
  g.lineTo(mid - 20, 220);
  g.lineTo(up ? mid - 20 : mid - 84, 220 - Math.max(8, Math.min(48, Math.abs(steep) * 1.5)));
  g.fill();
  g.font = `800 54px ${FONT}`;
  g.fillText(`${Math.abs(steep)}°`, mid + 42, 221, 100);
  g.restore();
}

// A lip, a gap and a landing with the way over them, beside the speed and the size of the gap.
function drawJump(g, { kmh, gap }) {
  g.beginPath();
  g.moveTo(26, 222); g.lineTo(26, 176); g.quadraticCurveTo(58, 176, 82, 152); g.lineTo(82, 222);
  g.moveTo(138, 222); g.lineTo(138, 180); g.lineTo(190, 204); g.lineTo(190, 222);
  g.fill();
  g.lineWidth = 14;
  g.beginPath();
  g.moveTo(74, 122);
  g.quadraticCurveTo(118, 62, 152, 124);
  g.stroke();
  g.beginPath();
  g.moveTo(130, 126); g.lineTo(176, 108); g.lineTo(166, 160);
  g.fill();
  const mid = 284;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `800 30px ${FONT}`;
  g.fillText('MIN', mid, 48);
  g.font = `800 92px ${FONT}`;
  g.fillText(kmh, mid, 124, 170);
  g.font = `800 32px ${FONT}`;
  g.fillText('km/h', mid, 156);
  g.fillRect(mid - 80, 168, 160, 5);
  g.font = `800 48px ${FONT}`;
  g.fillText(`${gap} m`, mid, 222, 160);
}
