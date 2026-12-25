// Built-in runs, graded like real pistes. Medal times are measured with the bot
// in test/tracks.test.js, which also proves each run can be finished.
import { makePiece as m } from './pieces.js';

const L = -1;
const R = 1;
const straight = (len, steep, o) => m('straight', { len, steep, ...o });
const turn = (dir, angle, radius, steep, bank, o) => m('turn', { dir, angle, radius, steep, bank, ...o });
const jump = (lip, gap, drop, steep, o) => m('jump', { lip, gap, drop, steep, ...o });
const check = (steep, o) => m('checkpoint', { steep, ...o });
const wide = { width: 16, walls: true };

export const TRACKS = [
  {
    id: 'first-snow', par: 27.51, name: 'First Snow', theme: 'day', grade: 'green',
    pieces: [
      straight(40, 14, wide), turn(R, 45, 60, 13, 14, wide), turn(L, 80, 54, 13, 16, wide), straight(30, 15, wide),
      check(14, wide), turn(R, 90, 50, 13, 18, wide), straight(30, 16, wide), m('bumps', { count: 2, height: 0.8, steep: 14, ...wide }),
      turn(L, 60, 56, 13, 14, wide), jump(4, 8, 3, 18, { width: 18 }), straight(30, 15, wide),
      turn(L, 50, 60, 12, 14, wide), turn(R, 50, 60, 12, 14, wide), straight(24, 12, wide),
    ],
  },
  {
    id: 'switchback', par: 32.59, name: 'Switchback', theme: 'day', grade: 'blue',
    pieces: [
      straight(44, 20), turn(L, 60, 40, 16, 20), turn(R, 150, 32, 13, 26), straight(36, 20),
      turn(L, 165, 30, 12, 28), check(18), straight(30, 22), jump(8, 14, 5, 24), straight(24, 18),
      turn(R, 180, 28, 12, 30), straight(40, 18, { walls: true }), turn(L, 70, 44, 15, 18), check(16),
      turn(R, 40, 50, 16, 14), turn(L, 200, 30, 12, 30), straight(50, 20),
    ],
  },
  {
    id: 'big-air', par: 38.53, name: 'Big Air', theme: 'sunset', grade: 'red',
    pieces: [
      straight(60, 24), jump(12, 20, 7, 26, { width: 16 }), straight(30, 18), turn(R, 70, 48, 15, 22), straight(36, 24),
      jump(16, 28, 10, 32, { width: 16 }), straight(36, 30, { width: 16 }), straight(24, 16), check(14, { width: 14 }), turn(L, 110, 42, 14, 26), straight(44, 26),
      m('bumps', { count: 3, height: 1.4, steep: 18, width: 14 }), jump(-6, 24, 13, 32, { width: 18 }), straight(40, 16),
      turn(L, 60, 50, 14, 20), check(18), straight(50, 24, { width: 14 }), jump(10, 36, 16, 36, { width: 18 }),
      straight(50, 34, { width: 18 }), straight(40, 18, { width: 16 }), turn(R, 40, 60, 12, 14),
    ],
  },
  {
    id: 'blue-ice', par: 41.98, name: 'Blue Ice', theme: 'night', grade: 'red',
    pieces: [
      straight(40, 18), m('slalom', { count: 4, spacing: 28, steep: 15 }), turn(L, 90, 46, 13, 26),
      straight(40, 16, { ice: true, walls: true }), turn(R, 60, 64, 11, 34, { ice: true, width: 14 }), check(14),
      jump(8, 14, 5, 22), straight(20, 16), turn(R, 120, 36, 13, 28), m('slalom', { count: 5, spacing: 24, steep: 15 }),
      turn(L, 75, 60, 10, 38, { ice: true, width: 14 }), check(14), straight(50, 20), turn(L, 45, 50, 14, 18),
      turn(R, 160, 32, 12, 30), straight(40, 18),
    ],
  },
  {
    id: 'over-the-top', par: 44.7, name: 'Over the Top', theme: 'day', grade: 'black',
    pieces: [
      straight(70, 28), m('loop', { dir: R, radius: 8, steep: 14 }), turn(L, 80, 44, 16, 26, { width: 10 }), straight(40, 26, { width: 10 }),
      jump(14, 26, 9, 32), straight(30, 28), check(16, { width: 10 }), turn(R, 190, 30, 12, 34, { width: 10 }), straight(80, 32, { width: 10 }),
      m('loop', { dir: L, radius: 9, steep: 16 }), straight(20, 18, { width: 9 }), turn(R, 60, 40, 14, 26, { width: 9 }),
      m('bumps', { count: 3, height: 1.6, steep: 20, width: 10 }), check(16, { width: 10 }), turn(L, 140, 30, 13, 34, { width: 9 }),
      straight(50, 30, { width: 9 }), jump(16, 34, 15, 36), straight(44, 34), straight(34, 18), turn(R, 50, 50, 12, 18),
    ],
  },
];
