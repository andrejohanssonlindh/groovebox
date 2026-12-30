/* Runs the app in Chromium, served from /groovebox/ as on GitHub Pages.
   Set SHOTS to a folder to keep screenshots. Needs Playwright. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const only = process.argv[2]; // a size such as 412x760, or "waves", "chords", "long", "moves", "many", "chart", "gear", "jams", "cuts" or "app"; everything when left out. After a size: "dark"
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
    const clipped = (e, r) => { for (let p = e.parentElement; p; p = p.parentElement) if (p.matches('.parts,.wavetiles,.knoblist,.mixer,.tiles,.chips,.scenes,.blocks,.first')) { const b = p.getBoundingClientRect(); if (r.bottom > b.bottom + 1 || r.top < b.top - 1 || r.right > b.right + 1 || r.left < b.left - 1) return true; } return false; };
    const top = document.querySelector('.pickcard') || document.querySelector('#stress:not([hidden]), #start:not([hidden]), #sheet:not([hidden])') || document.querySelector('#box');
    const seen = [...top.querySelectorAll('button,h1,h2,h3,p,dl,canvas,label,select,input,.dial,.bend,.lane')].filter(e => e.checkVisibility() && !e.closest('#readout'));
    if (document.documentElement.scrollWidth > W) out.push('page scrolls sideways');
    for (const e of document.querySelectorAll('#sheet,#sheet-body,.designer,.parts,.pickcard,.wavetiles,.knoblist,.mixer')) if (e.checkVisibility() && e.scrollWidth > e.clientWidth) out.push(`${e.id || e.className} scrolls sideways, ${e.scrollWidth} in ${e.clientWidth}`);
    for (const e of seen) {
      const r = e.getBoundingClientRect(), scrolls = e.closest('.sheet,#sheet,.knoblist,.mixer,.first,.blocks') || e.closest('.tiles,.chips,.scenes,.wavetiles');
      if ((!e.closest('.tiles,.chips,.scenes') && (r.left < -1 || r.right > W + 1)) || (!scrolls && (r.top < -1 || r.bottom > H + 1))) out.push(`outside: ${name(e)}`);
      if (e.scrollWidth > e.clientWidth + 2 && e.tagName === 'BUTTON' && !e.closest('.patches') && !e.matches('.tile,.name,.pad')) out.push(`text does not fit: ${name(e)}`);
      const small = e.matches('.black') ? 30 : e.matches('.step') && r.height >= 43 ? 40 : e.closest('.moved') ? 40 : 43;
      if (W > 400 && e.matches('button,.dial,.slider') && (r.height < small || r.width < small) && !(e.matches('.white') && r.width > 36)) out.push(`too small, ${Math.round(r.width)}x${Math.round(r.height)}: ${name(e)}`);
    }
    const b = seen.filter(e => e.matches('button,.dial,.slider') && !e.closest('.keyboard')).map(e => [e, e.getBoundingClientRect()]);
    b.forEach(([p, r], i) => b.slice(i + 1).forEach(([q, s]) => { if (r.left < s.right - 6 && s.left < r.right - 6 && r.top < s.bottom - 2 && s.top < r.bottom - 2 && !clipped(p, r) && !clipped(q, s)) out.push(`overlap: ${name(p)} / ${name(q)}`); }));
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
const jamPage = page => page.locator('.whole').first().click(), mixPage = page => page.locator('.whole').last().click();
const track = (page, i) => page.locator('.chip').nth(i);
const knob = (page, label) => page.getByRole('slider', { name: label, exact: true });
const openJams = async page => { await page.click('#menu'); await page.locator('#sheet').getByText('Open now:').click(); await page.locator('.jamrow').first().waitFor(); };
const example = async page => { await openJams(page); await page.locator('#sheet').getByText('Example', { exact: true }).click(); };

// Two seconds with four taps in it, as a WAV file
function tapping() {
  const n = 96000, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (const at of [0, 22000, 50000, 72000]) for (let i = 0; i < 20000; i++) b.writeInt16LE(Math.round(20000 * Math.sin(i * .15) * Math.exp(-i / 4000)), 44 + (at + i) * 2); return b;
}

async function atSize(width, height, colorScheme = 'light') {
  const size = `${width}x${height}${colorScheme === 'dark' ? '-dark' : ''}`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url); await page.waitForSelector('.offline-ready'); await fits(page, `${size}-start`);
  await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' });
  // Nothing is there at the start. Build it up while it plays, looking at every page on the way.
  await fits(page, `${size}-first`); await page.locator('.picker section').first().getByText('With a groove').click(); await waitLive(page, s => s.project.tracks.length === 1, 'a first track'); await page.click('#playing'); await waitLive(page, s => s.playing, 'plays');
  assert.ok(await peak(page) > .05, 'the groove makes sound'); await fits(page, `${size}-drums`); await page.locator('.pad').nth(2).click(); await fits(page, `${size}-drums-snare`); const from = (await live(page)).step;
  const add = async (name, how) => { await page.locator('.chips .more').click(); await page.locator('#sheet .picker section', { hasText: name }).getByText(how, { exact: true }).click(); };
  await add('Sampler', 'Add'); await fits(page, `${size}-sampler-empty`); await page.locator('.pad').nth(0).click(); await fits(page, `${size}-sampling`);
  await page.locator('#sheet input[type=file]').setInputFiles({ name: 'Teaspoon.wav', mimeType: 'audio/wav', buffer: tapping() }); await waitLive(page, s => s.project.tracks[1].samples[0], 'file on a pad'); await fits(page, `${size}-sampler`);
  const list = page.locator('.knoblist'); await list.evaluate(e => e.scrollTo(0, 330)); await fits(page, `${size}-sampler-2`); await list.evaluate(e => e.scrollTo(0, 0));
  const way = name => page.locator('.padpanel .choices').getByText(name, { exact: true }).click(); await way('Grains'); await fits(page, `${size}-grains`); await list.evaluate(e => e.scrollTo(0, 230)); await fits(page, `${size}-grains-2`); await way('Tape'); await fits(page, `${size}-tape`); await way('Stretch');
  await page.locator('.show', { hasText: 'Keys' }).click(); await page.locator('.keyboard .white').nth(2).click(); await page.locator('.step').nth(2).click(); await fits(page, `${size}-sampler-keys`); await press(page, page.locator('.step').nth(2), 600); await page.mouse.up(); await fits(page, `${size}-sampler-step`); await page.click('#sheet-close'); await page.locator('.show', { hasText: 'Pads' }).click();
  await page.getByText('Slice', { exact: true }).click(); await fits(page, `${size}-slice`); await page.getByText('By hits').click(); await waitLive(page, s => s.project.tracks[1].samples.filter(Boolean).length === 4, 'four hits found');
  for (const [k, name] of ['Glöd', 'Plåt', 'Kör', 'Veck'].entries()) {
    await add(name, k ? 'With a groove' : 'Empty'); await fits(page, `${size}-${k}`); const list = page.locator('.knoblist'); await list.evaluate(e => e.scrollTo(0, e.scrollHeight)); await fits(page, `${size}-${k}-end`);
    await page.locator('.show').first().click(); await fits(page, `${size}-${k}-keys`); await page.locator('.show').last().click(); await fits(page, `${size}-${k}-knobs`); await page.locator('.show').first().click(); await page.locator('.show').last().click();
    await page.locator('.head .name').click(); await fits(page, `${size}-${k}-sounds`); await page.click('#sheet-close'); await page.locator('.head .strong').click(); await fits(page, `${size}-${k}-edit`); await page.click('#sheet-close');
  }
  await track(page, 4).click(); // Kör
  const full = await page.locator('.step').evaluateAll(a => a.findIndex(x => x.classList.contains('full') || x.classList.contains('now') && x.textContent)); await press(page, page.locator('.step').nth(full), 600); await page.mouse.up(); await fits(page, `${size}-step`); await page.click('#sheet-close');
  // Knobs for one step, and LFOs
  const holdOn = async target => { await target.scrollIntoViewIfNeeded(); const b = await target.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(620); await page.mouse.up(); };
  await holdOn(page.locator('.step').nth(full)); await page.getByText('Set knobs for this step').click(); await fits(page, `${size}-stepknobs`); await knob(page, 'Cutoff').focus(); for (let k = 0; k < 9; k++) await page.keyboard.press('PageUp'); await fits(page, `${size}-stepknobs-set`); await page.locator('.stephead .strong').click();
  await holdOn(knob(page, 'Resonance')); await fits(page, `${size}-lfo-off`); await knob(page, 'How far').focus(); for (let k = 0; k < 35; k++) await page.keyboard.press('ArrowRight'); await page.getByRole('radio', { name: '×64' }).click(); await fits(page, `${size}-lfo`); await page.getByText('Follow the note').click(); await fits(page, `${size}-lfo-note`); await page.getByText('Follow the note').click(); await page.getByText('LFO on its speed').click(); await knob(page, 'How far').focus(); for (let k = 0; k < 25; k++) await page.keyboard.press('ArrowRight'); await fits(page, `${size}-lfo-on-lfo`); await page.click('#sheet-close'); await page.waitForTimeout(300); assert.equal(await page.locator('.dial u').count(), 1); await fits(page, `${size}-lfo-on`);
  await list.evaluate(e => e.scrollTo(0, e.scrollHeight)); await page.getByText('Choose a knob for an LFO').click(); await fits(page, `${size}-lfo-pick`); await page.click('#sheet-close');
  await track(page, 1).click(); await page.locator('.pad').nth(0).click(); await page.locator('.step').nth(4).click(); await holdOn(page.locator('.step').nth(4)); await page.getByText('Ghost').click(); await fits(page, `${size}-ghost`); await page.getByText('Its knobs: 1 set').click(); await fits(page, `${size}-stepknobs-sampler`); await list.evaluate(e => e.scrollTo(0, 999)); await fits(page, `${size}-stepknobs-sampler-2`); await page.locator('.stephead .strong').click();
  await track(page, 0).click(); await page.locator('.pad').nth(1).click(); await holdOn(page.locator('.step.full,.step.now.full').first()); await page.getByText('Set knobs for this step').click(); await fits(page, `${size}-stepknobs-drums`); await page.locator('.stephead .strong').click(); await track(page, 4).click();
  await page.locator('.keyname').click(); await fits(page, `${size}-key`); await page.getByRole('radio', { name: 'Two', exact: true }).click(); await page.click('#sheet-close'); assert.equal(await page.locator('.manual').count(), height < 500 ? 1 : 2); assert.ok(await page.locator('.step').first().isVisible()); await fits(page, `${size}-two-rows`); await page.locator('.keyname').click(); await page.getByRole('button', { name: 'D♯', exact: true }).click(); await page.getByText('Show only').click(); await page.getByRole('radio', { name: '9th' }).click(); await page.click('#sheet-close'); await fits(page, `${size}-locked`); assert.ok(await page.locator('.sharp').count() > 4, 'black keys stay black'); assert.equal(await page.locator('.manual').count(), 2); await page.locator('.keyname').click(); await page.getByRole('radio', { name: 'One', exact: true }).click(); await page.click('#sheet-close'); assert.equal(await page.locator('.manual').count(), 1);
  for (const name of ['Drums', 'Glöd']) await add(name, 'With a groove'); assert.equal(await page.locator('.chips .more').isVisible(), false, 'eight is the most');
  await fits(page, `${size}-eight`); await jamPage(page); await fits(page, `${size}-jam`); await page.locator('.scenes .more').click(); await fits(page, `${size}-scenes`);
  await press(page, page.locator('.scene:visible').first(), 400); await page.mouse.up(); await fits(page, `${size}-scene`); await page.click('#sheet-close');
  await track(page, 3).click(); for (const name of ['Echo', 'Filter', 'Chorus', 'Reverb', 'Glitch', 'Drive', 'Duck']) { const part = page.locator('.ownfx .unit', { has: page.locator('.fold', { hasText: name }) }).first(); await part.locator('.fold').click(); await part.getByRole('radio', { name: 'Its own' }).click(); await part.evaluate(e => e.scrollIntoView()); await fits(page, `${size}-own-${name}`); if (name !== 'Echo') await part.locator('.fold').click(); }
  await holdOn(page.locator('.step.full,.step.now.full').first()); await page.getByText('Set knobs for this step').click(); await page.getByRole('heading', { name: 'Its own echo' }).evaluate(e => e.scrollIntoView()); await fits(page, `${size}-own-step`); await page.locator('.stephead .strong').click();
  await mixPage(page); await page.locator('.fold', { hasText: 'Echo' }).click(); await holdOn(knob(page, 'Repeats')); await knob(page, 'How far').focus(); for (let k = 0; k < 35; k++) await page.keyboard.press('ArrowRight'); await fits(page, `${size}-mix-lfo`); await page.click('#sheet-close'); await page.getByText('Choose an effect knob for an LFO').click(); await fits(page, `${size}-mix-lfo-pick`); await page.click('#sheet-close'); await page.locator('.mixer').evaluate(e => e.scrollTo(0, 0)); 
  await page.locator('.fold', { hasText: 'Echo' }).click(); await fits(page, `${size}-mix`); for (const name of ['Level', 'Filter', 'Chorus', 'Echo', 'Reverb', 'Glitch', 'Drive', 'Duck', 'Glue', 'Tape']) { const part = page.locator('.unit', { has: page.locator('.fold', { hasText: name }) }).first(), open = () => part.locator('.body').isVisible(); if (!await open()) await part.locator('.fold').click(); assert.ok(await open(), name); await part.evaluate(e => e.scrollIntoView()); await fits(page, `${size}-mix-${name}`); await part.locator('.fold').click(); assert.ok(!await open()); } await page.locator('.fold', { hasText: 'Level' }).click();
  await page.click('#menu'); await fits(page, `${size}-menu`); await page.locator('#sheet').evaluate(e => { for (const x of [e, ...e.querySelectorAll('*')]) x.scrollTop = 9999; }); await fits(page, `${size}-menu-2`);
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme), other = colorScheme === 'dark' ? 'light' : 'dark'; assert.equal(await theme(), colorScheme); await page.getByRole('radio', { name: other, exact: false }).last().click(); assert.equal(await theme(), other); await page.getByRole('radio', { name: 'Like the phone' }).click(); assert.equal(await theme(), colorScheme); await page.click('#sheet-close');
  const after = await live(page); assert.ok(after.playing && after.step > from + 8, 'never stopped');
  await page.click('#menu'); await page.locator('.toolgrid button', { hasText: 'Stress test' }).click(); await fits(page, `${size}-stress-setup`);
  await page.click('#begin'); await page.waitForFunction(() => +document.getElementById('live-count').textContent >= 2, null, { timeout: 30000 });
  assert.ok(await peak(page) > .02, 'the stress test makes sound'); await fits(page, `${size}-stress-live`);
  await page.click('#stop'); await page.click('#stress-setup .stress-close'); await page.waitForTimeout(700);
  await page.click('#playing'); assert.ok(await peak(page) > .05, 'the groove plays again after the test');
  assert.deepEqual(errors, []); await context.close(); console.log(`ok ${size}`);
}

/* The wave designer: from a selector's last step to a saved wave that is heard, in every place that takes one */
async function theWaves(width, height, colorScheme = 'light') {
  const size = `${width}x${height}-waves`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme }), page = await context.newPage(), errors = [], jam = () => live(page);
  page.setDefaultTimeout(8000); page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' }); await page.locator('.picker section', { hasText: 'Glöd' }).getByText('With a groove').click(); await page.click('#playing'); await waitLive(page, s => s.playing, 'plays');
  const card = page.locator('.pickcard'), pick = n => page.locator('.knoblist .pick', { hasText: 'Wave' }).nth(n), patch = async (i = 0) => (await jam()).project.tracks[i].patch, library = () => page.evaluate(async () => structuredClone((await import('./js/box.js')).waves()));
  const holdOn = async target => { await target.scrollIntoViewIfNeeded(); const b = await target.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(620); await page.mouse.up(); };
  // One tap after another; the last step opens the overlay, and leaving it goes on from the first wave
  const kept = (await patch()).o1wav; for (let k = kept; k < 6; k++) await pick(0).click(); await fits(page, `${size}-none`); assert.equal((await patch()).o1wav, 5); await card.getByText('Close').click(); await pick(0).click(); assert.equal((await patch()).o1wav, 0);
  await holdOn(pick(0)); await page.goBack(); assert.equal(await card.count(), 0, 'back closes the overlay'); await holdOn(pick(0)); await card.getByText('New wave').click(); await fits(page, `${size}-designer`);
  // Made while the jam plays on; nothing in the jam changes until it is saved
  const undo = page.locator('.designer').getByText('Undo'), step = (await jam()).step; await page.locator('.layers button').nth(1).click(); await page.getByRole('radio', { name: 'Subtract' }).click(); await page.locator('.sources button', { hasText: 'Square' }).click(); await fits(page, `${size}-designer-2`);
  await page.locator('.parts').evaluate(e => e.scrollTo(0, 9999)); await fits(page, `${size}-designer-3`); await page.getByRole('slider', { name: 'Fold' }).focus(); for (let k = 0; k < 10; k++) await page.keyboard.press('ArrowRight');
  await page.getByText('Take this one out').click(); assert.equal(await page.locator('.layers canvas').count(), 1); await undo.click(); assert.equal(await page.locator('.layers canvas').count(), 2); assert.equal((await patch()).o1wav, 0); await waitLive(page, s => s.playing && s.step !== step, 'plays on');
  await page.locator('.designer input').fill('Copper'); await page.getByText('Save for Osc 1 wave').click(); let [w] = await library(); assert.equal(w.name, 'Copper'); assert.deepEqual(w.layers.map(l => [l.src, l.op]), [[0, 0], [3, 1]]); assert.ok(w.fold > .15); assert.equal((await patch()).o1wav, w.id); await fits(page, `${size}-used`); await waitLive(page, s => s.peaks[0] > .01, 'heard');
  await pick(0).click(); assert.equal((await patch()).o1wav, 0, 'one tap leaves it'); await holdOn(pick(0)); await fits(page, `${size}-one`); await card.getByText('Copper').click(); assert.equal((await patch()).o1wav, w.id);
  // Heard on its own while the music stands still
  await page.click('#playing'); await waitLive(page, s => !s.playing, 'stopped'); await page.waitForTimeout(3500); const quiet = await peak(page); await page.click('#menu'); await page.getByText('Wave designer').click(); await page.locator('.designer').getByText('Hold').click(); await page.waitForTimeout(200); assert.ok(await peak(page) > quiet + .1, 'the tryout sounds'); await page.locator('.parts').evaluate(e => e.scrollTo(0, 9999));
  for (let k = 0; k < 4; k++) { await page.getByText('Surprise me').click(); await page.waitForTimeout(80); await page.getByText('Save as new').click(); } await page.locator('.designer').getByText('Open').click(); await fits(page, `${size}-open`); await card.getByText('Copper').click(); assert.equal(await page.locator('.designer input').inputValue(), 'Copper');
  // Removed while in use, and back
  await page.getByText('Remove from saved').click(); assert.equal((await library()).length, 4); await page.click('#sheet-close'); await page.waitForTimeout(400); assert.ok(await peak(page) < quiet + .05, 'closing it stops the sound'); assert.match(await pick(0).textContent(), /Removed/); await page.click('#undo'); assert.match(await pick(0).textContent(), /Copper/); assert.equal((await library()).length, 5);
  // On an LFO, and on the other synths
  await holdOn(knob(page, 'Cutoff')); await knob(page, 'How far').focus(); for (let k = 0; k < 30; k++) await page.keyboard.press('ArrowRight'); await page.getByRole('radio', { name: 'Own', exact: true }).click(); await card.getByText('Copper').click(); assert.equal((await jam()).project.tracks[0].lfos[0].shape, w.id); assert.match(await page.locator('.lfo .about').first().textContent(), /Shape: Copper/); await fits(page, `${size}-lfo`); await page.click('#sheet-close');
  for (const [n, [name, key]] of [['Plåt', 'wav'], ['Veck', 'wav'], ['Kör', 'w1']].entries()) { await page.locator('.chips .more').click(); await page.locator('#sheet .picker section', { hasText: name }).getByText('With a groove').click(); await holdOn(pick(0)); await card.getByText('Copper').click(); assert.equal((await patch(n + 1))[key], w.id); await fits(page, `${size}-${key}-${n}`); }
  await page.click('#playing'); await waitLive(page, s => s.playing && s.peaks.length === 4 && s.peaks[2] > .005, 'the others are heard'); await page.waitForTimeout(2300);
  await page.reload(); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' }); assert.deepEqual([(await library()).length, (await patch()).o1wav, (await patch(3)).w1], [5, w.id, w.id], 'still there'); await page.click('#playing'); await waitLive(page, s => s.peaks[0] > .01, 'and heard'); assert.deepEqual(errors, []); await context.close(); console.log(`${size}: fine`);
}

