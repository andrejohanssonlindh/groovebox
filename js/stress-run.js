/* The rules of the stress test, with no screen and no audio, so they can be tested in Node.
   Call tick(seconds, gaps, load) about once a second with the running total of gaps.
   Read `count` for how many Glöds should be playing. */
const STEP = 5;             // seconds per count while finding the limit
const SETTLE = 1;           // ignore gaps right after a change
const SOAK_SETTLE = 4;
const SOAK = 600;
const WINDOW = 60;          // load is averaged over this long at each end
const KEEP = .75;
const BUDGET = 9;           // the full box, counted in Glöds

export class StressRun {
  constructor(max) {
    this.max = max; this.phase = 'limit'; this.count = 1; this.limit = null; this.retry = false;
    this.changedAt = null; this.gapsAt = 0; this.settled = false; this.totalGaps = 0;
    this.loads = []; this.minutes = []; this.held = 0; this.elapsed = 0; this.load = 0;
  }

  change(count, now) { this.count = count; this.changedAt = now; this.settled = false; this.loads = []; this.minutes = []; this.elapsed = 0; }

  tick(now, gaps, load) {
    if (this.phase === 'done') return;
    if (this.changedAt === null) this.changedAt = now;
    this.load = load;
    const since = now - this.changedAt;
    if (!this.settled) {
      if (since < (this.phase === 'limit' ? SETTLE : SOAK_SETTLE)) return;
      this.settled = true; this.gapsAt = gaps; this.settledAt = now; return;
    }
    const newGaps = gaps - this.gapsAt;
    this.elapsed = now - this.settledAt;
    if (this.phase === 'limit') {
      if (since < STEP) return;
      if (newGaps > 0 && !this.retry) { this.retry = true; this.change(this.count, now); } // one gap may be bad luck, so try again
      else if (newGaps > 0) this.startSoak(this.count - 1, now);
      else if (this.count >= this.max) this.startSoak(this.max, now);
      else { this.retry = false; this.change(this.count + 1, now); }
    } else {
      if (newGaps > 0) {
        this.totalGaps += newGaps;
        if (this.count === 1) this.phase = 'done'; else this.change(this.count - 1, now);
        return;
      }
      this.loads.push(load);
      if (this.loads.length === WINDOW) { this.minutes.push(this.loads.reduce((a, b) => a + b) / WINDOW); this.loads = []; }
      if (this.elapsed >= SOAK) { this.held = this.count; this.phase = 'done'; }
    }
  }

  startSoak(limit, now) {
    this.limit = limit;
    if (limit < 1) { this.phase = 'done'; return; }
    this.phase = 'soak'; this.change(Math.max(1, Math.floor(limit * KEEP)), now);
  }

  get remaining() { return Math.max(0, SOAK - this.elapsed); }

  result() {
    const first = this.minutes[0] ?? null, last = this.minutes.at(-1) ?? null;
    const nine = last === null || !this.held ? null : last / this.held * BUDGET;
    const verdict = this.held < BUDGET ? 'over' : nine <= .5 ? 'fits' : 'tight';
    return { held: this.held, limit: this.limit, atMax: this.limit === this.max, gaps: this.totalGaps, loadStart: first, loadEnd: last, nine, verdict };
  }
}
