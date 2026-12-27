// Plans a whole run ahead of time for the skier on the menu, which is also how levels get timed.
// The bot skis the level in a copy of the simulation, flat out. Whenever it falls, the plan goes back a
// little and tries other speeds and lines from there, so it only ever brakes where it has to. If none of the simple ones get past, it explores: it
// keeps every new situation it manages to get into, and carries on from the most promising ones.
// The simulation always does the same thing with the same keys, so the keys that worked can then be
// played for real.
import { Bot } from './bot.js';
import { Tape } from './replay.js';
import { DT } from './physics.js';

const MARK = 60; // steps between the places a plan can go back to
const PAST = 25; // metres to get past the spot of a fall before that counts as solved
const LATE = 900; // steps later than the fall that may take
const BACK = [1, 2, 3, 5, 8, 12, 18, 26]; // marks to go back
const HOLD = [1, 2, 4]; // marks to keep skiing another way, besides all the way to where the fall was
const SWIFT = 0.1; // seconds that every m/s still left after a fall is worth
const USUAL = {};
// Other ways to ski: how fast, and how far to one side in metres. Or just what to hold down: long
// enough to the left or right is a slide, the hardest way to brake.
const WAYS = [{ pace: 1.4 }, { pace: 1.1 }, { pace: 0.9 }, { pace: 0.75 }, { pace: 0.55 }, { side: -2.5 }, { side: 2.5 }, { keys: { left: true } }, { keys: { right: true } },
  { pace: 0.4 }, { pace: 0.7, side: -3 }, { pace: 0.7, side: 3 }, { side: -5 }, { side: 5 }, { pace: 1.2, side: -3 }, { pace: 1.2, side: 3 },
  { pace: 0.5, side: -5 }, { pace: 0.5, side: 5 }, { pace: 0.25 }, { keys: { up: true } }, { keys: { left: true, down: true } }, { keys: { right: true, down: true } }, { keys: {} }];
// A whole plan is tried this many times, each looking further back than the one before and allowed this
// many steps of the simulation. The first goes flat out. The next ones only slow down, to their own
// pace, for the last metres up to where one before got stuck, and the final ones all the way.
export const TRIES = [
  { pace: Infinity, back: 30, steps: 600000 },
  { pace: 1.1, slow: 150, back: 60, steps: 600000 },
  { pace: 0.75, slow: 400, back: 100, steps: 600000 },
  { pace: 0.92, back: 200, steps: 600000 },
  { pace: 0.75, back: 400, steps: 600000 },
];
const COAST = 300; // steps to ski on the usual way after trying something while exploring
const STUCK = 1200; // steps without getting anywhere
const DEEP = 30; // metres below the course is not coming back

export class Pilot {
  // `sim` stands at the start of the run, with the clock started. It is copied, not moved.
  // `known` is a run that got down before, as a tape: if it still does, that is the plan.
  constructor(sim, { tries = TRIES, known = null } = {}) {
    this.codes = []; // the keys for every step of the best plan so far
    this.version = 0; // of those
    this.reach = -1;
    this.done = false;
    this.made = false; // gets to the finish
    this.time = null; // how long that takes, in seconds
    this.spent = 0;
    this.stuck = []; // where each try ended
    this.job = this.plan(sim.clone(), tries, known);
  }

  // Plans for a few milliseconds.
  work(ms) {
    const until = performance.now() + ms;
    while (!this.done && performance.now() < until) if (this.job.next().done) this.done = true;
  }

  * plan(sim, tries, known) {
    this.tried = 0;
    if (known && (yield* this.check(sim.clone(), new Tape(known)))) return;
    for (; this.tried < tries.length && !this.made; this.tried++) {
      const { pace, slow = Infinity, back, steps } = tries[this.tried];
      Object.assign(this, { pace, slow, back, limit: this.spent + steps, seed: 1234567 + this.tried * 7919 });
      this.keys = []; // of this try
      this.marks = [{ sim: sim.clone(), at: 0, rest: 0 }];
      yield* this.whole();
      this.stuck.push(this.marks.at(-1).at);
    }
  }

  // Whether a known run still gets to the finish without a fall.
  * check(sim, tape) {
    const codes = [];
    while (!tape.done && !sim.finished) {
      codes.push(tape.next());
      sim.step(Tape.keys(codes.at(-1)));
      if (this.fell(sim, 0)) return false;
      if (++this.spent % 100 === 0) yield;
    }
    if (!sim.finished) return false;
    Object.assign(this, { codes, reach: sim.course.samples.length - 1, version: 1 });
    this.finish({ sim });
    return true;
  }

  // How fast to go at a place, if nothing else is being tried there.
  usual(at) { return this.slow === Infinity || this.stuck.some((s) => at > s - this.slow && at < s + PAST * 2) ? this.pace : Infinity; }

