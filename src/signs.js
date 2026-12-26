// Boards beside turns. A big one where the turn begins says which way and how far round it goes, how
// fast skis can hold it, and how steep it is. Arrow boards then follow the outside of the bend.
// They stand beyond the edge of the run, so nobody can hit them.
import * as T from '../vendor/three.module.min.js';
import { cornerSpeed } from './physics.js';
import { SLAB } from './course.js';
import { paint } from './scenery.js';

const W = 384, H = 256; // pixels of one board
const PER_ROW = 5;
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

// Adds posts and arrow boards to `solid`, and returns the mesh of the big boards, if any.
export function signs(course, look, solid) {
  const all = turnSigns(course);
  if (!all.length || typeof document === 'undefined') return null;
  const faces = [...new Map(all.map((o) => [faceKey(o), o])).values()];
  const cells = new Map(faces.map((o, i) => [faceKey(o), i]));
  const rows = Math.ceil(faces.length / PER_ROW), cols = Math.min(PER_ROW, faces.length);

  const pos = [], uv = [];
  for (const o of all) {
    const at = stand(course, o.mine[0], -o.dir, 0.6 + BIG.w / 2);
    if (at) {
      post(solid, at, BIG.y, look, 0.16);
      const c = cells.get(faceKey(o)), x = c % PER_ROW, y = Math.floor(c / PER_ROW);
      const u = [x / cols, (x + 1) / cols], v = [1 - (y + 1) / rows, 1 - y / rows];
      const corner = (i, j) => {
        const q = new T.Vector3((i - 0.5) * BIG.w, BIG.y + (j - 0.5) * BIG.h, 0.14).applyMatrix4(at.m);
        pos.push(q.x, q.y, q.z);
        uv.push(u[i], v[j]);
      };
      for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) corner(i, j);
      solid.push(paint(new T.BoxGeometry(BIG.w + 0.16, BIG.h + 0.16, 0.12).translate(0, BIG.y, 0.06).applyMatrix4(at.m), INK));
    }
    for (let i = SPACING; i < o.mine.length - 2; i += SPACING) {
      const a = stand(course, o.mine[i], -o.dir, 1.35);
      if (!a) continue;
      post(solid, a, 2.1, look, 0.1);
      solid.push(paint(new T.BoxGeometry(1.7, 1.2, 0.1).translate(0, 2.1, 0.05).applyMatrix4(a.m), SUN));
      for (const k of [-1, 1]) solid.push(paint(new T.BoxGeometry(0.62, 0.24, 0.05).rotateZ(-k * o.dir * 0.75).translate(o.dir * 0.05, 2.1 + k * 0.2, 0.12).applyMatrix4(a.m), INK));
    }
  }
  if (!pos.length) return null;

  const canvas = Object.assign(document.createElement('canvas'), { width: cols * W, height: rows * H });
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const draw = () => faces.forEach((o, i) => drawFace(canvas.getContext('2d'), (i % PER_ROW) * W, Math.floor(i / PER_ROW) * H, o));
  draw();
  // The font may still be on its way the first time.
  const font = `800 90px ${FONT}`;
  if (document.fonts && !document.fonts.check(font)) document.fonts.load(font).then(() => { draw(); map.needsUpdate = true; }, () => {});
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return new T.Mesh(g, new T.MeshBasicMaterial({ map }));
}

const faceKey = (o) => [o.dir, bend(o.angle), o.kmh, o.steep].join();
const bend = (angle) => (angle <= 50 ? 45 : angle <= 120 ? 90 : 180);

// A spot beyond the edge of the run, facing whoever comes down it. None where that is in the way of
// another part of the run.
function stand(course, s, side, out) {
  const back = s.t.clone().setY(0).normalize().negate();
  const across = new T.Vector3(-back.z, 0, back.x).negate(); // to the right of someone looking at the board
  const edge = s.p.clone().addScaledVector(s.r, side * (s.w / 2 + 0.3));
  const foot = edge.clone().addScaledVector(across.clone().setY(0).normalize(), side * out);
  const near = course.samples.some((o) => Math.abs(o.s - s.s) > 12 && Math.abs(o.p.y - foot.y) < 7
    && Math.hypot(o.p.x - foot.x, o.p.z - foot.z) < o.w / 2 + 2);
  return near ? null : { m: new T.Matrix4().makeBasis(across, new T.Vector3(0, 1, 0), back).setPosition(foot), side, out };
}

function post(solid, { m, side, out }, top, look, r) {
  solid.push(paint(new T.CylinderGeometry(r, r, top + SLAB, 5).translate(0, (top - SLAB) / 2, -0.05 - r).applyMatrix4(m), look.slab));
  solid.push(paint(new T.BoxGeometry(out + 0.6, 0.22, 0.22).translate((-side * out) / 2, 0.11 - SLAB, -0.05 - r).applyMatrix4(m), look.slab));
}

function drawFace(g, x, y, { dir, angle, kmh, steep }) {
  g.save();
  g.translate(x, y);
  g.fillStyle = SUN;
  g.fillRect(0, 0, W, H);
  g.fillStyle = g.strokeStyle = INK;
  g.lineWidth = 8;
  g.strokeRect(10, 10, W - 20, H - 20);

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
