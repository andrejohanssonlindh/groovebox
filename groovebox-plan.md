# Groovebox plan

Working name: **Härd** (Swedish for "hearth"). Change it whenever you like.

A jam-first groovebox for the phone, with warm, analogue-style sound. Built as an installable web app, made and tested entirely from a phone.

Decisions below are the starting point. Anything marked *(open)* still needs an answer.

---

## 1. What it is

- **For jamming.** Playing, layering, muting, switching and tweaking while it runs.
- **Not for finishing songs.** No timeline, no arranger, no export-stems workflow.
- **Main device:** Galaxy S26 Ultra, upright first, sideways supported.
- **Original instrument.** Own name, look, sounds and layout. Hardware can inspire how something works, never how it looks or what it is called.

### Rules that settle arguments

1. Playback never stops because of an edit, a save, a switch or a screen change.
2. Anything used mid-jam is one tap away. Two at most.
3. Every destructive action can be undone.
4. If a feature costs audio stability, stability wins.
5. Fewer, better controls. A new control must earn its space on a phone.

---

## 2. Tracks

| # | Track | What it is | Voices |
|---|---|---|---|
| 1 | Drums | 8 synthesised sounds, each with its own row of steps | 8 |
| 2 | Glöd | The existing three-oscillator synth | 1 (3-note paraphonic) |
| 3 | Mono 2 | Second mono synth with a different character | 1 |
| 4 | Poly | Chords and pads, one filter per voice | 4 |
| 5 | Sampler | 12 pads: one-shots, loops, slices | 8 |

**Drums:** kick, snare, clap, closed hat, open hat, low tom, high tom, metal. The closed hat cuts off the open hat. Each sound gets tune, decay, tone and level, plus one control of its own. Each also has four characters to choose from, and snap, hold, slide, filter and crush to shape it.

**Mono 2** *(open)*: suggestion is a two-oscillator synth with a wavefolder, so it does bright and metallic where Glöd does fat and round.

**Poly:** two oscillators, filter and envelopes per voice, chorus on the way out. Each voice is slightly out of step with the others in tuning, filter and timing.

---

## 3. Variations and scenes

This is the heart of the box.

### Variations

- Every track has **8 variations**, A to H.
- Each track switches on its own. Drums can be on C while Glöd stays on A.
- A variation holds **notes, length and recorded knob movement**.
- The **sound belongs to the track**, so all its variations share one patch. Knob movement gives a variation its own character.
- Length is 1, 2 or 4 bars per variation. Tracks may run different lengths against each other.

### Switching

- Tap a variation and it queues, blinking until it takes over.
- Switch timing is a global setting: **now, next beat, next bar (default), end of pattern**.
- "Now" keeps the position in the bar, so the groove never restarts from step 1.
- Tap a queued variation again to cancel it.
- Hold a variation to **borrow** it: it plays while held, then returns to the previous one. Good for fills.

### Making variations without stopping

- **Branch:** copies the current variation into the next empty slot and moves to the copy. The original stays safe and the music keeps going.
- Copy, paste, clear and undo for each variation.
- Quick changes: shift left or right, halve, double, thin out, randomise a little.

### Scenes

- A scene remembers **which variation each track is on, plus mutes**.
- 8 scenes in a row above the variation grid.
- Tap to queue all tracks together.
- **Branch all:** branches every track at once and stores the result as a new scene.
- A scene points to variations and does not copy them. Editing a variation changes it in every scene that uses it.

---

## 4. Screens

### Always visible

- Play, record, undo, tempo
- Five track buttons: tap to select, hold to mute, with activity lights
- Capture button
- Small scope that doubles as the value readout

### Four views

**Jam** (home)
- Grid of 5 tracks by 8 variations. At 412 px wide this fits with targets of about 44 px.
- Scene row above, mute and solo per track.
- Performance strip below: step repeat, filter sweep, delay throw, drop.

**Play**
- Synths: two stacked rows of keys upright, one long keyboard sideways, bend and hold.
- Drums and sampler: large pads.
- Optional scale lock, so there are no wrong notes.

**Steps**
- Synths: 16 large steps per page, up to 4 pages.
- A chord sits in one step. The pad shows a chord mark, and tapping it shows the notes on a keyboard.
- Drums: one row per sound, with all 8 rows visible.
- Knob movement: draw it with a finger, one control at a time.
- Per step: tie, accent, chance, repeat.

**Sound**
- Full panel for the selected track, patch browser and save.
- Effects and mix share this view behind a tab.

---

## 5. Effects

