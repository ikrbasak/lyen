import type { APIRoute } from 'astro';
import { about } from '#src/version';

// RFC 9116 wants a date that is less than a year away. Each release writes a new one.
const days = 360;

// Where to report a weakness, for people and for programs that look for it.
export const GET: APIRoute = ({ site }) => {
  const end = new Date();
  end.setUTCDate(end.getUTCDate() + days);
  end.setUTCHours(0, 0, 0, 0);
  const lines = [
    `Contact: ${about.home}/security/advisories/new`,
    `Expires: ${end.toISOString()}`,
    'Preferred-Languages: en',
    `Canonical: ${new URL('/lyen/.well-known/security.txt', site).href}`,
  ];
  return new Response(`${lines.join('\n')}\n`);
};
