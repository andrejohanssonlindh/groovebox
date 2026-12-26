/* Factory sounds and the jam the box starts with. Values left out of a patch take the common ones. */
import { DEFAULTS } from '../audio/instruments/glod.js';
import { DEFAULTS as FOLD_DEFAULTS } from '../audio/instruments/fold.js';
import { DEFAULTS as POLY_DEFAULTS } from '../audio/instruments/poly.js';
import { DEFAULTS as VECK_DEFAULTS } from '../audio/instruments/veck.js';
import { SHAPE, SOUNDS } from '../audio/instruments/drums.js';
import { PAD_FIELDS, PADS } from '../audio/instruments/sampler.js';
import { blank, hit, SLOTS } from './patterns.js';
import { madeUpName } from './names.js';
import { makeId } from './sampling.js';

const { age, ...COMMON } = DEFAULTS; // age belongs to the whole box
// Oscillators as [on, octave, wave, tune, level]
const P = (name, oscillators, rest) => {
  const values = { ...COMMON, noise: 0, pink: 0, trk: .4, drv: .3, atk: .03, rel: 1, glide: 0, rate: .5, depth: 0, lwav: 0, lpit: 0, lflt: 0, mode: 1, vol: .7, gate: .55, ...rest };
  oscillators.forEach((o, i) => ['on', 'oct', 'wav', 'tun', 'lvl'].forEach((k, j) => { values[`o${i + 1}${k}`] = o[j]; }));
  return { name, values };
};
const GLOD = [
  P('Lingon bass',[[1,2,2,0,.8],[1,2,2,.12,.8],[1,1,3,-.1,.7]],{cut:.36,emp:.42,cont:.5,dec:.5,sus:.25,drv:.45}),
  P('Ember lead',[[1,2,2,0,.8],[1,2,1,-.14,.75],[1,3,2,.16,.45]],{cut:.6,emp:.3,cont:.28,dec:.62,sus:.65,glide:.36,rate:.74,depth:.12,lpit:1,drv:.5}),
  P('Three candles',[[1,2,1,0,.8],[1,2,1,.09,.8],[1,2,1,-.08,.8]],{mode:0,cut:.5,emp:.18,cont:.2,atk:.5,dec:.72,sus:.75,rate:.3,depth:.16,lflt:1}),
  P('Kvint',[[1,2,2,0,.75],[1,1,4,.1,.7],[1,2,2,-.1,.7]],{mode:3,cut:.5,emp:.35,cont:.35,dec:.55,sus:.4,drv:.4}),
  P('Frozen bell',[[1,3,0,0,.9],[1,4,0,.62,.8],[1,3,0,-.5,.5]],{mode:4,cut:.76,emp:.15,cont:.2,atk:0,dec:.72,sus:0,drv:.15}),
  P('Boiler room',[[1,1,2,0,.9],[1,1,3,.16,.9],[1,0,2,-.12,.9]],{cut:.33,emp:.55,cont:.42,dec:.42,sus:.3,drv:.85}),
  P('Wet boots',[[1,2,3,0,.8],[0,2,2,.1,.6],[1,1,3,0,.6]],{cut:.27,emp:.82,cont:.62,atk:0,dec:.36,sus:.08,rel:0,drv:.35,glide:.15}),
  P('Snowplough',[[1,2,2,0,.8],[1,2,2,.2,.8],[1,2,2,-.2,.8]],{mode:2,cut:.42,emp:.3,cont:.32,atk:.62,dec:.8,sus:.8,noise:.42,pink:1,rate:.16,depth:.3,lflt:1}),
  P('Tin whistle',[[1,3,0,0,.8],[0,2,0,0,0],[0,2,0,0,0]],{cut:.62,emp:.25,cont:.1,atk:.35,dec:.4,sus:.9,noise:.35,rate:.73,depth:.15,lpit:1,glide:.25,drv:.1}),
  P('Loose wire',[[1,2,4,0,.8],[1,2,5,.1,.7],[0,1,2,0,.6]],{cut:.4,emp:.75,cont:.2,dec:.6,sus:.6,lwav:3,rate:.72,depth:.6,lflt:1,drv:.5}),
  P('Attic organ',[[1,1,3,0,.7],[1,2,3,.06,.65],[1,3,3,-.05,.45]],{cut:.58,emp:.1,cont:0,atk:.12,dec:.3,sus:1,rel:0,drv:.25}),
  P('Bare panel',[[1,2,2,0,.8],[0,2,2,0,.8],[0,2,2,0,.8]],{cut:1,emp:0,cont:0,trk:0,dec:.5,sus:1,rel:0,drv:0})
];