  // One try at the whole level.
  * whole() {
    let from = 0;
    for (;;) {
      const run = yield* this.ski(from);
      this.keep(run);
      if (!run.fall) return this.finish(run);
      const better = yield* this.another(run);
      if (better) {
        this.keep(better);
        if (better.sim.finished) return this.finish(better);
      } else if (run.fall !== 'crash' || this.spent > this.limit || !(yield* this.getUp(run))) return; // Falling is fine if it can get up again.
      from = this.marks.length - 1;
    }
  }

  finish({ sim }) {
    this.made = true;
    this.time = sim.time;
  }

  // What can go wrong, after a step.
  fell(sim, at) {
    let fall = null;
    for (const e of sim.events) if (e.type === 'wipe' || e.type === 'crash') fall ??= e.type;
    sim.events.length = 0;
    if (fall || sim.finished) return fall;
    const gate = sim.course.gates[sim.nextGate];
    return gate && at > gate.i + 20 ? 'lost' : null;
  }

  // Skis on from a mark, some other way for a while and then the usual way, until a fall, the finish or
  // `goal` metres down the run, but no more than `until` steps into it.
  * ski(from, way = USUAL, hold = 0, goal = Infinity, until = Infinity) {
    const start = this.marks[from];
    const sim = start.sim.clone();
    const bot = new Bot(sim);
    bot.at = start.at;
    bot.rest = start.rest;
    const codes = [], marks = [];
    let step = from * MARK;
    const change = step + hold * MARK;
    let far = bot.at, since = step;
    let fall = null;
    let down = step; // when it was last on the snow, as falling off takes a while
    while (step < until && !sim.finished && !(bot.at >= goal && sim.grounded && sim.air === 0 && step % MARK === 0)) {
      const now = step < change ? way : USUAL;
      bot.pace = now.pace || this.usual(bot.at);
      bot.side = now.side || 0;
      const own = bot.think();
      const keys = now.keys || own;
      codes.push(Tape.code(keys));
      sim.step(keys);
      step++;
      fall = this.fell(sim, bot.at);
      if (sim.grounded) down = step;
      if (bot.at > far + 3) { far = bot.at; since = step; }
      if (!fall && step - since > STUCK) fall = 'lost';
      if (fall) break;
      if (step % MARK === 0) marks.push({ sim: sim.clone(), at: bot.at, rest: bot.rest });
      if (++this.spent % 100 === 0) yield;
    }
    return { from, codes, marks, step, down, fall, sim, bot, reach: bot.at };
  }

  keep({ from, codes, marks, reach, fall, sim }) {
    this.keys.length = from * MARK;
    for (const c of codes) this.keys.push(c);
    this.marks.length = from + 1;
    for (const m of marks) this.marks.push(m);
    // The skier on the menu gets whichever plan goes furthest.
    if (reach <= this.reach && !(sim.finished && !fall)) return;
    this.reach = reach;
    this.codes = this.keys.slice();
    this.version++;
  }

  // Another way past a fall, or null. Of those that start as late as possible, the fastest one.
  * another(run) {
    const end = Math.min(this.marks.length, Math.floor(run.down / MARK) + 1);
    const goal = run.reach + PAST;
    for (const back of BACK) {
      const from = end - back;
      if (from < 0) break;
      let best = null, least = Infinity;
      for (const way of WAYS) {
        for (const hold of [...HOLD.filter((h) => h < back), back]) {
          if (this.spent > this.limit) return best;
          const next = yield* this.ski(from, way, hold, goal, best ? Math.min(run.step + LATE, best.step + MARK) : run.step + LATE);
          if (next.fall || !(next.sim.finished || next.reach >= goal)) continue;
          const cost = next.step * DT - (next.reach - goal) / Math.max(5, next.sim.speed) - next.sim.speed * SWIFT;
          if (cost < least) { least = cost; best = next; }
        }
      }
      if (best) return best;
    }
    return yield* this.explore(Math.max(0, end - this.back), end, goal);
  }

