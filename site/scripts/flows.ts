// Puts a drawing where a page says `{{flow checkout}}`. It runs the code of that page, with an app
// that does nothing, and draws what `checkout.graph` is, so the picture is always that of the code.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'astro/zod';
import { figure } from '#scripts/draw';

const cfg = {
  docs: path.resolve(import.meta.dirname, '../src/content/docs'),
  from: path.resolve(import.meta.dirname, '../.snippets'),
  out: path.resolve(import.meta.dirname, '../.snippets/run'),
  examples: path.resolve(import.meta.dirname, '../../examples'),
} as const;

const mark = /^\{\{flow (?<name>\w+)\}\}$/gmu;

const kinds = z.enum([
  'start',
  'end',
  'step',
  'map',
  'choice',
  'loop',
  'each',
  'sleep',
  'wait',
  'ask',
  'exit',
]);
const node = z.object({ id: z.string(), kind: kinds, label: z.string() });
const label = z.string().optional();
const edge = z
  .object({ from: z.string(), to: z.string(), label })
  .transform(({ label: why, ...ends }) => (why === undefined ? ends : { ...ends, label: why }));
const nodes = z.array(node);
const edges = z.array(edge);
const shape = z.object({ name: z.string(), graph: z.object({ nodes, edges }) });
const exported = z.record(z.string(), z.unknown());

// Whatever a page asks of its app or its clients, the answer is this, and it can be asked again.
const idle = `const idle = new Proxy(() => {}, { get: (_all, key) => (key === 'then' ? undefined : idle), apply: () => idle });
const names = ['db', 'mail', 'connect', 'bank', 'embedder', 'signal', 'session', 'token', 'env'];
Object.assign(globalThis, Object.fromEntries(names.map((name) => [name, idle])), { start: () => idle });
`;
// The fixture needs the clients while it loads, so they come first.
const setup = `import './idle.ts';
import * as fixture from '../../snippets/fixture.ts';
Object.assign(globalThis, fixture, { start: globalThis.start });
`;

async function load(page: string, names: readonly string[]): Promise<Record<string, unknown>> {
  if (page.startsWith('examples/')) {
    const file = path.join(cfg.examples, path.basename(page, '.md'), 'src/flows.ts');
    return exported.parse({ ...(await import(pathToFileURL(file).href)) });
  }
  const file = page.replaceAll('/', '-').replace(/md$/u, 'ts');
  const code = await readFile(path.join(cfg.from, file), 'utf8');
  const out = path.join(cfg.out, file);
  await writeFile(
    out,
    `import './setup.ts'; export const found = {}; const console = { log() {} };${code.replace(
      /\n(?<ends>\}+)\n$/u,
      `\nObject.assign(found, { ${names.join(', ')} });\n$<ends>\n`,
    )}`,
  );
  const all = exported.parse({ ...(await import(pathToFileURL(out).href)) });
  return exported.parse(all.found);
}

await rm(cfg.out, { recursive: true, force: true });
await mkdir(cfg.out, { recursive: true });
await writeFile(path.join(cfg.out, 'idle.ts'), idle);
await writeFile(path.join(cfg.out, 'setup.ts'), setup);

const files = await readdir(cfg.docs, { recursive: true });
const counts = await Promise.all(
  files
    .filter((page) => page.endsWith('.md') && !page.startsWith('reference'))
    .map(async (page) => {
      const file = path.join(cfg.docs, page);
      const text = await readFile(file, 'utf8');
      const names = [...text.matchAll(mark)].map(({ groups }) => groups?.name ?? '');
      if (names.length === 0) {
        return 0;
      }
      const found = await load(page, names);
      const drawn = text.replaceAll(mark, (_all, name: string) => {
        const { name: title, graph } = shape.parse(found[name]);
        return figure(name, title, graph);
      });
      await writeFile(file, drawn);
      return names.length;
    }),
);
console.log(`Drew ${counts.reduce((sum, one) => sum + one, 0)} workflows and graphs`);
