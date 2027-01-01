import { declared } from '#scripts/declared';
import type { Declared, Doc } from '#scripts/declared';

/** A package, and where its names are described. */
export type Source = {
  readonly folder: string;
  readonly about: string;
  readonly from: Declared;
  /** Where each name is described. */
  readonly places: ReadonlyMap<string, string>;
};

/**
 * The part of an address for a name.
 *
 * @param name - The name.
 * @returns It in small letters.
 */
export function slug(name: string): string {
  return name.toLowerCase();
}

/**
 * The first sentence of a text.
 *
 * @param text - The text.
 * @returns The sentence.
 */
export function first(text: string): string {
  const line = text.split('\n\n')[0]?.replaceAll('\n', ' ') ?? '';
  return /^.*?[.:](?=\s|$)/u.exec(line)?.[0].replace(/:$/u, '.') ?? line;
}

/**
 * Turns `{@link}` into links of Markdown.
 *
 * @param text - The text.
 * @param source - The package.
 * @returns The text with links.
 */
export function linked(text: string, source: Source): string {
  return text.replaceAll(/\{@link (?<name>[^\s}|]+)[^}]*\}/gu, (_all, name: string) => {
    const place = source.places.get(name);
    return place === undefined ? `\`${name}\`` : `[\`${name}\`](${place})`;
  });
}

/**
 * The text without links.
 *
 * @param text - The text.
 * @returns The text with the names only.
 */
export function bare(text: string): string {
  return linked(text, { folder: '', about: '', from: declared(''), places: new Map() });
}

/**
 * A block of TypeScript.
 *
 * @param text - The code.
 * @returns The block.
 */
export function code(text: string): string {
  return `\`\`\`ts\n${text}\n\`\`\``;
}

/**
 * Links to the types that a type uses.
 *
 * @param type - The type.
 * @param source - The package.
 * @returns A sentence, or nothing.
 */
export function related(type: string, source: Source): string {
  const names = new Set(type.match(/\b[A-Z]\w+\b(?!\$)/gu));
  const links = [...names].flatMap((name) => {
    const place = source.places.get(name);
    return place === undefined ? [] : [`[\`${name}\`](${place})`];
  });
  return links.length === 0 ? '' : `See ${links.join(', ')}.`;
}

/**
 * Moves a type to the left.
 *
 * @param type - The type.
 * @returns The type without the spaces that all its lines share.
 */
export function outdent(type: string): string {
  const lines = type.split('\n');
  const spaces = lines
    .slice(1)
    .flatMap((line) => (line.trim() === '' ? [] : [/^ */u.exec(line)?.[0].length ?? 0]));
  const least = Math.min(...spaces, Number.MAX_SAFE_INTEGER);
  return [lines[0], ...lines.slice(1).map((line) => line.slice(least))].join('\n');
}

/**
 * What follows after the first sentence.
 *
 * @param doc - The comment.
 * @param source - The package.
 * @returns The text with links.
 */
export function rest(doc: Doc, source: Source): string {
  const text = doc.text.replaceAll('\n', ' ').startsWith(first(doc.text))
    ? doc.text.replace(/^[\s\S]*?[.:](?=\s|$)\s*/u, '')
    : doc.text;
  return linked(text, source);
}

/**
 * Makes the first letter large.
 *
 * @param text - The text.
 * @returns The text.
 */
export function titled(text: string): string {
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}
