/* Runs the app in Chromium, served from /groovebox/ as on GitHub Pages.
   Set SHOTS to a folder to keep screenshots. Needs Playwright. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('../', import.meta.url).pathname, shots = process.env.SHOTS;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let swSuffix = '';
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/^\/groovebox\//, '') || 'index.html';
  try {
    let body = await readFile(root + path);
    if (path === 'sw.js' && swSuffix) body = body.toString().replace(/VERSION = '([^']*)'/, `VERSION = '$1${swSuffix}'`);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/plain' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, r));
const url = `http://localhost:${server.address().port}/groovebox/`;
const browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
const RESULT = { held: 15, limit: 20, atMax: false, gaps: 0, loadStart: .41, loadEnd: .44, nine: .26, verdict: 'fits', setting: 'fast', delay: .024, rate: 48000, counted: true, version: 'test', date: '2026-12-25 18:00' };

async function fits(page, label) {
  const bad = await page.evaluate(() => {
    const out = [], W = innerWidth, seen = [...document.querySelectorAll('button,h1,h2,p,dl,canvas,label')].filter(e => e.checkVisibility());
    if (document.documentElement.scrollWidth > W) out.push('page scrolls sideways');
    for (const e of seen) {
      const r = e.getBoundingClientRect(), inSheet = e.closest('.sheet');
      if (r.left < -1 || r.right > W + 1 || (!inSheet && (r.top < -1 || r.bottom > innerHeight + 1))) out.push(`outside: ${e.id || e.textContent}`);
      if (e.tagName === 'BUTTON' && (r.height < 44 || r.width < 44)) out.push(`too small: ${e.textContent}`);
    }
    const b = seen.filter(e => e.tagName === 'BUTTON').map(e => [e, e.getBoundingClientRect()]);
    b.forEach(([p, r], i) => b.slice(i + 1).forEach(([q, s]) => { if (r.left < s.right - 1 && s.left < r.right - 1 && r.top < s.bottom - 1 && s.top < r.bottom - 1) out.push(`overlap: ${p.textContent} / ${q.textContent}`); }));
    return out;
  });
  assert.deepEqual(bad, [], label);
  if (shots) await page.screenshot({ path: `${shots}/${label}.png` });
}

const peak = page => page.evaluate(async () => {
  const { audio } = await import('./js/audio.js'), a = new Float32Array(1024); let p = 0;
  for (let i = 0; i < 12; i++) { audio.scope(a); p = Math.max(p, ...a.map(Math.abs)); await new Promise(r => setTimeout(r, 40)); }
  return p;
});

async function openTest(page) {
  const box = await page.locator('#name').boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down(); await page.waitForTimeout(2200); await page.mouse.up();
  await page.waitForSelector('#stress-setup', { state: 'visible' });
}

try {
  for (const [width, height] of [[412, 760], [412, 891], [891, 350]]) {
    const size = `${width}x${height}`, context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(url); await page.waitForSelector('.offline-ready'); await fits(page, `${size}-off`);

    await page.click('#power'); await page.waitForSelector('body.live');
    const key = await page.locator('#keys button').first().boundingBox(), next = await page.locator('#keys button').nth(1).boundingBox();
    await page.mouse.move(key.x + 20, key.y + 20); await page.mouse.down();
    assert.ok(await peak(page) > .05, 'a key makes sound');
    await page.mouse.move(next.x + 20, next.y + 20, { steps: 4 });
    assert.equal(await page.locator('#keys .down').textContent(), 'E♭', 'sliding moves to the next key'); await fits(page, `${size}-playing`);
    await page.mouse.up(); assert.equal(await page.locator('#keys .down').count(), 0);

    await page.evaluate(r => localStorage.setItem('hard.stress', JSON.stringify({ fast: r })), RESULT);
    await openTest(page); await fits(page, `${size}-stress-setup`);
    await page.click('#saved button'); await fits(page, `${size}-stress-result`);
    await page.click('#again'); await page.click('#begin'); await page.waitForSelector('#stress-live', { state: 'visible' });
    await page.waitForFunction(() => +document.getElementById('live-count').textContent >= 2, null, { timeout: 30000 });
    assert.ok(await peak(page) > .02, 'the stress test makes sound'); await fits(page, `${size}-stress-live`);
    await page.click('#stop'); await page.click('#stress-setup .stress-close'); await page.waitForTimeout(700);
    assert.ok(await page.locator('body.live').count(), 'sound is still on after the test');
    await page.mouse.move(key.x + 20, key.y + 20); await page.mouse.down(); assert.ok(await peak(page) > .05, 'keys work after the test'); await page.mouse.up();
    assert.deepEqual(errors, [], 'no errors'); await context.close(); console.log(`ok ${size}`);
  }

  const context = await browser.newContext({ viewport: { width: 412, height: 891 } }), page = await context.newPage();
  await page.goto(url); await page.waitForSelector('.offline-ready');
  await context.setOffline(true); await page.close();
  const away = await context.newPage(); await away.goto(url); await away.click('#power'); await away.waitForSelector('body.live');
  const k = await away.locator('#keys button').first().boundingBox(); await away.mouse.move(k.x + 9, k.y + 9); await away.mouse.down();
  assert.ok(await peak(away) > .05, 'makes sound offline'); await away.mouse.up(); console.log('ok offline');

  // A new version must wait while the sound is on, and can be taken before switch-on
  await context.setOffline(false); swSuffix = '-next';
  await away.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  await away.waitForFunction(() => /next time/.test(document.getElementById('offline').textContent));
  assert.ok(await away.locator('body.live').count(), 'still playing'); assert.ok(await away.locator('#update').isHidden());
  await away.reload(); await away.waitForSelector('#update', { state: 'visible' }); await fits(away, 'update');
  await Promise.all([away.waitForNavigation(), away.click('#update')]);
  await away.waitForFunction(() => /-next/.test(document.getElementById('version').textContent)); console.log('ok update');
} finally { await browser.close(); server.close(); }
