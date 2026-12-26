// Paper confetti over the whole screen, thrown up from both sides and then falling from the top.
const COLORS = ['#e5332a', '#1d6fd1', '#ffb800', '#1f9d55', '#ff7ac6', '#7fd4ff', '#ffffff'];

export class Confetti {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.bits = [];
    this.run = 0;
  }

  get on() { return this.bits.length > 0; }

  fire() {
    this.stop();
    const { canvas } = this;
    const k = Math.min(2, devicePixelRatio || 1);
    const w = innerWidth, h = innerHeight;
    canvas.width = w * k;
    canvas.height = h * k;
    this.g.setTransform(k, 0, 0, k, 0, 0);
    canvas.hidden = false;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const add = (wait, x, y, vx, vy) => this.bits.push({
      wait, x, y, vx, vy, w: 7 + Math.random() * 8, h: 5 + Math.random() * 6, color: COLORS[Math.floor(Math.random() * COLORS.length)],
      turn: Math.random() * 6, spin: (Math.random() - 0.5) * 9, flip: Math.random() * 6, flap: 5 + Math.random() * 9, sway: Math.random() * 6,
    });
    if (!calm) {
      const up = Math.sqrt(2 * PULL * h);
      for (let shot = 0; shot < 3; shot++) {
        for (let i = 0; i < 90; i++) {
          for (const side of [0, 1]) {
            const power = 0.45 + Math.random() * 0.85;
            add(shot * 0.45 + Math.random() * 0.08, side * w, h, (side ? -1 : 1) * w * (0.1 + Math.random() * 0.75), -up * power * 1.25);
          }
        }
      }
    }
    for (let i = 0; i < (calm ? 60 : 260); i++) add(0.4 + Math.random() * 2.6, Math.random() * w, -20, (Math.random() - 0.5) * 60, 60 + Math.random() * 120);
    const run = ++this.run;
    let last = performance.now();
    const frame = (now) => {
      if (run !== this.run) return;
      this.step(Math.min(0.05, Math.max(0, now - last) / 1000), w, h);
      last = now;
      if (this.on) requestAnimationFrame(frame); else this.stop();
    };
    requestAnimationFrame(frame);
  }

  step(dt, w, h) {
    const { g } = this;
    g.clearRect(0, 0, w, h);
    this.bits = this.bits.filter((b) => {
      if ((b.wait -= dt) > 0) return true;
      b.vy += PULL * dt;
      // Paper falls slowly, however hard it was thrown.
      if (b.vy > 170) b.vy += (170 - b.vy) * Math.min(1, 6 * dt);
      b.vx *= 1 - Math.min(1, 1.1 * dt);
      b.sway += dt * 3;
      b.x += (b.vx + Math.sin(b.sway) * 40) * dt;
      b.y += b.vy * dt;
      b.turn += b.spin * dt;
      b.flip += b.flap * dt;
      if (b.y > h + 20 && b.vy > 0) return false;
      const c = Math.cos(b.flip);
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.turn);
      g.scale(1, c);
      g.fillStyle = b.color;
      g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      if (c < 0) { g.fillStyle = 'rgb(12 32 56 / .22)'; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); } // the shaded back
      g.restore();
      return true;
    });
  }

  stop() {
    this.run++;
    this.bits = [];
    this.canvas.hidden = true;
  }
}

const PULL = 700; // px/s^2
