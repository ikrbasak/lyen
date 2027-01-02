import { Buffer } from 'node:buffer';
import { promisify } from 'node:util';
import { crc32, inflateRaw } from 'node:zlib';
import { FileError } from '#src/error';

// Everything that is unpacked from one file together. Pictures and films are never unpacked.
const cfg = { size: 200_000_000 } as const;

// Where each value is, as the format of zip files says.
const end = { mark: 101_010_256, size: 22, comment: 65_535, count: 10, start: 16 } as const;
const entry = {
  mark: 33_639_248,
  size: 46,
  flags: 8,
  method: 10,
  sum: 16,
  packed: 20,
  name: 28,
  extra: 30,
  comment: 32,
  offset: 42,
} as const;
const local = { mark: 67_324_752, size: 30, name: 26, extra: 28 } as const;
const deflated = 8;
const pair = 2;
const inflate = promisify(inflateRaw);

/** The parts of a file, by their names. */
export type Zip = {
  /** Unpacks a part, or gives `undefined` if there is none. */
  read(name: string): Promise<Uint8Array | undefined>;
};

type Entry = Readonly<Record<'flags' | 'method' | 'sum' | 'packed' | 'offset', number>>;

function index(file: Buffer): Map<string, Entry> {
  let at = file.length - end.size;
  const last = Math.max(0, at - end.comment);
  while (at >= last && file.readUInt32LE(at) !== end.mark) {
    at -= 1;
  }
  if (at < last) {
    throw new Error('it is not a file of this kind, or its end is missing');
  }
  const found = new Map<string, Entry>();
  const count = file.readUInt16LE(at + end.count);
  let place = file.readUInt32LE(at + end.start);
  for (let item = 0; item < count; item += 1) {
    if (file.readUInt32LE(place) !== entry.mark) {
      throw new Error('its list of parts is broken');
    }
    const name = place + entry.size;
    const stop = name + file.readUInt16LE(place + entry.name);
    found.set(file.toString('utf8', name, stop).toLowerCase(), {
      flags: file.readUInt16LE(place + entry.flags),
      method: file.readUInt16LE(place + entry.method),
      sum: file.readUInt32LE(place + entry.sum),
      packed: file.readUInt32LE(place + entry.packed),
      offset: file.readUInt32LE(place + entry.offset),
    });
    place =
      stop + file.readUInt16LE(place + entry.extra) + file.readUInt16LE(place + entry.comment);
  }
  return found;
}

async function unpack(data: Uint8Array, method: number, left: number): Promise<Uint8Array> {
  if (method !== 0 && method !== deflated) {
    throw new Error('one of its parts is packed in an unusual way');
  }
  try {
    const res = method === 0 ? data : await inflate(data, { maxOutputLength: Math.max(1, left) });
    if (res.length <= left) {
      return res;
    }
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ERR_BUFFER_TOO_LARGE')) {
      throw error;
    }
  }
  throw new FileError('limit', `unpacks to more than ${cfg.size} bytes`);
}

// Opens a zip file. Throws if it is not one.
export function unzip(data: Uint8Array): Zip {
  const file = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const entries = index(file);
  let left: number = cfg.size;

  async function take({ flags, method, sum, packed, offset }: Entry): Promise<Uint8Array> {
    // The first flag.
    if (flags % pair === 1) {
      throw new FileError('locked', 'needs a password');
    }
    if (file.readUInt32LE(offset) !== local.mark) {
      throw new Error('one of its parts is missing');
    }
    const name = file.readUInt16LE(offset + local.name);
    const start = offset + local.size + name + file.readUInt16LE(offset + local.extra);
    const res = await unpack(file.subarray(start, start + packed), method, left);
    left -= res.length;
    if (crc32(res) !== sum) {
      throw new Error('one of its parts is broken');
    }
    return res;
  }

  const zip: Zip = {
    read: async (name) => {
      const own = entries.get(name.toLowerCase());
      return own ? take(own) : undefined;
    },
  };
  return zip;
}
