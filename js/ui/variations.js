/* The variations of one track, as many as there are, and a + for the next one. Used on Jam and on the track's own page.
   Tap to queue, hold to borrow. Holding the one that plays opens what can be done to it. */
import * as box from '../box.js';
import { isEmpty, LETTERS, SLOTS } from '../patterns.js';
import { h, tapOrHold } from './dom.js';
import { drawMini } from './mini.js';

export function makeVariations(i, edit) {
  const tiles = Array.from({ length: SLOTS }, (_, slot) => {
    const mini = h('canvas'), bar = h('i', { class: 'progress' }), tile = h('button', { class: 'tile', type: 'button' }, h('b', {}, LETTERS[slot]), mini, bar); Object.assign(tile, { mini, bar });
    tapOrHold(tile, {
      tap: () => { box.queue(i, slot); if (!box.live.playing) box.say(box.titleOf(i), LETTERS[slot]); },
      hold: () => { if (slot === box.slotOf(i)) return edit(); box.borrow(i, slot); box.say('Borrowing', LETTERS[slot]); }, release: () => box.giveBack(i)
    });
    return tile;
  });
  const more = h('button', { type: 'button', class: 'more', 'aria-label': 'Copy this variation to a new one. Hold for an empty one' }, '+');
  tapOrHold(more, { tap: () => box.branch(i), hold: () => box.startEmpty(i), ms: 380 });
  const el = h('div', { class: 'tiles', role: 'group', 'aria-label': 'Variations' }, tiles, more);
  const drawn = []; let slot = -1;
  const places = () => {
    const { slots, queued, steps, playing } = box.live, len = (box.patternOf(i)?.bars || 1) * 16;
    tiles.forEach((tile, s) => {
      const on = slots[i] === s, waits = queued[i] === s; tile.classList.toggle('on', on); tile.classList.toggle('waits', waits);
      if (on) tile.bar.style.transform = `scaleX(${playing ? (steps[i] + 1) / len : 0})`;
    });
    if (slot !== slots[i]) { slot = slots[i]; const t = tiles[slot]; if (t.offsetLeft < el.scrollLeft || t.offsetLeft + t.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = t.offsetLeft - 60; }
  };
  const show = () => {
    const { variations, type } = box.track(i), now = box.slotOf(i), css = getComputedStyle(el); let used = 0;
    tiles.forEach((tile, s) => { const p = variations[s], empty = isEmpty(p); tile.hidden = empty && s !== now && box.live.queued[i] !== s; if (!tile.hidden) used++; tile.classList.toggle('empty', empty); tile.setAttribute('aria-label', `Variation ${LETTERS[s]}${empty ? ', empty' : ''}${s === now ? ', playing' : ''}`); });
    more.hidden = isEmpty(variations[now]) || used === SLOTS;
    tiles.forEach((tile, s) => {
      if (tile.hidden) return; const p = variations[s], on = s === now, key = `${on} ${tile.mini.clientWidth} ${tile.mini.clientHeight}`; if (drawn[s]?.p === p && drawn[s].key === key) return;
      drawn[s] = { p, key }; drawMini(tile.mini, p, type, css.getPropertyValue(on ? '--on-ember' : '--lit'));
    });
    places();
  };
  return { el, show, places };
}
