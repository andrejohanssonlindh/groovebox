/* Always keeps the last minutes of the mix, as 16-bit stereo, in one block of memory made at the start.
   It waits while nothing sounds, so a break does not push the good part out.
   Reading it back happens a slice at a time, because copying it all at once would stop the sound. */
const SLICE = 12000, PATIENCE = 2.5, BARS = 512;

export class Recorder {
  constructor(sampleRate, seconds = 240) {
    this.sr = sampleRate; this.size = Math.floor(sampleRate * seconds); this.data = new Int16Array(this.size * 2);
    this.written = 0; this.quiet = Infinity; this.patience = sampleRate * PATIENCE;
    this.bars = new Float64Array(BARS).fill(-1); this.barCount = 0; // where each bar began, to cut exact loops
    this.lines = new Float64Array(BARS); this.ends = new Uint8Array(BARS); this.lineCount = 0; this.broken = true; // the same for everything that is kept, with an end wherever the music started over or the recorder waited
    this.from = this.to = -1;
  }
  markBar(offset) { this.bars[this.barCount++ % BARS] = this.written + offset; this.line(this.written + offset, 0); this.broken = false; }
  line(at, end) { const k = this.lineCount++ % BARS; this.lines[k] = at; this.ends[k] = end; }
  clearBars() {
    this.barCount = 0; if (this.broken) return; this.broken = true;
    if (this.lines[(this.lineCount - 1) % BARS] >= this.written) this.lineCount--; // a bar of which nothing was kept
    if (this.lineCount && !this.ends[(this.lineCount - 1) % BARS]) this.line(this.written, 1);
  }
  /* Where the bars lie in what begin() picked, as { at, end } */
  barLines() {
    const out = []; for (let k = Math.max(0, this.lineCount - BARS); k < this.lineCount; k++) { const at = this.lines[k % BARS]; if (at >= this.from && at <= this.to) out.push({ at: at - this.from, end: !!this.ends[k % BARS] }); }
    return out;
  }

  write(left, right, n) {
    let peak = 0; for (let i = 0; i < n; i++) { const a = Math.abs(left[i]) + Math.abs(right[i]); if (a > peak) peak = a; }
    this.quiet = peak > .0015 ? 0 : this.quiet + n;
    if (this.quiet > this.patience) { this.clearBars(); return; }
    let at = (this.written % this.size) * 2;
    for (let i = 0; i < n; i++) { this.data[at++] = left[i] * 32767; this.data[at++] = right[i] * 32767; if (at === this.data.length) at = 0; }
    this.written += n;
  }

  /* Picks what to read: the last `bars` whole bars, or everything when bars is 0. Returns its length in samples. */
  begin(bars) {
    const oldest = Math.max(0, this.written - this.size + this.sr); // stay clear of the end being written over
    this.from = oldest; this.to = this.written;
    if (bars && this.barCount > 1) {
      const have = Math.min(bars, this.barCount - 1, BARS - 1), end = this.bars[(this.barCount - 1) % BARS];
      for (let k = have; k > 0; k--) { const start = this.bars[(this.barCount - 1 - k) % BARS]; if (start >= oldest) { this.from = start; this.to = end; break; } }
    }
    return this.to - this.from;
  }
  get reading() { return this.from >= 0 && this.from < this.to; }
  next() {
    const n = Math.min(SLICE, this.to - this.from), start = this.from % this.size, first = Math.min(n, this.size - start), out = new Int16Array(n * 2);
    out.set(this.data.subarray(start * 2, (start + first) * 2)); if (first < n) out.set(this.data.subarray(0, (n - first) * 2), first * 2);
    this.from += n; if (this.from >= this.to) this.from = this.to = -1;
    return out;
  }
}
