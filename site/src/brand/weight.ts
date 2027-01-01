// What the packages weigh, measured when the site is built.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { z } from 'astro/zod';

const cfg = { from: path.resolve('../packages'), level: 9, kilo: 1000 } as const;

const about = z.object({
  name: z.string(),
  dependencies: z.record(z.string(), z.string()).default({}),
});

/** Each package: its name, its code in kB after gzip, and what it installs. The largest is first. */
export const packages = readdirSync(cfg.from)
  .map((folder) => {
    const from = path.join(cfg.from, folder);
    const text = readFileSync(path.join(from, 'package.json'), 'utf8');
    const { name, dependencies } = about.parse(JSON.parse(text));
    const code = readdirSync(path.join(from, 'dist'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.mjs'))
      .map((file) => readFileSync(path.join(from, 'dist', file)));
    const size = gzipSync(Buffer.concat(code), { level: cfg.level }).length / cfg.kilo;
    return { name, size, needs: Object.keys(dependencies) };
  })
  .toSorted((one, two) => two.size - one.size);
