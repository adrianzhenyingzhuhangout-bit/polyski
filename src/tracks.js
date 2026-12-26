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
    id: 'first-snow', par: 26.03, name: 'First Snow', theme: 'day', grade: 'green',
    pieces: [
      straight(50, 18, wide), turn(R, 45, 70, 15, 16, wide), turn(L, 80, 64, 14, 20, wide), straight(40, 18, wide),
      check(16, wide), turn(R, 90, 60, 14, 22, wide), m('slalom', { count: 4, spacing: 24, steep: 15, ...wide }), m('bumps', { count: 2, height: 0.6, steep: 14, ...wide }),
      turn(L, 60, 66, 14, 18, wide), jump(2, 10, 4, 20, { width: 18 }), straight(40, 17, wide),
      turn(L, 50, 70, 13, 16, wide), turn(R, 50, 70, 13, 16, wide), straight(30, 16, { ...wide, ice: true }), straight(24, 16, wide),
    ],
  },
  {
    id: 'switchback', par: 33.71, name: 'Switchback', theme: 'day', grade: 'blue',
    pieces: [
      straight(56, 24), turn(L, 60, 50, 16, 24), turn(R, 150, 40, 13, 32), straight(50, 24),
      turn(L, 165, 38, 12, 34), check(18), m('rocks', { count: 3, spacing: 34, steep: 18, width: 16 }), straight(30, 24), jump(2, 20, 7, 26), straight(40, 24),
      turn(R, 180, 36, 12, 36), straight(50, 20, { walls: true, ice: true }), turn(L, 70, 54, 15, 24), check(16),
      turn(R, 40, 60, 16, 18), turn(L, 200, 38, 12, 36), straight(60, 24),
    ],
  },
  {
    id: 'big-air', par: 36.24, name: 'Big Air', theme: 'sunset', grade: 'red',
    pieces: [
      straight(60, 26), jump(6, 26, 10, 28, { width: 16 }), straight(40, 26), turn(R, 70, 58, 15, 28), straight(40, 26),
      jump(8, 36, 15, 32, { width: 18 }), straight(50, 32, { width: 16 }), straight(30, 16), check(14, { width: 14 }), turn(L, 110, 52, 14, 32), straight(44, 28),
      m('bumps', { count: 3, height: 0.8, steep: 20, width: 14 }), jump(-10, 30, 17, 36, { width: 18 }), straight(50, 32),
      turn(L, 60, 60, 14, 26), check(18), m('slalom', { count: 5, spacing: 22, steep: 18, width: 16 }), straight(50, 28, { width: 14 }), jump(8, 46, 20, 34, { width: 20 }),
      straight(70, 34, { width: 18 }), straight(50, 18, { width: 16 }), turn(R, 40, 70, 12, 18),
    ],
  },
  {
    id: 'blue-ice', par: 40.05, name: 'Blue Ice', theme: 'night', grade: 'red',
    pieces: [
      straight(44, 22), m('slalom', { count: 7, spacing: 20, steep: 15, width: 16 }), turn(L, 90, 56, 13, 32),
      straight(50, 18, { ice: true, walls: true }), turn(R, 60, 76, 11, 42, { ice: true, width: 16 }), check(14),
      jump(2, 20, 7, 26), straight(40, 24), turn(R, 120, 46, 13, 34), m('rocks', { count: 5, spacing: 32, steep: 14, width: 18 }),
      turn(L, 75, 70, 10, 46, { ice: true, width: 16 }), check(14), m('rocks', { count: 2, spacing: 36, steep: 14, width: 18, ice: true }), straight(40, 24), turn(L, 45, 60, 14, 24),
      turn(R, 160, 40, 12, 36), straight(50, 22),
    ],
  },
  {
    id: 'over-the-top', par: 42.92, name: 'Over the Top', theme: 'day', grade: 'black',
    pieces: [
      straight(70, 30), m('loop', { dir: R, radius: 9, steep: 14 }), turn(L, 80, 54, 16, 32, { width: 10 }), m('rocks', { count: 3, spacing: 32, steep: 20, width: 14 }), straight(40, 28, { width: 12 }),
      jump(4, 32, 14, 32), straight(50, 32), check(16, { width: 10 }), turn(R, 190, 40, 12, 40, { width: 10 }), straight(80, 34, { width: 10 }),
      m('loop', { dir: L, radius: 12, steep: 16 }), straight(30, 18, { width: 10, walls: true, ice: true }), turn(R, 60, 50, 14, 32, { width: 9 }),
      m('bumps', { count: 3, height: 1, steep: 22, width: 10 }), check(16, { width: 10 }), turn(L, 140, 40, 13, 40, { width: 9 }),
      straight(50, 32, { width: 9 }), jump(8, 44, 20, 34), straight(70, 34), straight(44, 18), turn(R, 50, 60, 12, 24),
    ],
  },
];
