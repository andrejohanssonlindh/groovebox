/* Cutting a sample out of the last minutes: choose how long, drag it into place, hear it alone, then use it here or on other gear.
   It works on a copy taken when it opens, so the jam plays on and nothing in it changes. */
import * as box from '../box.js';
import { FIT_BEATS } from '../../audio/instruments/sampler.js';
import { beatRuns, cutOut, KO, LENGTHS, LONGEST_CUT, partOf, SYNTAKT } from '../cutting.js';
import { download, fileName, wav } from '../files.js';
import { choices, h } from './dom.js';
import { drawSound } from './wave.js';

const NEAR = 40, CLOSE = .15; // pixels from an edge that take hold of it; seconds shown on each side of an edge
let taking = Promise.resolve(), taken = 0, lastLength = '4'; // the length is remembered while the app is open

/* { i, pad } when it is for that pad; go(i) opens a track, when it is not */
export function cutter({ i = -1, pad = -1, go = null }) {
  const el = h('div', { class: 'tools cutter' }, h('h2', {}, 'Cut a sample'), h('p', { role: 'status' }, 'Taking it from the box'));
  let gone = false, stop = () => {}, redraw = () => {};
  taking = taking.then(() => gone ? null : box.captureMix(0)); taking.then(got => { // one at a time, also when it is opened again at once
    if (gone) return; if (!got || got.seconds < .1) { el.lastChild.textContent = 'Nothing to cut yet. Play something first.'; return; }
    const data = new Int16Array(got.slices.reduce((n, s) => n + s.length, 0)); let at = 0; for (const s of got.slices) { data.set(s, at); at += s.length; }
    ({ stop, redraw } = build({ rate: got.rate, channels: 2, data }, got)); redraw();
  });

  function build(source, { lines, bpm }) {
    const { rate } = source, total = source.data.length / 2, id = `cut ${++taken}`, runs = beatRuns(lines, total, rate, bpm), most = LONGEST_CUT * rate, least = Math.round(rate * .02);
    const fitting = LENGTHS.filter(([beats]) => partOf(runs, beats, total));
    let length = fitting.some(([b]) => `${b}` === lastLength) ? lastLength : `${fitting.at(-1)?.[0] ?? 'free'}`;
    let part = length === 'free' ? [Math.max(0, total - 2 * rate), total] : partOf(runs, +length, total), near = 'all', view = [0, 1], on = null, since = 0, frame = 0;

    const tape = h('div', { class: 'wave tape', role: 'img', 'aria-label': 'Everything that was kept' }), tapeArt = h('canvas'), mark = h('b'); tape.append(tapeArt, mark);
    const wave = h('div', { class: 'wave', role: 'img', 'aria-label': 'The part that is cut' }), art = h('canvas'), first = h('i'), last = h('i'), head = h('u', { hidden: true }); wave.append(art, first, last, head);
    const says = h('p', { class: 'about', role: 'status' }), hear = h('button', { type: 'button', class: 'main', onclick: () => on ? silence() : listen() }, 'Listen');
    const look = () => {
      const [a, b] = part, room = CLOSE * rate, side = Math.max((b - a) * .15, rate * .02), low = near === 'start' ? a - room : near === 'end' ? b - room : a - side, high = near === 'start' ? a + room : near === 'end' ? b + room : b + side;
      view = [Math.max(0, low) / total, Math.min(total, high) / total];
    };
    const seconds = () => (part[1] - part[0]) / rate, where = x => `${(x / rate).toFixed(near === 'all' ? 2 : 3)} s`;
    const lengths = choices('How long', [...LENGTHS, ['free', 'Free']], v => {
      if (v !== 'free') { const p = partOf(runs, +v, part[0]); if (!p) return box.say('Not that much yet', 'Play a little longer'); part = p; near = 'all'; }
      length = lastLength = `${v}`; look(); show(); again();
    });
    const nears = choices('Show', [['all', 'All of it'], ['start', 'Its start'], ['end', 'Its end']], v => { near = v; look(); show(); });

    /* Dragging works as on a pad: whatever is nearest moves as far as the finger moves. A length in bars goes from beat to beat. */
    let finger = null, grip = '', fromX = 0, was = part;
    const move = e => {
      const by = (e.clientX - fromX) / wave.clientWidth * (view[1] - view[0]) * total, [a, b] = was, edge = v => Math.round(v);
      if (length !== 'free') part = partOf(runs, +length, a - by) || part; // the sound follows the finger, under an opening that stays
      else if (grip === 'start') part = [edge(Math.max(0, b - most, Math.min(b - least, a + by))), b];
      else if (grip === 'end') part = [a, edge(Math.min(total, a + most, Math.max(a + least, b + by)))];
      else { const d = edge(Math.max(-a, Math.min(total - b, by))); part = [a + d, b + d]; }
      if (length !== 'free') look(); show(); box.say(grip === 'end' ? 'Ends at' : 'Starts at', where(part[grip === 'end' ? 1 : 0]));
    };
    wave.onpointerdown = e => {
      if (finger !== null) return; const r = wave.getBoundingClientRect(), x = e.clientX - r.left, px = v => (v / total - view[0]) / (view[1] - view[0]) * r.width, a = Math.abs(x - px(part[0])), b = Math.abs(x - px(part[1]));
      grip = length !== 'free' ? 'part' : near !== 'all' ? near : Math.min(a, b) > NEAR && x > px(part[0]) && x < px(part[1]) ? 'part' : a <= b ? 'start' : 'end';
      finger = e.pointerId; fromX = e.clientX; was = part; wave.setPointerCapture(finger); wave.classList.add('held');
    };
    wave.onpointermove = e => { if (e.pointerId === finger) move(e); };
    /* Along the whole tape the part goes to where the finger is */
    const jump = e => { const r = tape.getBoundingClientRect(), long = part[1] - part[0], a = Math.round(Math.max(0, Math.min(total - long, (e.clientX - r.left) / r.width * total - long / 2))); part = length === 'free' ? [a, a + long] : partOf(runs, +length, a) || part; look(); show(); box.say('Starts at', where(part[0])); };
    tape.onpointerdown = e => { if (finger !== null) return; finger = e.pointerId; tape.setPointerCapture(finger); tape.classList.add('held'); jump(e); };
    tape.onpointermove = e => { if (e.pointerId === finger) jump(e); };
    for (const x of [wave, tape]) x.onpointerup = x.onpointercancel = e => { if (e.pointerId !== finger) return; finger = null; x.classList.remove('held'); look(); show(); again(); };

    /* Heard on its own. The jam runs on underneath and comes back when this stops. */
    const follow = () => { frame = 0; if (!on) return; const t = (performance.now() - since) / 1000, at = part[0] + (on === 'loop' ? t % seconds() : t) * rate, x = (at / total - view[0]) / (view[1] - view[0]); head.hidden = t < 0 || x < 0 || x > 1; head.style.left = `${x * 100}%`; frame = requestAnimationFrame(follow); };
    function play(loop, wait, sound, done) { box.listenTo(sound, { loop, wait, done }); on = loop ? 'loop' : 'once'; since = performance.now() + wait * 1000; if (!frame) follow(); }
    function listen() { play(true, .05, cutOut(source, ...part, { loud: true })); hear.textContent = 'Stop'; hear.classList.add('live'); }
    function silence() { on = null; head.hidden = true; hear.textContent = 'Listen'; hear.classList.remove('live'); box.stopListening(); }
    const again = () => { if (on === 'loop') listen(); };

    const title = () => length === 'free' ? `${seconds().toFixed(1)} s` : LENGTHS.find(([b]) => `${b}` === length)[1];
    function toPad() {
      let track = i, place = pad; const name = length === 'free' ? 'Cut' : title(), fit = Math.max(0, FIT_BEATS.indexOf(+length)); // up to 4 bars it follows the tempo
      if (track < 0) { const T = box.project().tracks; track = T.findIndex(t => t.samples?.some(s => !s)); if (track < 0) track = box.addTrack('sampler'); if (track < 0) return; place = box.track(track).samples.findIndex(s => !s); }
      const sound = cutOut(source, ...part), used = new Set(box.track(track).samples.filter(Boolean).map(s => s.name)); let k = 1, full = name; while (used.has(full)) full = `${name} no. ${++k}`;
      silence(); box.putSample(track, place, full, sound, { fit }); document.dispatchEvent(new Event('close-sheet')); go?.(track); box.say(full, `${box.titleOf(track)}, pad ${place + 1}`);
    }
    async function save(syntakt) {
      if (syntakt && seconds() > SYNTAKT.seconds + .001) return box.say('Too long for a Syntakt', `${SYNTAKT.seconds} s at most`);
      const s = cutOut(source, ...part, { loud: true, ...(syntakt && { mono: true, rate: SYNTAKT.rate }) }), ok = await download(wav({ slices: [s.data], rate: s.rate, channels: s.channels }), fileName(`${syntakt ? 'Syntakt ' : ''}${title()}`, 'wav')); box.say(ok ? 'Saved to Downloads' : 'Not saved', title()); if (ok && syntakt) says.textContent = 'Saved. A Syntakt only takes samples from Elektron\'s program Transfer, on a computer, and needs OS 1.40 or newer.';
    }
    const b = (label, onclick) => h('button', { type: 'button', onclick }, label), main = [h('h2', {}, 'Cut a sample'), tape, wave, lengths, nears, says, hear, h('div', { class: 'toolgrid two' }, b(pad >= 0 ? `Put on pad ${pad + 1}` : 'Put on a pad', toPad), b('Play into the K.O. II', () => { silence(); turn(intoKo()); }), b('Save as a file', () => save(false)), b('Save for the Syntakt', () => save(true)))];

    const turn = page => { el.replaceChildren(...page); el.closest('#sheet')?.scrollTo(0, 0); };
    /* The K.O. II records from the phone over its USB cable, so the sound only has to be played to it, clean and alone */
    function intoKo() {
      const long = seconds(), line = h('p', { role: 'status' }, long > KO.mono ? `This is ${long.toFixed(1)} s, and the K.O. II records ${KO.mono} s at most.` : long > KO.stereo ? `This is ${long.toFixed(1)} s. Choose usb mono, as stereo ends at ${KO.stereo} s.` : `${title()}, ${long.toFixed(2)} s`);
      const once = h('button', { type: 'button', class: 'main', onclick: () => { if (on) return over(); play(false, .5, cutOut(source, ...part, { loud: true }), over); once.textContent = 'Playing it alone'; } }, 'Play it once'), over = () => { silence(); once.textContent = 'Play it once'; };
      return [h('h2', {}, 'Into the K.O. II'), h('ol', { class: 'steps-to' }, ['Connect the phone and the K.O. II with a USB-C cable. It needs OS 2.5 or newer.', 'Press SAMPLE, and choose usb stereo or usb mono with − and +.', 'Turn knob Y up a little, so that it waits for the sound.', 'Hold SHIFT and press a pad. Then play the sample here.', 'Press SAMPLE when it is over.'].map(t => h('li', {}, t))), line, once, b('Back', () => { over(); turn(main); redraw(); })];
    }

    function show() {
      const [a, z] = part, place = v => `${(v / total - view[0]) / (view[1] - view[0]) * 100}%`, long = seconds(), shown = x => { const p = (x / total - view[0]) / (view[1] - view[0]); return p < -.001 || p > 1.001; };
      drawSound(tapeArt, source, `${id} tape`, a / total, z / total); drawSound(art, source, id, a / total, z / total, view);
      mark.style.left = `${a / total * 100}%`; mark.style.width = `${(z - a) / total * 100}%`; first.style.left = place(a); last.style.left = place(z); first.hidden = shown(a); last.hidden = shown(z);
      lengths.show(length); nears.show(near); nears.hidden = length !== 'free'; wave.classList.toggle('fixed', length !== 'free');
      says.textContent = `${length === 'free' ? '' : `${title()}, `}${long.toFixed(2)} s. ${long > SYNTAKT.seconds + .001 ? `Too long for a Syntakt, which takes ${SYNTAKT.seconds} s.` : 'Short enough for a Syntakt.'}`;
    }
    look(); el.replaceChildren(...main);
    return { stop: () => { if (on) silence(); cancelAnimationFrame(frame); }, redraw: show };
  }
  return { el, close() { gone = true; stop(); } };
}