// Kits as [tune, decay, tone, own, level] for each sound, in the order of SOUNDS
export const unshaped = () => Object.fromEntries(SOUNDS.flatMap(s => Object.entries(SHAPE).map(([f, v]) => [`${s}.${f}`, v])));
const kit = (name, rows) => ({ name, values: { ...unshaped(), ...Object.fromEntries(SOUNDS.flatMap((s, i) => ['tune', 'decay', 'tone', 'own', 'level'].map((f, j) => [`${s}.${f}`, rows[i][j]]))) } });
const mixed = (name, rows) => { const k = kit(name, rows.map(r => r.slice(1, 6))); SOUNDS.forEach((s, i) => { k.values[`${s}.kind`] = rows[i][0]; for (const f in rows[i][6]) k.values[`${s}.${f}`] = rows[i][6][f]; }); return k; };
const DRUMS = [
  kit('Cellar', [[.45, .5, .35, .55, .85], [.45, .45, .5, .5, .75], [.45, .45, .45, .5, .7], [.5, .45, .45, .45, .6], [.5, .5, .45, .45, .55], [.45, .5, .35, .45, .75], [.45, .5, .35, .45, .75], [.5, .4, .45, .4, .55]]),
  kit('Iron door', [[.6, .3, .75, .8, .85], [.6, .3, .75, .75, .75], [.6, .3, .75, .3, .7], [.75, .3, .8, .2, .6], [.75, .4, .8, .2, .5], [.6, .35, .7, .7, .75], [.6, .35, .7, .7, .75], [.7, .55, .7, .8, .6]]),
  kit('Wool', [[.3, .75, .1, .25, .9], [.3, .35, .15, .35, .75], [.3, .5, .15, .6, .7], [.3, .35, .1, .8, .6], [.35, .4, .1, .8, .5], [.3, .65, .1, .3, .75], [.35, .65, .1, .3, .75], [.25, .3, .15, .2, .5]]),
  kit('Matchbox', [[.8, .15, .6, .9, .8], [.85, .15, .6, .3, .75], [.8, .15, .6, .1, .7], [.9, .15, .7, .6, .6], [.9, .25, .7, .6, .5], [.85, .2, .5, .9, .75], [.95, .2, .5, .9, .7], [.9, .15, .6, .6, .55]]),
  kit('Snowfall', [[.35, .6, .15, .15, .85], [.55, .3, .25, .85, .65], [.55, .6, .3, .8, .6], [.65, .25, .3, .7, .5], [.6, .65, .3, .7, .45], [.4, .6, .15, .2, .7], [.5, .6, .15, .2, .7], [.85, .7, .3, .15, .4]]),
  kit('Shipyard', [[.4, .4, .9, 1, .85], [.35, .5, .85, .4, .75], [.3, .35, .8, .7, .7], [.3, .4, .7, 0, .6], [.3, .55, .7, 0, .5], [.25, .45, .85, .8, .75], [.3, .45, .85, .8, .75], [.3, .75, .85, 1, .55]]),
  kit('Kitchen', [[.7, .25, .35, .4, .85], [.95, .2, .4, .15, .7], [.95, .25, .5, 0, .65], [1, .1, .55, 1, .6], [1, .3, .55, 1, .5], [1, .25, .3, .6, .7], [1, .2, .4, .6, .7], [1, .35, .5, .35, .55]]),
  kit('Long hall', [[.4, .9, .3, .5, .8], [.4, .75, .45, .6, .7], [.4, .8, .4, .7, .65], [.45, .6, .4, .4, .55], [.4, .85, .4, .4, .5], [.35, .85, .3, .5, .7], [.4, .85, .3, .5, .7], [.4, .85, .4, .5, .5]]),
  // Kits that mix characters: [character, tune, decay, tone, own, level] and what shapes it
  mixed('Cable car', [[1, .5, .35, .4, .5, .85, { snap: .3 }], [1, .45, .45, .5, .6, .75], [1, .5, .4, .5, .4, .7], [0, .55, .35, .6, .4, .6], [2, .5, .4, .4, .3, .5], [3, .4, .4, .3, .3, .75], [3, .5, .35, .3, .3, .75], [1, .45, .35, .35, .4, .5]]),
  mixed('Log cabin', [[2, .4, .5, .5, .4, .85], [2, .4, .5, .4, .25, .75], [2, .5, .45, .5, .4, .7], [1, .5, .3, .4, .3, .65], [1, .5, .45, .4, .4, .55], [2, .4, .55, .4, .3, .75], [2, .55, .5, .4, .3, .75], [2, .5, .5, .4, .4, .6]]),
  mixed('Back room', [[0, .4, .45, .2, .35, .85, { snap: -.2 }], [3, .45, .45, .4, .5, .8], [2, .45, .35, .35, .3, .65], [3, .3, .3, .2, .1, .4, { filter: -.25 }], [1, .4, .5, .3, .2, .55], [1, .4, .5, .35, .4, .75], [1, .5, .45, .4, .4, .75], [3, .45, .4, .35, .3, .55]]),
  mixed('Foundry', [[3, .45, .45, .55, .7, .85], [1, .3, .55, .7, .8, .75, { hold: .25 }], [3, .35, .5, .6, .7, .7], [0, .4, .35, .75, .7, .6, { crush: .25 }], [2, .35, .45, .7, .6, .5], [2, .2, .7, .7, .8, .75, { snap: .4 }], [2, .35, .65, .7, .8, .75, { snap: .4 }], [1, .2, .5, .7, .9, .5]]),
  mixed('Pocket game', [[0, .55, .3, .4, .8, .8, { crush: .5 }], [1, .6, .3, .5, .8, .7, { crush: .55 }], [3, .6, .25, .6, .3, .65, { crush: .5 }], [3, .7, .3, .6, .1, .55], [3, .45, .45, .5, .5, .5], [3, .45, .3, .7, .5, .7, { crush: .35 }], [3, .65, .3, .7, .5, .7, { crush: .35 }], [2, .7, .4, .5, .6, .55, { crush: .4 }]]),
  mixed('Low tide', [[1, .35, .6, .15, .3, .85, { snap: -.25 }], [3, .35, .6, .3, .7, .75, { filter: -.2 }], [1, .4, .6, .3, .9, .65, { filter: -.2 }], [1, .4, .35, .3, .7, .6, { snap: -.3 }], [1, .35, .7, .3, .7, .5, { snap: -.5 }], [1, .3, .65, .2, .5, .75], [1, .4, .6, .2, .5, .75], [1, .35, .6, .15, .2, .45, { slide: -.1 }]])
];

