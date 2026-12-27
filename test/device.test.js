import test from 'node:test';
import assert from 'node:assert/strict';
import { handheld } from '../src/store.js';

test('phones and tablets are told apart from computers', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15';
  const win = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36';
  const at = (userAgent, maxTouchPoints, coarse, mobile) => handheld({ userAgent, maxTouchPoints, userAgentData: mobile === undefined ? undefined : { mobile } }, coarse);
  assert.equal(at('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Mobile/15E148', 5, true), true);
  assert.equal(at('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36', 5, true, true), true);
  assert.equal(at('Mozilla/5.0 (Linux; Android 13; SM-X710) Safari/537.36', 5, true, false), true, 'Android tablet');
  assert.equal(at(mac, 5, true), true, 'iPad asking for desktop pages');
  assert.equal(at(mac, 0, false), false, 'Mac');
  assert.equal(at(win, 0, false, false), false, 'Windows');
  assert.equal(at(win, 10, false, false), false, 'laptop with a touch screen and a trackpad');
  assert.equal(at(win, 10, true, false), true, 'Windows tablet with no mouse');
  assert.equal(handheld({}, false), false);
});
