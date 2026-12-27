// Plans a whole run ahead of time for the skier on the menu. The bot skis it in a copy of the
// simulation. Whenever it falls, the plan goes back a little and tries other speeds and lines from
// there, further and further back, until one gets past. The simulation always does the same thing
// with the same keys, so the keys that worked can then be played for real.
import { Bot } from './bot.js';
import { Tape } from './replay.js';

const MARK = 60; // steps between the places a plan can go back to
const PAST = 25; // metres to get past the spot of a fall before that counts as solved
const LATE = 900; // steps later than the fall that may take
const BACK = [1, 2, 3, 5, 8, 12, 18, 26]; // marks to go back
const HOLD = [1, 2, 4]; // marks to keep skiing another way, besides all the way to where the fall was
const PACE = 0.92;
const USUAL = {};
// Other ways to ski: how fast, and how far to one side in metres. Or just what to hold down: long
// enough to the left or right is a slide, the hardest way to brake.
const WAYS = [[0.75, 0], [0.55, 0], [PACE, -2.5], [PACE, 2.5], [1.3, 0], [0.4, 0], [0.7, -3], [0.7, 3], [PACE, -5], [PACE, 5], [1.3, -3], [1.3, 3], [0.5, -5], [0.5, 5], [0.25, 0]]
  .map(([pace, side]) => ({ pace, side }));
WAYS.splice(4, 0, { keys: { left: true } }, { keys: { right: true } });
WAYS.push({ keys: { up: true } }, { keys: { left: true, down: true } }, { keys: { right: true, down: true } }, { keys: {} });
const AHEAD = 1200; // steps to have planned before setting off
const TRIES = 3000; // at random, once all of those have failed
const PATIENCE = 2500000; // steps in all before settling for what there is
const STUCK = 1200; // steps without getting anywhere

export class Pilot {
  // `sim` stands at the start of the run, with the clock started. It is copied, not moved.
  constructor(sim, { tries = TRIES } = {}) {
    this.tries = tries;
    this.codes = []; // the keys for every step so far
    this.late = null; // a fall there was no time to plan around
    this.floor = 0; // steps already skied for real, which can no longer change
    this.spent = 0;
    this.seed = 1234567;
    this.done = false;
    this.made = false; // gets to the finish
    this.marks = [{ sim: sim.clone(), at: 0, rest: 0 }];
    this.job = this.plan();
  }

  // Skied from the start again. A fall that came too soon to plan around gets another go.
  rewind() {
    this.floor = 0;
    if (!this.made && this.late) { this.done = false; this.job = this.plan(this.late); }
    this.late = null;
  }

  // Whether to keep skiing at some step, rather than wait for the plan to get further ahead.
  ready(step) { return this.done || this.codes.length - step > (step ? 0 : AHEAD); }

  // Plans for a few milliseconds.
  work(ms) {
    const until = performance.now() + ms;
    while (!this.done && performance.now() < until) if (this.job.next().done) this.done = true;
  }

  // Skis on from a mark, in some other ways for a while and then the usual way, until a fall, the finish or
  // `goal` metres down the run, but no more than `until` steps into it.
  * ski(from, ways, goal, until) {
    const start = this.marks[from];
    const sim = start.sim.clone();
    const bot = new Bot(sim, { pace: PACE });
    bot.at = start.at;
    bot.rest = start.rest;
    const codes = [], marks = [];
    let step = from * MARK;
    let far = bot.at, since = step;
    let fall = null;
    let down = step; // when it was last on the snow, as falling off takes a while
    let k = 0, turn = ways[0]?.steps;
    while (step < until && !sim.finished && !(bot.at >= goal && sim.grounded && sim.air === 0 && step % MARK === 0)) {
      while (k < ways.length && turn-- <= 0) turn = ways[++k]?.steps;
      const way = ways[k] || USUAL;
      bot.pace = way.pace || PACE;
      bot.side = way.side || 0;
      const own = bot.think();
      const keys = way.keys || own;
      codes.push(Tape.code(keys));
      sim.step(keys);
      step++;
      for (const e of sim.events) if (e.type === 'wipe' || e.type === 'crash') fall ??= e.type;
      sim.events.length = 0;
      if (sim.grounded) down = step;
      if (bot.at > far + 3) { far = bot.at; since = step; }
      const gate = sim.course.gates[sim.nextGate];
      if (!fall && (step - since > STUCK || (gate && !sim.finished && bot.at > gate.i + 20))) fall = 'lost';
      if (fall) break;
      if (step % MARK === 0) marks.push({ sim: sim.clone(), at: bot.at, rest: bot.rest });
      if (++this.spent % 100 === 0) yield;
    }
    return { from, codes, marks, step, down, fall, sim, bot, reach: bot.at };
  }

