// Writes the pages of the guide. A line such as `{{core#Guards}}` takes a section of the README of
// a package, so that both always say the same. With `|loose` at its end, the code of that section is not
// compiled, because it uses names that only make sense there.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { about } from '#src/version';

const cfg = {
  from: path.resolve(import.meta.dirname, '../guides'),
  out: path.resolve(import.meta.dirname, '../src/content/docs'),
  packages: path.resolve(import.meta.dirname, '../../packages'),
  edit: 'https://github.com/ikrbasak/lyen/edit/alpha/site/guides',
} as const;

// The guide of each package, for links from one README to another.
const homes = new Map([
  ['a2a', 'connect/a2a'],
  ['acp', 'connect/acp'],
  ['ai-sdk', 'agents/models'],
  ['browser', 'connect/browser'],
  ['chat', 'connect/chat-platforms'],
  ['evals', 'quality/evals'],
  ['files', 'memory/search'],
  ['mcp', 'connect/mcp'],
  ['otel', 'production/tracing'],
  ['postgres', 'production/storage'],
  ['rag', 'memory/search'],
  ['redis', 'production/storage'],
  ['sandbox', 'connect/sandbox'],
  ['skills', 'agents/skills'],
  ['sqlite', 'production/storage'],
  ['voice', 'connect/voice'],
]);

// Sections of a README that are on another page here.
const moved = new Map([['#check-who-asks', '/lyen/production/security/#check-who-asks']]);

type Section = { readonly level: number; readonly title: string; readonly lines: string[] };

// Lines that begin with `#` inside of code are comments, and not headings.
function sections(text: string): readonly Section[] {
  const all: Section[] = [{ level: 1, title: '', lines: [] }];
  let isCode = false;
  for (const line of text.split('\n')) {
    isCode = line.startsWith('```') ? !isCode : isCode;
    const found = isCode ? undefined : /^(?<marks>#+) (?<title>.+)$/u.exec(line)?.groups;
    const { marks, title } = found ?? {};
    if (marks !== undefined && title !== undefined) {
      all.push({ level: marks.length, title, lines: [] });
    } else {
      all.at(-1)?.lines.push(line);
    }
  }
  return all;
}

// The section with the sections in it, whose headings begin at the second level.
function cut(all: readonly Section[], title: string, place: string): string {
  // `@` is the whole README, without the warning that each page of this site has in its banner.
  if (title === '@') {
    return all
      .slice(1)
      .map(({ level, title: name, lines }) =>
        level === 1
          ? lines
              .join('\n')
              .replaceAll(/^> .*\n/gmu, '')
              .trim()
          : `${'#'.repeat(level)} ${name}\n\n${lines.join('\n').trim()}`,
      )
      .join('\n\n');
  }
  const start = all.findIndex((one) => one.title === title);
  const first = all[start];
  if (!first) {
    throw new Error(`There is no section "${title}" in ${place}`);
  }
  const end = all.findIndex((one, index) => index > start && one.level <= first.level);
  const inner = all.slice(start + 1, end === -1 ? undefined : end);
  return [
    first.lines.join('\n').trim(),
    ...inner.map(
      ({ level, title: name, lines }) =>
        `${'#'.repeat(level - first.level + 1)} ${name}\n\n${lines.join('\n').trim()}`,
    ),
  ].join('\n\n');
}

function relinked(text: string): string {
  return text.replaceAll(/\]\((?<to>[^)\s]+)\)/gu, (all, to: string) => {
    const name = /^(?:\.\.\/|https:\/\/www\.npmjs\.com\/package\/@lyen\/)(?<name>[\w-]+)$/u.exec(
      to,
    );
    const home = homes.get(name?.groups?.name ?? '');
    const place = moved.get(to);
    if (home !== undefined) {
      return `](/lyen/${home}/)`;
    }
    if (place !== undefined) {
      return `](${place})`;
    }
    return to.startsWith('docs/') || to.startsWith('adr/')
      ? `](${about.home}/blob/${about.ref}/docs/${to.replace('docs/', '')})`
      : all;
  });
}

async function include(name: string, title: string): Promise<string> {
  const file =
    name === 'scope'
      ? path.join(cfg.packages, '../docs/scope.md')
      : path.join(cfg.packages, name, 'README.md');
  const text = await readFile(file, 'utf8');
  return relinked(cut(sections(text), title, `the README of ${name}`));
}

async function write(file: string): Promise<void> {
  const text = await readFile(path.join(cfg.from, file), 'utf8');
  const wanted = [
    ...text.matchAll(/^\{\{(?<name>[\w-]+)#(?<title>[^|}]+)(?<loose>\|loose)?\}\}$/gmu),
  ];
  const found = new Map(
    await Promise.all(
      wanted.map(async ({ 0: mark, groups }) => {
        const taken = await include(groups?.name ?? '', groups?.title ?? '');
        const isLoose = groups?.loose !== undefined;
        return [mark, isLoose ? taken.replaceAll(/^```ts$/gmu, '```ts loose') : taken] as const;
      }),
    ),
  );
  const whole = text
    .replaceAll(/^\{\{.+\}\}$/gmu, (mark) => found.get(mark) ?? mark)
    .replaceAll(`${about.home}/releases)`, `${about.notes})`)
    .replace('---\n', `---\neditUrl: ${cfg.edit}/${file}\n`);
  const out = path.join(cfg.out, file);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, whole);
}

const files = await readdir(cfg.from, { recursive: true });
const guides = files.filter((file) => file.endsWith('.md'));
const folders = new Set(guides.map((file) => path.dirname(file)).filter((name) => name !== '.'));
await Promise.all(
  [...folders].map(async (name) => rm(path.join(cfg.out, name), { recursive: true, force: true })),
);
await Promise.all(guides.map(async (file) => write(file)));
console.log(`Wrote ${guides.length} guides`);