const SAMPLER = [{ name: 'Pads', values: Object.fromEntries(Array.from({ length: PADS }, (_, i) => Object.entries(PAD_FIELDS).map(([f, v]) => [`pad${i + 1}.${f}`, v])).flat()) }];

const { age: _, ...POLY_COMMON } = POLY_DEFAULTS, V = (name, values) => ({ name, values: { ...POLY_COMMON, gate: .7, ...values } });
const POLY = [
  V('Church hall', { w1: 0, w2: 1, cut: .5, cont: .22, atk: .22, dec: .7, sus: .7, rel: .55, pwm: .4, chorus: 1 }),
  V('Woodpile', { w1: 1, w2: 0, tune2: .06, cut: .4, res: .25, cont: .5, fdec: .38, atk: 0, dec: .45, sus: .15, rel: .35, sub: .3, chorus: 1, spread: .7 }),
  V('Winter light', { w1: 0, w2: 0, oct2: 2, tune2: .15, mix: .35, cut: .48, cont: .15, atk: .62, dec: .8, sus: .85, rel: .72, lflt: .2, rate: .25, chorus: 3, thin: .35, spread: .9 }),
  V('Rubber boots', { w1: 1, w2: 1, oct2: 0, tune2: 0, cut: .36, res: .5, cont: .55, fdec: .3, atk: 0, dec: .35, sus: .05, rel: .25, pwm: 0, width: .7, chorus: 2 }),
  V('Reed organ', { w1: 1, w2: 1, oct2: 2, tune2: .03, width: .75, mix: .42, cut: .62, res: .05, cont: 0, trk: .3, atk: .12, dec: .3, sus: 1, rel: .15, pwm: .08, chorus: 2 }),
  V('Ice on the bay', { w1: 2, w2: 2, oct2: 2, tune2: .05, cut: .66, res: .1, cont: .25, fdec: .45, atk: 0, dec: .66, sus: 0, rel: .66, strum: .4, chorus: 1, spread: 1 }),
  V('Brass band', { w1: 0, w2: 0, tune2: .1, cut: .38, res: .12, cont: .5, fdec: .62, atk: .3, dec: .6, sus: .75, rel: .3, chorus: 0, lpit: .15, rate: .82 }),
  V('Ferry horn', { w1: 0, w2: 1, oct2: 0, tune2: .09, cut: .33, res: .35, cont: .3, fdec: .7, atk: .4, dec: .8, sus: .8, rel: .6, sub: .5, noise: .2, lflt: .3, rate: .3, chorus: 1 })
];

