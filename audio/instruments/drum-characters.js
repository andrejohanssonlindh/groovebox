/* The other characters of each drum. The first character, number 0, lives in drums.js and never changes, so that old jams keep their sound.
   prepare() sets a voice up for one hit, tick() makes its next sample. Both get the drum machine `d` for its randomness and sample rate.
   Tune, decay, tone and the drum's own control mean the same thing in every character: v.shape is tone and v.own is the own control. */
export const CHARACTERS = 4;
const KICK = 0, SNARE = 1, CLAP = 2, CLOSED = 3, OPEN = 4, LOW = 5, HIGH = 6, METAL = 7;
const TAU = 2 * Math.PI;

export const sat = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);

// Balance against the first character of the same drum, set by measurement. Four to a drum.
const EVEN = new Float64Array([1, .93, 1.2, .69, 1, .6, 1.15, 1.25, 1, 1.15, 1.1, 1.6, 1, .82, .42, .76, 1, .86, .45, .76, 1, 1.2, 1.35, .72, 1, 1.25, 1.4, .73, 1, .42, 1, .97]);

export function prepare(d, v, note, kind, tune, tone, decay, own, len) {
  const sr = d.sr, long = decay * decay, f = s => d.fallFor(s * len), up = octaves => Math.pow(2, tune * octaves);
  v.phases[0] = v.phases[1] = 0; v.count = 0;
  switch (note === OPEN ? CLOSED * 4 + kind : note === HIGH ? LOW * 4 + kind : note * 4 + kind) {
    case 1: // Boom: slow, round and long
      v.hz = 30 * up(1.2); v.fall = f(.12 + .5 * long); v.fall2 = d.fallFor(.006); v.sweepFall = d.fallFor(.045); v.f1.tune(500 + 2500 * tone, .7); break;
    case 2: // Knock: a wooden beater on a small drum
      v.hz = 50 * up(1.2); v.fall = f(.03 + .22 * long); v.fall2 = d.fallFor(.012); v.sweepFall = d.fallFor(.007); v.f1.tune(1100 + 2600 * tone, 2.2); break;
    case 3: // Rough: driven until it growls
      v.hz = 38 * up(1.2); v.fall = f(.07 + .5 * long); v.fall2 = f(.03 + .1 * long); v.sweepFall = d.fallFor(.022); v.f1.tune(900 + 5200 * tone, .9); break;
    case 5: // Crack: short skin, sharp noise
      v.hz = 185 * up(1.1); v.fall = f(.012 + .05 * decay); v.fall2 = f(.018 + .17 * long); v.sweepFall = d.fallFor(.008); v.f1.tune(2200 + 4200 * tone, .9); break;
    case 6: // Rim: the stick on the edge
      v.hz = 430 * up(1.3); v.fall = f(.007 + .045 * long); v.fall2 = f(.015 + .13 * long); v.sweepFall = d.fallFor(.002); v.f1.tune(1400 + 3200 * tone, 1.8); break;
    case 7: // Brush: a soft sweep over the skin
      v.hz = 150 * up(1.1); v.fall = f(.05 + .1 * decay); v.fall2 = f(.04 + .32 * long); v.sweepFall = d.fallFor(.012); v.f1.tune((1500 + 4600 * tone) * up(.6), .6); break;
    case 9: // Crowd: many hands, none together. hz is how long they take
      v.hz = .02 + .09 * own; v.fall = d.fallFor(.006); v.fall2 = f(.03 + .28 * long); v.wait = v.hz * sr; v.f1.tune(780 * up(1.5), 1.1); v.f2.tune(2200 + 7000 * tone, .7); break;
    case 10: // Snap: fingers. hz is the slide of the finger before the snap
      v.hz = .004 + .03 * own; v.fall = d.fallFor(.0015); v.fall2 = f(.008 + .07 * long); v.wait = v.hz * sr; v.f1.tune(1150 * up(1.3), 4.5); v.f2.tune(2500 + 8000 * tone, .7); break;
    case 11: // Slap: one flat hit in a room that is cut short
      v.hz = .01 + .17 * decay; v.fall = d.fallFor(.007); v.fall2 = d.fallFor(.012); v.wait = v.hz * len * sr; v.f1.tune(650 * up(1.5), .8); v.f2.tune(1800 + 7000 * tone, .7); break;
    case 13: // Sand: a shaker
      v.fall = f(note === CLOSED ? .012 + .07 * long : .05 + .4 * long); v.sweepFall = d.fallFor(note === CLOSED ? .005 : .014); v.f2.tune(2600 + 2600 * tone, .7); v.f1.tune(4200 * up(1) * (.8 + .5 * tone), 1); break;
    case 14: // Glass: thin and ringing
      v.hz = 330 * up(1); v.fall = f(note === CLOSED ? .01 + .09 * long : .06 + .7 * long); v.fall2 = d.fallFor(.012); v.f1.tune(2400 + 3400 * tone, .8); break;
    case 15: // Static: noise from a chip
      v.hz = 5200 * up(1.7); v.count = 1; v.bits = 1 + Math.floor((d.rnd() + 1) * 16000); v.fall = f(note === CLOSED ? .009 + .06 * long : .05 + .4 * long); v.f1.tune(900 + 5600 * tone, .8); break;
    case 21: // Palm: a hand drum
      v.hz = (note === LOW ? 140 : 215) * up(1.1); v.fall = f(.035 + .24 * long); v.fall2 = f(.012 + .03 * decay); v.sweepFall = d.fallFor(.014); v.f1.tune(1100 + 2600 * tone, 1.2); break;
    case 22: // Log: hollow wood
      v.hz = (note === LOW ? 170 : 260) * up(1.2); v.fall = f(.02 + .15 * long); v.fall2 = f(.007 + .03 * long); v.sweepFall = d.fallFor(.003); v.f1.tune(1500 + 3000 * tone, 1); break;
    case 23: // Zap: falls from far above
      v.hz = (note === LOW ? 62 : 104) * up(1.2); v.fall = f(.06 + .42 * long); v.fall2 = d.fallFor(.01); v.sweepFall = f(.018 + .07 * decay); break;
    case 29: // Bell
      v.hz = 480 * up(1.4); v.fall = f(.07 + .7 * long); v.fall2 = f(.03 + .35 * long); break;
    case 30: // Block: a small piece of wood
      v.hz = 820 * up(1.2); v.fall = f(.009 + .06 * long); v.fall2 = d.fallFor(.0025); v.f1.tune(2400 + 3500 * tone, 1.2); break;
    case 31: // Ride: a cymbal under a stick
      v.hz = 345 * up(1); v.fall = f(.1 + .7 * long); v.fall2 = f(.025 + .1 * long); v.f1.tune(2600 + 3600 * tone, .7); break;
  }
}