| Effect | Where | Notes |
|---|---|---|
| Tape delay | Shared, send per track | Tempo-synced, wobble, darker with each repeat |
| Spring or plate reverb | Shared, send per track | One reverb, chosen by ear *(open)* |
| Drive | Per track | Cheap saturation |
| Ducking | Per track | Kick pushes other tracks down |
| Bus compressor and tape | Whole mix | The "glue" |
| Performance effects | Whole mix, while held | Filter, repeat, crush, throw |

A safety limiter always sits last.

---

## 6. Analogue feel

Carried over from Glöd:

- Oscillators drift on their own and tug at each other when close in pitch
- Tuning warms up after switch-on
- Mixer and filter saturate, and resonance thins the bass
- Envelopes never repeat exactly
- **Age** control, now global, with an optional offset per track

New at box level:

- Every drum hit differs slightly in level, tone and decay
- Slight leakage between tracks
- A shared "power supply" that sags a little on heavy kicks
- Mix saturation that responds to the whole band

Timing stays tight. Looseness comes from swing and chosen groove, never from sloppy scheduling.

---

## 7. Technical plan

### Platform

- Installable web app, HTML and JavaScript, no framework.
- Code in a GitHub repository, hosted with GitHub Pages.
- On GitHub's free plan the repository must be public for this. Jams and samples stay on the phone.
- Works offline after the first visit.
- Native Android shell is a later option, not part of this plan.

### Audio engine

- **One AudioWorklet** renders all tracks, effects and the sequencer.
- The sequencer lives in the audio thread, so timing never depends on the screen.
- The interface sends messages and never touches audio directly.
- Every instrument follows one small contract: `noteOn`, `noteOff`, `set`, `render`. New instruments plug in without changes elsewhere.
- Every engine must also run in Node, so it can be measured without a browser.
- No memory allocation inside the render loop.

### Performance budget

Glöd rendered 10 seconds of audio in about 0.42 seconds on the cloud test machine, roughly 4% of one core. The phone will differ and has not been measured.

Rough estimate, counted in "Glöds":

| Part | Cost |
|---|---|
| Glöd | 1 |
| Mono 2 | 1 |
| Poly, 4 voices | 4 |
| Drums | 1.5 |
| Sampler | 0.5 |
| Effects | 1 |
| **Total** | **9** |

- Target: under **50%** of the available audio time on the phone, to leave room for heat.
- If it goes over, reduce in this order: poly voices, oversampling on quiet voices, reverb quality.

### Storage

- Projects and samples in IndexedDB, with a request for persistent storage.
- Autosave while playing. It must be limited to a steady interval, not postponed by each new change. Glöd had exactly that bug.
- **Export and import:** one jam, or all of them, samples included, as one file.
- Every saved file carries a version number, and older versions must keep loading.

### Sampling

- Import audio files from the phone.
- Record from the microphone, with permission asked on first use.
- Resample the box's own output straight to a pad.
- Trim, reverse, tune, loop, and slice into equal parts or by hits.

### Capture

- Continuously keeps the last 4 minutes of the mix in memory, about 46 MB as 16-bit stereo.
- One tap saves it as a WAV file, or sends the last few bars to the sampler.

### Data model, first sketch

```js
project = {
  version: 1, name, bpm, swing, age, switchMode: 'bar',
  tracks: [{
    type: 'glod', patch: {}, level, pan, sends: { delay, reverb }, drive, duck,
    variations: [            // always 8, null when empty
      { bars: 1, steps: [{ notes: [], tie, accent, chance, repeat }], motion: { cut: [] } }
    ]
  }],
  scenes: [{ pick: [0, 0, 0, 0, 0], mutes: [] }],
  fx: {}, sampleIds: []
}
```

Drum steps use the same shape, with each sound treated as a note number.

### Lessons from Glöd to keep

- Audio can only start from a real tap, so there is a clear switch-on.
- Vertical knob drag with sideways as a helper, double-tap to reset, value shown away from the thumb.
- Pointer events tracked per finger, so knobs and keys work at once.
- Knobs that follow recorded movement turn on screen by themselves.
- Phone speakers lose bass. Check sounds on headphones and on the speaker.
- Test at 412 px wide, at both 760 and 891 px tall, and sideways at 891 by 350.

---

## 8. Build order

One stage at a time. Play each one on the phone before starting the next.

**Stage 0: Foundation**
Repository, hosting, install, offline use, engine shell and a hidden stress test.
*Done when:* it is installed on the phone, makes a sound offline, and the stress test shows how many Glöds the phone can run for 10 minutes without crackling.

**Stage 1: First jam**
Drums, Glöd, shared sequencer, 8 variations per track, switch timing, mutes, branch, undo.
*Done when:* a 15-minute jam is fun without stopping playback once.

