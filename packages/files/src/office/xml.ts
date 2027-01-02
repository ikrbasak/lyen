import { Parser } from 'htmlparser2';
import { FileError } from '#src/error';

// Large parts are read piece by piece, so that they are never one text in memory.
const cfg = { depth: 500, piece: 65_536, wide: { little: 65_534, big: 65_279 } } as const;

/** The attributes of an element, without prefixes. */
export type Attributes = ReadonlyMap<string, string>;

/** What to do with what is found, in the order of the part. Names have no prefixes. */
export type Visitor = {
  open?(name: string, attrs: Attributes): void;
  close?(name: string): void;
  text?(data: string): void;
  /** Leaves out an element with all that is in it. */
  skip?(name: string, attrs: Attributes): boolean;
};

function bare(name: string): string {
  return name.slice(name.indexOf(':') + 1);
}

// An element can have both `id` and `r:id`. The second one leads to another part.
function simple(attrs: Readonly<Record<string, string>>): Attributes {
  const res = new Map<string, string>();
  for (const [name, value] of Object.entries(attrs)) {
    const short = bare(name);
    if (short !== name || !res.has(short)) {
      res.set(short, value);
    }
  }
  return res;
}

function encoding(data: Uint8Array): string {
  const first = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const mark = data.length > 1 ? first.getUint16(0) : 0;
  if (mark === cfg.wide.little) {
    return 'utf-16le';
  }
  return mark === cfg.wide.big ? 'utf-16be' : 'utf8';
}

// Goes through a part. It knows no entities but those of XML, so nothing is fetched or repeated.
export function walk(data: Uint8Array, visitor: Visitor): void {
  let depth = 0;
  // How deep the outermost element is that is left out, or 0.
  let hidden = 0;
  const parser = new Parser(
    {
      onopentag: (full, raw): void => {
        depth += 1;
        if (depth > cfg.depth) {
          throw new FileError('limit', `has more than ${cfg.depth} elements inside each other`);
        }
        if (hidden === 0) {
          const name = bare(full);
          const attrs = simple(raw);
          if (visitor.skip?.(name, attrs) === true) {
            hidden = depth;
          } else {
            visitor.open?.(name, attrs);
          }
        }
      },
      onclosetag: (full): void => {
        if (hidden === 0) {
          visitor.close?.(bare(full));
        } else if (hidden === depth) {
          hidden = 0;
        }
        depth -= 1;
      },
      ontext: (text): void => {
        if (hidden === 0) {
          visitor.text?.(text);
        }
      },
    },
    { xmlMode: true },
  );
  const decoder = new TextDecoder(encoding(data));
  for (let at = 0; at < data.length; at += cfg.piece) {
    parser.write(decoder.decode(data.subarray(at, at + cfg.piece), { stream: true }));
  }
  parser.end(decoder.decode());
}

// Whether a switch is on. Without a value it is.
export function on(attrs: Attributes, name = 'val'): boolean {
  return !['0', 'false', 'off'].includes(attrs.get(name) ?? '');
}

// A whole number from an attribute, or `undefined`.
export function count(attrs: Attributes, name = 'val'): number | undefined {
  const value = Number(attrs.get(name) ?? Number.NaN);
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
