/* Sets VERSION in sw.js: the number in package.json, then a mark made from the contents of the files it lists.
   node tests/stamp.js fix        something was repaired: 1.2.3 becomes 1.2.4
   node tests/stamp.js feature    something is new: 1.2.3 becomes 1.3.0
   node tests/stamp.js            the number stays, as while something is still being worked on
   The first number would only go up if older jams could no longer be opened, which is not meant to happen. */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url), about = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')), way = process.argv[1]?.endsWith('stamp.js') ? process.argv[2] : undefined;
if (way) {
  const [first, second, third] = about.version.split('.').map(Number); if (!['fix', 'feature'].includes(way)) throw new Error('fix or feature?');
  about.version = way === 'fix' ? `${first}.${second}.${third + 1}` : `${first}.${second + 1}.0`; writeFileSync(new URL('package.json', root), JSON.stringify(about, null, 2) + '\n');
}
const source = readFileSync(new URL('sw.js', root), 'utf8');

export const files = [...source.match(/FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1] === './' ? 'index.html' : m[1]);
export const current = source.match(/VERSION = '([^']*)'/)[1];
const hash = createHash('sha256').update(source.replace(/VERSION = '[^']*'/, ''));
for (const f of files) hash.update(f).update(readFileSync(new URL(f, root)));
export const expected = `${about.version}+${hash.digest('hex').slice(0, 6)}`;

if (process.argv[1]?.endsWith('stamp.js')) {
  writeFileSync(new URL('sw.js', root), source.replace(/VERSION = '[^']*'/, `VERSION = '${expected}'`));
  console.log(expected);
}