**Stage 2: Glue**
Delay, reverb, drive, ducking, bus compressor, performance strip.
*Done when:* the same patterns clearly sound better with it on, at matched loudness.

**Stage 3: Scenes and capture**
Scene row, branch all, last-4-minutes capture, project backup.
*Done when:* a good moment can be saved after it has happened.

**Stage 4: Sampler**
Import, microphone, pads, trim, slice, resample.
*Done when:* a sound from the room is in the beat within 20 seconds.

**Stage 5: Poly**
Four-voice synth, chord steps, scale lock.
*Done when:* chords are easy to enter and the processing budget still holds.

**Stage 6: Mono 2 and polish**
Second mono synth, more patches, sideways layout, MIDI if wanted.

### Not doing for now

Song timeline, cloud sync, sharing between users, plugin formats, more than five tracks.

---

## 9. How we work

- Each stage starts with a short proposal: what changes, what it looks like, what could go wrong.
- Small steps, each one leaving a working version online.
- Sound engines are measured before release: level, stability, tuning, aliasing and processing cost.
- Claude can measure sound but cannot hear it. Feedback on feel comes from playing.
- Decisions get added to the log below, so they are not argued twice.

### Useful feedback after a test

1. Which track, variation and patch?
2. What did you do, and what did you expect?
3. Any crackling, delay or heat?
4. What did you reach for and not find?

---

## 10. Open questions

1. Is 8 variations per track enough, or should there be a second page of 8?
2. Should a variation be able to carry its own patch, as an opt-in?
3. Mono 2: wavefolder synth, acid-style bass, or simple FM?
4. Spring reverb or plate?
5. Is a microphone sampler more important than chords? If so, swap stages 4 and 5.
6. Final name and look.

## 11. Decision log