const { age: __, ...FOLD_COMMON } = FOLD_DEFAULTS, F = (name, values) => ({ name, values: { ...FOLD_COMMON, gate: .5, ...values } });
const FOLDS = [
  F('Tin roof', {}),
  F('Sheet bass', { ratio: 1, tune2: .1, bend2: .3, fold: .3, lean: .25, cont: .45, fdec: .4, tone: .55, body: .35, dec: .5, sus: .45, rel: .25, shape: .4 }),
  F('Tram bell', { ratio: 5, bend2: .5, fold: .05, cont: .3, fdec: .62, tone: .85, body: .25, dec: .72, sus: 0, rel: .68 }),
  F('Bandsaw', { ratio: 1, tune2: .2, bend2: .6, fold: .6, lean: .3, cont: .2, tone: .72, body: .15, atk: .1, dec: .5, sus: .8, rel: .3, glide: .3, lpit: .12, rate: .82, shape: 1 }),
  F('Dripping tap', { ratio: 2, bend2: .1, fold: .12, cont: .25, fdec: .15, tone: .7, body: .85, dec: .3, sus: 0, rel: .3 }),
  F('Slow weld', { ratio: 3, bend2: .35, fold: .45, cont: .1, tone: .62, body: .1, atk: .5, dec: .7, sus: .85, rel: .6, lfold: .6, lbend: .3, rate: .2, noise: .15 }),
  F('Oil drum', { ratio: 6, bend2: .55, ring: .35, fold: .2, lean: .3, cont: .5, fdec: .3, tone: .6, body: .6, dec: .48, sus: 0, rel: .45, noise: .2 }),
  F('Fuse box', { ratio: 4, bend2: .4, ring: .8, fold: .55, cont: .55, fdec: .25, tone: .8, body: .3, dec: .4, sus: .1, rel: .2 }),
  F('Glass harp', { ratio: 3, bend2: .12, fold: .08, cont: .08, tone: .8, body: .2, atk: .45, dec: .7, sus: .8, rel: .62, lpit: .1, rate: .78 }),
  F('Rust', { ratio: 7, bend2: .7, mix: .4, fold: .7, lean: .5, cont: .4, tone: .66, body: .45, dec: .5, sus: .3, rel: .35, noise: .3 })
];

