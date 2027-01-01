import type { APIRoute, GetStaticPaths, GetStaticPathsItem } from 'astro';
import { inks } from '#src/brand/inks';
import { mark } from '#src/mark';

type Ink = { readonly body: string; readonly piece: string };

function logo({ body, piece }: Ink): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 288 104" role="img"><title>Lyen</title><path fill="${body}" d="${mark.body}" ${mark.fit}/><path fill="${piece}" d="${mark.piece}" ${mark.fit}/><path fill="${body}" d="${mark.word}"/></svg>\n`;
}

function alone({ body, piece }: Ink): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img"><title>Lyen</title><path fill="${body}" d="${mark.body}"/><path fill="${piece}" d="${mark.piece}"/></svg>\n`;
}

// The logo to take away, for dark and light places and in one color.
export const getStaticPaths = ((): GetStaticPathsItem[] =>
  Object.entries(inks).flatMap(([name, ink]) => [
    { params: { file: `lyen-logo-${name}` }, props: { text: logo(ink) } },
    { params: { file: `lyen-mark-${name}` }, props: { text: alone(ink) } },
  ])) satisfies GetStaticPaths;

export const GET: APIRoute<{ text: string }> = ({ props }) =>
  new Response(props.text, { headers: { 'content-type': 'image/svg+xml' } });
