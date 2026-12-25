/* The recorded sounds themselves. Each is saved once, when it is made, and never changed: trimming and tuning belong to the pad. */
import { table } from './database.js';

const saved = table('hard-samples', 'samples'), loaded = new Map();
export const sampleOf = id => loaded.get(id) || null;

/* Loads what the project needs and forgets sounds that nothing uses any more. Called once, before undo has any history. */
export async function loadSamples(ids, tidy) {
  await Promise.all(ids.map(async id => { const s = await saved.get(id); if (s) loaded.set(id, s); }));
  if (tidy) for (const k of await saved.keys()) if (!ids.includes(k)) await saved.remove(k);
}
/* Usable at once; resolves to false if the phone could not store it */
export async function addSample(id, sample) { loaded.set(id, sample); try { await saved.put(id, sample); return true; } catch { return false; } }
