/* The project and its history. Nothing here knows about the screen or the audio.
   Listeners get (kind, track, slot): 'variation', 'scene', 'patch', 'lfos', 'pads', 'mix', 'effects', 'clock', 'jump', 'patches', 'waves', 'name', 'tracks' (some were added, removed or swapped) or 'project'. */
import { newProject } from './patches.js';

const HISTORY = 200, MERGE_MS = 1500;
const SAME_JAM = ['project', 'patches', 'waves', 'jump', 'name']; // these do not count as a change to what is in the jam

export class Store {
  constructor(project = newProject(true), userPatches = [], waves = []) {
    this.project = project; this.userPatches = userPatches; this.waves = waves; // sounds and designed waves belong to the phone, not to one jam
    this.past = []; this.future = []; this.listeners = []; this.dirty = false;
  }
  on(fn) { this.listeners.push(fn); }
  emit(kind, track, slot) { this.dirty = true; if (!SAME_JAM.includes(kind)) this.project.at = Date.now(); for (const fn of this.listeners) fn(kind, track, slot); }

  /* items: [{ kind, track, slot, value }]. Changes with the same merge name in quick succession undo as one. */
  change(label, items, merge = null) {
    const now = Date.now(), last = this.past.at(-1), before = items.map(i => ({ ...i, value: this.read(i) }));
    this.future = [];
    if (merge && last?.merge === merge && now - last.at < MERGE_MS) {
      for (const b of before) if (!last.before.some(x => x.kind === b.kind && x.track === b.track && x.slot === b.slot)) last.before.push(b);
      last.at = now;
    } else { this.past.push({ label, before, merge, at: now }); if (this.past.length > HISTORY) this.past.shift(); }
    items.forEach(i => this.write(i));
  }
  read(i) {
    const p = this.project, t = p.tracks[i.track];
    return i.kind === 'waves' ? this.waves : i.kind === 'project' ? p : i.kind === 'tracks' ? { tracks: p.tracks, scenes: p.scenes } : i.kind === 'variation' ? t.variations[i.slot] : i.kind === 'patch' ? { values: t.patch, name: t.patchName } : i.kind === 'lfos' ? (t ? t.lfos : p.lfos || []) : i.kind === 'pads' ? { samples: t.samples, patch: t.patch } : i.kind === 'scene' ? p.scenes[i.slot] : t.slot;
  }
  write(i) {
    const t = this.project.tracks[i.track];
    if (i.kind === 'waves') this.waves = i.value;
    else if (i.kind === 'scene') this.project.scenes[i.slot] = i.value;
    else if (i.kind === 'project') this.project = i.value;
    else if (i.kind === 'tracks') Object.assign(this.project, i.value);
    else if (i.kind === 'variation') t.variations[i.slot] = i.value;
    else if (i.kind === 'patch') { t.patch = i.value.values; t.patchName = i.value.name; }
    else if (i.kind === 'lfos') (t || this.project).lfos = i.value; // without a track: those on the effects
    else if (i.kind === 'pads') { t.samples = i.value.samples; t.patch = i.value.patch; }
    else t.slot = i.value;
    this.emit(i.kind, i.track, i.slot);
  }
  step(from, to) {
    const h = from.pop(); if (!h) return null;
    to.push({ ...h, merge: null, before: h.before.map(i => ({ ...i, value: this.read(i) })) });
    h.before.forEach(i => this.write(i));
    if (this.past.length) this.past.at(-1).merge = null;
    return h.label;
  }
  undo() { return this.step(this.past, this.future); }
  redo() { return this.step(this.future, this.past); }

  // Settings that are easy to put back by hand are not part of undo
  setMix(track, values) { Object.assign(this.project.tracks[track], values); this.emit('mix', track); }
  setEffects(values) { Object.assign(this.project.effects, values); this.emit('effects'); }
  setName(name) { this.project.name = name; this.emit('name'); }
  setClock(values) { Object.assign(this.project, values); this.emit('clock'); }
  audible(i) { const T = this.project.tracks; return !T[i].muted && (!T.some(t => t.solo) || T[i].solo); }

  savePatch(track, name) {
    const t = this.project.tracks[track];
    this.userPatches = [...this.userPatches.filter(u => !(u.type === t.type && u.name === name)), { type: t.type, name, values: { ...t.patch }, ...(t.lfos.length && { lfos: t.lfos }) }];
    t.patchName = name; this.emit('patches', track);
  }
  /* Sounds from a backup join the ones here; a sound with the same name keeps this phone's version */
  addPatches(list) { this.userPatches = [...this.userPatches, ...list.filter(n => !this.userPatches.some(u => u.type === n.type && u.name === n.name))]; this.emit('patches', 0); }
  addWaves(list) { this.waves = [...this.waves, ...list]; this.emit('waves'); }
  deletePatch(patch) { this.userPatches = this.userPatches.filter(u => u !== patch); this.emit('patches', 0); }
}
