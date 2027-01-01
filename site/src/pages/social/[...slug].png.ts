import { getCollection } from 'astro:content';
import type { APIRoute, GetStaticPaths, GetStaticPathsItem } from 'astro';
import { draw } from '#src/card';
import type { Card } from '#src/card';
import { part } from '#src/sections';

// The picture of each page for previews of links.
export const getStaticPaths = (async (): Promise<GetStaticPathsItem[]> => {
  const all = await getCollection('docs', ({ id }) => id !== '404');
  return all.map(({ id, data: { title, description = '' } }) => ({
    params: { slug: id },
    props: { part: part(id), title, about: description },
  }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<Card> = async ({ props }) =>
  new Response(await draw(props), { headers: { 'content-type': 'image/png' } });