const { age: ___, ...VECK_COMMON } = VECK_DEFAULTS, W = (name, values) => ({ name, values: { ...VECK_COMMON, gate: .7, ...values } });
const VECK = [
  W('Paper lantern', {}),
  W('Long curtain', { wav: 1, fold: .42, crease: .1, pair: .9, beat: .28, tone: .62, atk: .62, dec: .8, sus: .85, rel: .72, cont: -.2, fdec: .75, lfold: .3, rate: .18, llean: .25, apart: .8, low: .15 }),
  W('Pleated bass', { vol: 0.82, one: 1, wav: 0, fold: .32, crease: .35, lean: .3, cont: .4, fdec: .4, tone: .58, pair: .5, beat: .4, core: .3, low: .55, atk: .02, dec: .5, sus: .5, rel: .22, glide: .12, apart: .12, gate: .55 }),
  W('Origami', { wav: 1, fold: .12, crease: 1, cont: .38, fdec: .32, tone: .74, pair: .3, beat: .45, atk: 0, dec: .5, sus: 0, rel: .45, apart: .55, core: .2, gate: .4 }),
  W('Reed bed', { wav: 3, fold: .28, crease: .15, lean: .35, cont: .12, fdec: .3, tone: .66, pair: .35, beat: .5, air: .32, atk: .22, dec: .4, sus: .9, rel: .3, lpit: .12, rate: .82, lfold: .12, apart: .25 }),
  W('Moth wings', { wav: 0, fold: .5, crease: 0, pair: 1, beat: .72, tone: .6, atk: .4, dec: .7, sus: .75, rel: .6, lfold: .25, rate: .4, apart: 1 }),
  W('Tall grass', { vol: 0.88, wav: 2, fold: .18, crease: .3, cont: -.35, fdec: .6, tone: .55, pair: .8, beat: .5, atk: .3, dec: .7, sus: .7, rel: .55, air: .18, llean: .5, rate: .25, apart: .9 }),
  W('Folding chair', { vol: 0.86, one: 1, wav: 2, fold: .4, crease: .7, again: .22, cont: .3, fdec: .35, tone: .62, pair: .7, beat: .55, low: .4, atk: .03, dec: .45, sus: .6, rel: .2, glide: .28, apart: .2, gate: .6 }),
  W('Shell', { vol: 0.76, wav: 0, fold: .22, crease: .05, again: .3, cont: .2, fdec: .7, tone: .68, pair: .5, beat: .3, core: .35, atk: .5, dec: .75, sus: .6, rel: .75, lfold: .2, rate: .22, apart: .7 }),
  W('Crumpled letter', { vol: 0.82, wav: 3, fold: .55, crease: .85, again: .5, lean: .5, cont: .25, fdec: .25, tone: .58, pair: .4, beat: .6, air: .25, atk: 0, dec: .38, sus: .2, rel: .3, apart: .6, gate: .45 })
];

export const FACTORY = { fold: FOLDS, poly: POLY, glod: GLOD, drums: DRUMS, sampler: SAMPLER, veck: VECK };

/* Written like a drum chart: one row per sound, x a hit, X an accent, o a hit that comes half the time */
function drums(bars, rows) {
  const p = blank(bars);
  for (const [sound, row] of Object.entries(rows)) [...row.replace(/\s/g, '')].forEach((c, i) => { if (c !== '.') p.steps[i].notes.push(hit(SOUNDS.indexOf(sound), c === 'X' ? 1 : 0, c === 'o' ? .5 : 1)); });
  return p;
}
/* Notes by step: [step, note or notes, length, accent] */
function notes(bars, list) {
  const p = blank(bars);
  for (const [at, n, length = 1, accent = 0] of list) for (let i = 0; i < length; i++) p.steps[at + i] = { tie: i ? 1 : 0, notes: [n].flat().map(x => hit(x, i ? 0 : accent)) };
  return p;
}
const fill = list => Array.from({ length: SLOTS }, (_, i) => list[i] || null);

