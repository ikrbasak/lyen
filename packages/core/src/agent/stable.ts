function isjson(value: object): value is { toJSON: () => unknown } {
  return 'toJSON' in value && typeof value.toJSON === 'function';
}

const opaque = new Set(['function', 'symbol', 'bigint']);

function isplain(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Writes plain data as a text that does not depend on the order of its keys.
 * Throws for a value whose content it cannot see, such as a function or a map,
 * because two different ones would look the same.
 *
 * @param value - Plain data.
 * @returns The text. Equal data gives an equal text.
 */
export function stable(value: unknown): string {
  if (typeof value === 'object' && value !== null) {
    if (Array.isArray(value)) {
      return `[${value.map((item) => stable(item)).join(',')}]`;
    }
    if (isjson(value)) {
      return stable(value.toJSON());
    }
    if (!isplain(value)) {
      throw new TypeError(`Cannot compare a ${value.constructor.name}`);
    }
    const items = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .toSorted(([left], [right]) => (left < right ? -1 : 1))
      .map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`);
    return `{${items.join(',')}}`;
  }
  if (opaque.has(typeof value)) {
    throw new TypeError(`Cannot compare a ${typeof value}`);
  }
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/**
 * Makes a short key from plain data.
 *
 * @param value - Plain data.
 * @returns A SHA-256 hash in hex.
 */
export async function hash(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(stable(value));
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).toHex();
}
