import test from 'node:test';
import assert from 'node:assert/strict';
import { bestFor, saveBest } from '../src/store.js';

test('speeds are kept with a best run, and worked out from the ghost for older ones', () => {
  saveBest('new', { time: 4, splits: [2, 4], speeds: [10, 20], frames: null });
  assert.deepEqual(bestFor('new').speeds, [10, 20]);
  const frames = Array.from({ length: 60 }, (_, i) => [0, 0, -15 * (i + 1) * (8 / 120), ...Array(11).fill(0)]);
  saveBest('old', { time: 4, splits: [2, 4], frames });
  assert.ok(bestFor('old').speeds.every((v) => Math.abs(v - 15) < 0.01), String(bestFor('old').speeds));
  saveBest('bare', { time: 4, splits: [2, 4], frames: null });
  assert.deepEqual(bestFor('bare').speeds, []);
});