const turn = (ph, by) => { ph += by; return ph >= 1 ? ph - Math.floor(ph) : ph; };

export function tick(d, v) {
  const inc = v.hz / d.sr, { shape, own, amp, amp2, sweep, phases } = v; let n, x;
  switch (v.code) {
    case 1:
      v.ph = turn(v.ph, inc * (1 + (.6 + 3 * own) * sweep)); v.f1.run(d.rnd() * amp2);
      return EVEN[1] * (sat(Math.sin(TAU * v.ph) * amp * (1 + 2.2 * shape)) + v.f1.low * (.1 + .3 * shape));
    case 2:
      n = inc * (1 + (.6 + 4 * own) * sweep); v.ph = turn(v.ph, n); v.ph2 = turn(v.ph2, n * 2.32); v.f1.run(d.rnd() * amp2);
      return EVEN[2] * (sat((Math.sin(TAU * v.ph) + .5 * Math.sin(TAU * v.ph2) * amp2) * amp * 1.2) + v.f1.band * (.5 + 1.3 * shape));
    case 3:
      v.ph = turn(v.ph, inc * (1 + (2 + 8 * own) * sweep)); x = Math.sin(TAU * v.ph) * amp;
      v.f1.run(sat((x + .16 * x * x) * (2.5 + 9 * shape) + d.rnd() * amp2 * .5 * shape)); return EVEN[3] * v.f1.low;
    case 5:
      n = inc * (1 + .8 * sweep); v.ph = turn(v.ph, n); v.ph2 = turn(v.ph2, n * 1.48); v.f1.run(d.rnd());
      return EVEN[5] * sat(((Math.sin(TAU * v.ph) + .7 * Math.sin(TAU * v.ph2)) * amp * (1 - .4 * own) + (v.f1.high * .8 + v.f1.band * .6) * amp2 * (.35 + 1.1 * own)) * 1.7);
    case 6:
      v.ph = turn(v.ph, inc); v.ph2 = turn(v.ph2, inc * 2.63); n = d.rnd(); v.f1.run(n * (sweep * 1.5 + amp2 * own * .5));
      return EVEN[6] * sat((Math.sin(TAU * v.ph) + .6 * Math.sin(TAU * v.ph2)) * amp + v.f1.band * 1.6);
    case 7:
      v.ph = turn(v.ph, inc); v.f1.run(d.rnd());
      return EVEN[7] * sat(Math.sin(TAU * v.ph) * amp * (.5 - .3 * own) + (v.f1.band * 1.3 + v.f1.high * .2) * amp2 * (1 - sweep) * (.5 + .8 * own));
    case 9:
      if (v.t < v.hz * d.sr && d.rnd() * .5 + .5 < 9 / (v.hz * d.sr)) v.amp = .55 + .45 * Math.abs(d.rnd());
      v.f1.run(d.rnd() * (v.amp + amp2 * .3)); v.f2.run(v.f1.band); return EVEN[9] * sat(v.f2.low * 2.4);
    case 10:
      n = v.t < v.hz * d.sr; if (!n && v.count === 0) { v.count = 1; v.amp = 1; } // the finger lands
      v.f1.run(d.rnd() * (n ? .1 + amp * .4 : amp2 * .7 + v.amp * 2)); v.f2.run(v.f1.band); return EVEN[10] * sat(v.f2.low * 2.2);
    case 11:
      v.f1.run(d.rnd()); v.f2.run(v.f1.band * (1 - .5 * own) + v.f1.low * .5 * own); return EVEN[11] * sat(v.f2.low * (amp * 1.6 + amp2 * (.35 + .6 * own)) * 2);
    case 13: case 17:
      n = d.rnd(); x = d.rnd(); v.f2.run(n * (1 - own * .8) + (x > .86 ? n * 3 * own : 0)); v.f1.run(v.f2.high); // grains
      return EVEN[v.code] * v.f1.band * amp * (1 - sweep) * 2;
    case 14: case 18:
      v.ph = turn(v.ph, inc * 4.57); v.ph2 = turn(v.ph2, inc * 7.13); phases[0] = turn(phases[0], inc * 11.31); n = Math.sin(TAU * v.ph);
      v.f1.run(Math.sin(TAU * v.ph2 + n * (1 + 1.4 * shape)) + .6 * Math.sin(TAU * phases[0] + n) + d.rnd() * (own * .9 + amp2 * .5));
      return EVEN[v.code] * v.f1.high * amp;
    case 15: case 19:
      v.count += inc; // a shift register, as in old game machines. Grit makes its pattern shorter, until it buzzes
      while (v.count >= 1) { v.count -= 1; const tap = d.rnd() * .5 + .5 < own ? 6 : 1, b = (v.bits ^ (v.bits >> tap)) & 1; v.bits = (v.bits >> 1) | (b << 14); if (!v.bits) v.bits = 1; }
      v.f1.run(v.bits & 1 ? .7 : -.7); return EVEN[v.code] * v.f1.high * amp;
    case 21: case 25:
      n = inc * (1 + (.12 + .7 * own) * sweep); v.ph = turn(v.ph, n); v.ph2 = turn(v.ph2, n * 1.59); phases[0] = turn(phases[0], n * 2.14); v.f1.run(d.rnd() * amp2);
      return EVEN[v.code] * sat(Math.sin(TAU * v.ph) * amp + (.45 * Math.sin(TAU * v.ph2) + .3 * Math.sin(TAU * phases[0])) * amp2 + v.f1.band * (.2 + 1.3 * shape));
    case 22: case 26:
      v.ph = turn(v.ph, inc); v.ph2 = turn(v.ph2, inc * (2.76 - .9 * own)); v.f1.run(d.rnd() * sweep); x = Math.sin(TAU * v.ph2) * amp2;
      return EVEN[v.code] * sat(Math.sin(TAU * v.ph + x * (.6 + 1.6 * own)) * amp + x * (.25 + .5 * shape) + v.f1.band * shape * 1.4);
    case 23: case 27:
      v.ph = turn(v.ph, inc * (1 + (3 + 14 * own) * sweep)); return EVEN[v.code] * sat(Math.sin(TAU * v.ph) * (1 + 4 * shape)) * amp;
    case 29:
      v.ph = turn(v.ph, inc); v.ph2 = turn(v.ph2, inc * (1.41 + 2.1 * own)); phases[0] = turn(phases[0], inc * 2.76); n = Math.sin(TAU * v.ph2) * amp2;
      return EVEN[29] * (Math.sin(TAU * v.ph + n * (.5 + 2.6 * shape)) * amp + .4 * Math.sin(TAU * phases[0] + n * shape) * amp2);
    case 30:
      v.ph = turn(v.ph, inc); v.ph2 = turn(v.ph2, inc * (1.32 + .9 * own)); v.f1.run(d.rnd() * amp2);
      return EVEN[30] * sat((Math.sin(TAU * v.ph) + .6 * Math.sin(TAU * v.ph2)) * amp + v.f1.band * (.3 + 1.6 * shape));
    case 31:
      x = d.bank(v); v.ph2 = turn(v.ph2, inc * 5.19); n = Math.sin(TAU * v.ph2); v.f1.run(x * (1 - .5 * own) + x * n * own * 1.5 + d.rnd() * .25);
      return EVEN[31] * (v.f1.high * amp * .8 + (n * .35 + v.f1.high * .5) * amp2);
  }
  return 0;
}
