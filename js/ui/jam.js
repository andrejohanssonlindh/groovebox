/* Jam: every variation of every track as a tile. Tap to queue, hold to borrow. Branch works on the track touched last. */
import * as box from '../box.js';
import { TRACKS } from '../controls.js';
import { isEmpty, LETTERS, SLOTS } from '../patterns.js';
import { choices, h, pressed, tapOrHold } from './dom.js';
import { drawMini } from './mini.js';
import { makeStrip } from './strip.js';

export function makeJam(openSheet, tracks) {
  const blocks = box.project().tracks.map((t, i) => {
    const state = h('small'), mute = h('button', { type: 'button', class: 'mute' }, h('b', {}, TRACKS[t.type].name), state); mute.state = state;
    tapOrHold(mute, { tap: () => { touch(i); box.toggleMute(i); }, hold: () => { touch(i); box.toggleSolo(i); box.say(TRACKS[t.type].name, box.track(i).solo ? 'Solo' : 'Solo off'); }, ms: 380 });
    const tiles = Array.from({ length: SLOTS }, (_, slot) => {
      const mini = h('canvas'), bar = h('i', { class: 'progress' }), tile = h('button', { class: 'tile', type: 'button' }, h('b', {}, LETTERS[slot]), mini, bar);
      Object.assign(tile, { mini, bar });
      tapOrHold(tile, {
        tap: () => { touch(i); box.queue(i, slot); if (!box.live.playing) box.say(TRACKS[t.type].name, LETTERS[slot]); },
        hold: () => { touch(i); if (slot !== box.slotOf(i)) { box.borrow(i, slot); box.say('Borrowing', LETTERS[slot]); } }, release: () => box.giveBack(i)
      });
      return tile;
    });
    const el = h('section', { class: 'block', 'aria-label': TRACKS[t.type].name }, mute, h('div', { class: 'tiles' }, tiles));
    return { el, tiles, mute };
  });
  const when = choices('When a variation takes over', [['now', 'Now'], ['beat', 'Beat'], ['bar', 'Bar'], ['end', 'End']], v => { box.setClock({ when: v }); box.say('Change on', { now: 'The next step', beat: 'The next beat', bar: 'The next bar', end: 'Pattern end' }[v]); });
  const scenes = box.project().scenes.map((_, n) => {
    const picks = h('small'), b = h('button', { type: 'button', class: 'scene' }, h('b', {}, String(n + 1)), picks); b.picks = picks;
    tapOrHold(b, { tap: () => { if (box.project().scenes[n]) box.launchScene(n); else box.storeScene(n); }, hold: () => { if (box.project().scenes[n]) openSheet(sceneSheet(n)); else box.storeScene(n); } });
    return b;
  });
  const which = h('b'), branch = h('button', { type: 'button', class: 'pick strong', onclick: () => box.branch(tracks.selected()) }, h('span', {}, 'Branch'), which);
  const touch = i => { if (i !== tracks.selected()) tracks.select(i); }, showChosen = () => { which.textContent = TRACKS[box.track(tracks.selected()).type].name; blocks.forEach((b, i) => b.el.classList.toggle('chosen', i === tracks.selected())); };
  const strip = makeStrip();
  const el = h('div', { class: 'view jam' }, h('div', { class: 'scenes', role: 'group', 'aria-label': 'Scenes' }, scenes), blocks.map(b => b.el), h('div', { class: 'when' }, when, branch, h('button', { type: 'button', class: 'pick strong', onclick: box.branchAll }, h('span', {}, 'Branch'), h('b', {}, 'All'))), strip.el);

  let drawn = [];
  const showTiles = () => blocks.forEach((b, i) => b.tiles.forEach((tile, slot) => {
    const p = box.track(i).variations[slot], on = box.live.slots[i] === slot, key = `${on} ${tile.mini.clientWidth} ${tile.mini.clientHeight}`, was = drawn[i * SLOTS + slot];
    if (was && was.p === p && was.key === key) return;
    drawn[i * SLOTS + slot] = { p, key };
    tile.classList.toggle('empty', isEmpty(p));
    const css = getComputedStyle(el); drawMini(tile.mini, p, box.track(i).type, css.getPropertyValue(on ? '--on-ember' : '--cobalt'));
  }));
  const showPlaces = () => blocks.forEach((b, i) => {
    const { slots, queued, steps, playing } = box.live, len = (box.patternOf(i)?.bars || 1) * 16;
    b.tiles.forEach((tile, slot) => {
      const on = slots[i] === slot, waits = queued[i] === slot;
      tile.classList.toggle('on', on); tile.classList.toggle('waits', waits);
      tile.setAttribute('aria-label', `${LETTERS[slot]}${tile.classList.contains('empty') ? ', empty' : ''}${on ? ', playing' : waits ? ', queued' : ''}`);
      if (on) tile.bar.style.transform = `scaleX(${playing ? (steps[i] + 1) / len : 0})`;
    });
  });
  const showScenes = () => {
    const now = box.currentScene();
    scenes.forEach((b, n) => {
      const s = box.project().scenes[n], waits = box.live.scene === n, text = s ? s.pick.map((p, i) => s.mutes[i] ? '–' : LETTERS[p]).join(' ') : '+';
      if (b.picks.textContent !== text) b.picks.textContent = text;
      b.classList.toggle('empty', !s); b.classList.toggle('on', n === now); b.classList.toggle('waits', waits);
      b.setAttribute('aria-label', s ? `Scene ${n + 1}, ${text}${n === now ? ', playing' : waits ? ', queued' : ''}` : `Store scene ${n + 1}`);
    });
  };
  const showMix = () => blocks.forEach((b, i) => { const t = box.track(i); pressed(b.mute, t.muted); b.mute.setAttribute('aria-label', `Mute ${TRACKS[t.type].name}`); b.mute.state.textContent = t.solo ? 'Solo' : t.muted ? 'Muted' : 'Mute'; b.mute.classList.toggle('solo', t.solo); b.el.classList.toggle('silent', !box.saved().audible(i)); });
  const all = () => { drawn = []; showChosen(); showTiles(); showPlaces(); showMix(); showScenes(); when.show(box.project().when); };
  return {
    el, show: all, chosen: showChosen, hide: strip.letGo,
    update(what) {
      if (what === 'step') { showPlaces(); showScenes(); }
      else if (what === 'slot' || what === 'variation') { showTiles(); showPlaces(); showScenes(); }
      else if (what === 'mix') { showMix(); showScenes(); }
      else if (what === 'scene') showScenes();
      else if (what === 'clock') when.show(box.project().when);
      else if (what === 'project') all();
    }
  };
}

function sceneSheet(n) {
  const close = () => document.dispatchEvent(new Event('close-sheet'));
  const el = h('div', { class: 'tools' }, h('h2', {}, `Scene ${n + 1}`), h('p', {}, 'A scene remembers which variation each track is on, and what is muted.'),
    h('div', { class: 'toolgrid two' }, h('button', { type: 'button', onclick: () => { box.storeScene(n); close(); } }, 'Store what plays now'), h('button', { type: 'button', onclick: () => { box.clearScene(n); close(); } }, 'Clear')));
  return { el };
}
