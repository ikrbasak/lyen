import type { APIRoute } from 'astro';
import { touch } from '#src/card';

export const GET: APIRoute = async () =>
  new Response(await touch(), { headers: { 'content-type': 'image/png' } });
