/* Keeps the screen on for as long as anyone here needs it: the groove, or the stress test. */
const reasons = new Set(); let lock = null, asking = false;

async function apply() {
  if (asking) return;
  if (reasons.size && !lock && !document.hidden && navigator.wakeLock) {
    asking = true;
    try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { lock = null; }
    asking = false;
  }
  if (!reasons.size && lock) lock.release().catch(() => {});
}
export function keepAwake(reason, on) { if (reasons.has(reason) === on) return; if (on) reasons.add(reason); else reasons.delete(reason); apply(); }
document.addEventListener('visibilitychange', apply); // the phone lets go of the screen whenever the app is left