  keep({ from, codes, marks }) {
    this.codes.length = from * MARK;
    for (const c of codes) this.codes.push(c);
    this.marks.length = from + 1;
    this.marks.push(...marks);
  }

  * plan(again = null) {
    let from = 0;
    for (;;) {
      const run = again || (yield* this.ski(from, [], Infinity, Infinity));
      if (!again) this.keep(run);
      again = null;
      if (!run.fall) { this.made = true; return; }
      const better = yield* this.another(run);
      if (better) {
        this.keep(better);
        from = this.marks.length - 1;
        if (better.sim.finished) { this.made = true; return; }
        continue;
      }
      // Nothing helps. Falling is fine if it can get up again.
      if (run.fall !== 'crash' || this.spent > PATIENCE || !(yield* this.getUp(run))) return;
      from = this.marks.length - 1;
    }
  }

  // Another way past a fall, or null.
  * another(run) {
    const end = Math.min(this.marks.length, Math.floor(run.down / MARK) + 1);
    for (const back of BACK) {
      const from = end - back;
      if (from < 0) break;
      for (const way of WAYS) {
        for (const hold of [...HOLD.filter((h) => h < back), back]) {
          const next = yield* this.attempt(run, from, [{ ...way, steps: hold * MARK }]);
          if (!next) return null;
          if (next.solved) return next;
        }
      }
    }
    // Then anything at all, half of the time as a variation on what got furthest.
    let best = null;
    for (let i = 0; i < this.tries; i++) {
      const vary = best && this.random() < 0.5;
      const from = vary ? best.from : Math.max(0, end - 1 - Math.ceil(this.random() * 15));
      const ways = vary ? best.ways.map((w) => (this.random() < 0.5 ? w : this.anyWay())) : Array.from({ length: 1 + Math.floor(this.random() * 4) }, () => this.anyWay());
      const next = yield* this.attempt(run, from, ways);
      if (!next) return null;
      if (next.solved) return next;
      if (next.reach > (best?.reach ?? run.reach)) best = { from, ways, reach: next.reach };
    }
    return null;
  }

  // One try at getting past a fall. Null when it is time to give up.
  * attempt(run, from, ways) {
    if (this.spent > PATIENCE) return null;
    const next = from * MARK < this.floor ? null : yield* this.ski(from, ways, run.reach + PAST, run.step + LATE);
    if (from * MARK < this.floor) { this.late = run; return null; }
    next.solved = !next.fall && (next.sim.finished || next.reach >= run.reach + PAST);
    return next;
  }

  anyWay() {
    const steps = Math.round(20 + this.random() * 140), kind = this.random();
    if (kind < 0.4) return { steps, pace: 0.2 + this.random() * 1.5, side: (this.random() - 0.5) * 8 };
    return { steps, keys: kind < 0.6 ? { left: true } : kind < 0.8 ? { right: true } : kind < 0.9 ? { up: true } : { down: true } };
  }

  // The same numbers every time, so that a level always gets the same plan.
  random() { return (this.seed = this.seed * 16807 % 2147483647) / 2147483647; }

  // Skis on after a fall that is not the end.
  * getUp({ sim, bot }) {
    const { codes, marks } = this;
    while (sim.mode !== 'ski') {
      if (sim.mode === 'wiped') return false;
      codes.push(0);
      sim.step({});
      sim.events.length = 0;
      if (codes.length % MARK === 0) marks.push({ sim: sim.clone(), at: bot.at, rest: 0 });
      if (++this.spent % 100 === 0) yield;
    }
    // On to the next mark, as plans only start from those
    while (codes.length % MARK) {
      const keys = bot.think();
      codes.push(Tape.code(keys));
      sim.step(keys);
      sim.events.length = 0;
      if (sim.mode === 'wiped') return false;
      if (codes.length % MARK === 0) marks.push({ sim: sim.clone(), at: bot.at, rest: bot.rest });
    }
    return true;
  }
}
