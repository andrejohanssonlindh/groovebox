/* Factory sounds and the jam the box starts with. Values left out of a patch take the common ones. */
import { DEFAULTS } from '../audio/instruments/glod.js';
import { SOUNDS } from '../audio/instruments/drums.js';
import { PAD_FIELDS, PADS } from '../audio/instruments/sampler.js';
import { blank, hit, SLOTS } from './patterns.js';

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
const kit = (name, rows) => ({ name, values: Object.fromEntries(SOUNDS.flatMap((s, i) => ['tune', 'decay', 'tone', 'own', 'level'].map((f, j) => [`${s}.${f}`, rows[i][j]]))) });
const DRUMS = [
  kit('Cellar', [[.45, .5, .35, .55, .85], [.45, .45, .5, .5, .75], [.45, .45, .45, .5, .7], [.5, .45, .45, .45, .6], [.5, .5, .45, .45, .55], [.45, .5, .35, .45, .75], [.45, .5, .35, .45, .75], [.5, .4, .45, .4, .55]]),
  kit('Iron door', [[.6, .3, .75, .8, .85], [.6, .3, .75, .75, .75], [.6, .3, .75, .3, .7], [.75, .3, .8, .2, .6], [.75, .4, .8, .2, .5], [.6, .35, .7, .7, .75], [.6, .35, .7, .7, .75], [.7, .55, .7, .8, .6]]),
  kit('Wool', [[.3, .75, .1, .25, .9], [.3, .35, .15, .35, .75], [.3, .5, .15, .6, .7], [.3, .35, .1, .8, .6], [.35, .4, .1, .8, .5], [.3, .65, .1, .3, .75], [.35, .65, .1, .3, .75], [.25, .3, .15, .2, .5]]),
  kit('Matchbox', [[.8, .15, .6, .9, .8], [.85, .15, .6, .3, .75], [.8, .15, .6, .1, .7], [.9, .15, .7, .6, .6], [.9, .25, .7, .6, .5], [.85, .2, .5, .9, .75], [.95, .2, .5, .9, .7], [.9, .15, .6, .6, .55]])
];

const SAMPLER = [{ name: 'Pads', values: Object.fromEntries(Array.from({ length: PADS }, (_, i) => Object.entries(PAD_FIELDS).map(([f, v]) => [`pad${i + 1}.${f}`, v])).flat()) }];

export const FACTORY = { glod: GLOD, drums: DRUMS, sampler: SAMPLER };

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

/* Where every mix and effect knob starts. Measured so that the mix is as loud with effects as without. */
export const MIX_DEFAULTS = {
  drums: { level: .8, pan: .5, drive: .25, duck: 0, delay: 0, reverb: .22 },
  glod: { level: .8, pan: .5, drive: .25, duck: .35, delay: .4, reverb: .32 },
  sampler: { level: .8, pan: .5, drive: .15, duck: .2, delay: .15, reverb: .22 }
};
export const EFFECT_DEFAULTS = {
  'delay.time': 2, 'delay.repeats': .45, 'delay.tone': .5, 'delay.wobble': .3,
  'reverb.type': 0, 'reverb.decay': .45, 'reverb.tone': .5, glue: .45, tape: .35
};

/* A sampler track also says which sound is on each pad: { id, name } or null */
export const noSamples = () => Array(PADS).fill(null);

export function newProject(starter = false) {
  const track = (type, variations) => ({ type, patch: { ...FACTORY[type][0].values }, patchName: FACTORY[type][0].name, ...MIX_DEFAULTS[type], muted: false, solo: false, slot: 0, variations });
  return { version: 4, bpm: 104, swing: .12, age: .4, when: 'bar', click: false, effects: { ...EFFECT_DEFAULTS }, scenes: fill(starter ? [0, 1, 2].map(s => ({ pick: [s, s, 0], mutes: [false, false, false] })) : []), tracks: [track('drums', starter ? starterDrums() : fill([])), track('glod', starter ? starterGlod() : fill([])), { ...track('sampler', fill([])), samples: noSamples() }] };
}
