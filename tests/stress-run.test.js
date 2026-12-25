import test from 'node:test';
import assert from 'node:assert/strict';
import { StressRun } from '../js/stress-run.js';

// A pretend phone: it leaves gaps above `limit` Glöds, and above `hot` once it has warmed up
function run({ limit, hot = limit, per = .03, max = 64, blips = [] }) {
  const r = new StressRun(max); let gaps = 0, t = 0;
  for (; r.phase !== 'done' && t < 20000; t++) {
    if (r.count > (t > 300 ? hot : limit) || blips.includes(t)) gaps++;
    r.tick(t, gaps, r.count * per);
  }
  return { ...r.result(), seconds: t };
}

test('finds the limit and holds three quarters of it', () => {
  const r = run({ limit: 20 });
  assert.equal(r.limit, 20); assert.equal(r.held, 15); assert.equal(r.gaps, 0); assert.equal(r.verdict, 'fits');
  assert.ok(Math.abs(r.loadEnd - .45) < 1e-6);
});
test('one stray gap does not end the search', () => assert.equal(run({ limit: 20, blips: [18] }).limit, 20));
test('steps down when heat causes gaps', () => { const r = run({ limit: 24, hot: 12 }); assert.equal(r.held, 12); assert.ok(r.gaps > 0); });
test('a slow phone is reported as over budget', () => assert.equal(run({ limit: 8 }).verdict, 'over'));
test('heavy but steady is reported as tight', () => assert.equal(run({ limit: 14, per: .07 }).verdict, 'tight'));
test('stops at the most it can make', () => { const r = run({ limit: 99, max: 64 }); assert.equal(r.limit, 64); assert.ok(r.atMax); assert.equal(r.held, 48); });
test('ends cleanly when even one is too many', () => { const r = run({ limit: 0 }); assert.equal(r.held, 0); assert.equal(r.verdict, 'over'); });