/* Other gear, played by the test: two devices that remember what they are sent */
async function theGear(width, height, colorScheme = 'light') {
  const size = `${width}x${height}-gear`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme }), page = await context.newPage(), errors = [];
  page.setDefaultTimeout(8000); page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    const device = name => { const input = { name, state: 'connected', onmidimessage: null }, sent = [], output = { name, state: 'connected', send: (b, at) => sent.push({ b: [...b], at: at ?? performance.now(), now: performance.now() }) }; return { input, output, sent, play: (...b) => input.onmidimessage?.({ data: Uint8Array.from(b), timeStamp: performance.now() }) }; };
    window.gear = [device('EP-133 pretend'), device('Digitakt pretend')]; const access = { inputs: new Map(), outputs: new Map(), onstatechange: null };
    window.plug = n => { access.inputs.set(n, gear[n].input); access.outputs.set(n, gear[n].output); access.onstatechange?.(); }; window.pull = n => { access.inputs.delete(n); access.outputs.delete(n); access.onstatechange?.(); };
    navigator.requestMIDIAccess = async () => access; navigator.permissions.query = async () => ({ state: 'granted' });
    // A steady clock from the gear, and the times at which it ticked
    window.runClock = (n, bpm, start) => { let next = performance.now(), first = start; const t = setInterval(() => { while (next <= performance.now()) { if (first) { gear[n].input.onmidimessage({ data: Uint8Array.of(0xFA), timeStamp: next }); first = false; } gear[n].input.onmidimessage({ data: Uint8Array.of(0xF8), timeStamp: next }); next += 2500 / bpm; } }, 4); return () => clearInterval(t); };
  });
  const play = (n, ...b) => page.evaluate(([n, b]) => gear[n].play(...b), [n, b]), sent = (n = 0) => page.evaluate(n => gear[n].sent.splice(0), n), jam = () => live(page), radio = name => page.locator('#sheet').getByRole('radio', { name, exact: true }).click();
  const openMidi = async () => { await page.click('#menu'); await page.locator('#sheet button', { hasText: 'MIDI:' }).click(); };
  await page.goto(url); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' }); await page.locator('.picker section', { hasText: 'Drums' }).getByText('Empty').click(); await page.locator('.chips .more').click(); await page.locator('#sheet .picker section', { hasText: 'Glöd' }).getByText('Empty').click();
  await openMidi(); await fits(page, `${size}-off`); await page.getByText('Use MIDI').click(); await fits(page, `${size}-nothing`); await page.evaluate(() => { plug(0); plug(1); }); await page.locator('#sheet').getByText('Connected: EP-133 pretend, Digitakt pretend').waitFor(); await fits(page, `${size}-on`);

  // Keys play the open track, light up, and steps take them; how hard they are struck counts
  await page.click('#sheet-close'); await play(0, 0x90, 45, 100); await page.locator('[data-note="45"].down').waitFor(); await waitLive(page, s => s.peaks[1] > .01, 'heard'); await play(0, 0x80, 45, 0); await page.waitForFunction(() => !document.querySelector('[data-note="45"].down'));
  await page.locator('.step').nth(3).click(); assert.deepEqual((await jam()).project.tracks[1].variations[0].steps[3].notes.map(x => x.n), [45]); await track(page, 0).click(); await play(0, 0x90, 38, 100); await play(0, 0x80, 38, 0); await page.locator('.step').nth(4).click(); assert.deepEqual((await jam()).project.tracks[0].variations[0].steps[4].notes.map(x => x.n), [1], 'a snare');
  // The pedal holds a key, and pulling out the cable lets it go
  await track(page, 1).click(); await play(0, 0xB0, 64, 127); await play(0, 0x90, 48, 90); await play(0, 0x90, 48, 0); assert.ok(await page.locator('[data-note="48"].down').count()); await play(0, 0xB0, 64, 0); await page.waitForFunction(() => !document.querySelector('[data-note="48"].down')); await play(0, 0x90, 48, 90); await page.evaluate(() => pull(0)); await page.waitForFunction(() => !document.querySelector('[data-note="48"].down')); await page.evaluate(() => plug(0));

  // Knobs: cutoff by itself, without a jump; then one that is tied by hand, and one on the effects of the whole box
  const cut = async () => (await jam()).project.tracks[1].patch.cut, was = await cut(); await play(0, 0xB0, 74, 0); assert.equal(await cut(), was, 'no jump'); await play(0, 0xB0, 74, 40); const mid = await cut(); assert.ok(mid > was && mid < 1); await play(0, 0xB0, 74, 127); assert.ok(await cut() > .99); await page.waitForTimeout(500);
  await knob(page, 'Emphasis').scrollIntoViewIfNeeded(); const b = await knob(page, 'Emphasis').boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(620); await page.mouse.up(); await fits(page, `${size}-tie`); await page.getByText('Move it with a knob on your gear').click(); await play(1, 0xB2, 21, 64); await page.getByText('Moved by knob 21, channel 3').waitFor(); await fits(page, `${size}-tied`); await page.click('#sheet-close');
  const emp = async () => (await jam()).project.tracks[1].patch.emp; await play(1, 0xB2, 21, 60); await play(1, 0xB2, 21, 0); assert.ok(await emp() < .01, 'the tied knob moves it');

  // Out: the drums as Elektron tracks to one box, Glöd to the other; notes come at the time they are heard
  await openMidi(); const pick = (label, v) => page.getByLabel(label, { exact: true }).selectOption(v); await pick('Drums, sent to', '1'); await pick('Drums, sounds as', 'each'); await pick('Drums, device', 'Digitakt pretend'); await pick('Glöd, sent to', '2'); await pick('Glöd, device', 'EP-133 pretend'); await page.getByRole('button', { name: 'Glöd, heard here too' }).click(); await page.locator('.sends').scrollIntoViewIfNeeded(); await fits(page, `${size}-sends`);
  await radio('Härd'); await page.click('#sheet-close'); await sent(0); await sent(1); await page.click('#playing'); await waitLive(page, s => s.step >= 9, 'plays'); await page.click('#playing'); await waitLive(page, s => !s.playing, 'stops'); await page.waitForTimeout(80);
  const zero = await sent(0), one = await sent(1), only = (list, a) => list.filter(m => m.b[0] === a); assert.deepEqual(only(one, 0x91).map(m => m.b[1]), [60], 'the snare on channel 2'); assert.deepEqual(only(zero, 0x91).map(m => m.b[1]), [45]); assert.equal(only(zero, 0x81).length, 1);
  for (const list of [zero, one]) { const a = only(list, 0xFA), z = only(list, 0xFC); assert.equal(a.length, 1); assert.equal(z.length, 1); const on = list.filter(m => m.b[0] === 0xF8 && m.at > a[0].at && m.at < z[0].at), wide = on.slice(1).map((m, k) => m.at - on[k].at); assert.ok(on.length >= 54, `${on.length} ticks`); const mean = wide.reduce((x, y) => x + y) / wide.length; assert.ok(Math.abs(mean - 2500 / 104) < .6, `${mean} ms a tick`); assert.ok(list.every((m, k) => !k || m.at >= list[k - 1].at), 'in order'); }
  assert.equal((await jam()).peaks[1] > .01, false);
  // Keys of a box do not come back to it, but do reach others
  await pick2(); async function pick2() { await openMidi(); await pick('Glöd, device', ''); await page.click('#sheet-close'); } await sent(0); await sent(1); await play(0, 0x91, 50, 100); await play(0, 0x81, 50, 0); await page.waitForTimeout(150); assert.equal((await sent(0)).filter(m => m.b[0] < 0xF0).length, 0); assert.deepEqual((await sent(1)).filter(m => m.b[0] < 0xF0).map(m => m.b[0]), [0x91, 0x81]);

  // Following: start, tempo and stop come from the gear. When it falls silent, the jam goes on.
  await openMidi(); await radio('Your gear'); await page.evaluate(() => { window.halt = runClock(0, 126, true); }); await waitLive(page, s => s.playing && Math.abs(s.tempo - 126) < 1.5, 'follows'); await page.locator('#sheet').getByText(/Now at 12[4-8]/).waitFor(); await fits(page, `${size}-follow`); await page.click('#sheet-close');
  const at = (await jam()).step; await page.evaluate(() => halt()); await waitLive(page, s => s.tempo === 0, 'noticed'); await waitLive(page, s => s.playing && s.step > at + 8 && Math.abs(s.project.bpm - 126) <= 2, 'plays on'); await play(0, 0xFC); await waitLive(page, s => !s.playing, 'stops with the gear');
  // All of it is there the next time, and an unplugged box leaves the track to be heard here
  await page.waitForTimeout(2300); await page.reload(); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' }); await page.evaluate(() => plug(0)); await openMidi(); await page.locator('#sheet').getByText('Connected: EP-133 pretend').waitFor(); assert.equal(await page.getByRole('radio', { name: 'Your gear' }).getAttribute('aria-checked'), 'true'); assert.equal(await page.getByLabel('Drums, sounds as').inputValue(), 'each'); await page.locator('#sheet').getByText(/21: Glöd, emphasis/).waitFor(); await page.locator('#sheet').evaluate(e => { for (const x of [e, ...e.querySelectorAll('*')]) x.scrollTop = 9999; }); await fits(page, `${size}-again`); await page.click('#sheet-close');
  await page.evaluate(() => pull(0)); await track(page, 1).click(); await press(page, page.locator('[data-note="41"]'), 50); await waitLive(page, s => s.peaks[1] > .005, 'heard here again'); await page.mouse.up();
  assert.deepEqual(errors, []); await context.close(); console.log(`ok ${size}`);
}

