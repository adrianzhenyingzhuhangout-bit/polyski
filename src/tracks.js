// Built-in runs. test/tracks.test.js has the bot ski each one
// to prove it can be finished.
import { fromRows, makePiece as m, rowsPiece, shapeKey } from './pieces.js';

const L = -1;
const R = 1;
const straight = (len, steep, o) => m('straight', { len, steep, ...o });
const turn = (dir, angle, radius, steep, bank, o) => m('turn', { dir, angle, radius, steep, bank, ...o });
const jump = (lip, gap, drop, steep, o) => m('jump', { lip, gap, drop, steep, ...o });
const check = (steep, o) => m('checkpoint', { steep, ...o });
const rows = (type, o) => rowsPiece({ type, ...o }); // cones or rocks at set spots, spelled out below
const wide = { width: 16, walls: true };
const thin = { width: 6, walls: false };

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
  {
    id: 'buffed-first-snow', name: 'BUFFED First Snow', theme: 'day', grade: 'blue', by: 'Leonardo',
    pieces: [
      straight(50, 18, thin), turn(R, 45, 70, 15, 16, thin), turn(L, 80, 64, 14, 20, thin), straight(40, 18, thin),
      check(16, thin), turn(R, 90, 60, 14, 22, thin),
      straight(108, 15, { ...thin, ice: true, items: [18, 42, 66, 90].flatMap((at, row) => [0.1, 1.1, 2.1, 3.1, 4.1].map((x) => ['cone', at, row % 2 ? x : -x])) }),
      m('bumps', { count: 2, height: 0.6, steep: 14, ...thin }), turn(L, 60, 44, 14, 18, { width: 11, walls: false }), jump(2, 20, 4, 20, thin), straight(40, 17, thin),
      turn(L, 50, 32, 13, 16, thin), turn(R, 55, 32, 13, 16, thin), straight(30, 16, { ...thin, ice: true }), straight(24, 16, thin),
    ],
  },
];

// The key is worked out from the short form above, so it does not depend on how the rows are spelled out.
export const TRACKS = LEVELS.map((t) => ({
  ...t, key: shapeKey(t.pieces), pieces: t.pieces.flatMap((p, id) => (p.type === 'slalom' || p.type === 'rocks' ? fromRows(p, id) : p)),
}));
