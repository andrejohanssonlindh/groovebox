/* What jams are called: a made-up name to begin with, and a number behind it when there are several. */
export const LONGEST_NAME = 28;
const FIRST = ['Amber', 'Birch', 'Blue', 'Brass', 'Cinder', 'Cobalt', 'Copper', 'Early', 'Frosty', 'Humming', 'Iron', 'Late', 'Linen', 'Low', 'Mossy', 'Northern', 'Paper', 'Quiet', 'Rusty', 'Salty', 'Slow', 'Velvet', 'Warm', 'Woolly'];
const LAST = ['attic', 'bridge', 'cabin', 'chimney', 'corridor', 'ferry', 'garden', 'harbour', 'kettle', 'kitchen', 'ladder', 'lantern', 'mitten', 'orchard', 'pantry', 'platform', 'river', 'signal', 'sledge', 'stairs', 'stove', 'tram', 'window', 'workshop'];
const any = list => list[Math.floor(Math.random() * list.length)];
export const madeUpName = () => `${any(FIRST)} ${any(LAST)}`;
export const cleanName = v => String(v ?? '').trim().slice(0, LONGEST_NAME).trim();

/* "Copper kettle" becomes "Copper kettle 2", or the first number that nobody has */
export function nextName(name, taken) {
  const root = name.replace(/ \d{1,3}$/, ''); let n = 2, next;
  do { const end = ` ${n++}`; next = root.slice(0, LONGEST_NAME - end.length).trim() + end; } while (taken.includes(next));
  return next;
}
