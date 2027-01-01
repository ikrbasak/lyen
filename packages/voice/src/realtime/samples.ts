// Samples of 16 bits.
const cfg = { bytes: 2 } as const;

/**
 * Keeps samples whole, because the pieces of a stream can end in the middle of one.
 *
 * @param send - Gets what is whole, as base64.
 * @returns A function that takes the pieces.
 */
export function samples(send: (audio: string) => void): (data: Uint8Array) => void {
  const now = { rest: Buffer.alloc(0) };
  return (data) => {
    const all = Buffer.concat([now.rest, data]);
    const size = all.length - (all.length % cfg.bytes);
    now.rest = all.subarray(size);
    if (size > 0) {
      send(all.toString('base64', 0, size));
    }
  };
}
