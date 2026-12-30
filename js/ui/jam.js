/* Jam: the whole box at a glance. One row for each track that has been added, scenes above, effects to hold below. */
import * as box from '../box.js';
import { isEmpty, LETTERS } from '../patterns.js';
import { makePicker } from './add.js';
import { h, pressed, tapOrHold } from './dom.js';
import { makeStrip } from './strip.js';
import { editSheet, trackSheet } from './track.js';
import { makeVariations } from './variations.js';

export function makeJam(openSheet, go) {
  const { tracks } = box.project();
  if (!tracks.length) return { el: h('div', { class: 'view first' }, h('h2', {}, 'What do you want to start with?'), makePicker(go), h('button', { type: 'button', class: 'quiet', onclick: () => box.newJam(true) }, 'Or open the example jam')), show() {}, update() {} };
  const rows = tracks.map((t, i) => {
    const sound = h('small'), name = h('button', { type: 'button', class: 'name', 'aria-label': `Open ${box.titleOf(i)}. Hold to swap, copy or remove it` }, h('b', {}, box.titleOf(i)), sound), mute = h('button', { type: 'button', class: 'mute' }), variations = makeVariations(i, () => openSheet(editSheet(i, openSheet)));
    tapOrHold(name, { tap: () => go(i), hold: () => openSheet(trackSheet(i, openSheet, go)), ms: 380 });
    tapOrHold(mute, { tap: () => box.toggleMute(i), hold: () => { box.toggleSolo(i); box.say(box.titleOf(i), box.track(i).solo ? 'Solo' : 'Solo off'); }, ms: 380 });
    return { el: h('section', { class: `block hue${t.colour}`, 'aria-label': box.titleOf(i) }, name, mute, variations.el), sound, mute, variations };
  });
  const scenes = box.project().scenes.map((_, n) => {
    const picks = h('small'), b = h('button', { type: 'button', class: 'scene' }, h('b', {}, String(n + 1)), picks); b.picks = picks;
    tapOrHold(b, { tap: () => box.launchScene(n), hold: () => openSheet(sceneSheet(n)) }); return b;
  });
  const free = () => box.project().scenes.findIndex(s => !s), keep = h('button', { type: 'button', class: 'more', onclick: () => box.storeScene(free()) }), sceneRow = h('div', { class: 'scenes', role: 'group', 'aria-label': 'Scenes' }, scenes, keep);
  const add = h('button', { type: 'button', class: 'more add', hidden: box.isFull(), onclick: () => go('add') }, '+ Add a track'), strip = makeStrip();
  const el = h('div', { class: 'view jam' }, sceneRow, h('div', { class: 'blocks' }, rows.map(r => r.el), add), strip.el);

  const showScenes = () => {
    const now = box.currentScene(), any = box.project().scenes.some(Boolean);
    sceneRow.hidden = !any && !box.project().tracks.some(t => t.variations.some(v => !isEmpty(v)));
    scenes.forEach((b, n) => {
      const s = box.project().scenes[n], waits = box.live.scene === n, text = s ? s.pick.map((p, i) => s.mutes[i] ? '–' : LETTERS[p]).join('') : ''; b.hidden = !s;
      if (b.picks.textContent !== text) b.picks.textContent = text;
      b.classList.toggle('on', n === now); b.classList.toggle('waits', waits); b.setAttribute('aria-label', `Scene ${n + 1}, ${text}${n === now ? ', playing' : waits ? ', queued' : ''}`);
    });
    keep.hidden = free() < 0 || now >= 0; keep.textContent = any ? '+ Scene' : '+ Keep what plays now as a scene';
  };
  const showMix = () => rows.forEach((r, i) => { const t = box.track(i); pressed(r.mute, t.muted); r.mute.textContent = t.solo ? 'Solo' : t.muted ? 'Muted' : 'Mute'; r.mute.setAttribute('aria-label', `Mute ${box.titleOf(i)}. Hold for solo`); r.mute.classList.toggle('solo', t.solo); r.el.classList.toggle('silent', !box.saved().audible(i)); });
  const showSounds = () => rows.forEach((r, i) => { const t = box.track(i); r.sound.textContent = t.samples ? '' : t.patchName; });
  const showTiles = () => rows.forEach(r => r.variations.show());
  return {
    el, hide: strip.letGo, show() { showTiles(); showMix(); showScenes(); showSounds(); },
    update(what) {
      if (what === 'step') { rows.forEach(r => r.variations.places()); showScenes(); }
      else if (what === 'slot' || what === 'variation' || what === 'jump') { showTiles(); showScenes(); }
      else if (what === 'mix') { showMix(); showScenes(); }
      else if (what === 'scene') showScenes();
      else if (what === 'patch') showSounds();
    }
  };
}

function sceneSheet(n) {
  const b = (label, act) => h('button', { type: 'button', onclick: () => { act(); document.dispatchEvent(new Event('close-sheet')); } }, label);
  return { el: h('div', { class: 'tools' }, h('h2', {}, `Scene ${n + 1}`), h('p', {}, 'A scene remembers which variation each track plays, and what is muted.'),
    h('div', { class: 'toolgrid' }, b('Store what plays now here', () => box.storeScene(n)), b('Copy all that plays into a new scene', box.branchAll), b('Remove this scene', () => box.clearScene(n)))) };
}
