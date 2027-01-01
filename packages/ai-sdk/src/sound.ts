const cfg = {
  /** What providers take in one request. OpenAI says 25 MB. */
  most: 25_000_000,
  wav: { head: 44, chunk: 16, kind: 1, rest: 36 },
  sample: { bytes: 2, bits: 16 },
  rate: 24_000,
} as const;

const at = {
  size: 4,
  form: 8,
  chunk: 16,
  kind: 20,
  channels: 22,
  rate: 24,
  speed: 28,
  frame: 32,
  bits: 34,
  data: 36,
  length: 40,
} as const;

/** A media type in the words of the AI SDK. */
export type Format = { readonly type: string; readonly rate?: number };

/**
 * Reads a media type. What follows the type is left out, because providers read the file ending from
 * it, and a browser records `audio/webm;codecs=opus`.
 *
 * @param media - The media type.
 * @returns The type, and how many samples a second has if it is raw sound.
 */
export function formatof(media: string): Format {
  const [type = '', ...more] = media.toLowerCase().split(';');
  const rate = more
    .map((part) => /^\s*rate=(?<rate>\d+)\s*$/u.exec(part)?.groups?.rate)
    .find(Boolean);
  const name = type.trim();
  return name === 'audio/pcm' ? { type: name, rate: Number(rate ?? cfg.rate) } : { type: name };
}

/**
 * Puts raw sound in a WAV file, because a file says what is in it.
 *
 * @param data - Samples of 16 bits in one channel.
 * @param rate - How many samples a second has.
 * @returns The file.
 */
export function wav(data: Uint8Array, rate: number): Uint8Array {
  const file = Buffer.alloc(cfg.wav.head + data.length);
  const { bytes, bits } = cfg.sample;
  file.write('RIFF');
  file.writeUInt32LE(cfg.wav.rest + data.length, at.size);
  file.write('WAVEfmt ', at.form);
  file.writeUInt32LE(cfg.wav.chunk, at.chunk);
  file.writeUInt16LE(cfg.wav.kind, at.kind);
  file.writeUInt16LE(1, at.channels);
  file.writeUInt32LE(rate, at.rate);
  file.writeUInt32LE(rate * bytes, at.speed);
  file.writeUInt16LE(bytes, at.frame);
  file.writeUInt16LE(bits, at.bits);
  file.write('data', at.data);
  file.writeUInt32LE(data.length, at.length);
  file.set(data, cfg.wav.head);
  return file;
}

/**
 * Reads all pieces of a recording. Rejects as soon as it is longer than providers take.
 *
 * @param pieces - The recording.
 * @param signal - Stops it.
 * @returns The whole.
 */
export async function gather(
  pieces: AsyncIterable<Uint8Array>,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const all: Uint8Array[] = [];
  let size = 0;
  for await (const piece of pieces) {
    signal.throwIfAborted();
    size += piece.length;
    if (size > cfg.most) {
      throw new Error(`The recording is longer than ${cfg.most} bytes`);
    }
    all.push(piece);
  }
  return Buffer.concat(all);
}

export function bytesof(data: Uint8Array | string): Uint8Array {
  return typeof data === 'string' ? Buffer.from(data, 'base64') : data;
}
