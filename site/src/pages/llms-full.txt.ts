import type { APIRoute } from 'astro';
import { pages, text } from '#src/text';

// All guides and examples in one file.
export const GET: APIRoute = async () => {
  const groups = await pages();
  const list = groups.flatMap(({ pages: all }) => all);
  return new Response(
    list
      .filter(({ id }) => !id.startsWith('reference/'))
      .map((page) => text(page))
      .join('\n---\n\n'),
  );
};
