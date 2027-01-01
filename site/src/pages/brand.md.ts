import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { APIRoute } from 'astro';

// The brand page for programs: the same rules, as the repository has them.
export const GET: APIRoute = async () =>
  new Response(await readFile(path.resolve('../docs/design.md'), 'utf8'));
