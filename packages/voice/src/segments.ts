type Size = 'sentence' | 'word';

const made = new Map<Size, Intl.Segmenter>();

/**
 * Cuts a text into words or sentences. Together they are the text.
 *
 * @param text - Any text.
 * @param size - What to cut it into.
 * @returns The parts in order.
 */
export function segments(text: string, size: Size): Iterable<Intl.SegmentData> {
  // Made once it is needed, because it takes longer than all else when the package is loaded.
  const segmenter = made.get(size) ?? new Intl.Segmenter(undefined, { granularity: size });
  made.set(size, segmenter);
  return segmenter.segment(text);
}
