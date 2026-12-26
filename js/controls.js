/* Every control on every instrument: its label, range and how its value reads.
   kind: knob, pick (a few choices) or switch. */
import { attackTime, decayTime, lfoHz, tuneSemis } from '../audio/instruments/glod.js';
import { filterHz, holdTime, OWN, slideSemis, softTime, SOUNDS } from '../audio/instruments/drums.js';
import * as fold from '../audio/instruments/fold.js';
import { biteTime, restTime } from '../audio/effects/bus.js';
import { freeTime, thinHertz } from '../audio/effects/delay.js';
import { DRIVES } from '../audio/effects/drive.js';
import { DUCK_FROM, duckTime, stayTime } from '../audio/effects/duck.js';
import { CHORUSES, keepBelow, swayHertz } from '../audio/effects/chorus.js';
import { contourTime, FILTERS } from '../audio/effects/filter.js';
import { chanceOf, GLITCHES, lastsOf, sizeOf } from '../audio/effects/glitch.js';
import { thinRoom, waitTime } from '../audio/effects/reverb.js';
import * as poly from '../audio/instruments/poly.js';
import * as veck from '../audio/instruments/veck.js';
import * as sampler from '../audio/instruments/sampler.js';
import { DEEPEST, nesting, RATE, rootOf } from '../audio/lfo.js';
import { OWN as OWN_EFFECTS } from '../audio/own.js';
import { KEYS } from './harmony.js';
import { FIRST } from '../audio/waves.js';
import { waveName } from './waves.js';

