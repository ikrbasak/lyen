import { getCollection } from 'astro:content';
import type { APIRoute, GetStaticPaths, GetStaticPathsItem } from 'astro';
import { text } from '#src/text';

// The Markdown of each page, for programs.
export const getStaticPaths = (async (): Promise<GetStaticPathsItem[]> => {
  const all = await getCollection('docs', ({ id }) => id !== '404');
  return all.map((page) => ({ params: { slug: page.id }, props: { text: text(page) } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<{ text: string }> = ({ props }) => new Response(props.text);
