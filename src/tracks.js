// Built-in runs. test/tracks.test.js has the bot ski each one
// to prove it can be finished.
import { PAINT, SNOW, fromRows, makePiece as m, packMoguls, packPaint, rowsPiece, shapeKey } from './pieces.js';
import { RUNS } from './runs.js';

const L = -1;
const R = 1;
const straight = (len, steep, o) => m('straight', { len, steep, ...o });
const turn = (dir, angle, radius, steep, bank, o) => m('turn', { dir, angle, radius, steep, bank, ...o });
const jump = (lip, gap, drop, steep, o) => m('jump', { lip, gap, drop, steep, ...o });
const check = (steep, o) => m('checkpoint', { steep, ...o });
const rows = (type, o) => rowsPiece({ type, ...o }); // cones or rocks at set spots, spelled out below
const loop = (dir, radius, steep, o) => m('loop', { dir, radius, steep, ...o });
const bumps = (count, height, steep, o) => m('bumps', { count, height, steep, ...o });
const wide = { width: 16, walls: true };
const open = (width, o) => ({ width, walls: false, ...o });

// Soil on all of a piece, but for a ribbon of snow `clear` metres across that winds from side to side.
function ribbon(len, clear, sway, wave) {
  const mask = new Uint8Array(PAINT.cols * len * 2);
  for (let r = 0; r < len * 2; r++) {
    const middle = Math.sin((r / 2 / wave) * 2 * Math.PI) * sway;
    for (let c = 0; c < PAINT.cols; c++) if (Math.abs((c + 0.5) * PAINT.cell - 10 - middle) > clear / 2) mask[r * PAINT.cols + c] = 1;
  }
  return { paint2: packPaint(mask) };
}

// Rows of moguls, every other row half a step over.
function moguls(len, width, gap, tall) {
  const heights = new Array(SNOW.cols * len).fill(0);
  for (let at = 6, row = 0; at < len - 4; at += gap, row++) {
    for (let x = (row % 2 ? -gap / 2 : 0) - gap * 2; x <= width / 2; x += gap) {
      for (let a = -3; a <= 3; a++) {
        for (let b = -3; b <= 3; b++) {
          const c = Math.round(x + 10) + b, i = (at + a) * SNOW.cols + c;
          if (c >= 0 && c < SNOW.cols) heights[i] = Math.max(heights[i], Math.round(tall * Math.max(0, 1 - (a * a + b * b) / 10)));
        }
      }
    }
  }
  return { moguls: packMoguls(heights) };
}

