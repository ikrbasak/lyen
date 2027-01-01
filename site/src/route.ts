import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { size } from '#src/card';
import { sections } from '#src/sections';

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

// Each section has a sidebar of its own, or the reference would hide the guide.
export const onRequest = defineRouteMiddleware(({ locals }) => {
  const { starlightRoute: route } = locals;
  const image = route.id === '' || route.id === '404' ? 'social' : `social/${route.id}`;
  const tags = {
    'og:image': `https://ikrbasak.github.io/lyen/${image}.png`,
    'og:image:alt': `Lyen: ${route.entry.data.title}`,
    'og:image:width': String(size.width),
    'og:image:height': String(size.height),
  };
  route.head.push(
    ...Object.entries(tags).map(([property, content]) => ({
      tag: 'meta' as const,
      attrs: { property, content },
      content: '',
    })),
  );
  const label = within(route.id);
  const found = route.sidebar.find((entry) => entry.type === 'group' && entry.label === label);
  if (found?.type === 'group') {
    route.sidebar = found.entries;
  }
});
