# Härd

A jam-first groovebox for the phone. Installable web app, plain HTML and JavaScript, no build step.

Live: https://andrejohanssonlindh.github.io/groovebox/

- `groovebox-plan.md`: the plan and its decision log
- `audio/`: everything that makes sound, run by the single AudioWorklet in `audio/worklet.js`. It has no browser dependencies apart from that file, so it also runs in Node
- `js/`: the screen. Only `js/audio.js` talks to the audio engine, and only `js/midi.js` to other gear
- `sw.js`: the offline copy

The screen has two kinds of pages. **Jam** and **Mix** are about the whole box. Every other page is one track, in that track's colour.

## Versions

The number is in `package.json`, and has nothing to do with the build stages in the plan.

- **1.0.1**: something was repaired. Run `node tests/stamp.js fix`
- **1.1.0**: something is new. Run `node tests/stamp.js feature`
- **2.0.0**: older jams can no longer be opened. This is not meant to happen

Raise it once for each change that goes to `main`. In between, `node tests/stamp.js` keeps the number and only updates the mark behind the +, which tells the phone that files have changed. If the VERSION line in `sw.js` conflicts in a merge, take either side of that line and run it again.

Saved jams have a format number of their own, `LATEST` in `js/upgrade.js`. It goes up with everything new that a jam can hold, and `tests/format.test.js` notices when it was forgotten.

After changing any app file, run `node tests/stamp.js` as above, then `npm test` and `npm run test:browser` (needs Playwright).