/* Several jams: each keeps to itself, opens while the music plays, and goes in and out as a file */
async function theJams(width, height, colorScheme = 'light') {
  const size = `${width}x${height}-jams`, errors = [], fresh = async () => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme }), page = await context.newPage(); page.setDefaultTimeout(8000);
    page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); await page.goto(url); return page;
  };
  const switchOn = async page => { await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' }); }, page = await fresh(), jam = () => live(page), sheet = page.locator('#sheet'), press1 = text => sheet.getByText(text, { exact: true }).click();
  const rows = () => page.locator('.jams').first().locator('.jamname b').allTextContents(), row = name => page.locator('.jamrow', { has: page.getByText(name, { exact: true }) }), more = name => row(name).locator('.dots3').click(), until = async (check, what) => { for (let i = 0; i < 100; i++) { if (await check()) return; await page.waitForTimeout(50); } assert.fail(`${what}: ${await rows()}`); };
  const rename = async name => { await sheet.locator('input').fill(name); await press1('Rename'); await row(name).waitFor(); }, bringFile = (p, name, buffer) => p.locator('input[aria-label="Härd file"]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
  await switchOn(page); await example(page); await page.click('#playing'); await waitLive(page, s => s.playing && s.project.tracks.length === 4, 'plays');
  await page.evaluate(async () => { const { live, watch } = await import('./js/box.js'); let last = live.step; window.broken = []; watch(what => { if (what !== 'step') return; if (!live.playing || (live.step !== last && live.step !== last + 1)) window.broken.push([last, live.step]); last = live.step; }); });
  // One jam with a recorded sound in it, then a second
  await page.locator('.blocks .more').last().click(); await page.locator('#sheet .picker section', { hasText: 'Sampler' }).getByText('Add', { exact: true }).click(); await page.locator('.pad').nth(0).click(); await page.locator('#sheet input[type=file]').setInputFiles({ name: 'Teaspoon.wav', mimeType: 'audio/wav', buffer: tapping() }); await waitLive(page, s => s.project.tracks[4].samples[0], 'file on a pad');
  await openJams(page); await fits(page, `${size}-one`); await more('Example'); await fits(page, `${size}-name`); await rename('Copper kettle on the stove'); const first = (await jam()).project; assert.equal(first.name, 'Copper kettle on the stove');
  await press1('New'); await waitLive(page, s => !s.project.tracks.length, 'a new one'); await page.locator('.picker section', { hasText: 'Drums' }).getByText('With a groove').click(); await waitLive(page, s => s.project.tracks.length === 1, 'drums'); await page.evaluate(async () => { const b = await import('./js/box.js'); b.setClock({ bpm: 140 }); b.setEffect('delay.repeats', .11); });
  await openJams(page); await page.locator('.jamname[aria-current=true]').click(); await rename('Iron tram'); await until(async () => (await rows()).join() === `Iron tram,${first.name}`, 'both are listed'); await fits(page, `${size}-two`);
  // Back to the first: just as it was, while the music goes on. Undo leads back
  await row(first.name).locator('.jamname').click(); await waitLive(page, s => s.project.name === first.name && s.slots.length === 5, 'opened'); assert.deepEqual((await jam()).project, first, 'just as it was left'); await waitLive(page, s => s.playing && s.peaks[0] > .02, 'and heard'); await page.click('#undo'); await waitLive(page, s => s.project.name === 'Iron tram' && s.project.bpm === 140 && s.project.effects['delay.repeats'] === .11, 'undo leads back');
  // Copy, remove, put back
  await openJams(page); await more(first.name); await press1('Copy'); await row('Copper kettle on the stove 2').waitFor(); await more('Copper kettle on the stove 2'); await press1('Remove'); await until(async () => (await rows()).length === 2 && await sheet.getByText('Put back').count() === 1, 'removed'); await fits(page, `${size}-removed`); await press1('Put back'); await until(async () => (await rows()).length === 3, 'back again');
  await more('Iron tram'); await press1('Remove'); await until(async () => !(await rows()).includes('Iron tram'), 'the open one can be removed too'); assert.equal((await jam()).project.tracks.length, 0); await press1('Put back'); await row('Iron tram').waitFor();
  // Out as a file and in again: nothing is doubled, and one that was changed since comes in beside it
  await more(first.name); let [file] = await Promise.all([page.waitForEvent('download'), press1('Export')]); assert.match(file.suggestedFilename(), /^Hard Copper kettle on the stove .*\.hard$/); const one = await readFile(await file.path()); await press1('Open'); await waitLive(page, s => s.project.name === first.name, 'opened');
  await openJams(page); await bringFile(page, 'x.hard', one); await page.waitForTimeout(400); assert.equal((await rows()).filter(n => n.startsWith('Copper')).length, 2, 'it was here already'); await page.evaluate(async () => (await import('./js/box.js')).setClock({ bpm: 77 })); await bringFile(page, 'x.hard', one); await waitLive(page, s => s.project.name === 'Copper kettle on the stove 3' && s.project.bpm === first.bpm, 'beside it'); await openJams(page); assert.match(await row(first.name).locator('small').textContent(), /77 bpm/);
  await bringFile(page, 'x.txt', Buffer.from('no')); await page.locator('#readout', { hasText: 'Not a Härd file' }).waitFor(); await bringFile(page, 'x.hard', Buffer.from('{"app":"hard","kind":"backup","project":{"version":99}}')); await page.locator('#readout', { hasText: 'newer Härd' }).waitFor();
  [file] = await Promise.all([page.waitForEvent('download'), press1('Export all jams in one file')]); const all = await readFile(await file.path()), names = (await rows()).sort(); assert.equal(names.length, 4); assert.ok((await jam()).playing); assert.deepEqual(await page.evaluate(() => window.broken), [], 'the clock never stopped, started over or skipped');
  // Everything is still there the next time, the recorded sound of a jam that is not open too
  await page.waitForTimeout(2300); for (let k = 0; k < 2; k++) { await page.reload(); await switchOn(page); } await openJams(page); assert.deepEqual((await rows()).sort(), names); await row(first.name).locator('.jamname').click(); await waitLive(page, s => s.project.name === first.name, 'opened'); assert.ok(await page.evaluate(async id => !!(await import('./js/samples.js')).sampleOf(id), first.tracks[4].samples[0].id), 'its sound is there');
  // And on another phone
  const other = await fresh(); await switchOn(other); await openJams(other); await bringFile(other, 'all.hard', all); await other.locator('#readout', { hasText: '4 jams added' }).waitFor(); await other.locator('.jamrow').nth(4).waitFor(); await other.locator('.jamrow', { has: other.getByText('Copper kettle on the stove 3', { exact: true }) }).locator('.jamname').click(); await waitLive(other, s => s.project.tracks.length === 5, 'opened there'); assert.ok(await other.evaluate(async id => !!(await import('./js/samples.js')).sampleOf(id), first.tracks[4].samples[0].id), 'with its sound');
  assert.deepEqual(errors, []); await other.context().close(); await page.context().close(); console.log(`ok ${size}`);
}

/* The page that only plays other gear, with a pretend Syntakt and a pretend K.O. II */
async function theSide(width, height, colorScheme = 'light') {
  const size = `${width}x${height}-side`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme }), page = await context.newPage(), errors = [];
  page.setDefaultTimeout(8000); page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    const device = name => { const input = { name, state: 'connected', onmidimessage: null }, sent = []; return { input, sent, output: { name, state: 'connected', send: (b, at) => sent.push({ b: [...b], at: at ?? performance.now() }) }, play: (...b) => input.onmidimessage?.({ data: Uint8Array.from(b), timeStamp: performance.now() }) }; };
    window.gear = [device('Elektron Syntakt'), device('EP-133')]; const access = { inputs: new Map(), outputs: new Map(), onstatechange: null };
    window.plug = n => { access.inputs.set(n, gear[n].input); access.outputs.set(n, gear[n].output); access.onstatechange?.(); }; navigator.requestMIDIAccess = async () => access; navigator.permissions.query = async () => ({ state: 'granted' });
  });
  const play = (n, ...b) => page.evaluate(([n, b]) => gear[n].play(...b), [n, b]), sent = async (n = 0) => (await page.evaluate(n => gear[n].sent.splice(0), n)).filter(m => m.b[0] < 0xF0), ons = list => list.filter(m => (m.b[0] & 0xF0) === 0x90), key = n => page.locator(`[data-note="${n}"]`), list = page.locator('.knoblist');
  const open = async () => { await page.click('#menu'); await page.locator('#sheet').getByText('Play other gear', { exact: true }).click(); }, radio = (group, name) => page.getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true }).click(), wait = ms => page.waitForTimeout(ms), tap = async n => { await press(page, key(n), 90); await page.mouse.up(); };
  await page.goto(url); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' }); await open(); await fits(page, `${size}-off`);
  await page.getByText('How to connect a Syntakt').click(); await fits(page, `${size}-guide`); await page.locator('#sheet').evaluate(e => { for (const x of [e, ...e.querySelectorAll('*')]) x.scrollTop = 9999; }); await fits(page, `${size}-guide-2`); await page.click('#sheet-close');
  await page.getByText('Use MIDI', { exact: true }).click(); await page.evaluate(() => { plug(1); plug(0); }); await page.getByText('These keys play Elektron Syntakt').waitFor(); await fits(page, `${size}-on`);
  // One key, to the Syntakt only
  await tap(48); await wait(120); assert.deepEqual((await sent()).map(m => m.b), [[0x90, 48, 96], [0x80, 48, 0]]); assert.deepEqual(await sent(1), []); assert.match(await page.locator('.out').textContent(), /Out: C3$/);
  // A chord, spread over channels 5 to 7
  await page.getByLabel('Channel').selectOption('5'); await radio('One finger plays', 'Triad'); await radio('Notes of a chord go to', 'A channel each'); await page.getByText('on channels 5 to 8').waitFor(); await sent(); await tap(57); await wait(120); let got = await sent(); assert.deepEqual(ons(got).map(m => m.b.slice(0, 2)), [[0x94, 57], [0x95, 60], [0x96, 64]]); assert.equal(got.length, 6);
  // The arp with Hold goes on over the pages, evenly, and stops when it is told to
  await radio('Notes of a chord go to', 'One channel'); await page.locator('.side .toolgrid button', { hasText: /^Up$/ }).click(); await page.getByRole('radiogroup', { name: 'Octaves' }).getByText('1', { exact: true }).click(); await list.evaluate(e => e.scrollTo(0, 200)); await fits(page, `${size}-arp`); await list.evaluate(e => e.scrollTo(0, 9999)); await fits(page, `${size}-arp-2`); for (const name of ['Note length', 'How hard']) assert.ok((await knob(page, name).boundingBox()).height >= 44, name);
  await page.getByText('Hold', { exact: true }).click(); await tap(57); await wait(900); await fits(page, `${size}-held`); await jamPage(page); await wait(900); got = ons(await sent()); assert.ok(got.length >= 10, `${got.length} notes`); assert.deepEqual(got.slice(0, 6).map(m => m.b[1]), [57, 60, 64, 57, 60, 64]); assert.ok(got.every(m => m.b[0] === 0x94));
  for (let k = 2; k < got.length; k++) assert.ok(Math.abs(got[k].at - got[k - 1].at - 15000 / 104) < 2.5, `${got[k].at - got[k - 1].at} ms`);
  await open(); assert.ok(await key(57).evaluate(e => e.classList.contains('down')), 'the held key shows'); await tap(57); await wait(400); await sent(); await wait(400); assert.deepEqual(await sent(), [], 'silent');
  // Pads on the K.O. II go through the chord and the arp. What the Syntakt sends back on the same channel does not.
  await page.getByText('Hold', { exact: true }).click(); await play(1, 0x90, 45, 127); await wait(500); await play(1, 0x80, 45, 0); await wait(300); got = await sent(); assert.deepEqual(ons(got).slice(0, 3).map(m => m.b), [[0x94, 45, 127], [0x94, 48, 127], [0x94, 52, 127]]); assert.equal(got.length, 2 * ons(got).length); await play(0, 0x94, 45, 100); await wait(200); assert.deepEqual(await sent(), []);
  // Nothing of it is in the jam; the settings are there the next time
  assert.equal((await live(page)).project.tracks.length, 0); await page.reload(); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' }); await page.evaluate(() => { plug(0); }); await open(); assert.equal(await page.getByLabel('Channel').inputValue(), '5'); await tap(57); await wait(200); assert.ok(ons(await sent()).length >= 1);
  assert.deepEqual(errors, []); await context.close(); console.log(`ok ${size}`);
}

