// What search engines, and programs that answer questions, get to know about each page.
import type { StarlightRouteData } from '@astrojs/starlight/route-data';
import { sections } from '#src/sections';

const site = 'https://ikrbasak.github.io/lyen/';
/** Proves to Google Search Console that the site belongs to the owner. Everybody may see it. */
export const proof = 'VbECIirfBtwZC3ta6HhKMRiN2ocvuRAmrWY38d0LEcU';

const project = {
  '@type': 'SoftwareSourceCode',
  name: 'Lyen',
  codeRepository: 'https://github.com/ikrbasak/lyen',
  programmingLanguage: 'TypeScript',
  runtimePlatform: 'Node.js',
  license: 'https://opensource.org/license/mit',
} as const;

/**
 * Finds the section that a page is in.
 *
 * @param id - The id of the page, such as `reference/core/tool`.
 * @returns The label of the section.
 */
export function within(id: string): string {
  const [first] = id.split('/');
  return sections.find(({ label }) => label.toLowerCase() === first)?.label ?? 'Guide';
}

// Several packages have a page such as `Types`, and a guide and an example can share a name. In a list
// of results, each needs to say which one it is.
function named(id: string, title: string): string {
  const [first, name] = id.split('/');
  if (first === 'reference' && !title.startsWith('@')) {
    return `${title} in @lyen/${name}`;
  }
  return first === 'examples' && name !== undefined ? `Example: ${title}` : title;
}

// What the page is, for search engines and for programs that answer questions with it.
function data(id: string, title: string, about: string): object {
  if (id === '') {
    const page = {
      '@type': 'WebSite',
      name: 'Lyen',
      url: site,
      description: about,
      inLanguage: 'en',
    };
    return {
      '@context': 'https://schema.org',
      '@graph': [page, { ...project, description: about }],
    };
  }
  const label = within(id);
  const home = sections.find((one) => one.label === label)?.home ?? '';
  const steps = [
    { name: 'Lyen', item: site },
    { name: label, item: `${site}${home}/` },
    { name: title, item: `${site}${id}/` },
  ];
  const crumbs = steps.map(({ name, item }, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name,
    item,
  }));
  const page = {
    '@type': 'TechArticle',
    headline: title,
    description: about,
    url: `${site}${id}/`,
    inLanguage: 'en',
    isPartOf: { '@type': 'WebSite', name: 'Lyen', url: site },
    about: project,
  };
  const graph = [page, { '@type': 'BreadcrumbList', itemListElement: crumbs }];
  return { '@context': 'https://schema.org', '@graph': graph };
}

/**
 * Gives a page a title that no other has, its data for search engines, and the address of its
 * Markdown.
 *
 * @param route - The page. Its head is changed.
 */
export function explain(route: StarlightRouteData): void {
  const { id, head, entry } = route;
  const { title, description = '' } = entry.data;
  const name = named(id, title);
  for (const tag of head) {
    if (tag.tag === 'title' && name !== title) {
      tag.content = `${name} | Lyen`;
    }
    if (tag.attrs?.property === 'og:title') {
      tag.attrs.content = name;
    }
  }
  if (id === '404') {
    return;
  }
  // A `<` could end the script.
  const content = JSON.stringify(data(id, name, description)).replaceAll('<', String.raw`\u003c`);
  const isHome = id === '';
  const href = isHome ? '/lyen/llms.txt' : `/lyen/${id}.md`;
  const type = isHome ? 'text/plain' : 'text/markdown';
  head.push(
    { tag: 'script', attrs: { type: 'application/ld+json' }, content },
    { tag: 'link', attrs: { rel: 'alternate', type, href }, content: '' },
  );
}
