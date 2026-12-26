/* What is left of a jam after it has been a file. Not a test itself. */
import { backup, readBackup } from '../js/files.js';

export const firstOf = read => read && { ...read, ...read.jams?.[0] };
export const throughFile = async (saved, soundOf = () => null) => firstOf(await readBackup(await backup(saved, soundOf)));
