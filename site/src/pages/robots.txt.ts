import type { APIRoute } from 'astro';

// Everyone may read everything, also those that train models or answer questions with it.
export const GET: APIRoute = ({ site }) => {
  const map = new URL('/lyen/sitemap-index.xml', site);
  return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${map.href}\n`);
};