async function theApp() {
  const context = await browser.newContext({ viewport: { width: 412, height: 891 }, hasTouch: true }); let page = await context.newPage();
  const errors = []; page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); });
  await page.goto(url); await page.waitForSelector('.offline-ready'); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' });
  const row = i => page.locator('.block').nth(i), tile = (i, k) => row(i).locator('.tile').nth(k), jam = () => live(page), name = i => row(i).locator('.name');
  await example(page); await page.click('#playing'); await waitLive(page, s => s.playing && s.project.tracks.length === 4, 'plays');

  // The clock is watched all the way: it may never stop, start over or skip
  await page.evaluate(async () => { const { live, watch } = await import('./js/box.js'); let last = live.step; window.broken = []; watch(what => { if (what !== 'step') return; if (!live.playing || (live.step !== last && live.step !== last + 1)) window.broken.push([last, live.step]); last = live.step; }); });

  // Queue, cancel, borrow
  await waitLive(page, s => s.step % 16 > 1 && s.step % 16 < 6, 'early in a bar');
  await tile(0, 1).click(); await waitLive(page, s => s.queued[0] === 1, 'queued'); await tile(0, 1).click(); await waitLive(page, s => s.queued[0] === -1, 'cancelled');
  await tile(0, 1).click(); await waitLive(page, s => s.slots[0] === 1, 'takes over');
  await press(page, tile(0, 3), 500); await waitLive(page, s => s.slots[0] === 3 && s.borrowed[0], 'borrowed'); await page.mouse.up(); await waitLive(page, s => s.slots[0] === 1, 'given back');

  // + copies what plays, holding it gives an empty one
  await row(1).locator('.more').click(); await waitLive(page, s => s.slots[1] === 3 && s.project.tracks[1].variations[3], 'copied');
  await page.click('#undo'); await waitLive(page, s => s.slots[1] === 0 && !s.project.tracks[1].variations[3], 'undone');
  await press(page, page.locator('#undo'), 600); await page.mouse.up(); await waitLive(page, s => s.slots[1] === 3, 'redone');
  await press(page, row(1).locator('.more'), 500); await page.mouse.up(); await waitLive(page, s => s.slots[1] === 4 && !s.project.tracks[1].variations[4], 'an empty one'); await page.click('#undo');

  // Scenes
  const scene = n => page.locator('.scene').nth(n); await scene(1).click(); await waitLive(page, s => s.slots[0] === 1 && s.slots[1] === 1, 'scene two'); await tile(0, 2).click(); await waitLive(page, s => s.slots[0] === 2, 'moved on');
  await page.locator('.scenes .more').click(); await waitLive(page, s => s.project.scenes[3]?.pick[0] === 2, 'stored'); await page.click('#undo'); await waitLive(page, s => !s.project.scenes[3], 'unstored');

  // A variation can be taken away where it is seen; the scene that used it follows along, and undo brings all of it back
  const before = (await jam()).project, at0 = (await jam()).slots[0], lettered = 'ABCDEFGH'[at0]; assert.ok(before.tracks[0].variations.filter(Boolean).length > 1); await name(0).click();
  await page.getByRole('button', { name: `Remove variation ${lettered}` }).click(); await waitLive(page, s => s.slots[0] !== at0 && !s.project.tracks[0].variations[at0], 'variation removed'); assert.ok((await jam()).project.scenes.every(s => !s || s.pick[0] !== at0)); assert.ok(await page.locator('.surface .tile').nth(at0).isHidden());
  await page.click('#undo'); await waitLive(page, s => s.slots[0] === at0 && s.project.tracks[0].variations[at0], 'variation back'); assert.deepEqual((await jam()).project.scenes, before.scenes);
  await jamPage(page); await press(page, tile(0, at0), 600); await page.mouse.up(); await page.locator('#sheet').getByText(`Remove variation ${lettered}`).click(); await waitLive(page, s => s.slots[0] !== at0, 'removed from Jam'); await page.click('#undo'); await waitLive(page, s => s.slots[0] === at0, 'back again');

  // Tracks come and go while it plays
  await page.locator('.blocks .more').last().click(); await page.locator('#sheet .picker section', { hasText: 'Glöd' }).getByText('With a groove').click(); await waitLive(page, s => s.project.tracks.length === 5 && s.slots.length === 5, 'a second Glöd');
  assert.equal(await page.locator('.head .name b').textContent(), 'Glöd 2'); assert.deepEqual((await jam()).project.scenes[0].mutes, [false, false, false, false, true], 'silent in scenes from before it'); await waitLive(page, s => s.peaks[4] > .01, 'heard');
  const edit = async what => { await page.locator('.head .name').click(); await page.locator('#sheet').getByText(what, { exact: true }).click(); };
  await edit('Swap instrument'); await page.locator('#sheet .picker section', { hasText: 'Kör' }).getByText('Use this').click(); await waitLive(page, s => s.project.tracks[4].type === 'poly' && s.project.tracks[4].variations[0].steps[0].notes[0].n === 45, 'same notes, another instrument'); assert.equal(await page.locator('.head .name b').textContent(), 'Kör 2'); await waitLive(page, s => s.peaks[4] > .01, 'heard');
  await track(page, 0).click(); const others = (await jam()).project.tracks.slice(1).map(t => t.id); await edit('Remove track'); await waitLive(page, s => s.slots.length === 4 && s.project.tracks[0].id === others[0], 'drums gone'); assert.ok(await page.locator('.jam').isVisible());
  await page.click('#undo'); await waitLive(page, s => s.slots.length === 5 && s.project.tracks[0].type === 'drums' && s.slots[0] === 2 && s.peaks[0] > .05, 'drums back, with sound'); await jamPage(page); await press(page, name(4), 600); await page.mouse.up(); await page.locator('#sheet').getByText('Remove track').click(); await waitLive(page, s => s.slots.length === 4, 'four again, from Jam');

  // Play a key with one finger while another turns a knob
  await name(1).click(); await page.click('#record'); const key = await page.locator('[data-note="41"]').boundingBox(), dial = await knob(page, 'Emphasis').boundingBox(), cdp = await context.newCDPSession(page);
  const K = { x: key.x + 12, y: key.y + key.height - 20, id: 1 }, D = { x: dial.x + 25, y: dial.y + 25, id: 2 }, touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await touch('touchStart', [K]); await touch('touchStart', [K, D]); for (let k = 1; k < 14; k++) { await touch('touchMove', [K, { ...D, y: D.y - k * 6 }]); await page.waitForTimeout(40); }
  assert.ok(await page.locator('[data-note="41"].down').count(), 'the key still sounds'); await touch('touchEnd', []); await waitLive(page, s => { const p = s.project.tracks[1].variations[s.slots[1]]; return p.motion.emp?.some(v => v !== null) && p.steps.some(x => x.notes.some(n => n.n === 41)); }, 'both were recorded'); await page.click('#record');

  // The movement shows, and can be taken away; undo brings it back
  const remove = page.getByRole('button', { name: 'Remove movement of Emphasis' }), moving = s => s.project.tracks[1].variations[s.slots[1]].motion.emp; await page.locator('.knoblist').evaluate(e => e.scrollTo(0, 0));
  await remove.click(); await waitLive(page, s => !moving(s), 'movement removed'); assert.equal(await remove.count(), 0); await page.click('#undo'); await waitLive(page, s => moving(s), 'and back');
  await page.getByRole('button', { name: 'Draw Emphasis' }).click(); const lane = await page.locator('.lane').boundingBox(); await page.mouse.move(lane.x + 10, lane.y + 10); await page.mouse.down(); await page.mouse.move(lane.x + lane.width - 10, lane.y + 10, { steps: 10 }); await page.mouse.up(); assert.ok(moving(await jam()).every(v => v > .8)); await page.getByText('Remove this movement').click(); await waitLive(page, s => !moving(s), 'removed there too');

  // Steps take what was played last, on every instrument
  const steps = page.locator('.step'), blank = () => steps.evaluateAll(a => a.findIndex(x => !x.classList.contains('full'))), written = (i, k) => jam().then(s => s.project.tracks[i].variations[s.slots[i]].steps[k].notes.map(n => n.n));
  await page.locator('[data-note="43"]').click(); let at = await blank(); await steps.nth(at).click(); assert.deepEqual(await written(1, at), [43]); assert.equal(await steps.nth(at).locator('b').textContent(), 'G2');
  await press(page, steps.nth(at), 600); await page.mouse.up(); await page.locator('#sheet .choice').first().getByText('3', { exact: true }).click(); assert.deepEqual(await written(1, at + 2), [43], 'held for three steps'); await page.locator('#sheet .choice', { hasText: 'Chance' }).getByText('50%').click(); assert.equal((await jam()).project.tracks[1].variations[(await jam()).slots[1]].steps[at].notes[0].c, .5); await page.click('#sheet-close');
  await steps.nth(at).click(); assert.deepEqual([await written(1, at), await written(1, at + 1)], [[], []], 'a tap takes it away whole');
  await track(page, 3).click(); await page.locator('[data-note="50"]').click(); at = await blank(); await steps.nth(at).click(); assert.deepEqual(await written(3, at), [50, 53, 57], 'a whole chord'); assert.equal(await steps.nth(at).locator('b').textContent(), 'Dm');
  await track(page, 0).click(); await page.locator('.pad').nth(7).click(); assert.ok(await page.getByText('Metal', { exact: true }).first().isVisible()); const a = await steps.nth(0).boundingBox(), z = await steps.nth(7).boundingBox();
  const metal = s => s.project.tracks[0].variations[s.slots[0]].steps.slice(0, 8).filter(x => x.notes.some(n => n.n === 7)).length, had = metal(await jam()); if (await steps.nth(0).evaluate(e => e.classList.contains('full'))) await steps.nth(0).click();
  await page.mouse.move(a.x + 9, a.y + 9); await page.mouse.down(); await page.mouse.move(z.x + 9, z.y + 9, { steps: 20 }); await page.mouse.up(); await waitLive(page, s => metal(s) === 8, 'painted'); await page.click('#undo'); await waitLive(page, s => metal(s) <= had, 'one undo for the stroke');

  // Knobs for one step: hold it, turn, and only that step has it. Holding a knob gives it back, Reset gives all back, and a tap goes to another step
  const drum0 = async () => { const s = await jam(); return s.project.tracks[0].variations[s.slots[0]]; }, holdOn = async target => { await target.scrollIntoViewIfNeeded(); const b = await target.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(620); await page.mouse.up(); };
  const turn = async (name, by) => { const d = knob(page, name).first(); await d.scrollIntoViewIfNeeded(); const b = await d.boundingBox(); await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.move(b.x + 20, b.y + 20 + by, { steps: 8 }); await page.mouse.up(); };
  await page.locator('.pad').nth(1).click(); const hits = (await drum0()).steps.slice(0, 16).flatMap((s, k) => s.notes.some(n => n.n === 1) ? [k] : []), [h0, h1] = hits; assert.ok(hits.length > 1); const kitNow = (await jam()).project.tracks[0].patch;
  await holdOn(steps.nth(h0)); await page.getByText('Set knobs for this step').click(); await turn('Decay', -60); await turn('Tone', 60); let k0 = (await drum0()).steps[h0].k; assert.ok(k0['snare.decay'] > kitNow['snare.decay'] && k0['snare.tone'] < kitNow['snare.tone']); assert.deepEqual((await jam()).project.tracks[0].patch, kitNow, 'the kit is as it was'); assert.equal(await page.locator('.knob.own').count(), 2);
  await steps.nth(h1).click(); assert.equal(await page.locator('.which b').textContent(), `Step ${h1 + 1}, Snare`); assert.equal(await page.locator('.knob.own').count(), 0); await steps.nth(h0).click();
  await holdOn(knob(page, 'Decay').first()); k0 = (await drum0()).steps[h0].k; assert.deepEqual(Object.keys(k0), ['snare.tone'], 'one knob given back'); await page.locator('.stephead').getByText('Reset', { exact: true }).click(); assert.equal((await drum0()).steps[h0].k, undefined); await page.click('#undo'); await waitLive(page, s => s.project.tracks[0].variations[s.slots[0]].steps[h0].k, 'undone'); assert.equal(await steps.nth(h0).evaluate(e => e.classList.contains('own')), true);
  await page.goBack(); assert.ok(await page.locator('.stephead').isHidden()); assert.ok(await page.locator('.surface').isVisible(), 'back only leaves the step'); await page.locator('.head .name').hover();
  await holdOn(steps.nth(h1)); await page.getByText('Ghost').click(); assert.ok((await drum0()).steps[h1].k['snare.level'] < kitNow['snare.level'] * .6); await page.click('#sheet-close');

  // An LFO on any knob: hold the knob. The dot shows where it is, the chip takes it off
  await track(page, 1).click(); await holdOn(knob(page, 'Contour')); const far = page.getByRole('slider', { name: 'How far' }), fb = await far.boundingBox(); await page.mouse.move(fb.x + 20, fb.y + 20); await page.mouse.down(); await page.mouse.move(fb.x + 260, fb.y + 20, { steps: 8 }); await page.mouse.up(); await page.getByRole('radio', { name: 'Fall' }).click(); await page.getByText('Start over at each note').click();
  const l1 = (await jam()).project.tracks[1].lfos[0]; assert.ok(l1.to === 'cont' && l1.depth > .5 && l1.shape === 2 && l1.again); await page.click('#sheet-close'); const spots = new Set(); for (let k = 0; k < 12; k++) { spots.add(await page.locator('.dial u').first().evaluate(e => e.style.getPropertyValue('--at'))); await page.waitForTimeout(60); } assert.ok(spots.size > 4, 'the dot moves');
  await page.locator('.knoblist').evaluate(e => e.scrollTo(0, 0)); await page.getByRole('button', { name: 'Remove LFO on Contour' }).click(); await page.waitForTimeout(150); assert.equal((await jam()).project.tracks[1].lfos.length, 0); assert.equal(await page.locator('.dial u').count(), 0); await page.click('#undo'); await waitLive(page, s => s.project.tracks[1].lfos.length === 1, 'back again');

  // A faster LFO, one on its speed, and one on an effect
  await page.getByRole('button', { name: 'Change LFO on Contour' }).click(); await page.getByRole('radio', { name: '×32' }).click(); await page.getByText('LFO on its reach').click(); await page.getByRole('slider', { name: 'How far' }).focus(); for (let k = 0; k < 20; k++) await page.keyboard.press('ArrowRight'); await page.getByText('Back to LFO 1').click(); assert.deepEqual((await jam()).project.tracks[1].lfos.map(l => [l.to, l.times || 1]), [['cont', 32], ['cont@depth', 1]]); await page.click('#sheet-close');
  const one = async () => (await jam()).project.tracks[1].lfos[0]; await page.getByRole('button', { name: 'Change LFO on Contour' }).click(); const freely = (await one()).rate; await page.getByText('Follow the note').click(); let now = await one(); assert.ok(now.key && !now.sync); assert.match(await page.locator('.lfo .about').first().textContent(), /2× the note/); assert.ok(await page.getByRole('radio', { name: '×32' }).isHidden());
  await page.getByText('In time with the beat').click(); now = await one(); assert.deepEqual([!!now.key, now.sync, now.rate, now.times], [false, true, freely, 32], 'the speed from before'); await page.click('#sheet-close');
  await page.getByRole('button', { name: 'Remove LFO on Contour' }).click(); assert.equal((await jam()).project.tracks[1].lfos.length, 0, 'the one on it goes along'); await page.click('#undo'); await waitLive(page, s => s.project.tracks[1].lfos.length === 2, 'both back');
  await mixPage(page); await page.locator('.fold', { hasText: 'Echo' }).click(); const repeats = (await jam()).project.effects['delay.repeats']; await holdOn(knob(page, 'Repeats')); await page.getByRole('slider', { name: 'How far' }).focus(); for (let k = 0; k < 40; k++) await page.keyboard.press('ArrowRight'); await page.click('#sheet-close'); const turned = new Set(); for (let k = 0; k < 12; k++) { turned.add(await page.locator('.dial u').first().evaluate(e => e.style.getPropertyValue('--at'))); await page.waitForTimeout(60); } assert.ok(turned.size > 4, 'the dot moves on Mix too');
  const m1 = (await jam()).project; assert.equal(m1.lfos[0].to, 'delay.repeats'); assert.equal(m1.effects['delay.repeats'], repeats); await holdOn(page.locator('.mixer .slider').nth(1)); assert.ok(await page.getByRole('heading', { name: 'LFO on Track level' }).isVisible()); await page.click('#sheet-close');
  await page.locator('.mixer').evaluate(e => e.scrollTo(0, 0)); await page.getByRole('button', { name: 'Remove LFO on Echo repeats' }).click(); assert.equal((await jam()).project.lfos.length, 0); await track(page, 1).click();

  // An effect of the track's own: starts as on Mix, then goes its own way
  await track(page, 1).click(); const mine = name => page.locator('.ownfx .unit', { has: page.locator('.fold', { hasText: name }) }).first(), tracks = () => jam().then(s => s.project.tracks);
  await mine('Echo').locator('.fold').click(); assert.equal(await mine('Echo').locator('.body .dial').count(), 0, 'nothing to turn while it is shared'); await mine('Echo').getByRole('radio', { name: 'Its own' }).click(); assert.deepEqual((await tracks())[1].own, ['delay']);
  const shared = (await jam()).project.effects['delay.time']; await mine('Echo').getByRole('radio', { name: '2 beats', exact: true }).click(); assert.equal((await tracks())[1].fx['delay.time'], 5); assert.equal((await jam()).project.effects['delay.time'], shared); assert.match(await mine('Echo').locator('.fold').textContent(), /Its own: 2 beats/);
  await holdOn(knob(page, 'Repeats')); await page.getByRole('slider', { name: 'How far' }).focus(); for (let k = 0; k < 30; k++) await page.keyboard.press('ArrowRight'); assert.ok(await page.getByRole('heading', { name: 'on Echo repeats' }).isVisible()); await page.click('#sheet-close'); assert.equal((await tracks())[1].lfos.at(-1).to, 'fx.delay.repeats');
  await mine('Echo').getByRole('radio', { name: 'As on Mix' }).click(); assert.equal(await page.getByRole('button', { name: 'Remove LFO on Echo repeats' }).count(), 0, 'an LFO on it steps aside'); await mine('Echo').getByRole('radio', { name: 'Its own' }).click(); await page.getByRole('button', { name: 'Remove LFO on Echo repeats' }).click(); assert.ok((await live(page)).playing);
  // The amount sits in the corner, whether the part is folded open or not
  const corner = mine('Reverb').locator('header .dial'); assert.ok(await corner.isVisible() && !await mine('Reverb').locator('.body').isVisible()); const wasWet = (await tracks())[1].reverb; await corner.focus(); await page.keyboard.press('PageUp'); assert.ok(Math.abs((await tracks())[1].reverb - wasWet - .1) < .001); await page.keyboard.press('PageDown'); assert.equal(await mine('Echo').locator('header .dial').count(), 1); assert.equal(await page.locator('.knoblist .panel .dial[aria-label="Echo"]').count(), 0, 'and nowhere else');
  await holdOn(corner); assert.ok(await page.getByRole('heading', { name: /reverb/i }).first().isVisible()); await page.click('#sheet-close');

  // A filter of its own is heard at once, and says what each kind does
  await mine('Filter').locator('.fold').click(); await mine('Filter').getByRole('radio', { name: 'Its own' }).click(); assert.equal((await tracks())[1].filter, 1); assert.deepEqual((await tracks())[1].own, ['delay', 'filter']); await mine('Filter').getByRole('radio', { name: 'Comb', exact: true }).click(); assert.equal((await tracks())[1].fx['filter.type'], 6); assert.ok(await mine('Filter').getByText('Rings like a string').isVisible()); assert.match(await mine('Filter').locator('.fold').textContent(), /Its own: Comb/); assert.ok((await live(page)).playing);

  // Effects: heard while held, without changing the jam; each track has its own amount
  await mixPage(page); const mixOf = async () => { const p = (await jam()).project; return JSON.stringify([p.effects, p.tracks.map(t => [t.delay, t.reverb, t.drive, t.duck, t.level])]); }, mixBefore = await mixOf();
  await press(page, page.locator('.hear').first(), 400); assert.equal(await page.locator('.hear.held').count(), 1); await page.mouse.up(); assert.equal(await mixOf(), mixBefore);
  await page.getByRole('radio', { name: '⅓ beat', exact: true }).click(); assert.equal((await jam()).project.effects['delay.time'], 7); await page.getByRole('radio', { name: 'Free' }).click(); assert.equal(await page.getByRole('radio', { name: '⅓ beat', exact: true }).isVisible(), false); assert.ok(await knob(page, 'Time').first().isVisible());
  await jamPage(page); await mixPage(page); assert.ok(await knob(page, 'Repeats').isVisible(), 'what was open is open still');
  const fader = page.getByRole('slider', { name: 'Glöd echo' }); await fader.evaluate(e => e.scrollIntoView({ block: 'center' })); const f0 = await fader.boundingBox(); await page.mouse.move(f0.x + 20, f0.y + 20); await page.mouse.down(); await page.mouse.move(f0.x + 110, f0.y + 20, { steps: 8 }); await page.mouse.up(); assert.ok((await jam()).project.tracks[1].delay > .75);
  await page.locator('.fold', { hasText: 'Reverb' }).click(); await page.getByRole('radio', { name: 'Spring' }).click(); assert.equal((await jam()).project.effects['reverb.type'], 1);

  // Every drum has its own way through the mix; the kick has no duck, and the mix page moves them all
  await track(page, 0).click(); await page.locator('.pad').nth(0).click(); assert.equal(await knob(page, 'Duck').count(), 0); await page.locator('.pad').nth(2).click(); const wet = knob(page, 'Reverb'); await wet.focus(); for (let k = 0; k < 12; k++) await page.keyboard.press('ArrowUp');
  const kit = (await jam()).project.tracks[0].patch; assert.ok(kit['snare.reverb'] > kit['kick.reverb'], 'only the snare');

  // A drum has characters to choose from and knobs that shape it. Both change that drum only, and undo brings them back
  await page.locator('.knoblist').getByRole('radio', { name: 'Fingers' }).click(); const drums = () => jam().then(s => s.project.tracks[0].patch); assert.equal((await drums())['clap.kind'], 2); assert.equal((await drums())['snare.kind'], 0); assert.equal(await page.getByRole('radio', { name: 'Fingers' }).getAttribute('aria-checked'), 'true');
  const crush = knob(page, 'Crush'); await crush.focus(); for (let k = 0; k < 5; k++) await page.keyboard.press('PageUp'); assert.ok((await drums())['clap.crush'] > .4); await page.click('#undo'); assert.equal((await drums())['clap.crush'], 0); await page.click('#undo'); assert.equal((await drums())['clap.kind'], 0); assert.equal(await page.getByRole('radio', { name: 'Hands' }).getAttribute('aria-checked'), 'true');

  // The strip on Jam lasts as long as the finger
  await jamPage(page); const strip = page.locator('.strip button'), distinct = async () => { const seen = new Set(); for (let k = 0; k < 14; k++) { seen.add((await jam()).steps[0]); await page.waitForTimeout(60); } return seen.size; };
  await press(page, strip.nth(0), 700); assert.ok(await distinct() <= 2, 'repeating two steps'); await page.mouse.up(); await page.waitForTimeout(300); assert.ok(await distinct() > 3, 'running on');
  const glitch = page.locator('.strip .glitch'), g0 = await glitch.boundingBox(); await page.mouse.move(g0.x + 30, g0.y + 30); await page.mouse.down(); await page.mouse.move(g0.x - 60, g0.y + 30, { steps: 6 }); assert.equal(await glitch.locator('small').textContent(), 'Broken'); assert.match(await page.locator('#readout').textContent(), /Broken 50%/); await page.waitForTimeout(200); assert.ok((await live(page)).playing); await page.mouse.up(); assert.equal(await page.locator('.strip .held').count(), 0); assert.equal(await glitch.locator('small').textContent(), 'Broken', 'stays for the next time');
  await row(1).locator('.mute').click(); assert.ok((await jam()).project.tracks[1].muted); await row(1).locator('.mute').click();

  // Capture, back up, open the backup
  await page.click('#menu'); let [file] = await Promise.all([page.waitForEvent('download'), page.getByText('Last bar', { exact: true }).click()]);
  const bytes = await readFile(await file.path()), rate = bytes.readUInt32LE(24); assert.ok(Math.abs((bytes.length - 44) / 4 / rate - 240 / 104) < .002);
  await page.locator('.blocks .more').last().click(); await page.locator('#sheet .picker section', { hasText: 'Sampler' }).getByText('Add', { exact: true }).click(); const begun = Date.now(), button = page.locator('#sheet .main');
  await page.locator('.pad').nth(0).click(); await button.click(); await page.getByText('Hold to record').waitFor(); await page.waitForTimeout(200); assert.ok(await peak(page) < .01, 'quiet for the microphone'); const b = await button.boundingBox(); await page.mouse.move(b.x + 30, b.y + 20); await page.mouse.down(); await page.waitForTimeout(2300); await page.mouse.up();
  await waitLive(page, s => s.project.tracks[4].samples[0]?.name === 'Room', 'recorded'); await steps.nth(0).click(); await steps.nth(4).click(); await waitLive(page, s => s.peaks[4] > .02, 'the room is in the beat'); assert.ok(Date.now() - begun < 20000);
  await page.locator('.pad').nth(5).click(); await page.getByText('Last bar').click(); await waitLive(page, s => s.project.tracks[4].samples[5]?.name === '1 bar', 'taken from the box');
  const w = await page.locator('.wave').boundingBox(); await page.mouse.move(w.x + 5, w.y + 40); await page.mouse.down(); await page.mouse.move(w.x + w.width / 4, w.y + 40, { steps: 5 }); await page.mouse.up(); assert.ok(Math.abs((await jam()).project.tracks[4].patch['pad6.start'] - .25) < .02);
  // The part can be moved as a whole, from anywhere between its ends; zoomed, a finger moves it less
  const pad6 = f => jam().then(s => s.project.tracks[4].patch[`pad6.${f}`]), slide = async (from, to) => { await page.mouse.move(w.x + w.width * from, w.y + 40); await page.mouse.down(); await page.mouse.move(w.x + w.width * to, w.y + 40, { steps: 5 }); await page.mouse.up(); };
  await slide(.98, .73); assert.ok(Math.abs(await pad6('end') - .75) < .02); await slide(.5, .6); assert.ok(Math.abs(await pad6('start') - .33) < .04 && Math.abs(await pad6('end') - .85) < .03, 'moved as a whole'); const sA = await pad6('start'); await page.getByText('Zoom', { exact: true }).click(); await slide(.12, .22); const moved = await pad6('start') - sA; assert.ok(moved > .04 && moved < .09, `finer, ${moved}`);

  // A pad on keys: what is played goes into the steps with its pitch, and sounds
  await page.locator('.show', { hasText: 'Keys' }).click(); let put; for (const key of [4, 5]) { await page.locator('.keyboard .white').nth(key).click(); await steps.nth(8).click(); put = (await jam()).project.tracks[4].variations[0].steps[8].notes; if (put[0]?.n !== 5) break; await steps.nth(8).click(); } // the first key may happen to be the pad's own note
  assert.equal(put.length, 1); assert.ok(put[0].n % 12 === 5 && put[0].n > 11, 'another pitch of pad 6'); assert.match(await steps.nth(8).locator('b').textContent(), /^[A-G]♯?\d$/); await page.locator('.show', { hasText: 'Pads' }).click();
  // Grains: a finger on the sound moves the place they come from
  await page.locator('.padpanel .choices').getByText('Grains', { exact: true }).click(); await slide(.3, .7); assert.ok(await pad6('place') > .6); await holdOn(knob(page, 'Size')); await knob(page, 'How far').focus(); for (let k = 0; k < 40; k++) await page.keyboard.press('ArrowRight'); assert.equal((await jam()).project.tracks[4].lfos[0].to, 'pad6.size'); await page.click('#sheet-close'); await page.locator('.knoblist').evaluate(e => e.scrollTo(0, 0)); await waitLive(page, s => s.peaks[4] > .02, 'grains sound');

  // Going back, as Android's gesture does, closes a sheet, then leads to Jam, and does nothing when it came out of a drag
  await page.locator('.head .name').click(); await page.goBack(); assert.ok(await page.locator('#sheet').isHidden()); assert.ok(await page.locator('.wave').isVisible()); await page.locator('.padtitle h3').click();
  await page.evaluate(() => document.querySelector('.wave').dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))); await page.goBack(); await page.waitForTimeout(200); assert.ok(await page.locator('.wave').isVisible(), 'still trimming'); await page.locator('.padtitle h3').click(); await page.waitForTimeout(1300);
  await page.goBack(); await page.locator('.jam').waitFor(); assert.ok((await jam()).playing); await track(page, 4).click();

  const full = (await jam()).project; await openJams(page); await page.locator('.jamname[aria-current=true]').click(); [file] = await Promise.all([page.waitForEvent('download'), page.locator('#sheet').getByText('Export', { exact: true }).click()]); await page.locator('#sheet').getByText('All jams', { exact: true }).click(); const whole = await readFile(await file.path()); assert.match(file.suggestedFilename(), /\.hard$/);
  await page.locator('#sheet').getByText('New', { exact: true }).click(); await waitLive(page, s => s.project.tracks.length === 0, 'an empty jam'); assert.ok(await page.locator('.picker').isVisible()); await page.locator('input[aria-label="Härd file"]').setInputFiles({ name: 'b.hard', mimeType: 'application/octet-stream', buffer: whole });
  await waitLive(page, s => s.project.tracks.length === 5, 'opened'); assert.deepEqual((await jam()).project.tracks, full.tracks); await waitLive(page, s => s.peaks[4] > .02, 'and heard');
  assert.deepEqual(await page.evaluate(() => window.broken), [], 'the clock never stopped, started over or skipped');

  // It is all there after closing, offline
  await page.waitForTimeout(2300); const kept = (await jam()).project;
  await context.setOffline(true); await page.close(); page = await context.newPage(); page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); await page.goto(url);
  await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' }); await waitLive(page, s => s.project.tracks.every((t, i) => t.slot === kept.tracks[i].slot), 'the engine has caught up'); assert.deepEqual((await jam()).project, kept, 'saved and loaded');
  await page.click('#playing'); assert.ok(await peak(page) > .05, 'makes sound offline'); await waitLive(page, s => s.peaks[4] > .02, 'the sampler too'); console.log('ok jam, saving, offline');

  // A new version must wait while the sound is on, and can be taken before switch-on
  await context.setOffline(false); swSuffix = '-next';
  await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  await page.waitForSelector('#menu.news'); assert.ok((await jam()).playing, 'still playing'); assert.ok(await page.locator('#update').isHidden());
  await page.reload(); await page.waitForSelector('#update', { state: 'visible' }); await fits(page, 'update');
  await Promise.all([page.waitForNavigation(), page.click('#update')]);
  await page.waitForFunction(() => /-next/.test(document.getElementById('version').textContent)); assert.deepEqual(errors, []); console.log('ok update');
}

