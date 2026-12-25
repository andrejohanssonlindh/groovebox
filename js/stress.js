/* The stress test screen. The rules are in stress-run.js; this file shows them and moves the sound along. */
import { audio } from './audio.js';
import { drawScope } from './scope.js';
import { StressRun } from './stress-run.js';

const MAX = 64, SAVED = 'hard.stress';
const $ = id => document.getElementById(id);
const percent = x => x === null ? 'not measured' : `${Math.round(x * 100)}%`;
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const SETTINGS = { fast: 'Fastest response', safe: 'Safer' };
const VERDICTS = {
  fits: ['The plan fits this phone', '9 Glöds, the size of the full box, stay at half the time or less.'],
  tight: ['It works, with little room for heat', '9 Glöds play without gaps but use more than half the time.'],
  over: ['Glöd needs to get cheaper first', 'Fewer than 9 Glöds held for 10 minutes.']
};

let run = null, timer = 0, frame = 0, lock = null, version = '', onclose = () => {};

const show = part => { for (const id of ['stress-setup', 'stress-live', 'stress-result']) $(id).hidden = id !== part; $('stress').scrollTop = 0; };
const load = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || {}; } catch { return {}; } };

async function keepAwake() { try { lock = await navigator.wakeLock.request('screen'); } catch { lock = null; } }

function resultText(r) {
  return [
    `Härd stress test, version ${r.version}, ${r.date}`,
    `Setting: ${SETTINGS[r.setting]}`,
    `Held for 10 minutes: ${r.held} Glöds`,
    `Limit before gaps: ${r.limit}${r.atMax ? ' or more' : ''}`,
    `Gaps while holding: ${r.gaps}${r.counted ? '' : ' (estimated, this Chrome has no counter)'}`,
    `Load, first minute: ${percent(r.loadStart)}`, `Load, last minute: ${percent(r.loadEnd)}`,
    `9 Glöds would use about: ${percent(r.nine)}`,
    `Sound delay: ${Math.round(r.delay * 1000)} ms at ${r.rate} Hz`,
    navigator.userAgent
  ].join('\n');
}

function showResult(r) {
  const [title, detail] = VERDICTS[r.verdict];
  $('verdict').textContent = title; $('verdict-detail').textContent = detail; $('stress-result').dataset.verdict = r.verdict;
  $('result-held').textContent = r.held;
  const rows = [
    ['Setting', SETTINGS[r.setting]], ['Limit before gaps', `${r.limit}${r.atMax ? ' or more' : ''}`],
    [r.counted ? 'Gaps while holding' : 'Gaps while holding (estimated)', r.gaps],
    ['Load, first minute', percent(r.loadStart)], ['Load, last minute', percent(r.loadEnd)],
    ['9 Glöds would use about', percent(r.nine)], ['Sound delay', `${Math.round(r.delay * 1000)} ms`], ['Version', r.version], ['Date', r.date]
  ];
  $('result-rows').replaceChildren(...rows.map(([k, v]) => { const d = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; d.append(a, b); return d; }));
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(resultText(r)); $('copy').textContent = 'Copied'; } catch { $('copy').textContent = 'Could not copy. Take a screenshot'; }
    setTimeout(() => { $('copy').textContent = 'Copy result'; }, 2500);
  };
  show('stress-result');
}

function showSetup(message = '') {
  $('stress-message').textContent = message; $('stress-message').hidden = !message;
  const saved = load();
  $('saved').replaceChildren(...Object.values(saved).map(r => { const b = document.createElement('button'); b.className = 'quiet'; b.textContent = `Last result, ${SETTINGS[r.setting].toLowerCase()}: ${r.held} Glöds`; b.onclick = () => showResult(r); return b; }));
  show('stress-setup');
}

function draw() {
  frame = requestAnimationFrame(draw);
  drawScope($('stress-scope'));
}

function endSound() {
  clearInterval(timer); cancelAnimationFrame(frame); lock?.release().catch(() => {}); lock = null;
  audio.onload(() => {});
  audio.send({ t: 'stress', count: 0 }); // fade out first, then let go of the test Glöds
  setTimeout(() => { if (!run) audio.send({ t: 'stress', count: null }); }, 500);
}

function finish() {
  const setting = audio.setting, r = { ...run.result(), setting, delay: audio.delay, rate: audio.sampleRate, counted: audio.countsGaps, version, date: new Date().toLocaleString('sv-SE').slice(0, 16) };
  run = null; endSound();
  try { localStorage.setItem(SAVED, JSON.stringify({ ...load(), [setting]: r })); } catch { /* the result is still on screen */ }
  showResult(r);
}

function cancel(message) { if (!run) return; run = null; endSound(); showSetup(message); }

async function begin() {
  const setting = document.querySelector('input[name=buffer]:checked').value;
  $('begin').disabled = true;
  try { await audio.restart(setting); } catch { $('begin').disabled = false; return showSetup('The sound could not start. Close the app, open it again and retry.'); }
  $('begin').disabled = false;
  keepAwake();
  const mine = run = new StressRun(MAX); let sent = 0, latest = 0;
  audio.onload(x => { latest = x; });
  const t0 = performance.now();
  const step = () => {
    if (run !== mine) return;
    mine.tick((performance.now() - t0) / 1000, audio.gaps, latest);
    if (mine.phase === 'done') return finish();
    if (mine.count !== sent) audio.send({ t: 'stress', count: sent = mine.count });
    const soak = mine.phase === 'soak';
    $('phase').textContent = soak ? 'Holding for 10 minutes' : 'Finding the limit';
    $('live-count').textContent = mine.count;
    $('live-time').textContent = soak ? `${clock(mine.remaining)} left` : 'One more every 5 seconds';
    $('live-load').textContent = percent(latest);
    $('live-gaps').textContent = soak ? mine.totalGaps : audio.gaps;
  };
  show('stress-live'); step(); timer = setInterval(step, 1000); draw();
}

export function initStress(options) {
  onclose = options.onclose;
  $('begin').onclick = begin;
  $('stop').onclick = () => cancel('Stopped. Nothing was saved.');
  $('again').onclick = () => showSetup();
  for (const b of document.querySelectorAll('.stress-close')) b.onclick = () => { $('stress').hidden = true; onclose(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel('The test stopped because the app left the screen. Keep it open and try again.'); });
  audio.onstate(() => { options.onstate(); if (run && audio.started && !audio.running) cancel('The phone paused the sound, so the test stopped. Try again.'); });
}

export function openStress(appVersion) { version = appVersion; $('stress').hidden = false; showSetup(); }
