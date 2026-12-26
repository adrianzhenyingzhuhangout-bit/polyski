import test from 'node:test';
import assert from 'node:assert/strict';
import { Sound } from '../src/sound.js';

test('in the air the snow goes silent and the wind carries on unchanged', () => {
  const layer = () => ({ g: { gain: { setTargetAtTime(x) { this.x = x; } } }, f: { frequency: { setTargetAtTime() {} } } });
  const s = Object.assign(new Sound(), { ctx: { currentTime: 1 }, wind: layer(), glide: layer(), edge: layer() });
  for (const speed of [3, 15, 40]) {
    const at = (grounded) => { s.update({ mode: 'ski', speed, slip: 0.3, grounded, hit: { ice: false } }); return ['wind', 'glide', 'edge'].map((k) => s[k].g.gain.x); };
    const ground = at(true), air = at(false);
    assert.ok(ground.every((x) => x > 0));
    assert.deepEqual(air, [ground[0], 0, 0]);
  }
});
