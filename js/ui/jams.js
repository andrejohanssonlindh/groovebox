/* The jams on this phone: open, name, copy, remove, and take them in and out as files. The music plays on through all of it. */
import * as box from '../box.js';
import { backup, backupAll, download, fileName, plain, readBackup } from '../files.js';
import { aboutOf, keepJam, listJams, putBackJam, readJam, removeJam, renameJam, soundsOf, wavesOf } from '../jams.js';
import { cleanName, LONGEST_NAME, nextName } from '../names.js';
import { addSample, loadSamples, readSample, storeSample } from '../samples.js';
import { makeId } from '../sampling.js';
import { h } from './dom.js';

const close = () => document.dispatchEvent(new Event('close-sheet')), isOpen = id => box.project().id === id;
/* One thing at a time: a second tap while a jam is on its way does nothing */
let busy = false, refresh = () => {};
const alone = (what, fn) => async (...a) => { if (busy) return; busy = true; try { return await fn(...a); } catch { box.say(what, 'Try again'); } finally { busy = false; } };

const load = async id => isOpen(id) ? { project: box.project(), waves: wavesOf(box.project(), box.waves()) } : await readJam(id);
/* The open jam as it is now, and the others as they were left */
async function everyJam() { const all = await listJams(); return [aboutOf(box.project()), ...all.filter(a => !isOpen(a.id))]; }
const inUse = async () => (await everyJam()).filter(a => !a.removed), namesInUse = async () => (await inUse()).map(a => a.name);

async function bringIn(id) {
  const got = await readJam(id); if (!got) return box.say('Cannot open it', 'Made with a newer Härd');
  await loadSamples(soundsOf(got.project)); box.openProject(got.project, got.waves); close(); box.say(got.project.name, 'Undo goes back');
}
const openJam = alone('Could not open it', bringIn);
const copyJam = alone('Could not copy it', async id => {
  const got = await load(id); if (!got) return box.say('Cannot copy it', 'Made with a newer Härd'); const project = { ...structuredClone(got.project), id: makeId(), name: nextName(got.project.name, await namesInUse()) };
  box.say(await keepJam(project, got.waves) ? 'Copied' : 'Not saved', project.name);
});
const saved = ok => box.say(ok ? 'Saved to Downloads' : 'Not saved', 'Keep the file somewhere safe');
const exportJam = alone('Could not export it', async id => {
  const got = await load(id); if (!got) return box.say('Cannot export it', 'Made with a newer Härd');
  saved(await download(await backup({ ...got, userPatches: [] }, readSample), fileName(plain(got.project.name), 'hard')));
});
const exportAll = alone('Could not export them', async () => {
  box.say('Exporting', 'All jams'); const jams = []; for (const a of await inUse()) { const got = await load(a.id); if (got?.project.tracks.length) jams.push(got); }
  if (!jams.length) return box.say('Nothing to export', 'Every jam is empty');
  saved(await download(await backupAll({ jams, userPatches: box.saved().userPatches, waves: box.waves() }, readSample), fileName('all jams', 'hard')));
});

/* A file never replaces anything: a jam that is here already stays as it is, and one that was changed since comes in beside it */
export const importFile = alone('Could not open it', async file => {
  const read = await readBackup(file, file.name.replace(/^Hard /, '').replace(/( \(\d+\))?\.\w+$/, ''));
  if (!read) return box.say('Could not open it', 'Not a Härd file'); if (read.newer) return box.say('Made with a newer Härd', 'Update this one first');
  const one = read.jams.length === 1, here = await everyJam(); let stored = true, added = 0, last = null;
  for (const [id, sound] of read.sounds) if (!await (one ? addSample : storeSample)(id, await sound())) stored = false;
  for (const { project, waves } of read.jams) {
    const mine = here.find(a => a.id === project.id); last = project.id;
    if (mine?.at === project.at) { if (mine.removed) { await putBackJam(mine.id); added++; } continue; }
    if (mine) { project.id = last = makeId(); project.name = nextName(project.name, here.map(a => a.name)); }
    here.push(aboutOf(project)); if (!await keepJam(project, waves)) stored = false; added++;
  }
  box.joinSounds(read.userPatches, read.waves); refresh();
  if (one && !isOpen(last)) await bringIn(last);
  if (!stored) box.say('The phone is out of space', 'Not everything was saved'); else if (!one || !added) box.say(added ? `${added} jam${added > 1 ? 's' : ''} added` : 'Already here', read.some ? 'Some need a newer Härd' : '');
});
const picker = h('input', { type: 'file', hidden: true, 'aria-label': 'Härd file' }); document.body.append(picker);
picker.onchange = () => { const file = picker.files[0]; picker.value = ''; if (file) importFile(file); };

