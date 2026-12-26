/* Turning a capture or a jam into a file, and reading a jam back. */
import { MOST_LFOS, parentOf, SHAPES, TIMES } from '../audio/lfo.js';
import { canFollow, canLock, canWave, controlOf, CONTROLS, EFFECTS, settingsOf, TRACKS } from './controls.js';
import { WAYS } from '../audio/midi-out.js';
import { OWN } from '../audio/own.js';
import { ARP_AT_FIRST, defaultsFor, FACTORY, makeTrack, MOST_TRACKS, newProject } from './patches.js';
import { ARP_SPEEDS, ARPS } from '../audio/arp.js';
import { CHORDS, SCALES } from './harmony.js';
import { BARS, LONGEST as LONGEST_NOTE, SLOTS } from './patterns.js';
import { LONGEST } from './sampling.js';
import { upgrade } from './upgrade.js';
import { cleanWave, MOST_WAVES } from './waves.js';
import { FIRST } from '../audio/waves.js';

/* 16-bit stereo WAV */
export function wav({ slices, rate }) {
  const bytes = slices.reduce((n, s) => n + s.byteLength, 0), v = new DataView(new ArrayBuffer(44)), text = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, bytes, true);
  return new Blob([v.buffer, ...slices], { type: 'audio/wav' });
}

/* A backup is a line of text, the length of the description, the description itself as JSON, then the sounds one after another.
   Backups made before the sampler were only the JSON, and still open. */
const MARK = 'HARD-BACKUP\n';
export function backup(store, sampleOf) {
  const ids = [...new Set(store.project.tracks.flatMap(t => (t.samples || []).filter(Boolean).map(s => s.id)))].filter(id => sampleOf(id));
  const samples = ids.map(id => { const { rate, channels, data } = sampleOf(id); return { id, rate, channels, bytes: data.byteLength }; });
  const text = new TextEncoder().encode(JSON.stringify({ app: 'hard', kind: 'backup', project: store.project, userPatches: store.userPatches, waves: store.waves, samples })), size = new DataView(new ArrayBuffer(4)); size.setUint32(0, text.length, true);
  return new Blob([MARK, size.buffer, text, ...ids.map(id => sampleOf(id).data)], { type: 'application/octet-stream' });
}

function unpack(buffer) {
  const bytes = new Uint8Array(buffer), text = b => new TextDecoder().decode(b);
  if (text(bytes.subarray(0, MARK.length)) !== MARK) return { file: JSON.parse(text(bytes)), sounds: new Map() };
  const start = MARK.length + 4, size = new DataView(buffer).getUint32(MARK.length, true), file = JSON.parse(text(bytes.subarray(start, start + size))), sounds = new Map(); let at = start + size;
  for (const s of Array.isArray(file.samples) ? file.samples.slice(0, 64) : []) {
    const okay = /^[a-z0-9]{8,40}$/.test(s?.id) && [1, 2].includes(s.channels) && s.rate >= 4000 && s.rate <= 200000 && Number.isInteger(s.bytes) && s.bytes > 0 && s.bytes % (2 * s.channels) === 0 && at + s.bytes <= buffer.byteLength;
    if (!okay) break; // without a sound's length the ones after it cannot be found
    if (s.bytes <= (LONGEST + 1) * s.rate * s.channels * 2) sounds.set(s.id, { rate: s.rate, channels: s.channels, data: new Int16Array(buffer.slice(at, at + s.bytes)) });
    at += s.bytes;
  }
  return { file, sounds };
}

const number = (v, low, high, other) => Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : other;
const fields = (given, model, limits, waves) => Object.fromEntries(Object.entries(model).map(([k, d]) => { return [k, choice(given?.[k], limits(k), waves, d)]; }));
const whole = (v, low, high, other) => Math.round(number(v, low, high, other));
/* A designed wave counts when it came along in the file */
const choice = (v, c, waves, other) => c?.own && v >= FIRST ? waves.has(v) ? v : c.low : number(v, c?.low ?? 0, c?.high ?? 1, other);

