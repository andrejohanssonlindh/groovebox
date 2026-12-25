/* Runs the app in Chromium, served from /groovebox/ as on GitHub Pages.
   Set SHOTS to a folder to keep screenshots. Needs Playwright. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const only = process.argv[2]; // a size such as 412x760, or "app"; everything when left out
const root = new URL('../', import.meta.url).pathname, shots = process.env.SHOTS;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let swSuffix = '';
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/^\/groovebox\//, '') || 'index.html';
  if (path === 'audio/worklet.js') await new Promise(r => setTimeout(r, 600)); // a slow start must not lose the first tap on play
  try {
    let body = await readFile(root + path);
    if (path === 'sw.js' && swSuffix) body = body.toString().replace(/VERSION = '([^']*)'/, `VERSION = '$1${swSuffix}'`);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/plain' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, r));
const url = `http://localhost:${server.address().port}/groovebox/`;
const browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });

async function fits(page, label) {
  await page.waitForTimeout(220);
  const bad = await page.evaluate(() => {
    const out = [], W = innerWidth, H = innerHeight, name = e => e.id || e.className + ' ' + (e.getAttribute('aria-label') || e.textContent);
    const top = document.querySelector('#stress:not([hidden]), #start:not([hidden]), #sheet:not([hidden])') || document.querySelector('#box');
    const seen = [...top.querySelectorAll('button,h1,h2,h3,p,dl,canvas,label,select,input,.dial,.bend,.lane')].filter(e => e.checkVisibility() && !e.closest('#readout p'));
    if (document.documentElement.scrollWidth > W) out.push('page scrolls sideways');
    for (const e of seen) {
      const r = e.getBoundingClientRect(), scrolls = e.closest('.sheet,#sheet,.sound .body') || (H < 500 && e.closest('.drumgrid'));
      if (r.left < -1 || r.right > W + 1 || (!scrolls && (r.top < -1 || r.bottom > H + 1))) out.push(`outside: ${name(e)}`);
      if (e.scrollWidth > e.clientWidth + 2 && e.tagName === 'BUTTON' && !e.closest('.patches') && !e.matches('.tile')) out.push(`text does not fit: ${name(e)}`);
      const small = e.matches('.cell,.name') && H < 500 ? 25 : e.matches('.cell,.name,.black,.step') ? 30 : e.matches('.tile') && r.width < r.height ? 36 : 43; // dense grids are drawn on, not aimed at
      if (e.matches('button,.dial,select') && (r.height < small || r.width < small) && !(e.matches('.white') && r.width > 36)) out.push(`too small, ${Math.round(r.width)}x${Math.round(r.height)}: ${name(e)}`);
    }
    const b = seen.filter(e => e.matches('button,.dial,select') && !e.closest('.keyboard')).map(e => [e, e.getBoundingClientRect()]);
    b.forEach(([p, r], i) => b.slice(i + 1).forEach(([q, s]) => { if (r.left < s.right - 6 && s.left < r.right - 6 && r.top < s.bottom - 2 && s.top < r.bottom - 2) out.push(`overlap: ${name(p)} / ${name(q)}`); }));
    return [...new Set(out)].slice(0, 12);
  });
  if (shots) await page.screenshot({ path: `${shots}/${label}.png` });
  if (bad.length) problems.push([label, ...bad]);
}
const problems = [];
const live = page => page.evaluate(async () => { const { live, project } = await import('./js/box.js'); return { ...structuredClone(live), project: structuredClone(project()) }; });
const peak = page => page.evaluate(async () => {
  const { audio } = await import('./js/audio.js'), a = new Float32Array(1024); let p = 0;
  for (let i = 0; i < 12; i++) { audio.scope(a); p = Math.max(p, ...a.map(Math.abs)); await new Promise(r => setTimeout(r, 40)); }
  return p;
});
const press = async (page, target, ms) => { const b = await target.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height * .8); await page.mouse.down(); await page.waitForTimeout(ms); };
const waitLive = async (page, check, what) => { for (let i = 0; i < 80; i++) { if (check(await live(page))) return; await page.waitForTimeout(50); } assert.fail(what); };
const view = (page, v) => page.click(`#views [data-view=${v}]`);
const track = (page, i) => page.locator('#tracks button').nth(i);

// Two seconds with four taps in it, as a WAV file
function tapping() {
  const n = 96000, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (const at of [0, 22000, 50000, 72000]) for (let i = 0; i < 20000; i++) b.writeInt16LE(Math.round(20000 * Math.sin(i * .15) * Math.exp(-i / 4000)), 44 + (at + i) * 2); return b;
}

async function atSize(width, height) {
  const size = `${width}x${height}`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url); await page.waitForSelector('.offline-ready'); await fits(page, `${size}-start`);
  await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' });
  await page.click('#playing'); await waitLive(page, s => s.playing, 'plays');
  assert.ok(await peak(page) > .05, 'the groove makes sound'); await fits(page, `${size}-jam`);

  // Every screen while it plays. The clock must keep counting all the way through.
  const from = (await live(page)).step;
  await view(page, 'play'); await track(page, 4).click(); await fits(page, `${size}-pads-empty`); await page.locator('.pad').nth(0).click(); await fits(page, `${size}-sampling`);
  await page.locator('#sheet input[type=file]').setInputFiles({ name: 'Teaspoon.wav', mimeType: 'audio/wav', buffer: tapping() }); await waitLive(page, s => s.project.tracks[4].samples[0], 'file on a pad');
  await view(page, 'sound'); await page.getByText('Slice', { exact: true }).click(); await fits(page, `${size}-slice`); await page.getByText('By hits').click(); await waitLive(page, s => s.project.tracks[4].samples.filter(Boolean).length === 4, 'four hits found');
  for (const i of [0, 1, 2, 3, 4]) {
    await view(page, 'play'); if (!await track(page, i).evaluate(b => b.classList.contains('selected'))) await track(page, i).click();
    await fits(page, `${size}-play${i}`);
    await view(page, 'steps'); const brushes = page.locator('.steps > .choices button');
    await fits(page, `${size}-steps${i}`); await brushes.last().click(); await fits(page, `${size}-knobs${i}`); await brushes.first().click();
    await page.click('.steps .strong'); await fits(page, `${size}-tools${i}`); await page.click('#sheet-close');
    await view(page, 'sound'); const tabs = page.locator('.sound > .choices button');
    for (let k = 0; k < await tabs.count(); k++) { await tabs.nth(k).click(); await fits(page, `${size}-sound${i}${k}`); }
  }
  await track(page, 3).click(); await view(page, 'play'); await page.locator('.keyname').click(); await fits(page, `${size}-key`); await page.getByText('Show only').click(); await page.click('#sheet-close'); await fits(page, `${size}-locked`); await page.getByRole('radio', { name: '9th' }).click(); await fits(page, `${size}-ninths`); await view(page, 'steps'); await fits(page, `${size}-steps-locked`); await track(page, 1).click(); await fits(page, `${size}-steps-locked1`);
  await page.locator('#tempo').click(); await fits(page, `${size}-tempo`); await page.click('#sheet-close');
  await page.click('#menu'); await fits(page, `${size}-menu`); await page.click('#sheet-close');
  const after = await live(page); assert.ok(after.playing && after.step > from + 8, 'never stopped');

  await view(page, 'jam');
  await press(page, page.locator('.scene').first(), 400); await page.mouse.up(); await fits(page, `${size}-scene`); await page.click('#sheet-close');
  await press(page, page.locator('#capture'), 500); await page.mouse.up(); await fits(page, `${size}-capture`); await page.click('#sheet-close');
  await page.click('#menu'); await page.locator('.toolgrid button', { hasText: 'Stress test' }).click(); await fits(page, `${size}-stress-setup`);
  await page.click('#begin'); await page.waitForFunction(() => +document.getElementById('live-count').textContent >= 2, null, { timeout: 30000 });
  assert.ok(await peak(page) > .02, 'the stress test makes sound'); await fits(page, `${size}-stress-live`);
  await page.click('#stop'); await page.click('#stress-setup .stress-close'); await page.waitForTimeout(700);
  await page.click('#playing'); assert.ok(await peak(page) > .05, 'the groove plays again after the test');
  assert.deepEqual(errors, []); await context.close(); console.log(`ok ${size}`);
}

async function theApp() {
  const context = await browser.newContext({ viewport: { width: 412, height: 891 } }); let page = await context.newPage();
  const errors = []; page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); });
  await page.goto(url); await page.waitForSelector('.offline-ready'); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' });
  const tile = (i, k) => page.locator('.block').nth(i).locator('.tile').nth(k), jam = () => live(page);
  await page.click('#playing'); await waitLive(page, s => s.playing, 'plays');

  // Queue, cancel, borrow
  await waitLive(page, s => s.step % 16 > 1 && s.step % 16 < 6, 'early in a bar');
  await tile(0, 1).click(); await waitLive(page, s => s.queued[0] === 1, 'queued'); await tile(0, 1).click(); await waitLive(page, s => s.queued[0] === -1, 'cancelled');
  await tile(0, 1).click(); await waitLive(page, s => s.slots[0] === 1, 'takes over'); assert.equal((await jam()).step % 16 < 3, true);
  await press(page, tile(0, 3), 500); await waitLive(page, s => s.slots[0] === 3 && s.borrowed[0], 'borrowed'); await page.mouse.up(); await waitLive(page, s => s.slots[0] === 1, 'given back');

  // Branch, then undo it
  await tile(1, 0).click(); await page.locator('.when .pick').first().click(); await waitLive(page, s => s.slots[1] === 3 && s.project.tracks[1].variations[3], 'branched');
  await page.click('#undo'); await waitLive(page, s => s.slots[1] === 0 && !s.project.tracks[1].variations[3], 'branch undone');
  await press(page, page.locator('#undo'), 600); await page.mouse.up(); await waitLive(page, s => s.slots[1] === 3, 'redone');

  // Scenes: launch, branch all, undo
  const scene = n => page.locator('.scene').nth(n); await scene(1).click(); await waitLive(page, s => s.slots[0] === 1 && s.slots[1] === 1, 'scene two'); await page.waitForTimeout(100); assert.ok(await scene(1).evaluate(b => b.classList.contains('on')));
  await page.locator('.when .pick').last().click(); await waitLive(page, s => s.project.scenes[3] && s.slots[0] === 4 && s.slots[1] === 4, 'branched all'); await page.click('#undo'); await waitLive(page, s => !s.project.scenes[3] && s.slots[0] === 1 && !s.project.tracks[0].variations[4], 'one undo for branch all');
  await scene(4).click(); await waitLive(page, s => !!s.project.scenes[4], 'stored'); await page.click('#undo');

  // Capture the last bar and check the file against the tempo, with the clock still running
  const stepBefore = (await jam()).step; await press(page, page.locator('#capture'), 500); await page.mouse.up(); let [file] = await Promise.all([page.waitForEvent('download'), page.getByText('Last bar').click()]);
  const bytes = await readFile(await file.path()), rate = bytes.readUInt32LE(24), samples = (bytes.length - 44) / 4; assert.match(file.suggestedFilename(), /^Hard 1 bar /); assert.ok(Math.abs(samples / rate - 240 / 104) < .002, `${samples / rate} s`); let loud = 0; for (let k = 44; k < bytes.length; k += 2) loud = Math.max(loud, Math.abs(bytes.readInt16LE(k))); assert.ok(loud > 3000);
  [file] = await Promise.all([page.waitForEvent('download'), page.click('#capture')]); assert.ok((await readFile(await file.path())).length > bytes.length); assert.ok((await jam()).step > stepBefore);

  // Back up, change everything, open the backup, all while playing
  const jamBefore = (await jam()).project; await page.click('#menu'); [file] = await Promise.all([page.waitForEvent('download'), page.getByText('Back up this jam').click()]); const path = await file.path();
  await page.getByText('New jam').click(); await waitLive(page, s => !s.project.tracks[0].variations[0], 'new jam'); await page.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: await readFile(path) });
  await waitLive(page, s => JSON.stringify(s.project.tracks.map(t => t.variations)) === JSON.stringify(jamBefore.tracks.map(t => t.variations)), 'backup opened'); assert.deepEqual((await jam()).project.scenes, jamBefore.scenes); assert.ok((await jam()).playing);
  await page.click('#undo'); await page.click('#undo'); await waitLive(page, s => s.slots[1] === jamBefore.tracks[1].slot, 'back again');
  await tile(1, 3).click(); await waitLive(page, s => s.slots[1] === 3, 'on to D');

  // The strip: an effect lasts as long as the finger
  const strip = page.locator('.strip button'), engineSteps = async () => { const seen = new Set(); for (let k = 0; k < 14; k++) { seen.add((await jam()).steps[0]); await page.waitForTimeout(60); } return seen.size; };
  await press(page, strip.nth(0), 700); assert.ok(await engineSteps() <= 2, 'repeating two steps'); await page.mouse.up(); await page.waitForTimeout(300); assert.ok(await engineSteps() > 3, 'running on');
  await press(page, strip.nth(1), 100); const f = await strip.nth(1).boundingBox(); await page.mouse.move(f.x + 20, f.y - 200, { steps: 5 }); assert.match(await page.locator('#say-value').textContent(), /Thinner/); await page.mouse.up(); assert.equal(await page.locator('.strip .held').count(), 0);

  // Mute by holding the track button
  await press(page, track(page, 1), 500); await page.mouse.up(); assert.ok((await jam()).project.tracks[1].muted); await press(page, track(page, 1), 500); await page.mouse.up(); assert.ok(!(await jam()).project.tracks[1].muted);

  // Record a key and a knob
  await page.click('#record'); await view(page, 'play'); const before = JSON.stringify((await jam()).project.tracks[1].variations[3].steps);
  await press(page, page.locator('[data-note="65"]').first(), 350); await page.mouse.up(); await waitLive(page, s => JSON.stringify(s.project.tracks[1].variations[3].steps) !== before, 'note recorded');
  await view(page, 'sound'); const dial = page.locator('.dial').nth(1), d = await dial.boundingBox(); await page.mouse.move(d.x + 20, d.y + 20); await page.mouse.down();
  for (let k = 1; k < 12; k++) { await page.mouse.move(d.x + 20, d.y + 20 - k * 8); await page.waitForTimeout(40); } await page.mouse.up();
  await waitLive(page, s => s.project.tracks[1].variations[3].motion.emp?.some(v => v !== null), 'movement recorded'); await page.click('#record');

  // Write steps by hand
  await view(page, 'steps'); const empty = await page.locator('.step').evaluateAll(a => a.findIndex(x => !x.classList.contains('full'))); await page.locator('.step').nth(empty).click(); await waitLive(page, s => s.project.tracks[1].variations[3].steps[empty].notes.length === 1, 'note written');
  await track(page, 0).click(); const cells = page.locator('.cell'), at = i => cells.nth(7 * 8 + i).boundingBox(), a = await at(0), z = await at(7);
  await page.mouse.move(a.x + 9, a.y + 9); await page.mouse.down(); await page.mouse.move(z.x + 9, z.y + 9, { steps: 20 }); await page.mouse.up();
  await waitLive(page, s => s.project.tracks[0].variations[1].steps.slice(0, 8).every(x => x.notes.some(n => n.n === 7)), 'painted'); await page.click('#undo');
  await waitLive(page, s => !s.project.tracks[0].variations[1].steps.slice(0, 8).some(x => x.notes.some(n => n.n === 7)), 'one undo for the stroke');
  assert.ok((await jam()).playing, 'still playing after all that');

  // The sampler: a sound from the room on a pad and in the beat, then slicing and taking from the box
  await track(page, 4).click(); await view(page, 'play'); const pads = page.locator('.pad'), button = page.locator('#sheet .main'), clockThen = (await jam()).step, begun = Date.now();
  await pads.nth(0).click(); await button.click(); await page.getByText('Hold to record').waitFor(); await page.waitForTimeout(200); assert.ok(await peak(page) < .01, 'quiet for the microphone'); const box = await button.boundingBox(); await page.mouse.move(box.x + 30, box.y + 20); await page.mouse.down(); await page.waitForTimeout(2300); await page.mouse.up();
  await waitLive(page, s => s.project.tracks[4].samples[0]?.name === 'Room', 'recorded'); assert.ok(await page.locator('#sheet').isHidden()); await view(page, 'steps'); await page.locator('.cell').nth(0).click(); await page.locator('.cell').nth(4).click(); await waitLive(page, s => s.peaks[4] > .02, 'the room is in the beat'); assert.ok(Date.now() - begun < 20000);
  assert.ok((await jam()).step > clockThen && (await jam()).playing, 'the clock ran on'); assert.ok(await peak(page) > .05, 'and the music is back');
  await view(page, 'play'); await pads.nth(4).click(); await button.click(); await page.getByText('Hold to record').waitFor(); await button.click({ delay: 40 }); await page.waitForTimeout(1500); await button.click(); await waitLive(page, s => s.project.tracks[4].samples[4], 'tap to start, tap to stop');
  await pads.nth(5).click(); await page.getByText('Last bar').click(); await waitLive(page, s => s.project.tracks[4].samples[5]?.name === '1 bar', 'taken from the box');
  await view(page, 'sound'); await page.locator('.padpick button').nth(5).click(); await page.getByText('Slice', { exact: true }).click(); await page.getByText('4 equal parts').click(); await waitLive(page, s => s.project.tracks[4].samples[8]?.name.endsWith('4'), 'sliced'); await page.click('#undo'); await waitLive(page, s => !s.project.tracks[4].samples[8], 'one undo');
  const w = await page.locator('.wave').boundingBox(); await page.mouse.move(w.x + 5, w.y + 40); await page.mouse.down(); await page.mouse.move(w.x + w.width / 4, w.y + 40, { steps: 5 }); await page.mouse.up(); assert.ok(Math.abs((await jam()).project.tracks[4].patch['pad6.start'] - .25) < .02);
  await page.click('#menu'); [file] = await Promise.all([page.waitForEvent('download'), page.getByText('Back up this jam').click()]); const withSounds = (await jam()).project.tracks[4].samples, whole = await readFile(await file.path()); assert.match(file.suggestedFilename(), /\.hard$/); assert.ok(whole.length > 300000);
  await page.getByText('New jam').click(); await waitLive(page, s => !s.project.tracks[4].samples[0], 'empty pads'); await page.locator('input[type=file]').setInputFiles({ name: 'b.hard', mimeType: 'application/octet-stream', buffer: whole }); await waitLive(page, s => JSON.stringify(s.project.tracks[4].samples) === JSON.stringify(withSounds), 'sounds are back'); await waitLive(page, s => s.peaks[4] > .02, 'and heard'); if (await page.locator('#sheet').isVisible()) await page.click('#sheet-close');

  // Chords: one finger writes them, records them and names them
  await track(page, 3).click(); await view(page, 'steps'); const chordStep = () => jam().then(s => s.project.tracks[3].variations[s.slots[3]].steps), blankStep = (await chordStep()).findIndex((x, k) => k < 16 && !x.notes.length);
  await page.locator('.step').nth(blankStep).click(); await page.locator('[data-note="53"]').click(); assert.deepEqual((await chordStep())[blankStep].notes.map(x => x.n), [53, 57, 60]); assert.equal(await page.locator('.step b').nth(blankStep).textContent(), 'F');
  await page.locator('[data-note="53"]').click(); assert.equal((await chordStep())[blankStep].notes.length, 0); await view(page, 'play'); await page.click('#record'); const chordsBefore = JSON.stringify(await chordStep()); await press(page, page.locator('[data-note="50"]').first(), 400); await page.mouse.up(); await page.waitForTimeout(200);
  assert.notEqual(JSON.stringify(await chordStep()), chordsBefore); assert.ok((await chordStep()).some(x => x.notes.map(n => n.n).sort().join() === '50,53,57'), 'a whole chord recorded'); await page.click('#record');

  // Effects are part of the jam
  await view(page, 'sound'); await page.locator('.sound > .choices button').last().click(); await page.locator('.mixrow .pick').nth(1).click(); assert.equal((await jam()).project.effects['reverb.type'], 1);

  // It is all there after closing, offline
  await page.waitForTimeout(2300); const kept = (await jam()).project;
  await context.setOffline(true); await page.close(); page = await context.newPage(); page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); await page.goto(url);
  await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' }); assert.deepEqual((await jam()).project, kept, 'saved and loaded');
  await page.click('#playing'); assert.ok(await peak(page) > .05, 'makes sound offline'); assert.deepEqual((await jam()).slots.slice(0, 2), [1, 3]); await waitLive(page, s => s.peaks[4] > .02, 'the sampler too'); console.log('ok jam, saving, offline');

  // A new version must wait while the sound is on, and can be taken before switch-on
  await context.setOffline(false); swSuffix = '-next';
  await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  await page.waitForSelector('#menu.news'); assert.ok((await jam()).playing, 'still playing'); assert.ok(await page.locator('#update').isHidden());
  await page.reload(); await page.waitForSelector('#update', { state: 'visible' }); await fits(page, 'update');
  await Promise.all([page.waitForNavigation(), page.click('#update')]);
  await page.waitForFunction(() => /-next/.test(document.getElementById('version').textContent)); assert.deepEqual(errors, []); console.log('ok update');
}

try {
  for (const [w, height] of [[412, 760], [412, 891], [891, 350]]) if (!only || only === `${w}x${height}`) await atSize(w, height);
  if (!only || only === 'app') await theApp();
  assert.deepEqual(problems, [], 'everything fits');
} finally { await browser.close(); server.close(); }