const when = at => { const d = new Date(at), now = new Date(), time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === now.toDateString() ? `Today ${time}` : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) }); };
const about = a => !a.colours.length ? 'Empty' : `${a.bpm} bpm, ${when(a.at)}`;
const button = (label, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, label);

export function jamsSheet(openSheet) {
  const list = h('div', { class: 'jams' }), gone = h('div', { class: 'jams' }), removed = h('h3', { hidden: true }, 'Removed. They stay here for a month'); let turn = 0;
  const row = a => h('div', { class: 'jamrow' },
    h('button', { type: 'button', class: 'jamname', 'aria-current': isOpen(a.id) ? 'true' : 'false', onclick: () => isOpen(a.id) ? openSheet(oneSheet(a, openSheet)) : openJam(a.id) },
      h('b', {}, a.name), h('small', {}, h('span', { class: 'lamps' }, a.colours.map(c => h('i', { class: `hue${c}` }))), isOpen(a.id) ? 'Open now' : about(a))),
    button('⋯', () => openSheet(oneSheet(a, openSheet)), { class: 'dots3', 'aria-label': `Name, copy, export or remove ${a.name}` }));
  const back = a => h('div', { class: 'jamrow' }, h('p', { class: 'jamname' }, h('b', {}, a.name), h('small', {}, about(a))), button('Put back', async () => { await putBackJam(a.id).catch(() => {}); show(); }));
  async function show() {
    const mine = ++turn; let all; try { all = await everyJam(); } catch { return list.replaceChildren(h('p', {}, 'The phone did not give the saved jams back. Close Härd and open it again.')); }
    if (mine !== turn) return; const away = all.filter(a => a.removed);
    list.replaceChildren(...all.filter(a => !a.removed).map(row)); gone.replaceChildren(...away.map(back)); removed.hidden = !away.length;
  }
  const fresh = (example, name) => () => { box.newJam(example); close(); box.say(name, 'The old one is under Jams'); };
  const el = h('div', { class: 'tools' }, h('h2', {}, 'Jams'), h('p', {}, 'Every jam is saved by itself while you play. Tap one to open it.'),
    h('div', { class: 'toolgrid' }, button('New', fresh(false, 'New jam')), button('Example', fresh(true, 'Example jam')), button('Import', () => picker.click())), list, removed, gone,
    button('Export all jams in one file', exportAll));
  refresh = show; show(); return { el, show, close() { refresh = () => {}; } };
}

function oneSheet(a, openSheet) {
  const all = () => openSheet(jamsSheet(openSheet)), input = h('input', { type: 'text', maxlength: LONGEST_NAME, 'aria-label': 'Name of the jam', autocomplete: 'off', value: a.name });
  const rename = alone('Could not rename it', async () => { const name = cleanName(input.value); if (!name) return; if (isOpen(a.id)) box.setName(name); else await renameJam(a.id, name); box.say('Renamed', name); all(); });
  input.onkeydown = e => { if (e.key === 'Enter') rename(); };
  const remove = alone('Could not remove it', async () => { if (isOpen(a.id)) box.newJam(); await removeJam(a.id); box.say(`${a.name} removed`, 'Put it back from Jams'); all(); });
  return { el: h('div', { class: 'tools' }, h('h2', {}, a.name), h('div', { class: 'save' }, input, button('Rename', rename, { class: 'strong' })),
    h('div', { class: 'toolgrid two' }, isOpen(a.id) ? null : button('Open', () => openJam(a.id)), button('Copy', async () => { await copyJam(a.id); all(); }), button('Export', () => exportJam(a.id)), a.colours.length ? button('Remove', remove) : null, button('All jams', all))) };
}
