import { forms, mark } from '#src/mask';

const cfg = { label: 200 } as const;

const line = /^(?<quote>['"]?)(?<role>[\w-]+)(?: (?<name>"(?:[^"\\]|\\.)*"))?/u;

/**
 * Reads what an element is from its line in a snapshot, or from what a model
 * copied: its role and its name, or the text next to it if it has no name.
 *
 * @param text - The line.
 * @returns Such as `button "Pay"`.
 */
export function labelof(text: string): string {
  const own = text.trim().replace(/^- /u, '');
  const { quote = '', role = '', name } = line.exec(own)?.groups ?? {};
  // YAML doubles these inside of a quoted key.
  const plain = quote === "'" ? name?.replaceAll("''", "'") : name;
  if (plain !== undefined) {
    return `${role} ${plain}`;
  }
  const { words = '' } = /(?:^[\w-]+|\]'?): (?<words>.*)$/u.exec(own)?.groups ?? {};
  return (words === '' ? role : `${role}: ${words}`).slice(0, cfg.label).trim();
}

/**
 * Finds an element in a snapshot.
 *
 * @param text - The snapshot.
 * @param ref - The reference of the element, such as `e5`.
 * @returns What it is, if it is there.
 */
export function find(text: string, ref: string): string | undefined {
  const label = `[ref=${ref}]`;
  // The text of a page can look like a reference, but only after the colon.
  const own = text.split('\n').find((part) => {
    const at = part.indexOf(label);
    const before = part.slice(0, at).replaceAll(/"(?:[^"\\]|\\.)*"/gu, '');
    return at !== -1 && !before.includes('"') && !before.includes(': ');
  });
  return own === undefined ? undefined : labelof(own);
}

/** One part of a text. */
export type Part = { readonly text: string; readonly next?: number };

/**
 * Cuts a part out of a long text, at the end of a line if there is one.
 *
 * @param text - The whole text.
 * @param from - Where to begin.
 * @param size - How long it can be.
 * @returns The part, and where the next one begins.
 */
export function cut(text: string, from: number, size: number): Part {
  const rest = text.slice(from, from + size);
  if (from + size >= text.length) {
    return { text: rest };
  }
  const last = rest.lastIndexOf('\n');
  const end = last === -1 ? rest.length : last + 1;
  return { text: rest.slice(0, end).toWellFormed(), next: from + end };
}

/**
 * Hides the values of password fields, which a snapshot shows.
 *
 * @param text - The snapshot.
 * @param values - What is in those fields.
 * @returns The snapshot without them.
 */
export function blind(text: string, values: readonly string[]): string {
  const all = new Set(
    values
      .flatMap((value) => (value === '' ? [] : forms(value)))
      .flatMap((one) => [one, `"${one}"`]),
  );
  if (all.size === 0) {
    return text;
  }
  return text
    .split('\n')
    .map((part) => {
      const { head, value } =
        /^(?<head>\s*- '?textbox.*?\]'?: )(?<value>.*)$/u.exec(part)?.groups ?? {};
      return head !== undefined && value !== undefined && all.has(value) ? head + mark : part;
    })
    .join('\n');
}