function pattern(p, type, waves) {
  if (!p || typeof p !== 'object') return null;
  const bars = BARS.includes(p.bars) ? p.bars : 1, length = bars * 16, top = (TRACKS[type].notes || TRACKS[type].rows || 128) - 1;
  const steps = Array.from({ length }, (_, i) => {
    const s = p.steps?.[i], notes = Array.isArray(s?.notes) ? s.notes.slice(0, 8).filter(x => Number.isInteger(x?.n) && x.n >= 0 && x.n <= top).map(x => ({ n: x.n, a: x.a ? 1 : 0, c: number(x.c, 0, 1, 1), r: whole(x.r, 1, 4, 1), ...(whole(x.l, 1, LONGEST_NOTE, 1) > 1 && { l: whole(x.l, 1, LONGEST_NOTE, 1) }) })) : [];
    const k = {}; if (notes.length && s.k && typeof s.k === 'object') for (const [name, v] of Object.entries(s.k)) if (canLock(type, name) && Number.isFinite(v)) { const c = controlOf(type, name), x = choice(v, c, waves, 0); k[name] = c.kind === 'knob' ? x : Math.round(x); }
    return { tie: s?.tie ? 1 : 0, notes, ...(Object.keys(k).length && { k }) };
  });
  const motion = {};
  for (const [k, values] of Object.entries(p.motion || {})) { const c = Object.hasOwn(CONTROLS[type], k) && CONTROLS[type][k]; if (c && Array.isArray(values)) motion[k] = Array.from({ length }, (_, i) => Number.isFinite(values[i]) ? number(values[i], c.low, c.high, null) : null); }
  return { bars, steps, motion };
}
const patchOf = (given, type, waves) => fields(given, defaultsFor(type), k => CONTROLS[type][k], waves);
const lfosOf = (given, type, waves) => (Array.isArray(given) ? given : []).filter((l, i, all) => typeof l?.to === 'string' && canWave(type, l.to) && all.findIndex(x => x?.to === l.to) === i).slice(0, MOST_LFOS)
  .filter((l, i, all) => { for (let up = parentOf(l.to); up; up = parentOf(up)) if (!all.some(x => x.to === up)) return false; return true; }) // one that moves an LFO goes with it
  .map(l => ({ to: l.to, shape: l.shape >= FIRST ? waves.has(l.shape) ? l.shape : 0 : whole(l.shape, 0, SHAPES.length - 1, 0), rate: number(l.rate, 0, 1, .5), ...(TIMES.includes(l.times) && { times: l.times }), depth: number(l.depth, 0, 1, 0), sync: !!l.sync, again: !!l.again, ...(l.key && canFollow(type) && { key: true }) }));
/* The effects a track has to itself, and their settings, as far as it ever had them */
function ownOf(s, shared, base) {
  const own = OWN.filter(u => Array.isArray(s.own) && s.own.includes(u)), fx = {}; for (const u of OWN) if (own.includes(u) || settingsOf(u).some(k => Number.isFinite(s.fx?.[k]))) for (const k of settingsOf(u)) { const { low, high, kind } = EFFECTS[k], v = number(s.fx?.[k], low, high, number(shared?.[k], low, high, base[k])); fx[k] = kind === 'knob' ? v : Math.round(v); }
  return Object.keys(fx).length ? { own, fx } : {};
}
const name = v => String(v ?? 'Sound').slice(0, 24);

/* Reads a backup and rebuilds it from known parts only, so a damaged or strange file can never upset the box.
   Returns { project, userPatches, waves, sounds }, or null if it is not a Härd backup. */
