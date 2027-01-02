import type { APIRoute } from 'astro';
import { cover } from '#src/card';

export const GET: APIRoute = async () =>
  new Response(await cover(), { headers: { 'content-type': 'image/png' } });
