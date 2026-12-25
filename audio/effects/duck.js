/* How long a ducked track takes to come back after a kick, in seconds, for a knob from 0 to 1. */
export const duckTime = v => .06 * Math.pow(16, v);