  // Looks for any way at all from the marks between `first` and `end` to `goal`.
  * explore(first, end, goal) {
    const seen = new Map();
    const list = [];
    const isNew = (key, step) => !(seen.get(key)?.step <= step);
    const add = (node, key = situation(node.sim, node.at)) => {
      const old = seen.get(key);
      if (old?.step <= node.step) return;
      if (old) { node.slot = old.slot; list[old.slot] = node; } else { node.slot = list.length; list.push(node); }
      seen.set(key, node);
    };
    for (let i = first; i < end; i++) add({ ...this.marks[i], step: i * MARK, from: i, before: null, codes: [], used: 0 });
    while (this.spent < this.limit) {
      // The best of a few picked at random: far down the run, and not already tried over and over.
      let node = null, score = -Infinity;
      for (let i = this.random() < 0.25 ? 1 : 6; i > 0; i--) {
        const one = list[Math.floor(this.random() * list.length)];
        const s = one.at - one.used * 7 + this.random() * 20;
        if (s > score) { score = s; node = one; }
      }
      node.used++;
      const way = this.anyWay();
      const sim = node.sim.clone();
      const bot = new Bot(sim, { pace: way.pace });
      Object.assign(bot, { at: node.at, rest: node.rest, side: way.side || 0 });
      // That way for a while and then the usual way, remembering every new situation it gets into.
      let before = node, codes = [], step = node.step, next = null;
      for (let i = 1; i <= way.steps + COAST; i++) {
        if (i > way.steps) Object.assign(bot, { pace: this.usual(bot.at), side: 0 });
        const own = bot.think();
        const keys = (i <= way.steps && way.keys) || own;
        codes.push(Tape.code(keys));
        sim.step(keys);
        step++;
        if (++this.spent % 100 === 0) yield;
        if (this.fell(sim, bot.at) || (!sim.grounded && sim.p.y < sim.course.samples[bot.at].p.y - DEEP)) break;
        const there = sim.finished || (bot.at >= goal && sim.grounded && sim.air === 0);
        if (!there && i !== way.steps && i % 30) continue;
        const key = situation(sim, bot.at);
        if (!there && !isNew(key, step)) continue;
        const now = { sim: there ? sim : sim.clone(), at: bot.at, rest: bot.rest, step, from: node.from, before, codes, used: 0 };
        if (there) { next = now; break; }
        add(now, key);
        before = now;
        codes = [];
      }
      if (!next) continue;
      const found = yield* this.retrace(next);
      if (found) return found;
    }
    return null;
  }

  // Skis a way that was found again from its mark, to have it in one piece, and on to the next mark.
  * retrace(node) {
    const parts = [];
    for (let n = node; n; n = n.before) parts.unshift(n.codes);
    const codes = parts.flat();
    const { from } = node;
    const sim = this.marks[from].sim.clone();
    const bot = new Bot(sim);
    bot.at = this.marks[from].at;
    const marks = [];
    for (let i = 0; !sim.finished && (i < codes.length || i % MARK); i++) {
      bot.pace = this.usual(bot.at);
      if (i < codes.length) bot.progress(); else codes.push(Tape.code(bot.think()));
      sim.step(Tape.keys(codes[i]));
      if (this.fell(sim, bot.at)) return null;
      if ((i + 1) % MARK === 0) marks.push({ sim: sim.clone(), at: bot.at, rest: bot.rest });
      if (++this.spent % 100 === 0) yield;
    }
    return { from, codes, marks, fall: null, sim, reach: bot.at };
  }

  anyWay() {
    const steps = Math.round(12 + this.random() ** 2 * 110), kind = this.random();
    if (kind < 0.55) return { steps, pace: 0.2 + this.random() * 1.6, side: this.random() < 0.4 ? 0 : (this.random() - 0.5) * 9 };
    const left = this.random() < 0.5;
    const lean = this.random();
    return { steps, keys: { left: kind < 0.85 && left, right: kind < 0.85 && !left, up: lean < 0.35, down: lean > 0.65 } };
  }

  // The same numbers every time, so that a level always gets the same plan.
  random() { return (this.seed = this.seed * 16807 % 2147483647) / 2147483647; }

  // Skis on after a fall that is not the end.
  * getUp({ sim, bot }) {
    const { keys, marks } = this;
    // On to a mark once it is up, as plans only start from those
    while (sim.mode !== 'ski' || keys.length % MARK) {
      if (sim.mode === 'wiped') return false;
      bot.pace = this.usual(bot.at);
      const code = sim.mode === 'ski' ? Tape.code(bot.think()) : 0;
      keys.push(code);
      sim.step(Tape.keys(code));
      sim.events.length = 0;
      if (keys.length % MARK === 0) marks.push({ sim: sim.clone(), at: bot.at, rest: bot.rest });
      if (++this.spent % 100 === 0) yield;
    }
    return true;
  }
}

// Which situations are as good as the same: about the same place, speed and direction.
function situation(sim, at) {
  const s = sim.course.samples[at];
  const { p, v } = sim;
  const x = (p.x - s.p.x) * s.r.x + (p.y - s.p.y) * s.r.y + (p.z - s.p.z) * s.r.z;
  const off = sim.grounded ? 0 : 1 + Math.round((p.y - s.p.y) / 4);
  return `${at >> 3},${Math.round(x / 1.5)},${Math.round(v.length() / 2.5)},${Math.round(v.dot(s.r) / 2.5)},${off}`;
}
