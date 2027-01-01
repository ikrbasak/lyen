import { bare } from '#scripts/prose';

/** A page of the reference. */
export type Page = {
  readonly title: string;
  readonly about: string;
  readonly parts: readonly string[];
  readonly order?: number;
  readonly label?: string;
};

/**
 * Writes a page as Markdown.
 *
 * @param one - The page.
 * @returns The text of its file.
 */
export function page(one: Page): string {
  const { title, about, parts, order: place, label } = one;
  const side = [
    ...(place === undefined ? [] : [`  order: ${place}`]),
    ...(label === undefined ? [] : [`  label: ${JSON.stringify(label)}`]),
  ];
  return [
    '---',
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(bare(about).replaceAll(/\[|\]\([^)]*\)/gu, ''))}`,
    'editUrl: false',
    ...(side.length > 0 ? ['sidebar:', ...side] : []),
    '---',
    '',
    parts.filter((part) => part !== '').join('\n\n'),
    '',
  ].join('\n');
}
