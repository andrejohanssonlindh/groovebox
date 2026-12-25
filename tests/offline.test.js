import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { files, current, expected } from './stamp.js';

const root = new URL('../', import.meta.url).pathname;
test('every shipped file is in the offline copy', () => {
  const shipped = ['index.html', 'manifest.webmanifest'];
  for (const dir of ['css', 'js', 'audio', 'icons', 'fonts']) for (const f of readdirSync(root + dir, { recursive: true })) if (/\.\w+$/.test(f) && !f.endsWith('.txt')) shipped.push(`${dir}/${f}`);
  assert.deepEqual([...files].sort(), shipped.sort());
});
test('the version matches the files', () => assert.equal(current, expected, 'run: node tests/stamp.js'));