// One finger plays chords, on every instrument with several voices, each track in its own way
async function theChords(width, height, colorScheme = 'light') {
  const size = `${width}x${height}${colorScheme === 'dark' ? '-dark' : ''}`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme }), page = await context.newPage(), errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); await page.goto(url); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' });
  const add = async (name, how) => { if (await page.locator('.chips .more').isVisible()) await page.locator('.chips .more').click(); await page.locator('.picker section', { hasText: name }).getByText(how, { exact: true }).click(); };
  const steps = page.locator('.step'), of = async i => (await live(page)).project.tracks[i], written = async (i, k) => (await of(i)).variations[0]?.steps[k].notes.map(n => n.n) || [], key = n => page.locator(`.surface [data-note="${n}"]`);
  const pick = async name => { await page.locator('.keyname').click(); await page.getByRole('radio', { name, exact: true }).click(); await page.click('#sheet-close'); }, set = (i, name, v) => page.evaluate(async ([i, name, v]) => (await import('./js/box.js')).setControl(i, name, v), [i, name, v]);
  await page.locator('.picker section', { hasText: 'Veck' }).getByText('Empty', { exact: true }).click(); await waitLive(page, s => s.project.tracks.length === 1, 'Veck'); await add('Kör', 'Empty'); await add('Glöd', 'Empty'); await add('Sampler', 'Add'); await add('Plåt', 'Empty');
  // Plåt has one voice, and plays chords through the arp. While it does, a chord goes into one step, and the key it was held on stays down
  const plat = async () => (await of(4)), arpIs = name => page.locator('.toolgrid').getByText(name, { exact: true });
  await page.locator('.keyname').click(); assert.ok(await page.getByText('The arp plays a chord note by note').isVisible()); await fits(page, `${size}-arp-off`); await page.getByRole('radio', { name: 'Triad' }).click(); await arpIs('Up and down').click(); await arpIs('½ step').click(); await page.getByRole('radiogroup', { name: 'Octaves' }).getByText('3').click(); await fits(page, `${size}-arp-on`); await arpIs('½ step').scrollIntoViewIfNeeded(); await fits(page, `${size}-arp-on-2`); await page.click('#sheet-close');
  assert.deepEqual((await plat()).arp, { on: true, way: 'both', speed: 0, octaves: 3 }); assert.match(await page.locator('.keyname').textContent(), /, arp$/); await key(69).click(); await steps.nth(0).click(); assert.deepEqual(await written(4, 0), [69, 72, 76]);
  await page.getByRole('button', { name: 'Hold', exact: true }).click(); await key(69).click(); assert.ok(await peak(page) > .02, 'the arp sounds'); await fits(page, `${size}-arp-held`); await page.locator('.keyname').click(); await arpIs('Off').click(); await page.click('#sheet-close'); assert.ok(await key(69).evaluate(e => e.classList.contains('down'))); await key(69).click(); await page.getByRole('button', { name: 'Hold', exact: true }).click(); await steps.nth(0).click();
  // A key is as long in one row as in two
  if (height > 500) for (const steps of [true, false]) { const long = {}; if (!steps) await page.getByRole('button', { name: 'Show steps' }).click(); for (const n of ['Two', 'One']) { await page.locator('.keyname').click(); await page.getByRole('radio', { name: n, exact: true }).click(); await page.click('#sheet-close'); long[n] = (await page.locator('.surface .white').first().boundingBox()).height; await fits(page, `${size}-rows-${n}${steps ? '' : '-roomy'}`); } assert.ok(Math.abs(long.One - long.Two) < 1, JSON.stringify(long)); }
  else { await page.getByRole('button', { name: 'Show steps' }).click(); await page.locator('.keyname').click(); await page.getByRole('radio', { name: 'One', exact: true }).click(); await page.click('#sheet-close'); await fits(page, `${size}-rows-One-roomy`); }
  await page.getByRole('button', { name: 'Show steps' }).click(); await page.locator('.keyname').click(); await page.getByRole('radio', { name: 'When there is room' }).click(); await page.click('#sheet-close');

  // Veck starts with notes and changes on its own
  await track(page, 0).click(); await key(57).click(); await steps.nth(0).click(); assert.deepEqual(await written(0, 0), [57]);
  await pick('7th'); await page.locator('.keyname').click(); await fits(page, `${size}-chords-sheet`); await page.click('#sheet-close'); await key(57).click(); await steps.nth(2).click(); assert.deepEqual(await written(0, 2), [57, 60, 64, 67]); assert.equal(await steps.nth(2).locator('b').textContent(), 'Am7'); await fits(page, `${size}-chords-veck`);
  assert.equal((await of(1)).chord, 'triad', 'Kör keeps its own'); await press(page, steps.nth(2), 600); await page.mouse.up(); await fits(page, `${size}-chords-step`); await page.click('#sheet-close');
  // With one voice it plays notes, and a held chord goes on while the page changes
  await page.getByRole('button', { name: 'Hold', exact: true }).click(); await key(57).click(); for (const n of [57, 60, 64, 67]) if (await key(n).count()) assert.ok(await key(n).evaluate(e => e.classList.contains('down')), `${n} is lit`);
  await set(0, 'one', 1); assert.ok(await key(57).evaluate(e => e.classList.contains('down')), 'still held'); assert.match(await page.locator('.keyname').textContent(), /^A minor$/); await page.locator('.keyname').click(); await fits(page, `${size}-chords-one`); await page.click('#sheet-close');
  await key(57).click(); await key(59).click(); await steps.nth(4).click(); assert.deepEqual(await written(0, 4), [59]); await key(59).click(); await set(0, 'one', 0); assert.match(await page.locator('.keyname').textContent(), /7th$/);
  await page.getByRole('button', { name: 'Hold', exact: true }).click();

  // Glöd has three voices, when they are apart
  await track(page, 2).click(); assert.match(await page.locator('.keyname').textContent(), /^A minor$/); await pick('7th'); await key(45).click(); await steps.nth(0).click(); assert.deepEqual(await written(2, 0), [45]);
  await set(2, 'mode', 0); await key(45).click(); await steps.nth(1).click(); assert.deepEqual(await written(2, 1), [45, 48, 55]); assert.equal(await steps.nth(1).locator('b').textContent(), 'Am7');

  // A pad on keys, by hand and recorded. A chord takes the place of what its pad has in the step, and leaves the other pads alone
  await track(page, 3).click(); await page.locator('.pad').nth(0).click(); await page.locator('#sheet input[type=file]').setInputFiles({ name: 'Teaspoon.wav', mimeType: 'audio/wav', buffer: tapping() }); await waitLive(page, s => s.project.tracks[3].samples[0], 'file on a pad');
  await page.locator('.show', { hasText: 'Keys' }).click(); await pick('Triad'); await page.locator('.keyname').click(); await page.getByText('Show only the notes in the key').click(); await page.click('#sheet-close'); await fits(page, `${size}-chords-sampler`);
  const keys = page.locator('.surface .keyboard .white'); await keys.nth(2).click(); await steps.nth(0).click(); let notes = await written(3, 0); assert.equal(notes.length, 3); assert.ok(notes.every(n => n % 12 === 0)); assert.equal(await steps.nth(0).locator('b').textContent(), await keys.nth(2).textContent());
  await page.evaluate(async () => { const box = await import('./js/box.js'), P = await import('./js/patterns.js'); box.editPattern(3, 'Fill', p => { for (let k = 0; k < 16; k++) for (const n of [0, 1]) p = P.addNote(p, k, n); return p; }); });
  await page.click('#record'); await waitLive(page, s => s.playing && s.step >= 3 && s.step < 12, 'records'); await keys.nth(3).click(); await page.waitForTimeout(300); const { project } = await live(page), took = project.tracks[3].variations[0].steps.slice(1).filter(s => s.notes.filter(n => n.n % 12 === 0).length === 3);
  assert.equal(took.length, 1, `one step has the chord: ${JSON.stringify(project.tracks[3].variations[0].steps.map(s => s.notes.map(n => n.n)))}`); assert.ok(!took[0].notes.some(n => n.n === 0) || project.tracks[3].variations[0].steps[0].notes.length, 'in place of the note'); assert.ok(took[0].notes.some(n => n.n === 1), 'the other pad stays');
  await press(page, keys.nth(2), 150); assert.ok(await peak(page) > .02, 'and it sounds'); await page.mouse.up(); assert.ok((await live(page)).playing);
  // Highest up, where a pad can go no higher, a chord still has all its notes
  for (let k = 0; k < 8; k++) await page.getByRole('button', { name: 'Octave up' }).click(); await page.click('#playing'); await keys.nth(6).click(); await steps.nth(15).click(); await steps.nth(15).click();
  assert.equal((await written(3, 15)).filter(n => n % 12 === 0).length, 3); assert.deepEqual(errors, []); await context.close(); console.log(`ok chords ${size}`);
}

