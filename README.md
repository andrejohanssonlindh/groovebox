# Härd

A jam-first groovebox for the phone. Installable web app, plain HTML and JavaScript, no build step.

Live: https://andrejohanssonlindh.github.io/groovebox/

- `groovebox-plan.md`: the plan and its decision log
- `audio/`: everything that makes sound, run by the single AudioWorklet in `audio/worklet.js`. It has no browser dependencies apart from that file, so it also runs in Node
- `js/`: the screen. Only `js/audio.js` talks to the audio engine
- `sw.js`: the offline copy

After changing any app file, run `node tests/stamp.js` to update the version, then `npm test` and `npm run test:browser` (needs Playwright).
