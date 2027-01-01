/** An event of the Realtime API, or a part of one. */
export type Json = Readonly<Record<string, unknown>>;

export function isjson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parse(text: unknown): unknown {
  try {
    return JSON.parse(String(text));
  } catch {
    return undefined;
  }
}

// What the server sends is not checked by anyone else, so a strange value becomes an empty one.
export function word(from: Json, key: string): string {
  const value = from[key];
  return typeof value === 'string' ? value : '';
}

export function count(from: Json, key: string): number {
  const value = from[key];
  return typeof value === 'number' ? value : 0;
}

export function inside(from: Json, key: string): Json {
  const value = from[key];
  return isjson(value) ? value : {};
}

export function many(from: Json, key: string): readonly Json[] {
  const value = from[key];
  return Array.isArray(value) ? value.filter((item) => isjson(item)) : [];
}

// What went wrong, in the words of the server.
export function trouble(from: Json): Error {
  const code = word(from, 'code');
  const text = word(from, 'message') || 'The realtime model failed';
  return new Error(code === '' ? text : `${text} (${code})`, { cause: from });
}
