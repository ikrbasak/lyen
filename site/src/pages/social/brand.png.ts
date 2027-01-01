import type { APIRoute } from 'astro';
import { draw } from '#src/card';

export const GET: APIRoute = async () => {
  const about = 'How Lyen looks, sounds and behaves, and why.';
  const image = await draw({ part: 'Brand', title: 'A socket, and the piece that fits', about });
  return new Response(image, { headers: { 'content-type': 'image/png' } });
};