export const percent = v => `${Math.round(v * 100)}%`;
const hertz = v => { const h = 16 * 2 ** (10 * v); return h < 1000 ? `${Math.round(h)} Hz` : `${(h / 1000).toFixed(1)} kHz`; };
const seconds = s => s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(1)} s`;
const tuning = v => { const s = tuneSemis(v), t = Math.abs(s) < .95 ? `${Math.round(s * 100)} ct` : `${s.toFixed(1)} st`; return (s > 0 ? '+' : '') + t.replace('-', '−'); };
export const centre = v => Math.abs(v - .5) < .02 ? 'Centre' : `${Math.round(Math.abs(v - .5) * 200)}% ${v < .5 ? 'left' : 'right'}`;
const knob = (label, read = percent, low = 0, high = 1) => ({ kind: 'knob', label, read, low, high });
const pick = (label, options) => ({ kind: 'pick', label, options, read: v => options[v], low: 0, high: options.length - 1 });
/* A choice of waves, with one step more for those from the wave designer, whose ids are values too */
export const wavePick = (label, options) => ({ ...pick(label, options), own: true, read: v => v >= FIRST ? waveName(v) : options[v] });
export const isWave = (type, name) => !!CONTROLS[type]?.[name]?.own;
const flip = label => ({ kind: 'switch', label, read: v => v ? 'On' : 'Off', low: 0, high: 1 });

const WAVES = ['Triangle', 'Shark fin', 'Saw', 'Square', 'Wide pulse', 'Slim pulse'];
const GLOD = {
  cut: knob('Cutoff', hertz), emp: knob('Emphasis'), cont: knob('Contour'), trk: knob('Key track'), drv: knob('Drive'),
  atk: knob('Attack', v => seconds(attackTime(v))), dec: knob('Decay', v => seconds(decayTime(v))), sus: knob('Sustain'), rel: flip('Release'), glide: knob('Glide'),
  rate: knob('Rate', v => `${lfoHz(v).toFixed(1)} Hz`), depth: knob('Depth'), lwav: wavePick('Wave', ['Triangle', 'Saw', 'Square', 'Random']), lpit: flip('To pitch'), lflt: flip('To filter'),
  noise: knob('Noise'), pink: flip('Pink noise'), mode: pick('Voices', ['Poly', 'Unison', 'Octave', 'Fifth', 'Ring', 'Poly ring']), gate: knob('Note length'), vol: knob('Volume')
};
for (const i of [1, 2, 3]) Object.assign(GLOD, {
  [`o${i}on`]: flip(`Oscillator ${i}`), [`o${i}oct`]: pick(`Osc ${i} octave`, ['32′', '16′', '8′', '4′', '2′', '1′']), [`o${i}wav`]: wavePick(`Osc ${i} wave`, WAVES),
  [`o${i}tun`]: knob(`Osc ${i} tune`, tuning, -1, 1), [`o${i}lvl`]: knob(`Osc ${i} level`)
});

export const SOUND_NAMES = { kick: 'Kick', snare: 'Snare', clap: 'Clap', closed: 'Closed hat', open: 'Open hat', low: 'Low tom', high: 'High tom', metal: 'Metal' };
const OWN_NAMES = { punch: 'Punch', wires: 'Wires', spread: 'Spread', grit: 'Grit', bend: 'Bend', clang: 'Clang' };
// The characters of each drum, in the order of drum-characters.js
const HATS = ['Tin', 'Sand', 'Glass', 'Static'], TOMS = ['Skin', 'Palm', 'Log', 'Zap'];
export const CHARACTER_NAMES = { kick: ['Round', 'Boom', 'Knock', 'Rough'], snare: ['Skin', 'Crack', 'Rim', 'Brush'], clap: ['Hands', 'Crowd', 'Fingers', 'Slap'], closed: HATS, open: HATS, low: TOMS, high: TOMS, metal: ['Plate', 'Bell', 'Block', 'Ride'] };
const DRUMS = {};
for (const s of SOUNDS) for (const [f, label, read] of [['tune', 'Tune'], ['decay', 'Decay'], ['tone', 'Tone'], ['own', OWN_NAMES[OWN[s]]], ['level', 'Level'], ['pan', 'Pan', centre], ['drive', 'Drive'], ['delay', 'Echo'], ['reverb', 'Reverb'], ['duck', 'Duck']])
  if (s !== 'kick' || f !== 'duck') DRUMS[`${s}.${f}`] = { ...knob(label, read), sound: SOUND_NAMES[s] }; // the kick is what the others make room for

for (const s of SOUNDS) for (const [f, c] of Object.entries({
  kind: pick('Character', CHARACTER_NAMES[s]),
  snap: knob('Snap', v => Math.abs(v) < .01 ? 'As it is' : v < 0 ? `Softer, ${seconds(softTime(v))}` : `Click ${percent(v)}`, -1, 1), hold: knob('Hold', v => v < .02 ? 'Off' : seconds(holdTime(v))),
  slide: knob('Slide', v => Math.abs(v) < .01 ? 'Off' : `From ${Math.abs(slideSemis(v)).toFixed(0)} st ${v < 0 ? 'below' : 'above'}`, -1, 1),
  filter: knob('Filter', v => Math.abs(v) < .01 ? 'Off' : `${v < 0 ? 'Below' : 'Above'} ${filterHz(v) < 1000 ? `${Math.round(filterHz(v))} Hz` : `${(filterHz(v) / 1000).toFixed(1)} kHz`}`, -1, 1), crush: knob('Crush', v => v < .01 ? 'Off' : percent(v))
})) DRUMS[`${s}.${f}`] = { ...c, sound: SOUND_NAMES[s] };

const around = h => h < 1000 ? `Below ${Math.round(h)} Hz` : `Below ${(h / 1000).toFixed(1)} kHz`, sizeText = n => n === 1 ? '1 step' : n === 2 ? '2 steps' : `${{ 125: '⅛', 167: '⅙', 250: '¼', 333: '⅓', 500: '½', 667: '⅔' }[Math.round(n * 1000)]} step`;
const of = (unit, control) => ({ ...control, unit });
export const EFFECTS = {
  // The order of delay.time is that of DELAY_STEPS; `order` is how the choices are shown
  'delay.way': pick('Time goes', ['With the beat', 'Free']), 'delay.time': { ...pick('Time', ['1 step', '2 steps', '3 steps', '1 beat', '6 steps', '2 beats', '½ step', '⅓ beat', '⅔ beat', '5 steps', '7 steps', '1 bar']), order: [6, 0, 7, 1, 8, 2, 3, 9, 4, 10, 5, 11] },
  'delay.free': of('Echo', knob('Time', v => seconds(freeTime(v)))), 'delay.repeats': of('Echo', knob('Repeats')), 'delay.tone': of('Echo', knob('Tone')), 'delay.wobble': of('Echo', knob('Wobble')),
  'delay.thin': of('Echo', knob('Thin out', v => around(thinHertz(v)))), 'delay.width': of('Echo', knob('Width')), 'delay.dirt': of('Echo', knob('Dirt')), 'delay.room': of('Echo', knob('Into reverb')), 'delay.duck': of('Echo', knob('Make way')),
  'reverb.type': pick('Kind', ['Plate', 'Spring']), 'reverb.decay': of('Reverb', knob('Length')), 'reverb.tone': of('Reverb', knob('Tone')),
  'reverb.wait': of('Reverb', knob('Starts after', v => v < .02 ? 'At once' : seconds(waitTime(v)))), 'reverb.thin': of('Reverb', knob('Thin out', v => v < .01 ? 'Off' : around(thinRoom(v)))), 'reverb.width': of('Reverb', knob('Width')), 'reverb.duck': of('Reverb', knob('Make way')),
  'glitch.mode': pick('Kind', GLITCHES), 'glitch.often': of('Glitch', knob('How often', v => v < .02 ? 'Never' : v > .99 ? 'All the time' : `${Math.max(1, Math.round(chanceOf(v) * 100))}% of steps`)), 'glitch.lasts': of('Glitch', knob('Lasts', v => { const n = lastsOf(v); return n === 16 ? '1 bar' : n === 4 ? '1 beat' : n === 8 ? '2 beats' : n === 1 ? '1 step' : `${n} steps`; })),
  'glitch.piece': of('Glitch', knob('Size', v => sizeText(sizeOf(v)))), 'glitch.pitch': of('Glitch', knob('Pitch', v => Math.abs(v) < .03 ? 'As it is' : `${v < 0 ? 'Down' : 'Up'} ${Math.abs(v * 12).toFixed(0)} st`, -1, 1)), 'glitch.echo': of('Glitch', knob('Into echo')),
  'drive.kind': pick('Kind', DRIVES), 'drive.tone': of('Drive', knob('Tone', v => Math.abs(v) < .02 ? 'As it is' : `${percent(Math.abs(v))} ${v < 0 ? 'darker' : 'brighter'}`, -1, 1)),
  'duck.from': pick('Follows', DUCK_FROM), 'duck.length': of('Duck', knob('Comes back in', v => seconds(duckTime(v) * 1.5))), 'duck.stay': of('Duck', knob('Stays down', v => v < .02 ? 'Not at all' : seconds(stayTime(v)))), 'duck.wet': of('Duck', knob('Echo, reverb')),
  'filter.type': pick('Kind', FILTERS), 'filter.cut': of('Filter', knob('Cutoff', hertz)), 'filter.res': of('Filter', knob('Resonance')), 'filter.cont': of('Filter', knob('Contour', v => Math.abs(v) < .01 ? 'Off' : `${v < 0 ? 'Shuts' : 'Opens'} ${percent(Math.abs(v))}`, -1, 1)), 'filter.time': of('Filter', knob('Contour time', v => seconds(contourTime(v)))), 'filter.trk': of('Filter', knob('Key track')),
  'chorus.kind': pick('Kind', CHORUSES), 'chorus.rate': of('Chorus', knob('Speed', v => { const f = swayHertz(v); return f < 1 ? `Every ${(1 / f).toFixed(1)} s` : `${f.toFixed(1)} Hz`; })), 'chorus.depth': of('Chorus', knob('Depth')), 'chorus.back': of('Chorus', knob('Feedback')), 'chorus.width': of('Chorus', knob('Width')), 'chorus.bass': of('Chorus', knob('Leave bass', v => v < .01 ? 'Off' : around(keepBelow(v)))),
  glue: knob('Glue'), 'glue.bite': of('Glue', knob('Takes hold in', v => seconds(biteTime(v)))), 'glue.rest': of('Glue', knob('Lets go in', v => seconds(restTime(v)))), 'glue.bass': of('Glue', knob('Heed bass')),
  tape: knob('Tape'), 'tape.soft': of('Tape', knob('Softness')), 'tape.body': of('Tape', knob('Body')), 'tape.wow': of('Tape', knob('Wow'))
};

const PAD = {
  start: knob('Start'), end: knob('End'), tune: knob('Tune', v => { const s = Math.round(v * 24); return `${s > 0 ? '+' : ''}${s} st`.replace('-', '−'); }, -1, 1), tone: knob('Tone'), decay: knob('Decay', v => v > .985 ? 'Whole sound' : percent(v)), level: knob('Level'),
  mode: pick('Plays', ['Once', 'While held', 'Looping']), back: flip('Backwards'),
  way: pick('Way of playing', ['Tape', 'Stretch', 'Grains']), fine: knob('Fine', v => `${v > 0 ? '+' : ''}${Math.round(v * 50)} ct`.replace('-', '−'), -1, 1),
  atk: knob('Attack', v => v < .005 ? 'At once' : seconds(sampler.attackTime(v))), rel: knob('Release', v => v < .005 ? 'At once' : seconds(sampler.releaseTime(v))), cut: pick('Cuts off', ['Nothing', 'Itself', 'Each other']),
  root: { kind: 'note', label: 'Its note', read: v => v ? noteName(Math.round(v)) : 'Found by itself', low: 0, high: 108 },
  pace: knob('Speed', v => percent(sampler.paceOf(v)), -1, 1), fit: pick('Lasts', ['As it is', '1 beat', '2 beats', '1 bar', '2 bars', '4 bars']),
  place: knob('Place'), travel: knob('Travel', v => sampler.travelOf(v) ? `${percent(sampler.travelOf(v))} of its speed` : 'Stands still'), size: knob('Size', v => seconds(sampler.grainTime(v))), dense: knob('Density', v => `${sampler.overlapOf(v).toFixed(1)} at a time`),
  scatter: knob('Scatter'), width: knob('Width'), sparkle: knob('Sparkle', v => v < .01 ? 'Off' : percent(v))
};
const SAMPLER = {};
for (let i = 1; i <= sampler.PADS; i++) for (const f in PAD) SAMPLER[`pad${i}.${f}`] = { ...PAD[f], sound: `Pad ${i}` };

const VOICE_WAVES = ['Saw', 'Pulse', 'Triangle'];
const POLY = {
  cut: knob('Cutoff', hertz), res: knob('Resonance'), cont: knob('Contour'), fdec: knob('Contour time', v => seconds(poly.decayTime(v))), trk: knob('Key track'),
  atk: knob('Attack', v => seconds(poly.attackTime(v))), dec: knob('Decay', v => seconds(poly.decayTime(v))), sus: knob('Sustain'), rel: knob('Release', v => seconds(poly.decayTime(v) * .8)), vol: knob('Volume'),
  w1: wavePick('Wave 1', VOICE_WAVES), w2: wavePick('Wave 2', VOICE_WAVES), oct2: pick('Octave 2', ['Down', 'Same', 'Up']), tune2: knob('Tune 2', v => { const s = poly.detune(v); return `${s > 0 ? '+' : ''}${Math.abs(s) < .95 ? `${Math.round(s * 100)} ct` : `${s.toFixed(1)} st`}`.replace('-', '−'); }, -1, 1), mix: knob('Balance', v => v < .03 ? 'Only 1' : v > .97 ? 'Only 2' : percent(v)),
  width: knob('Pulse width'), sub: knob('Low square'), noise: knob('Noise'), thin: knob('Thin out'),
  rate: knob('Rate', v => `${poly.lfoHz(v).toFixed(1)} Hz`), pwm: knob('To width'), lflt: knob('To filter'), lpit: knob('To pitch'),
  chorus: pick('Chorus', ['Off', 'Slow', 'Fast', 'Both']), spread: knob('Spread'), strum: knob('Strum', v => v < .02 ? 'Together' : `${Math.round(v * v * 120)} ms apart`), gate: knob('Note length')
};

const FOLD = {
  fold: knob('Fold'), lean: knob('Lean'), cont: knob('Contour'), fdec: knob('Contour time', v => seconds(fold.decayTime(v))), tone: knob('Tone', hertz), body: knob('Body'),
  atk: knob('Attack', v => seconds(fold.attackTime(v))), dec: knob('Decay', v => seconds(fold.decayTime(v))), sus: knob('Sustain'), rel: knob('Release', v => seconds(fold.decayTime(v) * .8)), glide: knob('Glide'), vol: knob('Volume'),
  wav: wavePick('Wave', ['Plain']), shape: knob('Shape', v => v < .02 ? 'As it is' : percent(v)), ratio: pick('Interval', ['Half', 'Same', '1½ times', 'Twice', '3 times', 'Bell', 'Gong', 'Glass']), tune2: knob('Tune 2', v => { const s = fold.detune(v); return `${s > 0 ? '+' : ''}${Math.round(s * 100)} ct`.replace('-', '−'); }, -1, 1), bend2: knob('Bend'), mix: knob('Mix in 2'), ring: knob('Ring'), noise: knob('Noise'),
  rate: knob('Rate', v => `${fold.lfoHz(v).toFixed(1)} Hz`), lfold: knob('To fold'), lbend: knob('To bend'), lpit: knob('To pitch'), gate: knob('Note length')
};

const VECK = {
  fold: knob('Fold'), crease: knob('Crease', v => v < .02 ? 'Soft' : v > .98 ? 'Sharp' : percent(v)), lean: knob('Lean'), again: knob('Fold again', v => v < .01 ? 'Off' : percent(v)), tone: knob('Tone', hertz),
  cont: knob('Contour', v => Math.abs(v) < .01 ? 'Off' : `${v < 0 ? 'Folds out' : 'Folds in'} ${percent(Math.abs(v))}`, -1, 1), fdec: knob('Contour time', v => seconds(veck.decayTime(v))),
  wav: wavePick('Wave', ['Sine', 'Triangle', 'Slope', 'Hump']), pair: knob('Second wave', v => v < .01 ? 'Off' : percent(v)), beat: knob('Beating', v => { const f = veck.beatHz(v); return f === 0 ? 'None' : f < 1 ? `Every ${(1 / f).toFixed(1)} s` : `${f.toFixed(1)} Hz`; }), core: knob('Unfolded'), low: knob('Low sine'), air: knob('Air'),
  atk: knob('Attack', v => seconds(veck.attackTime(v))), dec: knob('Decay', v => seconds(veck.decayTime(v))), sus: knob('Sustain'), rel: knob('Release', v => seconds(veck.decayTime(v) * .8)), glide: knob('Glide'),
  rate: knob('Rate', v => `${veck.lfoHz(v).toFixed(veck.lfoHz(v) < 1 ? 2 : 1)} Hz`), lfold: knob('To fold'), llean: knob('To lean'), lpit: knob('To pitch'), apart: knob('Apart'), one: pick('Voices', ['Four', 'One']), gate: knob('Note length'), vol: knob('Volume')
};

/* A track's own way through the mix. In LFOs and in steps these go by the names here; on the track itself without the "mix." */
export const MIX_CONTROLS = { 'mix.level': knob('Level'), 'mix.pan': knob('Pan', centre), 'mix.drive': knob('Drive'), 'mix.delay': knob('Echo'), 'mix.reverb': knob('Reverb'), 'mix.duck': knob('Duck', v => v < .02 ? 'Off' : `${percent(v)} down at each kick`), 'mix.glitch': knob('Glitch', v => v < .005 ? 'Off' : percent(v)), 'mix.filter': knob('Filter', v => v < .005 ? 'Off' : percent(v)), 'mix.chorus': knob('Chorus', v => v < .005 ? 'Off' : percent(v)) };
for (const k in MIX_CONTROLS) MIX_CONTROLS[k].sound = 'Track';

/* Effects a track has to itself have the same settings as the ones on Mix. In LFOs and in steps these go by "fx." and the name there. */
export const FX_CONTROLS = Object.fromEntries(Object.entries(EFFECTS).filter(([k]) => OWN_EFFECTS.includes(k.split('.')[0])).map(([k, c]) => [`fx.${k}`, c]));
export const settingsOf = unit => Object.keys(EFFECTS).filter(k => k.startsWith(`${unit}.`));
export const CONTROLS = { fold: FOLD, poly: POLY, glod: GLOD, drums: DRUMS, sampler: SAMPLER, veck: VECK };
/* What each kind of track is called, how many rows its steps have (none means notes on a keyboard), how many notes there are when each row has several, and how many notes fit in a step */
export const TRACKS = { drums: { name: 'Drums', rows: SOUNDS.length, most: 8 }, glod: { name: 'Glöd', rows: 0, most: 3 }, fold: { name: 'Plåt', rows: 0, most: 1 }, poly: { name: 'Kör', rows: 0, most: 4 }, sampler: { name: 'Sampler', rows: sampler.PADS, notes: sampler.NOTES, most: 8 }, veck: { name: 'Veck', rows: 0, most: 4 } };
/* How many notes one finger can play on each instrument. It depends on the sound: one with a single voice plays single notes, unless the arp takes a chord apart. */
const VOICES = { poly: () => 4, veck: p => p.one > .5 ? 1 : 4, fold: () => 1, sampler: () => 4, glod: p => [0, 5].includes(p.mode) ? p.o1on + p.o2on + p.o3on || 3 : 1 }, BY_ARP = 4; // Glöd: each oscillator takes a note
export const hasChords = type => type in VOICES;
export const voicesOf = ({ type, patch, arp }) => !hasChords(type) ? 1 : arp?.on ? BY_ARP : VOICES[type](patch);
/* How many notes fit in a step of this track. With the arp there is room for a chord on every synth. */
export const mostOf = ({ type, arp }) => arp?.on ? Math.max(BY_ARP, TRACKS[type].most) : TRACKS[type].most;
export const SOUND_KEYS = SOUNDS;
/* What the readout calls a control, with its sound where the label alone is not enough */
export const fullName = c => c.unit ? `${c.unit} ${c.label.toLowerCase()}` : c.sound ? `${c.sound} ${c.label.toLowerCase()}` : c.label;
export const controlOf = (type, name) => Object.hasOwn(CONTROLS[type], name) ? CONTROLS[type][name] : Object.hasOwn(MIX_CONTROLS, name) && (type !== 'drums' || ['mix.level', 'mix.pan', 'mix.glitch', 'mix.filter', 'mix.chorus'].includes(name)) ? MIX_CONTROLS[name] : Object.hasOwn(FX_CONTROLS, name) ? FX_CONTROLS[name] : null;
/* The beginning of the names of all knobs that belong to one drum or pad; empty on a synth */
export const groupOf = (type, sound) => type === 'drums' ? `${SOUND_KEYS[sound]}.` : type === 'sampler' ? `pad${sound + 1}.` : '';
/* What can be set for one step: everything about its sound and, unless it is a drum, the track's way through the mix */
export const canLock = (type, name) => { const c = controlOf(type, name); return !!c && c.kind !== 'note' && !(type === 'drums' && /^(mix|fx)\./.test(name)); };
/* What an LFO can move: every knob, the pitch, which has no knob of its own, and the speed and reach of another LFO. The effects of the whole box go by the type 'box'. */
const bend = sound => ({ ...knob('Pitch', v => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(Math.abs(v) < 9.95 ? 1 : 0)} st`, -24, 24), sound });
const PITCH = { glod: { pitch: bend() }, fold: { pitch: bend() }, poly: { pitch: bend() }, veck: { pitch: bend() }, drums: {}, sampler: {}, box: {} };
for (const s of SOUNDS) if (s !== 'clap') PITCH.drums[`${s}.pitch`] = bend(SOUND_NAMES[s]);
for (let i = 1; i <= sampler.PADS; i++) PITCH.sampler[`pad${i}.pitch`] = bend(`Pad ${i}`);
const LFO_SPEED = knob('Speed'), LFO_REACH = knob('Reach');
export function targetOf(type, name) {
  const root = rootOf(name), c = Object.hasOwn(PITCH[type], root) ? PITCH[type][root] : type !== 'box' ? controlOf(type, root) : Object.hasOwn(EFFECTS, root) ? EFFECTS[root] : null;
  if (root === name) return c; return c && nesting(name) <= DEEPEST && /^[^@]+(@(rate|depth))+$/.test(name) ? name.endsWith(RATE) ? LFO_SPEED : LFO_REACH : null;
}
export const canWave = (type, name) => { const c = targetOf(type, name); return !!c && (c === LFO_SPEED || c === LFO_REACH ? canWave(type, rootOf(name)) : c.kind === 'knob'); };
/* Whether an LFO can run at the speed of the note: only where there is one, on the synths */
export const canFollow = type => type !== 'box' && !TRACKS[type].rows;
export const waveNames = type => [...Object.keys(PITCH[type]), ...Object.keys(type === 'box' ? EFFECTS : CONTROLS[type])].filter(k => canWave(type, k));
/* The knobs that follow a wave so fast that it becomes a tone. All others are smoothed, and lose it above some 30 waves a second. */
export const isQuick = (type, name) => type !== 'box' && (/(^|\.)pitch$/.test(name) || name === 'mix.level' || name === 'mix.pan' || name === 'fx.filter.cut' || name === { glod: 'cut', poly: 'cut', fold: 'tone', veck: 'tone' }[type] || (type === 'sampler' && name.endsWith('.tone')));
/* The knob that makes a single hit or note louder or softer */
export const loudness = (type, sound) => TRACKS[type].rows ? `${groupOf(type, sound)}level` : 'vol';
export const canMove = c => c.kind === 'knob' && c.label !== 'Note length';

export const noteName = n => KEYS[n % 12] + (Math.floor(n / 12) - 1);

/* The name of a row in the step grid: a drum sound, or what is on a pad */
export const rowName = (track, row) => track.type === 'drums' ? SOUND_NAMES[SOUND_KEYS[row]] : track.samples[row]?.name || `Pad ${row + 1}`;
