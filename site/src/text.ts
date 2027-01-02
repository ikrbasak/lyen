import { getCollection } from 'astro:content';
import type { CollectionEntry } from 'astro:content';
import { sections } from '#src/sections';

type Page = CollectionEntry<'docs'>;

const site = 'https://ikrbasak.github.io';

/**
 * The address of the Markdown of a page.
 *
 * @param page - The page.
 * @returns The whole address.
 */
export function address(page: Page): string {
  return `${site}/lyen/${page.id}.md`;
}

/**
 * The text of a page for a program, with whole addresses.
 *
 * @param page - The page.
 * @returns Its title, its description and its Markdown.
 */
export function text(page: Page): string {
  const { data, body = '' } = page;
  const whole = body
    // A drawing in words.
    .replaceAll(
      /<figure class="flow.*? data-words="(?<words>[^"]*)".*?<\/figure>/gu,
      (_all, words: string) =>
        `Its shape: ${words.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')}.`,
    )
    .replaceAll(
      /\]\(\/lyen\/(?<to>[^)#]*?)\/?(?<hash>#[^)]*)?\)/gu,
      (_all, to: string, hash = '') => `](${site}/lyen/${to}.md${hash})`,
    )
    .trim();
  return `# ${data.title}\n\n> ${data.description ?? ''}\n\n${whole}\n`;
}

/**
 * All pages, in the order of the sidebar.
 *
 * @returns The pages of each part, those of the reference last.
 */
export async function pages(): Promise<readonly { label: string; pages: readonly Page[] }[]> {
  const all = await getCollection('docs', ({ id }) => id !== '404');
  return sections.flatMap(({ items }) =>
    items.map(({ label, items: links }) => ({
      label,
      pages: links.flatMap((link) => {
        if ('autogenerate' in link) {
          const { directory } = link.autogenerate;
          return all.filter(({ id }) => id === directory || id.startsWith(`${directory}/`));
        }
        return 'slug' in link ? all.filter(({ id }) => id === link.slug) : [];
      }),
    })),
  );
}
