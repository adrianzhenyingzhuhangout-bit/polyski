// How long a level takes, worked out from the shape of its pieces and how fast they can be skied,
// and the label that goes with it.
import { ICY, ROWS } from './bot.js';
import { cornerHold, TUNE } from './physics.js';

const RAD = Math.PI / 180;
const STEP = 2; // metres
const SLOW = 6; // m/s^2 good skis lose ahead of a bend

export const LENGTHS = [[10, 'Very short'], [30, 'Short'], [60, 'Medium'], [120, 'Long'], [240, 'Extra long'], [Infinity, 'Marathon']];
export const lengthOf = (seconds) => LENGTHS.find(([under]) => seconds < under)[1];

// The whole run in short steps: how steep it is there, and the most speed it can be taken at.
function steps(track) {
  const out = [];
  const add = (len, deg, top = Infinity, more = {}) => {
    const n = Math.max(1, Math.round(len / STEP));
    for (let i = 0; i < n; i++) out.push({ len: len / n, slope: Math.sin(deg * RAD), top, ...more });
  };
  add(12, 8); // from where the skier stands to the end of the start
  for (const p of track.pieces) {
    const ice = p.ice;
    const first = out.length;
    if (p.type === 'straight') add(p.len, p.steep, Infinity, { ice });
    else if (p.type === 'checkpoint') add(12, p.steep, Infinity, { ice });
    else if (p.type === 'turn') add(p.radius * p.angle * RAD, p.steep, Math.sqrt(cornerHold(ice, Math.sin(p.bank * RAD)) * p.radius), { ice });
    else if (p.type === 'jump') {
      add(16, -p.lip, Infinity, { ice });
      add(Math.hypot(p.gap, p.drop), Math.atan2(p.drop, p.gap) / RAD, Infinity, { air: true });
      add(44, p.steep, Infinity, { ice });
    } else if (p.type === 'bumps') add(p.count * 14, p.steep, Infinity, { ice });
    else if (p.type === 'loop') {
      add(14, p.steep, Infinity, { ice });
      add(p.radius * 2 * Math.PI, 0, Infinity, { ice });
      add(14, p.steep, Infinity, { ice });
    }
    // Slower past things in the way
    for (const [kind, along] of p.items || []) {
      const at = kind === 'ramp' || kind === 'sign' ? null : out[Math.min(out.length - 1, first + Math.floor(along / STEP))];
      if (at) at.top = Math.min(at.top, ice ? ICY : ROWS);
    }
  }
  add(12, 8);
  return out;
}

// Seconds from the start to the finish for someone who skis it well.
export function estimate(track) {
  const run = steps(track);
  for (let i = run.length - 2; i >= 0; i--) run[i].top = Math.min(run[i].top, Math.sqrt(run[i + 1].top ** 2 + 2 * SLOW * run[i].len));
  let v = 2, time = 0;
  for (const { len, slope, top, ice, air } of run) {
    let a = TUNE.gravity * slope * (slope < 0 && !air ? 1 + TUNE.climb : 1) - TUNE.tuckDrag * v * v;
    if (!air) {
      a -= TUNE.friction * (ice ? 0.15 : 1);
      if (v < TUNE.pushSpeed) a += TUNE.push * (1 - (v / TUNE.pushSpeed) ** 2);
    }
    // Nobody is slower than a steady walk uphill.
    const next = Math.min(top, Math.sqrt(Math.max(TUNE.walkSpeed ** 2 * 0.6, v * v + 2 * a * len)));
    time += (2 * len) / (v + next);
    v = next;
  }
  return time;
}
