/* Turning a capture or a jam into a file, and reading a jam back. */
import { CONTROLS, EFFECTS } from './controls.js';
import { FACTORY, newProject } from './patches.js';
import { SLOTS } from './patterns.js';
import { upgrade } from './upgrade.js';

/* 16-bit stereo WAV */
export function wav({ slices, rate }) {
  const bytes = slices.reduce((n, s) => n + s.byteLength, 0), v = new DataView(new ArrayBuffer(44)), text = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, bytes, true);
  return new Blob([v.buffer, ...slices], { type: 'audio/wav' });
}

export const backup = store => new Blob([JSON.stringify({ app: 'hard', kind: 'backup', project: store.project, userPatches: store.userPatches })], { type: 'application/json' });

const number = (v, low, high, other) => Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : other;
const fields = (given, model, limits) => Object.fromEntries(Object.entries(model).map(([k, d]) => { const c = limits(k); return [k, number(given?.[k], c?.low ?? 0, c?.high ?? 1, d)]; }));
const whole = (v, low, high, other) => Math.round(number(v, low, high, other));

function pattern(p, type) {
  if (!p || typeof p !== 'object') return null;
  const bars = [1, 2, 4].includes(p.bars) ? p.bars : 1, length = bars * 16, top = type === 'drums' ? 7 : 127;
  const steps = Array.from({ length }, (_, i) => {
    const s = p.steps?.[i], notes = Array.isArray(s?.notes) ? s.notes.slice(0, 8).filter(x => Number.isInteger(x?.n) && x.n >= 0 && x.n <= top).map(x => ({ n: x.n, a: x.a ? 1 : 0, c: number(x.c, 0, 1, 1), r: whole(x.r, 1, 4, 1) })) : [];
    return { tie: s?.tie ? 1 : 0, notes };
  });
  const motion = {};
  for (const [k, values] of Object.entries(p.motion || {})) { const c = Object.hasOwn(CONTROLS[type], k) && CONTROLS[type][k]; if (c && Array.isArray(values)) motion[k] = Array.from({ length }, (_, i) => Number.isFinite(values[i]) ? number(values[i], c.low, c.high, null) : null); }
  return { bars, steps, motion };
}
const patchOf = (given, type) => fields(given, FACTORY[type][0].values, k => CONTROLS[type][k]);
const name = v => String(v ?? 'Sound').slice(0, 24);

/* Reads a backup and rebuilds it from known parts only, so a damaged or strange file can never upset the box.
   Returns { project, userPatches }, or null if it is not a Härd backup. */
export function readBackup(text) {
  let file; try { file = JSON.parse(text); } catch { return null; }
  if (file?.app !== 'hard' || file.kind !== 'backup') return null;
  let saved; try { saved = upgrade(file); } catch { return null; }
  if (!saved || !Array.isArray(saved.project.tracks)) return null;
  const g = saved.project, base = newProject();
  const project = {
    ...base, bpm: whole(g.bpm, 40, 220, base.bpm), swing: number(g.swing, 0, 1, 0), age: number(g.age, 0, 1, .4), when: ['now', 'beat', 'bar', 'end'].includes(g.when) ? g.when : 'bar', click: !!g.click,
    effects: fields(g.effects, base.effects, k => EFFECTS[k]),
    tracks: base.tracks.map(t => {
      const s = g.tracks.find(x => x?.type === t.type); if (!s) return t;
      const { level, pan, drive, duck, delay, reverb } = t;
      return { ...t, ...fields(s, { level, pan, drive, duck, delay, reverb }, () => null), patch: patchOf(s.patch, t.type), patchName: name(s.patchName), muted: !!s.muted, solo: !!s.solo, slot: whole(s.slot, 0, SLOTS - 1, 0), variations: t.variations.map((_, i) => pattern(s.variations?.[i], t.type)) };
    }),
    scenes: base.scenes.map((_, i) => { const s = g.scenes?.[i]; return s && Array.isArray(s.pick) ? { pick: base.tracks.map((_, k) => whole(s.pick[k], 0, SLOTS - 1, 0)), mutes: base.tracks.map((_, k) => !!s.mutes?.[k]) } : null; })
  };
  for (const k in EFFECTS) if (EFFECTS[k].kind === 'pick') project.effects[k] = Math.round(project.effects[k]);
  for (const t of project.tracks) for (const k in CONTROLS[t.type]) if (CONTROLS[t.type][k].kind !== 'knob') t.patch[k] = Math.round(t.patch[k]);
  const userPatches = (Array.isArray(saved.userPatches) ? saved.userPatches : []).filter(u => Object.hasOwn(FACTORY, u?.type ?? '')).map(u => ({ type: u.type, name: name(u.name), values: patchOf(u.values, u.type) }));
  return { project, userPatches };
}

const two = n => String(n).padStart(2, '0');
/* Plain letters only: some phones rename a file with an ä in it to "download" */
export function fileName(what, end, now = new Date()) { return `Hard ${what} ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}.${end}`; }
export function download(blob, filename) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