// Long variations and long notes: bars are picked from a sheet, a note makes room for itself, movement is drawn a few bars at a time
async function theLong(width, height, colorScheme = 'light') {
  const size = `${width}x${height}${colorScheme === 'dark' ? '-dark' : ''}`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme }), page = await context.newPage(), errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); await page.goto(url); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' });
  await page.locator('.picker section', { hasText: 'Glöd' }).getByText('Empty', { exact: true }).click(); await waitLive(page, s => s.project.tracks.length === 1, 'Glöd');
  const steps = page.locator('.step'), bar = page.locator('.surface .bar'), now = async (i = 0) => (await live(page)).project.tracks[i].variations[0], choose = (group, name) => page.getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true }).click(), tied = p => p.steps.filter(s => s.tie).length;
  await page.locator('.surface [data-note="45"]').click(); await steps.nth(12).click(); await page.click('#playing'); await waitLive(page, s => s.step > 3, 'plays'); const { step } = await live(page);
  // Over the end of one bar, then so long that the variation grows
  await press(page, steps.nth(12), 600); await page.mouse.up(); await fits(page, `${size}-long-step`); await choose('Steps long', '8'); let p = await now(); assert.equal(p.bars, 1); assert.ok(p.steps[3].tie && !p.steps[4].tie, 'over the end');
  await choose('Bars long', '2'); p = await now(); assert.equal(p.bars, 2); assert.equal(tied(p), 31); await page.click('#sheet-close'); await bar.click(); assert.equal(await bar.textContent(), 'Bar 2/2'); await fits(page, `${size}-long-tied`);
  await page.getByText('Edit', { exact: true }).click(); await choose('Length in bars', '16'); await fits(page, `${size}-long-edit`); await page.click('#sheet-close'); assert.equal((await now()).steps.length, 256);
  await bar.click(); await fits(page, `${size}-long-bars`); await page.getByRole('button', { name: 'Bar 16', exact: true }).click(); assert.equal(await bar.textContent(), 'Bar 16/16 ▾'); assert.ok(await page.locator('#sheet').isHidden()); await fits(page, `${size}-long-last`);
  await steps.nth(15).click(); assert.equal((await now()).steps[255].notes.length, 0, 'the last bar can be written');
  // Movement in the last bars
  await page.evaluate(async () => { const box = await import('./js/box.js'), P = await import('./js/patterns.js'); box.editPattern(0, 'Test', p => P.setMotion(p, 'cut', 0, .1)); }); await page.locator('.moved button').first().click(); await choose('Bars', '13–16'); await fits(page, `${size}-long-lane`);
  const lane = await page.locator('.lane').boundingBox(); await page.mouse.move(lane.x + lane.width - 7, lane.y + 12); await page.mouse.down(); await page.mouse.up(); assert.ok((await now()).motion.cut[255] > .8); await page.click('#sheet-close');
  const after = await live(page); assert.ok(after.playing); assert.ok(after.step > step + 8, 'it never started over');
  assert.deepEqual(errors, []); await context.close(); console.log(`ok long ${size}`);
}

