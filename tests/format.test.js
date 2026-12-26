/* Old jams must open for good. For every format there is a jam as it was saved then; a new format brings a new one. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { ARP_SPEEDS, ARPS } from '../audio/arp.js';
import { MOST_LFOS, SHAPES, TIMES } from '../audio/lfo.js';
import { WAYS } from '../audio/midi-out.js';
import { OWN } from '../audio/own.js';
import { MOST_LAYERS, MOST_TIMES, SOURCES, WAYS as WAVE_WAYS } from '../audio/waves.js';
import { CONTROLS, EFFECTS, TRACKS } from '../js/controls.js';
import { readBackup } from '../js/files.js';
import { CHORDS, SCALES } from '../js/harmony.js';
import { MOST_TRACKS, newProject } from '../js/patches.js';
import { BARS, LONGEST } from '../js/patterns.js';
import { LATEST } from '../js/upgrade.js';
import { firstOf } from './through-file.js';

const folder = new URL('reference/', import.meta.url), saved = n => new Blob([readFileSync(new URL(`jam-${n}.json`, folder))]);

test('jams saved in earlier formats open with everything in them', async () => {
  assert.ok(existsSync(new URL(`jam-${LATEST}.json`, folder)), `keep a jam of format ${LATEST} in tests/reference`);
  for (const f of readdirSync(folder).filter(f => f.startsWith('jam-'))) {
    const n = f.match(/\d+/)[0], { project } = firstOf(await readBackup(saved(n))), was = JSON.parse(await saved(n).text()).project;
    assert.equal(project.version, LATEST); assert.deepEqual(project.tracks.map(t => t.id), was.tracks.map(t => t.id)); assert.deepEqual(project.scenes, was.scenes);
    project.tracks.forEach((t, i) => { assert.deepEqual(t.variations, was.tracks[i].variations); assert.deepEqual(t.lfos, was.tracks[i].lfos); assert.deepEqual(t.arp, was.tracks[i].arp); for (const k in was.tracks[i].patch) assert.equal(t.patch[k], was.tracks[i].patch[k], k); });
  }
});

/* All that a jam can hold. An older Härd drops what it does not know, so anything more needs a new format, by which the older one sees that the file is not for it. */
const KNOWN = { 11: '8ea4124a7d17' };
test('whatever a jam can hold beyond the last format has got a new one', () => {
  const ranges = list => Object.entries(list).map(([k, c]) => [k, c.low, c.high]).sort(), p = newProject(true), keys = o => Object.keys(o).sort();
  const all = [Object.entries(CONTROLS).map(([type, c]) => [type, ranges(c), TRACKS[type].rows, TRACKS[type].most, TRACKS[type].notes]).sort(), ranges(EFFECTS), keys(p), p.tracks.map(keys), BARS, LONGEST, MOST_TRACKS, ARPS, ARP_SPEEDS.length, SHAPES.length, TIMES, MOST_LFOS, keys(SCALES), keys(CHORDS), OWN, WAYS, SOURCES.length, WAVE_WAYS.length, MOST_LAYERS, MOST_TIMES];
  assert.equal(createHash('sha256').update(JSON.stringify(all)).digest('hex').slice(0, 12), KNOWN[LATEST], 'A jam can now hold something else than before. Raise LATEST in js/upgrade.js with a step for it (p => ({ ...p, version: … }) if nothing needs converting) and the version in newProject, note the new mark here, and keep a jam of the new format in tests/reference.');
});
