// Compiles the code of the guide, and asks the compiler for the types that the pages show.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { serve } from '#scripts/hover';
import type { Wanted } from '#scripts/hover';

const cfg = {
  site: path.resolve(import.meta.dirname, '..'),
  docs: path.resolve(import.meta.dirname, '../src/content/docs'),
  out: path.resolve(import.meta.dirname, '../.snippets'),
  examples: path.resolve(import.meta.dirname, '../../examples'),
} as const;

type Block = {
  /** The line of its first code in the page, from 0. */
  readonly line: number;
  readonly title: string;
  readonly code: string;
};

function blocks(text: string): readonly Block[] {
  return [...text.matchAll(/^```ts(?<meta>[^\n]*)\n(?<code>[\s\S]*?)\n```$/gmu)].flatMap(
    ({ index, groups }) => {
      if (groups?.meta?.includes('loose') === true) {
        return [];
      }
      const title = /title="(?<title>[^"]+)"/u.exec(groups?.meta ?? '')?.groups?.title ?? '';
      const line = text.slice(0, index).split('\n').length;
      return [{ line, title, code: groups?.code ?? '' }];
    },
  );
}

const importing = /^import [^;]+;/gmu;

// One module for each page, in which each line is where it is in the page. Code can use what came
// before it, and can also define it again, so each block is inside of the one before.
function module(text: string): string {
  const lines = text.split('\n').map(() => '');
  const all = blocks(text);
  const imports = all.flatMap(({ code }) => code.match(importing) ?? []);
  for (const { line, code } of all) {
    lines[line - 1] = '{';
    const own = code
      .replaceAll(importing, (found) => found.replaceAll(/[^\n]/gu, ' '))
      .replaceAll(/^export (?=const|function|async|type)/gmu, '       ');
    for (const [index, one] of own.split('\n').entries()) {
      lines[line + index] = one;
    }
  }
  const once = [...new Set(imports.map((one) => one.replaceAll(/\s+/gu, ' ')))];
  lines[0] = `export {}; ${once.join(' ')}`;
  return `${lines.join('\n')}\n${'}'.repeat(all.length)}\n`;
}

async function prepare(): Promise<void> {
  const fixture = await readFile(path.join(cfg.site, 'snippets/fixture.ts'), 'utf8');
  const names = [...fixture.matchAll(/^export (?:declare )?const (?<name>\w+|\{[^}]+\})/gmu)]
    .flatMap(({ groups }) => groups?.name?.match(/\w+/gu) ?? [])
    .map((name) => `  const ${name}: typeof fixture.${name};`);
  const types = [...fixture.matchAll(/^export type (?<name>\w+)/gmu)].map(
    ({ groups }) => `  type ${groups?.name} = fixture.${groups?.name};`,
  );
  await rm(cfg.out, { recursive: true, force: true });
  await mkdir(cfg.out, { recursive: true });
  await writeFile(
    path.join(cfg.out, 'global.d.ts'),
    `import type * as fixture from '../snippets/fixture.ts';\ndeclare global {\n${[...names, ...types].join('\n')}\n}\n`,
  );
  await writeFile(
    path.join(cfg.out, 'tsconfig.json'),
    JSON.stringify({
      extends: '@lyen/tsconfig/base.json',
      compilerOptions: { types: ['node'], skipLibCheck: true, allowImportingTsExtensions: true },
      include: ['*.ts'],
    }),
  );
}

function check(): void {
  const command = path.join(cfg.site, 'node_modules/.bin/tsrs');
  try {
    execFileSync(command, ['--noEmit', '--pretty', 'false', '-p', cfg.out], {
      cwd: cfg.out,
      encoding: 'utf8',
    });
  } catch (error) {
    const text =
      typeof error === 'object' && error !== null && 'stdout' in error ? error.stdout : '';
    throw new Error(`Code in the guide does not compile:\n${String(text)}`, { cause: error });
  }
}

// The code of the first page, which is not a guide.
const home = 'home.md';
const names = await readdir(cfg.docs, { recursive: true });
const pages = names.filter((name) => name.endsWith('.md') && !name.startsWith('reference'));
await prepare();
const wanted = await Promise.all(
  [...pages, home].map(async (page): Promise<readonly Wanted[]> => {
    const from = page === home ? path.join(cfg.site, 'snippets') : cfg.docs;
    const text = await readFile(path.join(from, page), 'utf8');
    if (page.startsWith('examples/')) {
      const folder = path.join(cfg.examples, path.basename(page, '.md'));
      return blocks(text).map(({ title, code }) => ({
        page,
        file: path.join(folder, title),
        text: code,
        line: 0,
        code,
      }));
    }
    const file = path.join(cfg.out, page.replaceAll('/', '-').replace(/md$/u, 'ts'));
    const whole = module(text);
    await writeFile(file, whole);
    return blocks(text).map(({ line, code }) => ({ page, file, text: whole, line, code }));
  }),
);
check();
const found = await serve(cfg.site, wanted.flat());
await writeFile(path.join(cfg.out, 'types.json'), JSON.stringify(found));
console.log(`Checked the code of ${pages.length} pages`);
