/* Cutting a sample out of what the box has kept. Pure functions, tested in Node. Places are in frames. */
export const LENGTHS = [[1, '1 beat'], [4, '1 bar'], [8, '2 bars'], [16, '4 bars'], [32, '8 bars']];
export const LONGEST_CUT = 60; // seconds, as long as a pad can hold
/* What other gear takes, looked up in December 2026: a Syntakt from OS 1.40 on, and a K.O. II from OS 2.5 on */
export const SYNTAKT = { rate: 48000, seconds: 5 }, KO = { mono: 40, stereo: 20 };

/* Runs of beats that follow each other without a break. lines: where bars begin and where the music broke off, as the recorder tells; the last bar of a run counts as far as it got. */
export function beatRuns(lines, total, rate, bpm) {
  const runs = [], usual = 240 / bpm * rate; let run = null, bar = usual;
  lines.forEach(({ at, end }, k) => {
    if (end) { run = null; return; } if (!run) { runs.push(run = []); bar = usual; }
    const next = lines[k + 1], whole = next && !next.end, limit = next ? next.at : total; if (whole) bar = next.at - at;
    for (let b = 0; b < (whole ? 4 : 5); b++) { const x = Math.round(at + b * bar / 4); if (x <= limit + 32) run.push(Math.min(x, total)); }
  });
  return runs.filter(r => r.length > 1);
}
/* The part of so many beats that starts nearest to `wanted`, as [from, to], or null when nothing that long was played in one go */
export function partOf(runs, beats, wanted) {
  let best = null; for (const r of runs) for (let k = 0; k + beats < r.length; k++) if (!best || Math.abs(r[k] - wanted) < Math.abs(best[0] - wanted)) best = [r[k], r[k + beats]];
  return best;
}

/* One value between frames, for changing the rate: a windowed sinc, so that high tones stay clean */
function between(x, at, open) {
  const REACH = 24, i = Math.floor(at); let sum = 0, all = 0;
  for (let k = i - REACH + 1; k <= i + REACH; k++) { const d = at - k, p = Math.PI * d * open, w = (d ? Math.sin(p) / p : 1) * (.5 + .5 * Math.cos(Math.PI * d / REACH)); all += w; if (k >= 0 && k < x.length) sum += x[k] * w; }
  return sum / all;
}
/* A part of { rate, channels, data } as a sound of its own. The ends are eased so that they do not click, the start only by a hair, so that a drum keeps its attack.
   mono: both sides in one. rate: to change to. loud: as loud as it can be. */
export function cutOut(source, from, to, { mono = false, rate = source.rate, loud = false } = {}) {
  const { channels: had, data } = source, n = Math.max(1, Math.min(to, data.length / had) - from), channels = mono ? 1 : had, sides = [];
  for (let c = 0; c < channels; c++) {
    let x = new Float32Array(n); for (let i = 0; i < n; i++) { const k = (from + i) * had; x[i] = mono && had === 2 ? (data[k] + data[k + 1]) / 2 : data[k + c]; }
    if (rate !== source.rate) { const step = source.rate / rate, y = new Float32Array(Math.max(1, Math.floor(n / step))), open = Math.min(1, 1 / step); for (let i = 0; i < y.length; i++) y[i] = between(x, i * step, open); x = y; }
    sides.push(x);
  }
  const long = sides[0].length, up = Math.min(long >> 1, Math.round(rate * .0005)), down = Math.min(long >> 1, Math.round(rate * .003)); let peak = 0;
  for (const x of sides) { for (let i = 0; i < up; i++) x[i] *= i / up; for (let i = 0; i < down; i++) x[long - 1 - i] *= i / down; for (const v of x) { const a = Math.abs(v); if (a > peak) peak = a; } }
  const gain = loud && peak > 0 ? Math.min(16, .94 * 32767 / peak) : 1, out = new Int16Array(long * channels);
  sides.forEach((x, c) => { for (let i = 0; i < long; i++) out[i * channels + c] = Math.max(-32767, Math.min(32767, Math.round(x[i] * gain))); });
  return { rate, channels, data: out };
}
