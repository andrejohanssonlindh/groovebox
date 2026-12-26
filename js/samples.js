/* The recorded sounds themselves. Each is saved once, when it is made, and never changed: trimming and tuning belong to the pad. */
import { table } from './database.js';

const saved = table('hard-samples', 'samples'), loaded = new Map();
export const sampleOf = id => loaded.get(id) || null;

/* Loads what a jam needs */
export async function loadSamples(ids) { await Promise.all(ids.map(async id => { if (loaded.has(id)) return; const s = await saved.get(id); if (s) loaded.set(id, s); })); }
/* Forgets sounds that no jam uses any more. Called once, before undo has any history. */
export async function tidySamples(needed) { const all = new Set(needed); for (const k of await saved.keys()) if (!all.has(k)) await saved.remove(k); }
/* Resolves to false if the phone could not store it */
export async function storeSample(id, sample) { try { await saved.put(id, sample); return true; } catch { return false; } }
/* The same, and usable at once */
export function addSample(id, sample) { loaded.set(id, sample); return storeSample(id, sample); }
/* For a file: also a sound of a jam that is not open, which is not held on to */
export const readSample = async id => loaded.get(id) || await saved.get(id) || null;
