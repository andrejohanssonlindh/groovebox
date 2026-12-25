/* Sets VERSION in sw.js from the contents of the files it lists. */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url), STAGE = '0.6';
const source = readFileSync(new URL('sw.js', root), 'utf8');

export const files = [...source.match(/FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1] === './' ? 'index.html' : m[1]);
export const current = source.match(/VERSION = '([^']*)'/)[1];
const hash = createHash('sha256').update(source.replace(/VERSION = '[^']*'/, ''));
for (const f of files) hash.update(f).update(readFileSync(new URL(f, root)));
export const expected = `${STAGE}-${hash.digest('hex').slice(0, 6)}`;

if (process.argv[1]?.endsWith('stamp.js')) {
  writeFileSync(new URL('sw.js', root), source.replace(/VERSION = '[^']*'/, `VERSION = '${expected}'`));
  console.log(expected);
}
