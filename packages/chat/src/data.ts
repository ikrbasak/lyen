export type Data = Readonly<Record<string, unknown>>;

export function isdata(value: unknown): value is Data {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Reads nested data that nobody has checked. What is missing or of another kind is empty.
export function part(value: unknown, key: string): Data {
  const inner = isdata(value) ? value[key] : undefined;
  return isdata(inner) ? inner : {};
}

export function list(value: unknown, key: string): readonly Data[] {
  const inner = isdata(value) ? value[key] : undefined;
  return Array.isArray(inner) ? inner.filter((item) => isdata(item)) : [];
}

// A text, or a number that stands for an id.
export function text(value: unknown, key: string): string {
  const inner = isdata(value) ? value[key] : undefined;
  return typeof inner === 'string' || typeof inner === 'number' ? String(inner) : '';
}

export function size(value: unknown, key: string): number {
  const inner = isdata(value) ? value[key] : undefined;
  return typeof inner === 'number' && inner > 0 ? inner : 0;
}

export function parse(source: string): unknown {
  try {
    const value: unknown = JSON.parse(source);
    return value;
  } catch {
    return undefined;
  }
}
