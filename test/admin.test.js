import test from 'node:test';
import assert from 'node:assert/strict';
import { Chord, Entry } from '../src/admin.js';

const key = (code, k) => ({ code, key: k });

test('the PIN box shows digits only, but keeps everything typed', () => {
  const e = new Entry();
  for (const k of ['x', '1', 'y', 'Shift', '2']) e.key(k);
  assert.equal(e.shown, '12');
  assert.equal(e.text, 'x1y2');
  e.key('Backspace'); e.key('Backspace');
  assert.equal(e.text, 'x1');
});

test('digits alone, or nothing, never unlock', () => {
  assert.equal(new Entry().right, false);
  for (let n = 0; n < 10000; n++) {
    const e = new Entry();
    e.text = String(n).padStart(4, '0');
    assert.equal(e.right, false);
  }
});

test('the three keys only count while all are down together', () => {
  const c = new Chord(['a', 'd', "'"]);
  assert.equal(c.press(key('KeyA', 'a')), false);
  c.release(key('KeyA', 'a'));
  assert.equal(c.press(key('KeyD', 'd')), false);
  assert.equal(c.press(key('Quote', '"')), false);
  assert.equal(c.press(key('KeyA', 'A')), true);
});
