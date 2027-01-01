export type Data = Readonly<Record<string, unknown>>;

export function isdata(value: unknown): value is Data {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Reads a field of data that nobody has checked. What is missing or of another kind is `undefined`.
export function part(value: unknown, key: string): Data | undefined {
  const inner = isdata(value) ? value[key] : undefined;
  return isdata(inner) ? inner : undefined;
}

export function text(value: unknown, key: string): string | undefined {
  const inner = isdata(value) ? value[key] : undefined;
  return typeof inner === 'string' && inner !== '' ? inner : undefined;
}

export function list(value: unknown, key: string): readonly unknown[] {
  const inner: unknown = isdata(value) ? value[key] : undefined;
  return Array.isArray(inner) ? inner : [];
}

export function parse(source: string): unknown {
  try {
    const value: unknown = JSON.parse(source);
    return value;
  } catch {
    return undefined;
  }
}
