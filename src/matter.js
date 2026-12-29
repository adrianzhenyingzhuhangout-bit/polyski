// What things are made of, for the bits that fly off when they are hit: a few colours for each, the
// same ones they are drawn in. A colour that is in there twice comes up twice as often.
import * as T from '../vendor/three.module.min.js';

const TRUNK = 0x6b4a3a, BOARD = 0xf7faff, INK = 0x12263d, WHITE = 0xffffff;
const FUR = [0x6f4526, 0x6f4526, 0x4a2d1a, 0xb08a5e];

export const SOIL = [0x8a6545, 0x7d5a3c, 0x95704e, 0x6b4a30]; // the last is damp, from underneath

export class Matter {
  constructor(look) {
    const c = (hex) => new T.Color(hex);
    const mix = (a, b, k) => c(a).lerp(c(b), k);
    const rock = (k) => c(look.rock).multiplyScalar(k);
    this.of = {
      snow: [c(look.snow), c(look.snow), mix(look.snow, look.snowLow, 0.5)],
      ice: [mix(look.snow, 0x4fbdf0, 0.72), mix(look.snow, 0x2c9fe0, 0.82), mix(look.snow, 0x4fbdf0, 0.3)],
      soil: SOIL.map(c),
      rock: [rock(0.78), rock(0.9), rock(1.02), rock(0.66)],
      tree: [...look.trees, ...look.trees, TRUNK, look.snow].map(c),
      sign: [BOARD, BOARD, INK, look.slab].map(c),
      cone: [look.accent, look.accent, WHITE].map(c),
      bear: FUR.map(c),
      ramp: [look.second, look.second, look.accent, look.snow].map(c),
      wall: [c(look.second)],
      gate: [look.accent, look.accent, WHITE, INK].map(c),
      kerb: [look.accent, WHITE].map(c),
      board: [c(look.slab), c(look.slab).multiplyScalar(0.7)],
      edge: [look.accent, look.accent, look.snowLow].map(c),
    };
  }

  // Colours for something that was hit. The run itself needs the place, `s`, and whether it is ice or soil there.
  find(kind, s = null, on = null) {
    if (kind === 'wall' && s?.kerb) return this.of.kerb;
    if (kind === 'landing' || kind === 'ground') return on?.ice ? this.of.ice : on?.soil ? this.of.soil : this.of.snow;
    return this.of[NAMES[kind] || kind] || this.of.snow;
  }
}
const NAMES = { under: 'board' };
export const pick = (colours) => colours[Math.floor(Math.random() * colours.length)];