/* Notes dragged from step to step with a real touch, also to bars that are not on screen, while the jam plays */
async function theMoves(width, height, colorScheme = 'light') {
  const size = `${width}x${height}${colorScheme === 'dark' ? '-dark' : ''}`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme }), page = await context.newPage(), errors = [], touch = await context.newCDPSession(page);
  page.setDefaultTimeout(8000); page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); await page.goto(url); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' });
  const steps = page.locator('.step'), bar = page.locator('.surface .bar'), sheet = page.locator('#sheet'), now = async (i = 0) => (await live(page)).project.tracks[i].variations[0], where = p => p.steps.flatMap((s, k) => s.notes.length ? [k] : []), choose = (group, name) => page.getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true }).click();
  const mid = async target => { const b = await target.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, send = (type, at) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] }); let at = null;
  const down = async target => { at = await mid(target); await send('touchStart', at); }, up = async () => { await send('touchEnd'); await page.waitForTimeout(60); };
  const to = async (target, ms = 10) => { const a = at, b = await mid(target); for (let k = 1; k <= 8; k++) { await send('touchMove', at = { x: a.x + (b.x - a.x) * k / 8, y: a.y + (b.y - a.y) * k / 8 }); await page.waitForTimeout(ms); } await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); };
  await page.locator('.picker section', { hasText: 'Glöd' }).getByText('Empty', { exact: true }).click(); await waitLive(page, s => s.project.tracks.length === 1, 'Glöd'); await page.locator('.surface [data-note="45"]').click(); await steps.nth(2).click(); await page.click('#playing'); await waitLive(page, s => s.step > 1, 'plays'); const { step } = await live(page);
  // Within the bar; slowly, so that the menu of the step would have opened
  await down(steps.nth(2)); await to(steps.nth(13), 70); assert.deepEqual(where(await now()), [2], 'nothing changes until it is let go'); assert.ok(await page.locator('.drops').isHidden(), 'one bar, nowhere else to go'); assert.ok(await steps.nth(13).evaluate(e => e.classList.contains('lifted'))); await up(); assert.deepEqual(where(await now()), [13]); assert.ok(await sheet.isHidden());
  await page.click('#undo'); assert.deepEqual(where(await now()), [2], 'one undo');
  // A tap still removes and writes, holding still opens the menu, an empty step still paints
  await down(steps.nth(2)); await up(); assert.deepEqual(where(await now()), []); await down(steps.nth(4)); await to(steps.nth(6)); await up(); assert.deepEqual(where(await now()), [4, 5, 6]); await down(steps.nth(5)); await page.waitForTimeout(500); await up(); assert.ok(await sheet.isVisible()); await page.click('#sheet-close');
  // Let go just as the menu comes up, which must not press what has appeared under the finger
  for (const k of [4, 5, 6]) { const was = JSON.stringify(await now()); await down(steps.nth(k)); await sheet.waitFor(); await up(); await page.waitForTimeout(150); assert.equal(JSON.stringify(await now()), was, 'the menu only opened'); assert.ok(await sheet.isVisible()); await page.click('#sheet-close'); }
  // Dropped where it was, and cancelled by the phone
  await down(steps.nth(4)); await to(steps.nth(9)); await to(steps.nth(4)); await up(); assert.deepEqual(where(await now()), [4, 5, 6]); await down(steps.nth(4)); await to(steps.nth(9)); await send('touchCancel'); await page.waitForTimeout(60); assert.deepEqual(where(await now()), [4, 5, 6]); assert.equal(await page.locator('.step.full').count(), 3);
  for (const k of [5, 6]) { await down(steps.nth(k)); await up(); }
  // A long note, taken by its middle, to other bars: down to a step there, or let go on the bar itself
  for (const n of [4, 16]) {
    await page.locator('.head').getByText('Edit', { exact: true }).click(); await choose('Length in bars', '1'); await choose('Length in bars', String(n)); await page.click('#sheet-close'); await page.evaluate(async () => { const box = await import('./js/box.js'), P = await import('./js/patterns.js'); box.editPattern(0, 'Test', p => P.setSpan(P.addNote(P.blank(p.bars), 4, 45), 4, 3)); });
    const drop = b => page.locator('.drop').nth(b);
    await down(steps.nth(5)); await to(steps.nth(7)); await to(drop(2)); assert.ok(await drop(2).evaluate(e => e.classList.contains('at'))); await to(steps.nth(11)); await fits(page, `${size}-moving-${n}`);
    const boxes = await page.locator('.drop').evaluateAll(a => a.map(e => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.left, r.right, r.top, r.bottom, e.scrollWidth - e.clientWidth]; })); assert.equal(boxes.length, n); for (const [w, h, l, r, t, b, over] of boxes) assert.ok(w >= 38 && h >= 43 && l >= 0 && r <= width && t >= 0 && b <= height && over <= 0, `bars fit, ${w}x${h}`);
    await up(); assert.deepEqual(where(await now()), [42, 43, 44]); assert.ok(await page.locator('.drops').isHidden()); assert.match(await bar.textContent(), /^Bar 3/, 'the bar it went to stays on screen');
    if (n > 8) { // from the far row across the near one: only a rest or letting go opens a bar there
      const [far, near] = height < 500 ? [12, 4] : [4, 12], at = b => drop(b).evaluate(e => e.classList.contains('at')); await down(steps.nth(10)); await to(steps.nth(9)); await to(drop(far)); assert.ok(await at(far)); await to(drop(near), 5); assert.ok(await at(far)); await page.waitForTimeout(450); assert.ok(await at(near)); await to(drop(far)); await to(drop(near), 5); await up();
      assert.deepEqual(where(await now()), [42, 43, 44].map(k => k + (near - 2) * 16)); await page.click('#undo'); await bar.click(); await page.getByRole('button', { name: 'Bar 3', exact: true }).click();
    }
    await down(steps.nth(10)); await to(steps.nth(9)); await to(drop(n - 1)); await up(); assert.deepEqual(where(await now()), [42, 43, 44].map(k => k + (n - 3) * 16)); await page.click('#undo'); await page.click('#undo'); assert.deepEqual(where(await now()), [4, 5, 6]);
    while (!/^Bar 1\//.test(await bar.textContent())) if (n > 4) { await bar.click(); await page.getByRole('button', { name: 'Bar 1', exact: true }).click(); } else await bar.click();
  }
  // Another variation comes up in the middle of it: the note stays, and the finger does nothing more
  await down(steps.nth(4)); await to(steps.nth(9)); await page.evaluate(async () => (await import('./js/box.js')).branch(0)); await page.waitForTimeout(150); await to(steps.nth(12)); await up(); const { project } = await live(page); for (const v of project.tracks[0].variations.slice(0, 2)) assert.deepEqual(where(v), [4, 5, 6]);
  // One drum moves, and the others in both steps stay
  await page.locator('.chips .more').click(); await page.locator('#sheet .picker section', { hasText: 'Drums' }).getByText('Empty', { exact: true }).or(page.locator('#sheet .picker section', { hasText: 'Drums' }).getByText('Add', { exact: true })).first().click(); await waitLive(page, s => s.project.tracks.length === 2, 'drums');
  await page.evaluate(async () => { const box = await import('./js/box.js'), P = await import('./js/patterns.js'); box.editPattern(1, 'Test', () => [[0, 0], [0, 3], [20, 1]].reduce((p, [s, n]) => P.addNote(p, s, n), P.setLock(P.addNote(P.blank(2), 0, 0), 0, 'kick.level', .3))); });
  await down(steps.nth(0)); await to(steps.nth(1)); await to(page.locator('.drop').nth(1)); await to(steps.nth(4)); await fits(page, `${size}-moving-drum`); await up(); const drums = await now(1); assert.deepEqual(drums.steps[0].notes.map(x => x.n), [3]); assert.equal(drums.steps[0].k, undefined); assert.deepEqual(drums.steps[20].notes.map(x => x.n), [1, 0]); assert.equal(drums.steps[20].k['kick.level'], .3);
  // The track goes while its note is under the finger
  await steps.nth(8).click(); await down(steps.nth(8)); await to(steps.nth(10)); await page.evaluate(async () => (await import('./js/box.js')).removeTrack(1)); await page.waitForTimeout(150); await up(); assert.equal((await live(page)).project.tracks.length, 1);
  const after = await live(page); assert.ok(after.playing); assert.ok(after.step > step + 8, 'it never started over');
  assert.deepEqual(errors, []); await context.close(); console.log(`ok moves ${size}`);
}

/* Cutting a sample out of what was just played, and all that can be done with it */
async function theCuts(width, height, colorScheme = 'light') {
  const size = `${width}x${height}-cuts`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme }), page = await context.newPage(), errors = [], jam = () => live(page);
  page.setDefaultTimeout(8000); page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const sheet = page.locator('#sheet'), tap = name => sheet.getByText(name, { exact: true }).click(), says = () => sheet.locator('.about').textContent(), long = async () => +(await says()).match(/([\d.]+) s\./)[1], open = async () => { await page.click('#menu'); await tap('Cut a sample'); };
  const drag = async (target, from, to) => { const r = await target.boundingBox(); await page.mouse.move(r.x + r.width * from, r.y + 20); await page.mouse.down(); await page.mouse.move(r.x + r.width * to, r.y + 20, { steps: 6 }); await page.mouse.up(); };
  await page.goto(url); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' }); await open(); await page.getByText('Nothing to cut yet').waitFor(); await page.click('#sheet-close');
  await page.evaluate(async () => (await import('./js/box.js')).setClock({ bpm: 180 })); await page.getByText('With a groove').first().click(); await page.click('#playing'); await waitLive(page, s => s.step > 40, 'some bars'); const start = (await jam()).step, bar = 240 / 180;
  await open(); await sheet.locator('.tape').waitFor(); await fits(page, `${size}-bar`); assert.ok(Math.abs(await long() - bar) < .011, await says()); await sheet.getByRole('radio', { name: '8 bars' }).click(); assert.ok(Math.abs(await long() - bar) < .011, 'not that much yet');
  const wave = sheet.locator('.wave').last(), tape = sheet.locator('.tape'), at = () => tape.locator('b').evaluate(e => parseFloat(e.style.left)); await sheet.getByRole('radio', { name: '2 bars' }).click(); assert.ok(Math.abs(await long() - 2 * bar) < .011); const placed = await at(); await drag(wave, .3, .8); assert.ok(await at() < placed); assert.ok(Math.abs(await long() - 2 * bar) < .011, 'still two bars');
  await drag(tape, .9, 0); assert.ok(await at() < 1);
  // Alone while it is listened to; the jam runs on and comes back
  await sheet.getByRole('radio', { name: '1 beat' }).click(); await tap('Listen'); await page.waitForTimeout(300); assert.ok(await sheet.locator('.wave u').isVisible()); assert.ok(await peak(page) > .3, 'heard'); await fits(page, `${size}-listen`); await tap('Stop'); await page.waitForTimeout(200);
  await sheet.getByRole('radio', { name: 'Free' }).click(); await fits(page, `${size}-free`); const free = await long(); await drag(wave, .85, .6); assert.ok(await long() < free); const less = await long(); await sheet.getByRole('radio', { name: 'Its end' }).click(); await fits(page, `${size}-end`); await drag(wave, .5, .4); assert.ok(Math.abs(less - await long() - .03) < .015, `${less} and ${await long()}`); await sheet.getByRole('radio', { name: 'All of it' }).click();
  // Files: as it is, and as the Syntakt wants it
  const save = async name => { const [file] = await Promise.all([page.waitForEvent('download'), tap(name)]), b = await readFile(await file.path()); return { name: file.suggestedFilename(), channels: b.readUInt16LE(22), rate: b.readUInt32LE(24), seconds: b.readUInt32LE(40) / b.readUInt32LE(28) }; };
  await sheet.getByRole('radio', { name: '2 bars' }).click(); const plain = await save('Save as a file'), small = await save('Save for the Syntakt'); assert.equal(plain.channels, 2); assert.ok(Math.abs(plain.seconds - 2 * bar) < .002); assert.match(plain.name, /^Hard 2 bars/); assert.deepEqual([small.channels, small.rate], [1, 48000]); assert.ok(Math.abs(small.seconds - 2 * bar) < .002); assert.match(small.name, /^Hard Syntakt 2 bars/);
  await waitLive(page, s => s.step > start + 90, 'more bars'); await page.click('#sheet-close'); await open(); await sheet.getByRole('radio', { name: '4 bars' }).click(); let came = false; page.once('download', () => { came = true; }); await tap('Save for the Syntakt'); assert.match(await page.locator('#readout').textContent(), /Too long/); assert.match(await says(), /Too long/); assert.ok(!came);
  // Into the K.O. II, once, and back
  await tap('Play into the K.O. II'); await fits(page, `${size}-ko`); await tap('Play it once'); await page.waitForTimeout(250); assert.ok(await page.evaluate(async () => (await import('./js/audio.js')).audio.scope(new Float32Array(1024)).every(v => Math.abs(v) < .01)), 'silence first'); await page.waitForTimeout(400); assert.ok(await peak(page) > .3, 'played'); await sheet.getByText('Play it once').waitFor({ timeout: 9000 }); await tap('Back'); await fits(page, `${size}-back`);
  // On a pad: a sampler is added when there is none, and opened; the pad follows the tempo
  await sheet.getByRole('radio', { name: '1 bar' }).click(); await tap('Put on a pad'); await waitLive(page, s => s.project.tracks[1]?.samples?.[0]?.name === '1 bar', 'on a pad'); await page.locator('.padeditor').waitFor(); await fits(page, `${size}-pad`); assert.equal((await jam()).project.tracks[1].patch['pad1.fit'], 3);
  await page.locator('.pad').nth(4).click(); await fits(page, `${size}-sampling`); await tap('Cut from the last 4 minutes'); await sheet.locator('.tape').waitFor(); await tap('Listen'); await tap('Put on pad 5'); await waitLive(page, s => s.project.tracks[1].samples[4]?.name === '1 bar no. 2', 'on that pad'); await page.waitForTimeout(300); assert.ok(await peak(page) > .02, 'the jam is back');
  const end = await jam(); assert.ok(end.playing && end.step > start + 100, 'it never stopped'); assert.deepEqual(errors, []); await context.close(); console.log(`ok ${size}`);
}

