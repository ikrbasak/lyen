export const mark = '[secret]';

/** Keeps the values that a model must not see out of texts. */
export type Mask = {
  readonly add: (value: string) => void;
  /** Replaces the secrets of the session. */
  readonly hide: (text: string) => string;
  /** How often a secret of the session is in a text. */
  readonly count: (text: string) => number;
};

// What an address makes of a value in each of its parts.
function inurl(value: string): readonly string[] {
  const url = new URL('http://x');
  const parts = [encodeURIComponent(value), value].flatMap((text) => {
    Object.assign(url, { search: text, hash: text, pathname: text });
    return [url.search, url.hash, url.pathname];
  });
  return parts.map((part) => part.slice(1));
}

// The ways in which a page, an address and a snapshot write the same value.
export function forms(value: string): readonly string[] {
  const text = JSON.stringify(value).slice(1, -1);
  const trimmed = value.trim();
  const query = new URLSearchParams({ value }).toString().slice('value='.length);
  return [value, trimmed, text, value.replaceAll("'", "''"), query, ...inurl(value)];
}

function without(text: string, values: Iterable<string>): string {
  // The longest first, because one can be a part of another.
  const all = [...new Set([...values].flatMap((value) => forms(value)))]
    .filter((value) => value !== '')
    .toSorted((left, right) => right.length - left.length);
  let rest = text;
  for (const value of all) {
    rest = rest.replaceAll(value, () => mark);
  }
  return rest;
}

/**
 * Makes a mask for one session.
 *
 * @returns The mask. It knows no secret yet.
 */
export function masked(): Mask {
  const secrets = new Set<string>();
  const res: Mask = {
    add: (value) => {
      secrets.add(value);
    },
    hide: (text) => without(text, secrets),
    count: (text) => without(text, secrets).split(mark).length - text.split(mark).length,
  };
  return res;
}
