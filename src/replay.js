// A recorded run: what was held down on every step of the simulation. The simulation always does
// the same thing with the same keys, so playing them back shows the whole run again, falls included.
// Stored as pairs of numbers: what happened, and for how many steps in a row.
export const WAIT = 16; // standing at a checkpoint
export const BACK = 17; // went back to a checkpoint
const MAX = 200000; // numbers

export class Tape {
  // `edges` is whether each ski was held up by itself at the edges of the run back then.
  constructor(data = [], edges = true) {
    this.data = data;
    this.edges = edges;
    this.rewind();
  }

  static code(k) { return (k.up ? 1 : 0) + (k.down ? 2 : 0) + (k.left ? 4 : 0) + (k.right ? 8 : 0); }
  static keys(c) { return { up: !!(c & 1), down: !!(c & 2), left: !!(c & 4), right: !!(c & 8) }; }

  static valid(data) {
    return Array.isArray(data) && data.length > 1 && data.length % 2 === 0 && data.length <= MAX
      && data.every((v, i) => Number.isInteger(v) && (i % 2 ? v > 0 : v >= 0 && v <= BACK));
  }

  add(code) {
    const { data } = this;
    if (code !== BACK && data.at(-2) === code) data[data.length - 1]++;
    else data.push(code, 1);
  }

  rewind() { this.at = 0; this.used = 0; }
  get done() { return this.at >= this.data.length; }

  // The next step, or null at the end.
  next() {
    if (this.done) return null;
    const code = this.data[this.at];
    if (++this.used >= this.data[this.at + 1]) { this.at += 2; this.used = 0; }
    return code;
  }
}