/* Many steps chosen with a real touch, then changed, copied and pasted, while the jam plays */
async function theMany(width, height, colorScheme = 'light') {
  const size = `${width}x${height}${colorScheme === 'dark' ? '-dark' : ''}`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme }), page = await context.newPage(), errors = [], touch = await context.newCDPSession(page);
  page.setDefaultTimeout(8000); page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); await page.goto(url); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' });
  const steps = page.locator('.track:visible .step'), title = page.locator('.track:visible .stephead:visible b'), now = async (i = 0) => { const s = await live(page); return s.project.tracks[i].variations[s.slots[i]]; }, where = p => p.steps.flatMap((s, k) => s.notes.length ? [k] : []), radio = (group, name) => page.getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true }).click(), tap = name => page.locator('.many-steps').getByRole('button', { name, exact: true }).click(), marked = () => steps.evaluateAll(all => all.flatMap((e, k) => e.classList.contains('chosen') ? [k] : []));
  const mid = async target => { const b = await target.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, send = (type, at) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  const slide = async (a, b) => { const p = await mid(steps.nth(a)), q = await mid(steps.nth(b)); await send('touchStart', p); for (let k = 1; k <= 3; k++) await send('touchMove', { x: p.x + (q.x - p.x) * k / 3, y: p.y + (q.y - p.y) * k / 3 }); await send('touchEnd'); await page.waitForTimeout(60); };
  const put = (i, list, bars = 1) => page.evaluate(async ([i, list, bars]) => { const box = await import('./js/box.js'), P = await import('./js/patterns.js'); box.editPattern(i, 'Test', () => list.reduce((p, [s, n]) => P.addNote(p, s, n), P.blank(bars))); }, [i, list, bars]);
  const choosing = async () => { await page.locator('.head:visible').getByText('Edit').click(); await page.getByText('Choose steps').click(); };
  await page.locator('.picker section', { hasText: 'Trummor' }).or(page.locator('.picker section', { hasText: 'Drums' })).getByText('Empty', { exact: true }).click(); await waitLive(page, s => s.project.tracks.length === 1, 'drums');
  await put(0, [...Array(16).keys()].map(k => [k, 3]).concat([[0, 0], [8, 0]]), 2); await page.locator('.pad').nth(3).click(); await page.click('#playing'); await waitLive(page, s => s.step > 1, 'plays'); const { step } = await live(page);
  // The same chance for a number of steps. A flick over the steps misses none, and one undo takes it back
  await choosing(); await fits(page, `${size}-many-none`); await slide(4, 7); assert.deepEqual(await marked(), [4, 5, 6, 7]); await steps.nth(5).tap(); await steps.nth(1).tap(); assert.deepEqual(await marked(), [1, 4, 6, 7]); assert.equal(await title.textContent(), '4 steps chosen'); await radio('Chance', '50%'); await fits(page, `${size}-many`);
  const chances = async () => (await now()).steps.flatMap((s, k) => s.notes.some(x => x.n === 3 && x.c === .5) ? [k] : []); assert.deepEqual(await chances(), [1, 4, 6, 7]); assert.equal((await now()).steps.flatMap(s => s.notes).filter(x => x.c < 1).length, 4); await page.click('#undo'); assert.deepEqual(await chances(), [], 'one undo'); assert.deepEqual(await marked(), [1, 4, 6, 7]);
  // Every second step from the first chosen one on, in all bars; accents, ghosts and knobs of their own
  await tap('Choose every second step'); assert.equal(await title.textContent(), '16 steps chosen'); await tap('Accent'); assert.equal((await now()).steps.filter(s => s.notes.some(x => x.a)).length, 8); await tap('Ghost'); let p = await now(); assert.equal(p.steps.filter(s => s.k).length, 8); assert.ok(!p.steps.some(s => s.notes.some(x => x.a))); await tap('Ghost'); assert.ok(!(await now()).steps.some(s => s.k));
  await tap('Set knobs'); assert.match(await title.textContent(), /^8 steps/); await knob(page, 'Decay').first().focus(); for (let k = 0; k < 3; k++) await page.keyboard.press('PageUp'); await fits(page, `${size}-many-knobs`); p = await now(); assert.equal(p.steps.filter(s => s.k).length, 8); await page.locator('.stephead:visible').getByText('Reset', { exact: true }).click(); assert.ok(!(await now()).steps.some(s => s.k)); await page.locator('.stephead:visible').getByText('Done').click(); assert.equal(await title.textContent(), '16 steps chosen', 'back to choosing');
  // A whole beat goes to the second bar; then one drum alone, onto another drum
  await radio('Which', 'All drums'); await tap('Choose this whole bar'); await tap('Copy'); await fits(page, `${size}-many-paste`); await page.locator('.surface .bar').tap(); await steps.nth(0).tap(); p = await now(); assert.deepEqual(p.steps.slice(16), p.steps.slice(0, 16)); assert.deepEqual(where(p).length, 32);
  await steps.nth(10).tap(); p = await now(); assert.deepEqual(p.steps[26].notes.map(x => x.n), [3, 0]); assert.equal(p.steps.length, 32, 'what does not fit is left out'); await page.click('#undo');
  await page.getByRole('radiogroup', { name: 'Which' }).getByRole('radio').first().click(); await tap('None'); await slide(0, 1); await tap('Copy'); await page.locator('.pad').nth(1).click(); await steps.nth(4).tap(); p = await now(); assert.deepEqual(p.steps[20].notes.map(x => x.n), [3, 1]); assert.deepEqual(p.steps[22].notes.map(x => x.n), [3]);
  // Another variation: nothing is chosen there, but the copy can be put in it. Then Android's back leaves choosing, and the steps write again
  await page.locator('.surface .more').first().click(); await waitLive(page, s => s.slots[0] === 1, 'B'); await steps.nth(9).tap(); assert.deepEqual((await now()).steps.filter(s => s.notes.some(x => x.n === 1)).length, 4); await page.goBack(); await page.waitForTimeout(100); assert.ok(await page.locator('.head:visible').isVisible()); const had = (await now()).steps.filter(s => s.notes.some(x => x.n === 1)).length; await steps.nth(2).tap(); assert.equal((await now()).steps.filter(s => s.notes.some(x => x.n === 1)).length, had + 1);
  // A synth: long notes count as one, begun from the menu of a step
  await page.locator('.chips .more').click(); await page.locator('#sheet .picker section', { hasText: 'Glöd' }).getByText('Empty', { exact: true }).click(); await waitLive(page, s => s.project.tracks.length === 2, 'Glöd'); await put(1, [[0, 45], [4, 48], [8, 52]]);
  const p4 = await mid(steps.nth(4)); await send('touchStart', p4); await page.locator('#sheet').waitFor(); await send('touchEnd'); await fits(page, `${size}-many-menu`); await page.getByText('Choose more steps').click(); assert.deepEqual(await marked(), [4]); await tap('Choose all notes'); assert.deepEqual(await marked(), [0, 4, 8]); await radio('Length', '3'); assert.equal((await now(1)).steps.filter(s => s.tie).length, 6); assert.equal((await marked()).length, 9); await radio('Chance', '25%'); await fits(page, `${size}-many-synth`);
  await tap('None'); await steps.nth(5).tap(); assert.deepEqual(await marked(), [4, 5, 6]); await tap('Copy'); await steps.nth(12).tap(); p = await now(1); assert.deepEqual(p.steps.slice(12, 15), p.steps.slice(4, 7)); assert.equal(p.steps[12].notes[0].c, .25); await tap('Paste'); await tap('Remove'); assert.deepEqual(where(await now(1)), [0, 1, 2, 8, 9, 10, 12, 13, 14]);
  // Going to another page ends it
  await track(page, 0).click(); await track(page, 1).click(); assert.ok(await page.locator('.head:visible').isVisible());
  const after = await live(page); assert.ok(after.playing); assert.ok(after.step > step + 8, 'it never started over'); assert.deepEqual(errors, []); await context.close(); console.log(`ok many ${size}`);
}

/* The notes that play, box by box: the arp and chords taken apart, drums, and names as on other gear */
async function theChart(width, height, colorScheme = 'light') {
  const size = `${width}x${height}${colorScheme === 'dark' ? '-dark' : ''}`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme }), page = await context.newPage(), errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.stack); }); await page.goto(url); await page.click('#power'); await page.waitForSelector('#start', { state: 'hidden' });
  await page.locator('.picker section', { hasText: 'Kör' }).getByText('Empty', { exact: true }).click(); await waitLive(page, s => s.project.tracks.length === 1, 'Kör');
  const change = (steps, arp) => page.evaluate(async ([steps, arp]) => { const box = await import('./js/box.js'), P = await import('./js/patterns.js'); box.editPattern(0, 'Test', () => steps.reduce((p, [at, long, notes]) => P.setSpan(P.setChord(p, at, notes), at, long), P.blank(1))); box.setArp(0, arp); }, [steps, arp]);
  const open = async () => { await page.getByText('Edit', { exact: true }).click(); await page.getByText('Show its notes, step by step', { exact: true }).click(); }, full = page.locator('.boxes .full'), sheet = page.locator('#sheet-body');
  await page.click('#playing'); await waitLive(page, s => s.step > 3, 'plays'); const { step } = await live(page);
  await change([[0, 16, [57, 60, 64]]], { on: true, way: 'up', speed: 4, octaves: 1 }); await open(); assert.equal(await page.locator('.boxes').count(), 3); assert.equal(await full.first().locator('b').textContent(), 'A4'); assert.match(await sheet.textContent(), /Shortcut: boxes 1 to 6 .*/); assert.match(await sheet.textContent(), /chord Am/); await fits(page, `${size}-chart-arp`);
  await page.getByRole('radio', { name: 'As in Härd' }).click(); assert.equal(await full.first().locator('b').textContent(), 'A3'); await page.getByRole('radio', { name: 'Octaves as on Syntakt' }).click();
  // It follows what is changed while it is open, and shows where the music is when it can know
  await change([[0, 4, [57, 60, 64, 67]], [8, 6, [53, 57, 60, 64]]], { on: false }); await page.evaluate(async () => { const box = await import('./js/box.js'); box.setClock({ bpm: box.project().bpm }); }); await page.waitForFunction(() => document.querySelectorAll('.boxes .full').length === 2 && document.querySelector('.boxes .now')); await fits(page, `${size}-chart-chords`); await page.click('#sheet-close');
  await change([[0, 16, [58, 61, 66, 68]]], { on: true, way: 'chord', speed: 1, octaves: 2 }); await open(); await fits(page, `${size}-chart-thirds`); await page.click('#sheet-close');
  await page.locator('.chips .more').click(); const drums = page.locator('#sheet .picker section', { hasText: 'Drums' }); await drums.getByRole('button').last().click(); await waitLive(page, s => s.project.tracks.length === 2, 'drums'); if (await page.locator('#sheet').isVisible()) await page.click('#sheet-close');
  await page.evaluate(async () => { const box = await import('./js/box.js'), P = await import('./js/patterns.js'); box.editPattern(1, 'Test', () => P.setHit([[0, 0], [4, 1], [8, 0], [12, 1], [6, 3], [14, 3]].reduce((p, [s, n]) => P.addNote(p, s, n), P.blank(2)), 6, 3, { c: .75, r: 2, a: 1 })); }); await open(); assert.equal(await page.locator('.notechart').count(), 3); await fits(page, `${size}-chart-drums`); await page.click('#sheet-close');
  const after = await live(page); assert.ok(after.playing); assert.ok(after.step > step + 8, 'it never started over'); assert.deepEqual(errors, []); await context.close(); console.log(`ok chart ${size}`);
}

try {
  // Each part has its own page and storage, so they can run side by side; the last one changes what the server sends
  await Promise.all([[412, 760], [412, 891], [891, 350]].filter(([w, height]) => !only || only === `${w}x${height}`).map(([w, height]) => atSize(w, height, process.argv[3])));
  if (!only || only === 'waves') await Promise.all([[360, 780], [412, 760], [412, 891], [891, 350]].map(([w, h]) => theWaves(w, h, process.argv[3])));
  if (!only || only === 'chords') await Promise.all([[412, 760], [412, 891], [891, 350]].map(([w, h]) => theChords(w, h, process.argv[3])));
  if (!only || only === 'long') await Promise.all([[360, 780], [412, 760], [412, 891], [891, 350]].map(([w, h]) => theLong(w, h, process.argv[3])));
  if (!only || only === 'moves') await Promise.all([[360, 780], [412, 760], [412, 891], [891, 350]].map(([w, h]) => theMoves(w, h, process.argv[3])));
  if (!only || only === 'many') await Promise.all([[360, 780], [412, 760], [412, 891], [891, 350]].map(([w, h]) => theMany(w, h, process.argv[3])));
  if (!only || only === 'chart') await Promise.all([[360, 780], [412, 760], [412, 891], [891, 350]].map(([w, h]) => theChart(w, h, process.argv[3])));
  if (!only || only === 'gear') await Promise.all([[360, 780], [412, 760], [412, 891], [891, 350]].map(([w, h]) => theGear(w, h, process.argv[3])));
  if (!only || only === 'jams') await Promise.all([[360, 780], [412, 760], [412, 891], [891, 350]].map(([w, h]) => theJams(w, h, process.argv[3])));
  if (!only || only === 'cuts') await Promise.all([[360, 780], [412, 760], [412, 891], [891, 350]].map(([w, h]) => theCuts(w, h, process.argv[3])));
  if (!only || only === 'side') await Promise.all([[360, 780], [412, 760], [412, 891], [891, 350]].map(([w, h]) => theSide(w, h, process.argv[3])));
  if (!only || only === 'app') await theApp();
  assert.deepEqual(problems, [], 'everything fits');
} finally { await browser.close(); server.close(); }
