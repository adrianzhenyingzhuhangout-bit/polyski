import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// The second of two methods with one name quietly takes the place of the first.
test('no class has two methods with the same name', () => {
  const dir = new URL('../src/', import.meta.url);
  let seen = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    for (const part of readFileSync(new URL(file, dir), 'utf8').split(/^(?=(?:export )?class )/m).slice(1)) {
      const names = [...part.split(/^}/m)[0].matchAll(/^ {2}((?:static |async |get |set )*\w+)\(.*\{/gm)].map((m) => m[1]);
      seen += names.length;
      assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], file);
    }
  }
  assert.ok(seen > 200, `${seen}`);
});
