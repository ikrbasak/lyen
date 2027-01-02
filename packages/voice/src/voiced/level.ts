// Loudness is the root of the mean square, from 0 to 1. The silence of a room changes slowly, and
// talking has gaps, so the quietest moments of the last seconds are the silence.
const cfg = { full: 32_768, above: 3, hold: 0.6, rise: 1.01, step: 0.00005 } as const;

function loudness(frame: Int16Array): number {
  const sum = frame.reduce((all, sample) => all + sample * sample, 0);
  return Math.sqrt(sum / frame.length) / cfg.full;
}

/**
 * Makes a detector that goes by loudness: who talks is clearly louder than the silence around them.
 *
 * @param least - How loud speech is at least.
 * @returns Whether somebody talks in a piece of sound. It remembers the pieces before.
 */
export function createLevel(least: number): (frame: Int16Array) => boolean {
  const now = { silence: 0, loud: false };
  return (frame) => {
    const level = loudness(frame);
    now.silence = Math.min(level, now.silence * cfg.rise + cfg.step);
    const limit = Math.max(least, now.silence * cfg.above);
    // The end of a word is quieter than its beginning.
    now.loud = level > (now.loud ? limit * cfg.hold : limit);
    return now.loud;
  };
}