export function readBackup(buffer) {
  let file, sounds; try { ({ file, sounds } = unpack(buffer)); } catch { return null; }
  if (file?.app !== 'hard' || file.kind !== 'backup') return null;
  let saved; try { saved = upgrade(file); } catch { return null; }
  if (!saved || !Array.isArray(saved.project.tracks)) return null;
  const waves = (Array.isArray(saved.waves) ? saved.waves : []).map(cleanWave).filter((w, i, all) => w?.id && all.findIndex(x => x?.id === w.id) === i).slice(0, MOST_WAVES * 2), ids = new Set(waves.map(w => w.id));
  const g = saved.project, base = newProject();
  const places = g.tracks.map((t, k) => Object.hasOwn(FACTORY, String(t?.type)) ? k : -1).filter(k => k >= 0).slice(0, MOST_TRACKS), given = places.map(k => g.tracks[k]);
  const project = {
    ...base, bpm: whole(g.bpm, 40, 220, base.bpm), swing: number(g.swing, 0, 1, 0), age: number(g.age, 0, 1, .4), when: ['now', 'beat', 'bar', 'end'].includes(g.when) ? g.when : 'bar', click: !!g.click,
    key: whole(g.key, 0, 11, 9), scale: Object.hasOwn(SCALES, String(g.scale)) ? g.scale : 'minor', lock: !!g.lock,
    effects: fields(g.effects, base.effects, k => EFFECTS[k]), ...(Array.isArray(g.lfos) && g.lfos.length && { lfos: lfosOf(g.lfos, 'box', ids) }),
    tracks: given.map((s, n) => {
      const t = makeTrack(s.type, n), { level, pan, drive, duck, delay, reverb, glitch, filter, chorus } = t;
      return { ...t, ...fields(s, { level, pan, drive, duck, delay, reverb, glitch, filter, chorus }, () => null), colour: whole(s.colour, 0, MOST_TRACKS - 1, n), id: /^[a-z0-9]{8,40}$/.test(s.id) && given.findIndex(x => x.id === s.id) === n ? s.id : t.id,
        patch: patchOf(s.patch, t.type, ids), patchName: name(s.patchName), lfos: lfosOf(s.lfos, t.type, ids), muted: !!s.muted, solo: !!s.solo, slot: whole(s.slot, 0, SLOTS - 1, 0), variations: t.variations.map((_, i) => pattern(s.variations?.[i], t.type, ids)),
        ...ownOf(s, g.effects, base.effects),
        ...(s.midi && { midi: { channel: whole(s.midi.channel, 0, 16, 0), way: WAYS.includes(s.midi.way) ? s.midi.way : 'standard', here: s.midi.here !== false, ...(s.midi.to && { to: String(s.midi.to).slice(0, 80) }) } }),
        ...(t.chord && { chord: Object.hasOwn(CHORDS, String(s.chord)) ? s.chord : t.chord }),
        ...(t.chord && s.arp && { arp: { on: !!s.arp.on, way: ARPS.includes(s.arp.way) ? s.arp.way : ARP_AT_FIRST.way, speed: whole(s.arp.speed, 0, ARP_SPEEDS.length - 1, ARP_AT_FIRST.speed), octaves: whole(s.arp.octaves, 1, 4, ARP_AT_FIRST.octaves), ...(t.samples && { pad: whole(s.arp.pad, 0, t.samples.length - 1, 0) }) } }),
        ...(t.samples && { samples: t.samples.map((_, i) => { const x = s.samples?.[i]; return x && sounds.has(x.id) ? { id: x.id, name: name(x.name) } : null; }) }) };
    }),
    scenes: base.scenes.map((_, i) => { const s = g.scenes?.[i]; return s && Array.isArray(s.pick) ? { pick: places.map(k => whole(s.pick[k], 0, SLOTS - 1, 0)), mutes: places.map(k => !!s.mutes?.[k]) } : null; })
  };
  for (const k in EFFECTS) if (EFFECTS[k].kind !== 'knob') project.effects[k] = Math.round(project.effects[k]);
  for (const t of project.tracks) for (const k in CONTROLS[t.type]) if (CONTROLS[t.type][k].kind !== 'knob') t.patch[k] = Math.round(t.patch[k]);
  const userPatches = (Array.isArray(saved.userPatches) ? saved.userPatches : []).filter(u => Object.hasOwn(FACTORY, u?.type ?? '')).map(u => ({ type: u.type, name: name(u.name), values: patchOf(u.values, u.type, ids), ...(Array.isArray(u.lfos) && { lfos: lfosOf(u.lfos, u.type, ids) }) }));
  return { project, userPatches, waves, sounds };
}

const two = n => String(n).padStart(2, '0');
/* Plain letters only: some phones rename a file with an ä in it to "download" */
export function fileName(what, end, now = new Date()) { return `Hard ${what} ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}.${end}`; }
/* Where the page itself may not start a download, as in the version for trying out, the surrounding app is asked to save the file */
const around = globalThis.claude?.use?.('downloads').catch(() => null);
export async function download(blob, filename) {
  const app = around && await Promise.race([around, new Promise(r => setTimeout(r, 4000, null))]);
  if (app) { try { await app.save({ filename, data: blob }); return true; } catch { return false; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