| Date | Decision |
|---|---|
| 2026-12-25 | Jam-first, no song mode |
| 2026-12-25 | Installable web app, hosted on GitHub Pages |
| 2026-12-25 | Independent variations per track, plus scenes |
| 2026-12-25 | Each instrument is one file in `audio/instruments/`: `noteOn`, `noteOff`, `set`, `render` |
| 2026-12-25 | Glöd keeps its original sound; a Node test compares it with the first version |
| 2026-12-25 | A new app version waits until the app is next opened, so it never interrupts playing |
| 2026-12-25 | Tested steps go straight to `main`, the live version, without André approving code |
| 2026-12-25 | Stress test: find the limit, hold three quarters of it for 10 minutes. The plan fits if 9 Glöds use 50% or less with no gaps |
| 2026-12-25 | Phone test, as André reported it: 30 to 40 Glöds at about 60% load with no trouble. The budget of 9 fits, so no engine savings are needed. The 10-minute hold was not confirmed; check heat again once stage 1 can be jammed on |
| 2026-12-25 | Stages follow each other without waiting for a go-ahead |
| 2026-12-25 | The fast sound setting is the standard one; André noticed no delay on the phone |
| 2026-12-25 | Accent, chance and repeat belong to each note in a step, not to the whole step, so every drum has its own |
| 2026-12-25 | A mute stops new notes and lets drums ring out. A muted track can still be played by hand |
| 2026-12-25 | Turning a knob while recording writes into the variation and leaves the patch alone |
| 2026-12-25 | Upright, the drum steps show 8 of 16 at a time so they are wide enough to hit; sideways shows all 16 |
| 2026-12-25 | Look: a tiled stove. Pale glaze, cobalt for what is written, ember only for what is alive right now |
| 2026-12-25 | The reverb offers both plate and spring until André picks one by ear; the other then goes |
| 2026-12-25 | Effect settings are tuned so the mix is as loud with effects as without. A compare button plays the jam without them at matched loudness |
| 2026-12-25 | Step repeat goes round the steps themselves, not recorded audio, and lands where the music would have been |
| 2026-12-25 | Drop silences the music but lets echoes and reverb ring on |
| 2026-12-25 | Tapping an empty scene stores what plays now. Holding a scene lets you store over it or clear it |
| 2026-12-25 | With "End", a scene waits for the longest track, so all tracks still change together |
| 2026-12-25 | A tap on Capture saves everything kept to Downloads; holding it cuts exact bars. The recorder waits through silence |
| 2026-12-25 | Opening a backup replaces the jam and can be undone. Files are rebuilt from known parts only, so a damaged one cannot upset the box |
| 2026-12-25 | Saved files are named "Hard", without the dots, because some phones rename files with an ä |
| 2026-12-25 | Sampler: recorded sound is never changed. A pad only says which part plays and how, so trimming, slicing and tuning can always be undone. Slices share one recording |
| 2026-12-25 | The music goes quiet while the microphone is on, so the box does not record itself, but the clock runs on. A switch turns this off for headphones |
| 2026-12-25 | Pad notes overlap freely and have a length of 1 to 16 steps. They do not tie like Glöd notes |
| 2026-12-25 | Sounds are at most 60 seconds, 30 from the microphone. Trimmed and made loud by themselves. Up to 8 play at once |
| 2026-12-25 | Backups are one ".hard" file with the sounds inside. Older backups still open |
| 2026-12-25 | The poly synth is called Kör, Swedish for "choir" and also "go". It sits between Glöd and the sampler |
| 2026-12-25 | One finger can play a whole chord, built from the key of the jam: triad, 7th, 9th, sus or open. "Notes" plays single notes |
| 2026-12-25 | A one-finger chord replaces what is in the step. Single notes add to it, up to four |
| 2026-12-25 | Scale lock removes the other keys instead of greying them out, so the ones left are wider. It applies to Glöd too, and never changes notes already written |
| 2026-12-25 | Jam has one row per track, so that five fit: tap the name to mute, hold it for solo. Branch works on the track touched last |
| 2026-12-25 | Mono 2 is a wavefolder synth called Plåt, Swedish for "sheet metal". Folding adds harmonics where Glöd's filter takes them away. It sits after Glöd |
| 2026-12-25 | Sounds: 12 for Glöd, 10 for Plåt, 8 for Kör and 8 drum kits |
| 2026-12-25 | MIDI is left out until it is asked for |
| 2026-12-25 | Second interface, tried on its own branch after André's first jam with five tracks. Where the points below differ from sections 2 to 5 or from older rows, the branch follows these until André decides what stays |
| 2026-12-25 | A jam starts empty and is built up: any of the five instruments can be added, more than once, up to 8 tracks. Scenes and + buttons show up when there is something to use them on |
| 2026-12-25 | Whole box and single track are kept apart: Jam and Mix are pale, a track's page has the colour of that track and holds nothing that changes another track |
| 2026-12-25 | No tabs: all knobs of a track are in one list, the most played first. Knobs, steps and keys or pads share one page, so one hand plays while the other turns. Steps and keys can be hidden to see more knobs |
| 2026-12-25 | One rule for writing steps on every instrument: tap a step and it takes what was played last. Hold a step for length, accent, chance and repeats |
| 2026-12-25 | Recorded movement is listed at the top of the track's page, with a cross to remove it. Its knob has a red dot. Tapping its name opens it for drawing |
| 2026-12-25 | Each effect says in one sentence what it does, has the amount for every track beside it, and can be heard far up while a button is held |
| 2026-12-25 | + after the variations copies what plays and moves to the copy; holding it gives an empty one. This replaces the Branch buttons |
| 2026-12-25 | A track that is added later is muted in the scenes stored before it. Removing, swapping and copying tracks can be undone |
| 2026-12-25 | Pressing record starts the music if it is standing still |
| 2026-12-25 | The branch cannot be opened from GitHub Pages, which only serves main, so it is tried as a private page in Claude with its own separate jam. The live app stays as it was |
| 2026-12-25 | André: "Eons better. Switch the old out for this." The second interface is now the live app, and its rows above hold where they differ from sections 2 to 5 |
| 2026-12-25 | Each drum has its own pan, drive, echo, reverb and duck inside the one drum track, so a snare can sit in a big room while the kick stays dry. Not a track per drum: that would use up the 8 tracks and split one beat over several patterns. A second drum track is for a second beat or another length |
| 2026-12-25 | On the Mix page the drums still have one amount per effect: it shows the wettest drum and moves them all in proportion |
| 2026-12-25 | Duck follows every kick drum. The kick itself never ducks. How fast the sound comes back is a knob on the Mix page |
| 2026-12-25 | Everything about a track as a whole (swap, copy, remove, its sounds) opens from its name: tap it on its page, or hold it on Jam. Edit is only about the variation that plays |
| 2026-12-25 | Top row: play, record, undo, Jam, Mix, menu. Tempo, swing, key, metronome and capture are in the menu. The tracks have the whole bottom row. The line that drew the sound is gone from the main screen |
| 2026-12-25 | Light and dark. It follows the phone until one is chosen in the menu |
| 2026-12-25 | When an update changes the format of a saved jam, the jam as it was is kept on the phone for a month |
| 2026-12-25 | Keyboards have one or two rows, chosen beside the key and remembered on the phone. With only the notes of the key shown, all keys are equally wide but the black ones stay black |
| 2026-12-25 | A bin beside the variations removes the one that plays and moves to the nearest other one. Scenes that used it follow along. Undo brings all of it back. On Jam, holding the variation that plays opens the same tools as Edit |
| 2026-12-25 | A pad plays in one of three ways. Stretch is the standard one: every key lasts as long. Tape: higher is shorter. Grains: a cloud of small pieces. Pads that were tuned before this update stay on Tape, so old jams sound as they did |
| 2026-12-25 | Stretch joins the sound where the waves match and plays every attack from its start, so pitches are exact and beats stay sharp. It can last 1 beat to 4 bars and then follows the tempo |
| 2026-12-25 | A sampler has Keys beside Pads. They play the pad hit last, up to 3 octaves from its own note. That note is found by the box and can be corrected by hand, so samples are in tune with the synths |
| 2026-12-25 | A pitch belongs to each sampler note in a step, so one pad can play melodies and chords |
| 2026-12-25 | The wave has a margin, and a handle moves as far as the finger moves, from wherever the finger is. Nobody has to touch the edge of the screen |
| 2026-12-25 | Android's back gesture closes a sheet, then leads to Jam, and leaves the app only from there. If it came out of a drag, it does nothing |
| 2026-12-26 | Each drum has four characters, chosen on its page: kick Round, Boom, Knock, Rough; snare Skin, Crack, Rim, Brush; clap Hands, Crowd, Fingers, Slap; hats Tin, Sand, Glass, Static; toms Skin, Palm, Log, Zap; metal Plate, Bell, Block, Ride. The first is the drum as it always was, checked sample for sample, so old jams sound the same |
| 2026-12-26 | Every drum has the same five shaping knobs: snap, hold, slide, filter and crush. In their resting place they do nothing. All drum knobs are read when the drum is hit, so a ringing hit keeps its sound |
| 2026-12-26 | Choosing a character plays the drum once if the music stands still. Six new kits mix the characters; the eight old kits are unchanged |
| 2026-12-26 | Knobs for one step: hold a step, then "Set knobs for this step". The page stays the same, but its knobs, switches and mix amounts are about that step until Done; a tap on another step moves on to it. Hold a knob to give it back to the track; Reset gives all of them back. A small ring marks steps with knobs of their own |
| 2026-12-26 | A step's knobs hold until the next note of the same drum, pad or synth, as its sound may still ring. They win over recorded movement. A finger on a knob wins over both, and what is played by hand has the plain sound |
| 2026-12-26 | Ghost sits beside Accent: one tap halves the level knob for that step |
| 2026-12-26 | Any knob on a track's page can have one LFO, its way through the mix and note length included: hold the knob. It moves around where the knob stands, on top of everything else. A red dot shows where it is. Glöd, Plåt and Kör keep their own built-in one |
| 2026-12-26 | LFOs stay when another sound is chosen, unless that sound was saved with its own. At most 16 on a track |
| 2026-12-26 | On Mix each part folds open on its name and stays as it was left. Folded, it shows its name, how it stands, and the button to hear it. Choices are laid out side by side instead of being stepped through. Age is one knob and does not fold |
| 2026-12-26 | More settings per effect. Echo: 12 times on the beat or a free time from 1 ms to 1.5 s, thin out, dirt, width, into reverb, make way. Reverb: starts after, thin out, width, make way. Drive: four kinds and tone. Duck: follows the kick or the beat, stays down, takes echo and reverb along. Glue: how fast, how much bass counts. Tape: softness, body, wow. At rest they change nothing: the example jam was compared sample by sample |
| 2026-12-26 | Glitch has nine kinds: Stutter, Cut up, Backwards, Brake, Skip, Crumbs, Chop, Broken, Surprise. On Jam it is held and takes the whole mix; up is finer, sideways changes the kind. On Mix it goes off by chance on the beat, for the tracks sent there. A track's Glitch amount is one of its mix knobs, so a single synth or pad step can have it |
| 2026-12-26 | A setting that is added later without changing the format starts where it does nothing, and older jams get it on opening |
| 2026-12-26 | An LFO's speed can be multiplied by up to 128, which takes it to about 4 kHz. Pitch, filter (Cutoff on Glöd and Kör, Tone on Plåt and pads), level and pan follow it at every sample, so it works as FM and the like. Other knobs are smoothed and the sheet says when an LFO is too fast for them |
| 2026-12-26 | Pitch is something only an LFO can move, up to two octaves each way; a clap has none. Slow, it moves evenly in semitones. Above 12 to 24 Hz it moves the frequency itself, through zero, so the note stays in tune |
| 2026-12-26 | An LFO can move the speed or the reach of another one, two deep at most. LFOs are numbered in the order they came. Removing one also removes those on it, and undo brings all back |
| 2026-12-26 | On the synths an LFO can follow the note: its speed is then a multiple of the note that sounds, ¼ to 14 times, glide and bend included, so FM keeps its tone all over the keyboard. In a chord it follows the lowest note, as one LFO serves all of them |
| 2026-12-26 | The effects on Mix have LFOs too, which belong to the whole jam. Holding a track's amount there opens the LFO of that track |
| 2026-12-26 | A sixth instrument, Veck, Swedish for "fold" as in paper or cloth. Plåt strikes: one voice, two waves that bend each other, bright and metallic. Veck breathes: four voices or one, any wave folded softly or with sharp creases, once or twice |
| 2026-12-26 | Veck adds two copies of its wave before the fold, so their beating opens and closes the folds. The beating is set in time, not in cents, so it is as fast on every key. The left and right side lean opposite ways, which gives width that folds down to mono cleanly |
| 2026-12-26 | How an instrument plays a designed wave: its number is 1000 or more in the wave knob, and the instrument asks `this.waves.pick(number, speed)` for one cycle of it. A wave that is gone plays as the first built-in one |
| 2026-12-26 | Wave designer, opened from the menu or from any wave selector: up to six waves (sine, triangle, saw, square, pulse, hump, stairs, grit), each added, subtracted, multiplied, bent in or taken where it is highest, with how much, how many times and shift. Fold, steps and smooth work on all of it. It is heard on keys of its own beside the jam, which does not change until the wave is saved |
| 2026-12-26 | Every wave selector has one more step, for designed waves. Letting go there opens a small overlay with names and pictures; holding a selector goes there at once. That covers the oscillators and wobble of Glöd, both waves of Kör, a new Wave on Plåt, and every LFO |
| 2026-12-26 | Designed waves belong to the phone, not to one jam, at most 60. A backup brings them along, and one that differs from the phone's own comes in beside it. Changing a saved wave changes it wherever it is used. Where a wave was removed, the instrument's first wave plays until undo or another choice |
| 2026-12-26 | In a sound a wave knob is a number: below 1000 a built-in wave, from 1000 the id of a designed one. The page works out 18 versions with fewer and fewer harmonics, so that high notes stay clean, and the engine only reads them |
| 2026-12-26 | One finger can play chords on every instrument that sounds several notes at once: Kör, Veck, Glöd with Voices on Poly or Poly ring, and the sampler on Keys. Plåt has one voice and drums have no notes, so they do without |
| 2026-12-26 | What one finger plays belongs to each track, so a pad can play chords beside a bass that plays notes. The key stays shared. New tracks start with notes, except Kör, and older jams keep what they had |
| 2026-12-26 | A sound with one voice plays single notes, and has its chords back when the voices are. With three voices a 7th or 9th leaves out the fifth or seventh. On a sampler a recorded chord replaces only the notes of its own pad, and the notes of one chord do not cut each other off |
| 2026-12-26 | A track can have its own Echo, Reverb, Glitch, Drive and Duck, chosen on its page: "As on Mix" or "Its own". Its own starts as the one on Mix is at that moment, and keeps its settings while it is not used. Glue, Tape and Age stay shared, as they work on the whole mix at once |
| 2026-12-26 | LFOs and single steps reach a track's own effect settings, but steps on a drum track do not. On Mix the amount of such a track says "its own" |
| 2026-12-26 | An effect that has gone quiet is not worked out. Measured in Node, 8 tracks with all five effects of their own and spring reverbs cost about twice as much as 8 tracks sharing them, roughly 9 more Glöds. A removed track's echoes ring out |
| 2026-12-26 | MIDI in and out, asked for by André for a K.O. II and Elektron boxes. It is off until turned on in the menu. What gear there is belongs to the phone; where a track is sent belongs to the jam |
| 2026-12-26 | One box sets the tempo: Härd, the gear, or each its own. Following smooths the ticks and allows for the delay of the phone, so both are heard together. If the clock goes silent, the jam plays on at the tempo it had |
| 2026-12-26 | Told to lead while it plays, Härd starts the gear at the next bar. Play pressed on Härd while the gear runs joins in where the gear is |
| 2026-12-26 | Keys and pads on gear play the track opened last, or a track for each channel. They count as played by hand: steps take them and recording writes them. A hard hit is recorded as an accent; softer ones are heard softer but written as normal |
| 2026-12-26 | A knob on gear never makes a sound jump: it moves on from where the knob on screen is, and both reach the end together |
| 2026-12-26 | Drums and pads go out as usual drum notes, as K.O. II pads (36 and up on one channel) or as Elektron tracks (a channel each, note 60). Notes and clock go out; knob movements and pitch bend do not yet |
| 2026-12-26 | Two more effects: Filter and Chorus. They sit on the track itself, after the drive and before the echo, reverb and glitch, so those hear the filtered sound. Both start turned down, so older jams sound as they did. Like the others they are set on Mix, or as a track's own |
| 2026-12-26 | The filter has nine kinds: Low 24 (Glöd's ladder, stopped just short of singing on its own), Low 12, High 24, High 12, Band, Notch, Comb, Hollow and Vowel. It has a contour that starts at each note, for each drum on its own, and Key track, which lets the comb play the notes. A track's own cutoff follows LFOs at every sample |
| 2026-12-26 | The chorus has four kinds: Soft, Ensemble, Flanger and Vibrato |
| 2026-12-26 | Choosing "Its own" for a filter or chorus that is turned down also turns it up, so that it is heard at once |
| 2026-12-26 | An arp for each track, in the same menu as the one-finger chords: Up, Down, Up and down, As played, Bass between, Outside in, Random and All at once, eight speeds and 1 to 4 octaves. It starts with two octaves, so that a single note is an arp too. Its notes are as long as the Note length knob says |
| 2026-12-26 | The arp sits between the held notes and the instrument. Steps and recordings keep the chord, not the notes the arp makes of it, so it can be changed or switched off at any time, also under a held chord |
| 2026-12-26 | With the arp on, every synth takes one-finger chords, also Plåt and sounds with one voice, and a step has room for four notes |
| 2026-12-26 | By hand the first note sounds at once and the next ones fall in with the beat. The arp starts over when the lowest note changes or after a pause of more than a step, so the same chord in step after step is gone through. Speeds in steps swing, those in thirds stay even, and each bar begins afresh |
| 2026-12-26 | On a sampler the arp is for one pad, the one on the keys when it was chosen, so that a beat on the others stays as it is. Drums have none |
| 2026-12-26 | With one row, the keys are exactly as long as with two. The place that is left goes to the knobs |
| 2026-12-26 | A variation is 1, 2, 3, 4, 6, 8, 12 or 16 bars long. A longer one starts out repeating what was there. Up to 4 bars a tap on "Bar" leads to the next one; with more, it opens all bars drawn small, to pick one |
| 2026-12-26 | A note lasts up to 16 bars. On the synths it goes on over the end of the variation into its start, up to a full lap, and notes in the way are replaced. The first time round, that part at the start is struck once |
| 2026-12-26 | Choosing a note length that is longer than the variation makes the variation longer. What was there repeats, except the note itself |
| 2026-12-26 | Beyond the first bar a step is called by its bar, as in "Bar 3, step 5" |
| 2026-12-26 | The arp no longer begins afresh with each bar. A note every three steps counts from where the chord began and runs on over the bar line, so every note gets its full time. Another chord still comes in on its own step. The first step of a variation is always heard |
| 2026-12-26 | On a track's page, how much goes to an effect is a knob in the top right corner of that effect's own section, there whether it is folded open or closed. It is no longer among the knobs in the mix, which keeps Level and Pan. For a single step the amounts stay together in one list |
| 2026-12-26 | Several jams on the phone, under Jams in the menu. All of them are saved by themselves, so there is no save button to forget: opening another jam or starting a new one keeps the one that was open. The music plays on, and undo leads back |
| 2026-12-26 | A new jam gets a made-up name, such as "Copper kettle", which can be changed. Copy keeps a jam as it is now under the next number. A removed jam can be put back for a month |
| 2026-12-26 | A jam keeps the recorded sounds and the designed waves it uses, so it sounds the same when it is opened again. Saved sounds and the wave list still belong to the phone and are shared by all jams |
| 2026-12-26 | Export and import replace "Back up" and "Open a backup": one jam, or all jams with all saved sounds and waves, as one ".hard" file. Importing never replaces anything: a jam that is here already is left alone, and one that was changed since comes in beside it. Older backups still open |
| 2026-12-26 | Versions are numbered from 1.0.0, in the usual three parts: the last for repairs, the middle one for something new, the first only if older jams could no longer open, which is not meant to happen. The number has nothing to do with the stages in section 8 |
| 2026-12-26 | Jams have a format number of their own, now 11. It goes up with everything new that a jam can hold, and a test notices when that was forgotten. Until 1.0 it was not always raised, so an older Härd could open a newer file and silently leave things out. From 1.0 on it says that the file needs a newer one. A jam of each format from 10 on is kept as a test |
| 2026-12-26 | Dragging a note on the steps moves it, with its length, accent, chance, repeats and own knobs. On drums and pads only the chosen one moves. Nothing changes until the finger lets go, and one undo takes it back. What is in the way is replaced; a long note that it lands in ends there |
| 2026-12-26 | While a note is dragged, all bars lie beside the steps: above them upright, below them sideways. A finger over a bar opens it; letting go right there keeps the same place in that bar. With more than 8 bars there are two rows of them, and on the way back from the far one to the steps the near one only opens a bar if the finger rests on it |
| 2026-12-26 | Dragging from an empty step still paints. Dragging no longer wipes a row of notes, since that is now moving; a tap removes one |
| 2026-12-30 | Cutting a sample, asked for by André: the last 4 minutes lie on a tape, and a part of 1 beat to 8 bars is dragged into place from beat to beat, or cut freely with a close look at either end. Opened from the menu or from a pad. It works on a copy, so the jam plays on. A part is at most 60 seconds, as on a pad |
| 2026-12-30 | A cut is listened to alone: the jam runs on unheard and comes back. What is heard that way is not recorded, and neither is the metronome any more |
| 2026-12-30 | A cut of 1 beat to 4 bars on a pad follows the tempo. Without a free pad, a sampler is added |
| 2026-12-30 | Into the K.O. II a cut is played over the USB cable, which that box records by itself from OS 2.5 on: 20 s in stereo, 40 s in mono. Its own sample tool does not run on phones |
| 2026-12-30 | A Syntakt has samples from OS 1.40 on: 64 of them, 5 s each, mono, 48 kHz. It cannot record, and only Elektron's Transfer on Windows or Mac puts them there, so from a phone Härd can only save a file that fits |
| 2026-12-30 | A page that only plays other gear, asked for by André for the Syntakt: keys, one-finger chords and an arp, under "Play other gear" in the menu. The phone stays silent, and nothing on it is part of the jam; its settings belong to the phone. It takes no track |
| 2026-12-30 | What Hold keeps sounding there goes on while other pages are open. Stop silences it. Keys and pads on other gear go through its chords and arp while the page is open |
| 2026-12-30 | A Syntakt track plays one note at a time, so the notes of a chord can go to a channel each, up to four. The guide for connecting a Syntakt is in the app, so it is there offline |
| 2026-12-30 | Notes, step by step: Edit has "Show its notes", a chart of what a variation really plays, to be read and keyed into other gear by hand. Chords and the arp are written out as single notes, worked out by the same sequencer and arp that play them. A test compares it with the engine |
| 2026-12-30 | An arp that does not fit the variation is shown until it comes round, 16 bars at most, and the chart says after how many boxes the line repeats. Notes between the steps get finer boxes, as many as the Syntakt has at 2X or 3/2X; where those do not fit either, a box says how late its note is. A random arp is shown as one way it can go |
| 2026-12-30 | The chart names octaves as the Syntakt does, where the middle C is C5, unless Härd's own names are chosen there. The rest of Härd and the K.O. II call it C4 |
| 2026-12-30 | Many steps at once: "Choose steps" under Edit, or "Choose more steps" in the menu of a step. While choosing, a tap or a finger that slides marks steps instead of writing them, and what can be done to them is where the knobs were, so the steps and pads stay in reach. Done or Android's back leaves it |
| 2026-12-30 | The chosen steps get the same chance, repeats, length, accent, ghost or knobs, or are removed, and one undo takes it back. Notes, Bar, Every 2 and Every 4 choose at once; the last two count from the first chosen step |
| 2026-12-30 | Copy takes the chosen steps with all that was set for them, empty ones too, and then each tap on a step puts them in from there: in another bar, another variation, or a track that takes the same notes. What is there is replaced, and what goes past the end is left out |
| 2026-12-30 | On drums and pads choosing is about the one hit last, or about all of them with "All drums". One drum can be pasted onto another. On a synth a long note counts as one, and a new length ends where the next chosen note begins |

---

## 12. Project instructions to paste

```text
We are building a jam-first groovebox as an installable web app for an Android phone.
Follow groovebox-plan.md. Work on one stage at a time, and go on to the next without waiting for my go-ahead.
Playback must never stop because of an edit, save, switch or screen change.
Keep the design original: own name, look, sounds and layout.
Plain HTML and JavaScript, no framework or build step. All audio runs in one AudioWorklet.
Test engines in Node, and test the interface at 412x760, 412x891 and 891x350.
I work only from my phone, so never ask me to use a computer or a terminal.
Keep replies short. After each change, tell me what to try and what to listen for.
Add new decisions to the decision log in groovebox-plan.md.
```

## 13. First message to send in the project

```text
Read groovebox-plan.md and glod-synth.html. Start stage 0.
First tell me, step by step for my phone, what you need me to set up on GitHub.
Then propose the file structure and the stress test before writing code.
```
