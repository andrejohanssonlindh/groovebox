/* Light or dark. 'auto' follows the phone. index.html applies the same choice before the first frame. */
const KEY = 'hard.look', dark = matchMedia('(prefers-color-scheme: dark)'); let changed = () => {};

export const look = () => { try { return localStorage.getItem(KEY) || 'auto'; } catch { return 'auto'; } };
function apply() {
  const theme = look() === 'auto' ? dark.matches ? 'dark' : 'light' : look(), root = document.documentElement, was = root.dataset.theme; root.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--tile').trim(); if (was !== theme) changed();
}
export function setLook(v) { try { localStorage.setItem(KEY, v); } catch { /* it lasts until the app is closed */ } apply(); }
export function startLook(fn) { changed = fn; dark.addEventListener('change', apply); apply(); }
