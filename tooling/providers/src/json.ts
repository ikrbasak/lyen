export type Json = Readonly<Record<string, unknown>>;

type More = { readonly at?: string; readonly status?: number; readonly code?: string };

// What a provider says when it does not take a request.
export class RefusedError extends Error {
  readonly status: number;
  readonly at: string | undefined;
  readonly code: string | undefined;

  constructor(message: string, { at, status = 400, code }: More = {}) {
    super(message);
    this.name = 'RefusedError';
    this.at = at;
    this.status = status;
    this.code = code;
  }
}

export function need(fine: boolean, message: string, more?: More): asserts fine {
  if (!fine) {
    throw new RefusedError(message, more);
  }
}

export function isjson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function record(value: unknown, at: string): Json {
  need(isjson(value), `Invalid type for '${at}': expected an object.`, { at });
  return value;
}

export function items(value: unknown, at: string): readonly unknown[] {
  need(Array.isArray(value), `Invalid type for '${at}': expected an array.`, { at });
  return value;
}

export function words(value: unknown, at: string): string {
  need(typeof value === 'string', `Invalid type for '${at}': expected a string.`, { at });
  return value;
}

// A provider that ignored a field with a typing error would hide it.
export function known(value: Json, keys: readonly string[], at = ''): void {
  for (const key of Object.keys(value)) {
    need(keys.includes(key), `Unknown parameter: '${at}${key}'.`, { at: `${at}${key}` });
  }
}

export function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const base64 = /^(?:[A-Za-z\d+/]{4})*(?:[A-Za-z\d+/]{2}==|[A-Za-z\d+/]{3}=)?$/u;

export function isbase64(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && base64.test(value);
}

const inline = /^data:(?<media>[a-z]+\/[\w.+-]+);base64,(?<data>.+)$/u;

// An address on the web, or a file as text with its type.
export function isaddress(value: string, media: RegExp): boolean {
  const { media: kind = '', data = '' } = inline.exec(value)?.groups ?? {};
  return /^https?:\/\//u.test(value) || (media.test(kind) && isbase64(data));
}