function starterDrums() {
  return fill([
    drums(1, { kick: 'X... ..x. x... ....', snare: '.... X... .... X..o', closed: 'x.x. x.x. x.x. x.x.' }),
    drums(1, { kick: 'X... ..x. x..x ....', snare: '.... X..o .... X...', closed: 'xxx. xxx. xxx. xx..', open: '...x .... ...x ..x.', clap: '.... x... .... x...' }),
    drums(2, { kick: 'X..x ...x ..x. .... X..x ...x ..x. ..x.', snare: '.... X... .... X... .... X... .... X.xx', closed: 'x.xx x.xx x.xx x.xx x.xx x.xx x.xx x...', metal: '..x. .... .... .... ..x. .... ..o. ....', low: '.... .... .... .... .... .... .... .x.x' }),
    drums(1, { kick: 'X... .... .... ....', low: '.... ..x. ..x. ..x.', high: '.... x... x... x...', snare: '.... .... .... x.xX' })
  ]);
}
function starterGlod() {
  const a = notes(1, [[0, 45, 1, 1], [2, 45], [3, 57], [6, 48], [8, 45], [9, 45], [11, 52], [12, 55, 2], [14, 43]]);
  a.motion.cut = [.3, .32, .35, .38, .4, .42, .45, .48, .52, .56, .6, .64, .6, .52, .44, .36];
  const b = notes(2, [[0, 45, 3, 1], [4, 57], [6, 55], [8, 52, 2], [11, 48], [14, 45], [16, 41, 3, 1], [20, 53], [22, 52], [24, 48, 2], [27, 43], [28, 43, 3]]);
  const c = notes(1, [[0, 33, 6, 1], [8, 33], [10, 36, 3], [14, 31, 2]]);
  return fill([a, b, c]);
}
function starterFold() {
  return fill([notes(1, [[3, 69], [6, 72], [7, 69], [11, 76, 1, 1], [14, 67]]), notes(2, [[4, 69], [7, 72, 1, 1], [10, 76], [20, 77], [23, 76, 1, 1], [26, 72], [30, 67]]), notes(1, [[0, 81, 2, 1], [6, 79], [8, 76, 2]])]);
}
function starterPoly() {
  const am = [57, 60, 64, 67], f = [53, 57, 60, 64], g = [55, 59, 62], c = [55, 60, 64, 67], em = [52, 55, 59, 62];
  return fill([notes(2, [[0, am, 6], [6, am], [11, am, 3], [22, em], [27, g, 4]]), notes(2, [[0, am, 10], [14, am, 2, 1], [16, f, 8], [24, c, 6]]), notes(2, [[2, am], [5, am, 1, 1], [10, c], [13, g], [18, am], [21, am, 1, 1], [26, c], [29, em, 2]])]);
}
function starterVeck() {
  return fill([notes(2, [[0, [57, 64], 7], [8, [60, 67], 3], [12, 64, 2], [16, [53, 60], 7], [24, [55, 62], 4], [29, 67, 2]]), notes(2, [[0, 45, 3, 1], [4, 57], [6, 52, 2], [10, 45], [12, 48, 3], [16, 41, 3, 1], [20, 53], [22, 48, 2], [26, 43, 3], [30, 50]]), notes(1, [[0, [69, 76], 2], [3, 72], [6, [67, 74], 2], [10, 71], [13, 69, 2]])]);
}

