/* Keys, scales and chords. A note is a number, 60 being the C in the middle. */
export const KEYS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const MINOR = [0, 2, 3, 5, 7, 8, 10], MAJOR = [0, 2, 4, 5, 7, 9, 11];
/* Scales with fewer than seven notes borrow their chords from a full one */
export const SCALES = {
  minor: { name: 'Minor', notes: MINOR }, major: { name: 'Major', notes: MAJOR },
  dorian: { name: 'Dorian', notes: [0, 2, 3, 5, 7, 9, 10] }, phrygian: { name: 'Phrygian', notes: [0, 1, 3, 5, 7, 8, 10] },
  mixolydian: { name: 'Mixolydian', notes: [0, 2, 4, 5, 7, 9, 10] }, harmonic: { name: 'Harmonic minor', notes: [0, 2, 3, 5, 7, 8, 11] },
  minor5: { name: 'Minor, five notes', notes: [0, 3, 5, 7, 10], chords: MINOR }, major5: { name: 'Major, five notes', notes: [0, 2, 4, 7, 9], chords: MAJOR }
};
/* What one finger plays, as steps up the scale */
export const CHORDS = { single: { name: 'Notes', steps: [0] }, triad: { name: 'Triad', steps: [0, 2, 4] }, seventh: { name: '7th', steps: [0, 2, 4, 6] }, ninth: { name: '9th', steps: [0, 2, 6, 8] }, sus: { name: 'Sus', steps: [0, 3, 4] }, open: { name: 'Open', steps: [0, 4, 9] } };

/* How the arp goes through the notes, in the order they are shown, and how fast: the order of ARP_SPEEDS */
export const ARP_NAMES = { up: 'Up', down: 'Down', both: 'Up and down', played: 'As played', bass: 'Bass between', outside: 'Outside in', random: 'Random', chord: 'All at once' };
export const ARP_TIMES = ['½ step', '⅙ beat', '1 step', '⅓ beat', '2 steps', '3 steps', '1 beat', '2 beats'];

export const inScale = (n, key, scale) => SCALES[scale].notes.includes(((n - key) % 12 + 12) % 12);
/* The chord on a note, built from the notes of the key. On a note outside the key it is built upwards from there.
   With fewer voices than notes, the third note goes first: the root, the note above it and the top one say the most. */
export function chordOn(n, kind, key, scale, voices = 4) {
  const S = SCALES[scale], full = S.chords || S.notes, ladder = [n]; for (let x = n + 1; ladder.length < 11; x++) if (full.includes(((x - key) % 12 + 12) % 12)) ladder.push(x);
  let notes = CHORDS[kind].steps.map(s => ladder[s]); while (notes.length > voices) notes.splice(Math.min(2, notes.length - 1), 1); while (notes.at(-1) > 120) notes = notes.map(x => x - 12); return notes;
}

const SHAPES = { '0 4 7': '', '0 3 7': 'm', '0 3 6': '°', '0 4 8': '+', '0 5 7': 'sus4', '0 2 7': 'sus2', '0 4 7 11': 'maj7', '0 4 7 10': '7', '0 3 7 10': 'm7', '0 3 6 10': 'm7♭5', '0 3 7 11': 'mM7', '0 3 6 9': '°7', '0 2 3 10': 'm9', '0 2 4 11': 'maj9', '0 2 4 10': '9', '0 1 3 10': 'm7♭9', '0 1 4 10': '7♭9', '0 2 3 11': 'mM9', '0 7': '5', '0 3 10': 'm7', '0 4 10': '7', '0 4 11': 'maj7', '0 3 11': 'mM7', '0 2 3': 'madd9', '0 2 4': 'add9' };
/* The name of a chord, or null when it has no common one. The lowest note is tried as the root first. */
export function chordName(notes) {
  if (notes.length < 2) return null;
  const low = Math.min(...notes), set = [...new Set(notes.map(n => n % 12))];
  for (const root of [low % 12, ...set.filter(x => x !== low % 12)]) { const shape = SHAPES[set.map(x => (x - root + 12) % 12).sort((a, b) => a - b).join(' ')]; if (shape !== undefined) return KEYS[root] + shape; }
  return null;
}