const LEVELS = [
  {
    id: 'first-snow', name: 'First Snow', theme: 'day', grade: 'green', by: 'Claude',
    pieces: [
      straight(50, 18, wide), turn(R, 45, 70, 15, 16, wide), turn(L, 80, 64, 14, 20, wide), straight(40, 18, wide),
      check(16, wide), turn(R, 90, 60, 14, 22, wide), rows('slalom', { count: 4, spacing: 24, steep: 15, ...wide }), m('bumps', { count: 2, height: 0.6, steep: 14, ...wide }),
      turn(L, 60, 66, 14, 18, wide), jump(2, 10, 4, 20, { width: 18 }), straight(40, 17, wide),
      turn(L, 50, 70, 13, 16, wide), turn(R, 50, 70, 13, 16, wide), straight(30, 16, { ...wide, ice: true }), straight(24, 16, wide),
    ],
  },
  {
    id: 'switchback', name: 'Switchback', theme: 'day', grade: 'green', by: 'Claude',
    pieces: [
      straight(56, 24), turn(L, 60, 50, 16, 24), turn(R, 150, 40, 13, 32), straight(50, 24),
      turn(L, 165, 38, 12, 34), check(18), rows('rocks', { count: 3, spacing: 34, steep: 18, width: 16 }), straight(30, 24), jump(2, 20, 7, 26), straight(40, 24),
      turn(R, 180, 36, 12, 36), straight(50, 20, { walls: true, ice: true }), turn(L, 70, 54, 15, 24), check(16),
      turn(R, 40, 60, 16, 18), turn(L, 200, 38, 12, 36), straight(60, 24),
    ],
  },
  {
    id: 'big-air', name: 'Big Air', theme: 'sunset', grade: 'blue', by: 'Claude',
    pieces: [
      straight(60, 26), jump(6, 26, 10, 28, { width: 16 }), straight(40, 26), turn(R, 70, 58, 15, 28), straight(40, 26),
      jump(8, 36, 15, 32, { width: 18 }), straight(50, 32, { width: 16 }), straight(30, 16), check(14, { width: 14 }), turn(L, 110, 52, 14, 32), straight(44, 28),
      m('bumps', { count: 3, height: 0.8, steep: 20, width: 14 }), jump(-10, 30, 17, 36, { width: 18 }), straight(50, 32),
      turn(L, 60, 60, 14, 26), check(18), rows('slalom', { count: 5, spacing: 22, steep: 18, width: 16 }), straight(85, 28, { width: 14 }), jump(8, 46, 20, 34, { width: 20 }),
      straight(70, 34, { width: 18 }), straight(50, 18, { width: 16 }), turn(R, 40, 70, 12, 18),
    ],
  },
  {
    id: 'blue-ice', name: 'Blue Ice', theme: 'night', grade: 'blue', by: 'Claude',
    pieces: [
      straight(44, 22), rows('slalom', { count: 7, spacing: 20, steep: 15, width: 16 }), turn(L, 90, 56, 13, 32),
      straight(50, 18, { ice: true, walls: true }), turn(R, 60, 76, 11, 42, { ice: true, width: 16 }),
      jump(2, 20, 7, 26), check(14), straight(40, 24), turn(R, 120, 46, 13, 34), rows('rocks', { count: 5, spacing: 32, steep: 14, width: 18 }),
      turn(L, 75, 70, 10, 46, { ice: true, width: 16 }), check(14), rows('rocks', { count: 2, spacing: 36, steep: 14, width: 18, ice: true }), straight(40, 24), turn(L, 45, 60, 14, 24),
      turn(R, 160, 40, 12, 36), straight(50, 22),
    ],
  },
  {
    id: 'over-the-top', name: 'Over the Top', theme: 'day', grade: 'blue', by: 'Claude',
    pieces: [
      straight(70, 30), m('loop', { dir: R, radius: 9, steep: 14 }), turn(L, 80, 54, 16, 32, { width: 10 }), rows('rocks', { count: 3, spacing: 32, steep: 20, width: 14 }), straight(40, 28, { width: 12 }),
      jump(4, 32, 14, 32), straight(50, 32), check(16, { width: 10 }), turn(R, 190, 40, 12, 40, { width: 10 }), straight(80, 34, { width: 10 }),
      m('loop', { dir: L, radius: 12, steep: 16 }), straight(30, 18, { width: 10, walls: true, ice: true }), turn(R, 60, 50, 14, 32, { width: 9 }),
      m('bumps', { count: 3, height: 1, steep: 22, width: 10 }), check(16, { width: 10 }), turn(L, 140, 40, 13, 40, { width: 9 }),
      straight(50, 32, { width: 9 }), jump(8, 44, 20, 34), straight(70, 34), straight(44, 18), turn(R, 50, 60, 12, 24),
    ],
  },
  // From here on the bot needs a long search to get down, so each comes with a run it found (see runs.js).
  {
    id: 'knife-edge', name: 'Knife Edge', theme: 'sunset', grade: 'single', by: 'Claude',
    pieces: [
      straight(50, 24, open(7)), turn(R, 70, 36, 14, 30, open(6)), straight(36, 18, open(5, { curve: -20 })), turn(L, 100, 32, 12, 34, open(5)),
      jump(5, 22, 9, 26, open(6)), straight(24, 10, open(6)), turn(R, 80, 38, 12, 31, open(7)),
      check(12, open(6)), straight(40, 24, open(4, { curve: -25 })), straight(20, 8, open(5)), turn(L, 150, 48, 12, 50, open(7)), turn(R, 150, 28, 12, 40, open(6)),
      bumps(2, 1, 14, open(5)), jump(4, 22, 11, 24, open(6)), straight(30, 9, open(6)),
      check(12, open(6)), straight(36, 20, open(5)), turn(R, 60, 46, 12, 20, open(4, { curve: -15 })), turn(L, 60, 46, 12, 20, open(5, { curve: -5 })),
      turn(R, 200, 30, 11, 44, open(7)), straight(44, 26, open(3)), jump(7, 34, 14, 28, open(6)), straight(40, 14, open(6)),
    ],
  },
  {
    id: 'bear-woods', name: 'Bear Woods', theme: 'night', grade: 'single', by: 'Claude',
    pieces: [
      straight(50, 24, open(12)),
      straight(80, 22, open(12, { items: [['sign', 3, -5, 1.2, 0, 'BEARS\nDO NOT FEED'], ['tree', 16, 2, 0.9], ['tree', 26, -3, 0.9], ['bear', 40, -5, 1, 16, 0, [[0, 10]]], ['tree', 54, 0, 0.9], ['tree', 56, 4.5, 0.9], ['bear', 70, 5, 1, 18, 0, [[0, -10]]]] })),
      turn(R, 110, 40, 17, 32, open(8, { items: [['bear', 38, -3.5, 1, 14, 0, [[0, 7]]], ['tree', 58, 1.5, 0.9]] })),
      straight(60, 26, open(9, { items: [['rock', 12, -2.5, 1], ['rock', 14, 2.5, 1], ['bear', 34, -4, 1, 20, 0, [[0, 8]]], ['tree', 50, -1, 0.9]] })),
      jump(4, 28, 11, 30, open(10)),
      check(16, open(7)),
      straight(90, 20, open(11, { ...moguls(90, 11, 8, 17), items: [['tree', 30, -3, 0.9], ['tree', 46, 3, 0.9], ['bear', 64, -4.5, 1, 15, 0, [[0, 9]]], ['tree', 82, 0, 0.9]] })),
      turn(L, 160, 32, 15, 36, open(7, { items: [['bear', 30, -3, 1, 10, 0, [[10, 6]]], ['bear', 66, 3, 1, 10, 0, [[-8, -6]]]] })),
      straight(50, 30, open(7, { items: [['bear', 20, -3, 1, 18, 0, [[0, 6]]], ['bear', 38, 3, 1, 22, 0, [[0, -6]]]] })),
      check(16, open(7)),
      straight(100, 26, open(11, { items: [['tree', 14, -4, 0.9], ['tree', 16, 1, 0.9], ['tree', 30, 4, 0.9], ['tree', 32, -1.5, 0.9], ['bear', 46, -5, 1, 20, 0, [[0, 10]]], ['tree', 58, -3.5, 0.9], ['tree', 60, 2, 0.9], ['bear', 74, 5, 1, 24, 0, [[0, -10]]], ['rock', 88, -2, 1], ['rock', 90, 3, 1]] })),
      turn(R, 75, 44, 16, 26, open(7)), jump(6, 34, 14, 32, open(8)), straight(40, 20, open(8, { items: [['bear', 24, 0, 1.6, 6, 0, [[8, 0]]]] })),
      turn(L, 50, 50, 14, 24, open(7)),
    ],
  },
  {
    id: 'mud-and-glass', name: 'Mud and Glass', theme: 'day', grade: 'single', by: 'Claude',
    pieces: [
      straight(50, 26, open(12)), straight(100, 20, open(16, ribbon(100, 4.5, 3, 60))), turn(R, 80, 50, 16, 36, { width: 8, ice: true }),
      jump(2, 22, 8, 28, open(10)), straight(30, 24, open(10)), turn(L, 120, 42, 14, 46, { width: 8, ice: true }),
      check(16, open(10)), straight(40, 28, open(9)), straight(12, 22, open(9, { soil: true })), jump(4, 24, 9, 28, open(9)),
      straight(110, 22, open(14, ribbon(110, 3.6, 3.2, 50))), turn(L, 60, 60, 14, 40, open(8, { ice: true })), turn(R, 60, 60, 14, 40, open(8, { ice: true })),
      check(18, open(9)), straight(60, 30, open(8)), turn(R, 150, 34, 15, 42, open(7)), straight(60, 18, open(7, { ice: true, curve: -12 })),
      turn(L, 90, 40, 14, 34, open(8)), straight(120, 22, open(14, ribbon(120, 3.2, 3.6, 48))), jump(6, 32, 13, 30, open(10)), straight(40, 22, open(10)),
    ],
  },
  {
    id: 'widowmaker', name: 'Widowmaker', theme: 'sunset', grade: 'double', by: 'Claude',
    pieces: [
      straight(60, 36, open(6)), jump(8, 42, 20, 36, open(6)), straight(40, 8, open(6)), turn(R, 170, 32, 12, 48, open(4)), straight(30, 24, open(5)),
      loop(L, 10, 14, { width: 5 }), straight(30, 7, open(4)), turn(L, 110, 26, 12, 42, open(4)),
      check(12, open(5)), straight(40, 28, open(3, { curve: -20 })), turn(R, 75, 40, 13, 38, open(4)), turn(L, 75, 40, 13, 38, open(4)), jump(-4, 30, 14, 32, open(5)),
      straight(40, 7, open(5)), turn(L, 250, 28, 12, 48, open(4)),
      check(12, open(5)), straight(50, 32, open(4)), loop(R, 12, 16, { width: 5 }), loop(R, 10, 14, { width: 5 }), jump(9, 46, 22, 34, open(5)), straight(50, 6, open(5)),
      turn(R, 130, 48, 10, 50, open(5, { ice: true })), bumps(3, 1.2, 14, open(4)),
      check(10, open(5)), straight(50, 38, open(4)), jump(12, 54, 26, 38, open(6)), straight(56, 5, open(5)), turn(L, 90, 32, 11, 46, open(4)),
      turn(R, 190, 26, 11, 48, open(4)), straight(40, 28, open(3)), jump(5, 28, 12, 28, open(5)), straight(40, 14, open(5)),
    ],
  },
  {
    id: 'no-mans-land', name: "No Man's Land", theme: 'night', grade: 'double', by: 'Claude',
    pieces: [
      straight(50, 28, open(8)),
      straight(100, 16, open(11, { ...moguls(100, 10, 8, 18), items: [['tree', 20, -2.5, 0.9], ['tree', 36, 2.5, 0.9], ['tree', 52, -1, 0.9], ['bear', 66, -4, 1, 16, 0, [[0, 8]]], ['tree', 82, 3, 0.9], ['tree', 84, -3, 0.9]] })),
      turn(R, 110, 32, 12, 42, open(5)), straight(24, 26, open(5)), jump(6, 31, 14, 30, open(6)), straight(30, 8, open(5)),
      check(12, open(6)), straight(110, 16, open(12, ribbon(110, 3, 2.4, 55))), turn(L, 130, 58, 10, 50, open(6, { ice: true })), straight(36, 24, open(6)),
      loop(R, 10, 14, { width: 6 }), jump(-6, 25, 14, 28, open(6)), straight(44, 6, open(5)),
      check(10, open(6)), turn(R, 190, 36, 12, 50, open(5)),
      straight(56, 18, open(8, { items: [['bear', 18, -2.5, 1, 12, 0, [[0, 5]]], ['bear', 38, 2.5, 1, 14, 0, [[0, -5]]]] })), jump(7, 33, 16, 28, open(6)),
      straight(50, 6, open(5)), turn(L, 100, 34, 12, 46, open(6)),
      check(12, open(5)), straight(40, 28, open(5)), loop(L, 11, 14, { width: 5 }), straight(36, 8, open(5)), turn(R, 140, 34, 12, 46, open(5)),
      straight(80, 22, open(12, ribbon(80, 3.2, 1.6, 70))), jump(9, 44, 20, 34, open(6)), straight(46, 7, open(5)), turn(L, 220, 30, 11, 48, open(5)),
      straight(40, 28, open(3)), jump(4, 28, 12, 30, open(5)), straight(40, 14, open(5)),
    ],
  },
];

// The key is worked out from the short form above, so it does not depend on how the rows are spelled out.
export const TRACKS = LEVELS.map((t) => ({
  ...t, run: RUNS[t.id], key: shapeKey(t.pieces), pieces: t.pieces.flatMap((p, id) => (p.type === 'slalom' || p.type === 'rocks' ? fromRows(p, id) : p)),
}));