/* Where every mix and effect knob starts. Measured so that the mix is as loud with effects as without. */
export const MIX_DEFAULTS = {
  drums: { level: .8, pan: .5, drive: 0, duck: 0, delay: 0, reverb: 0, glitch: 0, filter: 0, chorus: 0 }, // set for each drum on its own
  glod: { level: .8, pan: .5, drive: .25, duck: .35, delay: .4, reverb: .32, glitch: 0, filter: 0, chorus: 0 },
  fold: { level: .62, pan: .5, drive: .1, duck: .25, delay: .45, reverb: .35, glitch: 0, filter: 0, chorus: 0 },
  poly: { level: .8, pan: .5, drive: .1, duck: .45, delay: .2, reverb: .42, glitch: 0, filter: 0, chorus: 0 },
  sampler: { level: .8, pan: .5, drive: .15, duck: .2, delay: .15, reverb: .22, glitch: 0, filter: 0, chorus: 0 },
  veck: { level: .68, pan: .5, drive: .05, duck: .35, delay: .28, reverb: .38, glitch: 0, filter: 0, chorus: 0 }
};
/* Each drum's own way through the mix. It stays when another kit is chosen, unless the kit was saved with its own. */
export const PIPES = ['pan', 'drive', 'delay', 'reverb', 'duck'];
export const pipesOf = (one = {}) => Object.fromEntries(SOUNDS.flatMap(s => PIPES.filter(f => s !== 'kick' || f !== 'duck').map(f => [`${s}.${f}`, one[f] ?? (f === 'pan' ? .5 : f === 'drive' ? .25 : f === 'reverb' ? s === 'kick' ? .08 : .24 : 0)])));
export const defaultsFor = type => ({ ...FACTORY[type][0].values, ...(type === 'drums' && pipesOf()) });
export const EFFECT_DEFAULTS = {
  'delay.way': 0, 'delay.time': 2, 'delay.free': .5, 'delay.repeats': .45, 'delay.tone': .5, 'delay.wobble': .3, 'delay.thin': 1 / 3, 'delay.width': 1, 'delay.dirt': 0, 'delay.room': 0, 'delay.duck': 0,
  'reverb.type': 0, 'reverb.decay': .45, 'reverb.tone': .5, 'reverb.wait': 0, 'reverb.thin': 0, 'reverb.width': 1, 'reverb.duck': 0,
  'glitch.mode': 0, 'glitch.often': .5, 'glitch.lasts': 1 / 6, 'glitch.piece': .4, 'glitch.pitch': 0, 'glitch.echo': 0,
  'drive.kind': 0, 'drive.tone': 0, 'duck.from': 0, 'duck.length': .4, 'duck.stay': 0, 'duck.wet': 0,
  'filter.type': 0, 'filter.cut': .65, 'filter.res': .3, 'filter.cont': 0, 'filter.time': .4, 'filter.trk': 0,
  'chorus.kind': 0, 'chorus.rate': .45, 'chorus.depth': .5, 'chorus.back': 0, 'chorus.width': 1, 'chorus.bass': 0,
  glue: .45, 'glue.bite': .5, 'glue.rest': .5, 'glue.bass': .25, tape: .35, 'tape.soft': .5, 'tape.body': 0, 'tape.wow': 0
};

/* A sampler track also says which sound is on each pad: { id, name } or null */
export const noSamples = () => Array(PADS).fill(null);

export const MOST_TRACKS = 8;
const GROOVES = { drums: starterDrums, glod: starterGlod, fold: starterFold, poly: starterPoly, veck: starterVeck };
export const hasGroove = type => type in GROOVES;
/* A track with nothing written on it, or with `written` variations of its starter groove, from number `first` on.
   Its id follows it through every change of order; its colour is a number from 0 to 7. */
export function makeTrack(type, colour = 0, written = 0, first = 0) {
  const all = hasGroove(type) ? GROOVES[type]().filter(Boolean) : [], from = all.length ? first % all.length : 0;
  return { id: makeId(), type, colour, patch: defaultsFor(type), patchName: FACTORY[type][0].name, lfos: [], ...MIX_DEFAULTS[type], muted: false, solo: false, slot: 0, variations: fill(all.slice(from, from + written)), ...(chordAtFirst(type) && { chord: chordAtFirst(type) }), ...(type === 'sampler' && { samples: noSamples() }) };
}

/* What one finger plays on a new track, on the instruments that can play chords, Plåt only through the arp. Kör is made for them; the others start with notes. */
const FIRST_CHORD = { poly: 'triad', veck: 'single', glod: 'single', fold: 'single', sampler: 'single' };
export const chordAtFirst = type => FIRST_CHORD[type];
/* The arp of a track, which has none of its own until it is first used. pad: the one it is for, on a sampler */
export const ARP_AT_FIRST = { on: false, way: 'up', speed: 2, octaves: 2 };

/* An empty jam, or the example with one of each instrument. at: when it was last changed */
export function newProject(starter = false) {
  return { version: 11, id: makeId(), name: starter ? 'Example' : madeUpName(), at: Date.now(), bpm: 104, swing: .12, age: .4, when: 'bar', click: false, key: 9, scale: 'minor', lock: false, effects: { ...EFFECT_DEFAULTS },
    scenes: fill(starter ? [0, 1, 2].map(s => ({ pick: [s, s, s, s, 0], mutes: Array(5).fill(false) })) : []),
    tracks: starter ? ['drums', 'glod', 'fold', 'poly', 'sampler'].map((type, i) => makeTrack(type, i, SLOTS)) : [] };
}
