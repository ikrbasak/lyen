// Writes a page for each thing that the packages export, from the types that they publish.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { declared } from '#scripts/declared';
import type { Item, Member } from '#scripts/declared';
import { page } from '#scripts/page';
import type { Page } from '#scripts/page';
import { bare, code, first, linked, outdent, related, rest, slug, titled } from '#scripts/prose';
import type { Source } from '#scripts/prose';

const cfg = {
  packages: path.resolve(import.meta.dirname, '../../packages'),
  out: path.resolve(import.meta.dirname, '../src/content/docs/reference'),
  base: '/lyen/reference',
  // A longer type gets lines of its own.
  wide: 90,
} as const;

// The packages in the order of the sidebar.
const order = [
  'core',
  'ai-sdk',
  'sqlite',
  'postgres',
  'redis',
  'rag',
  'files',
  'skills',
  'evals',
  'otel',
  'sandbox',
  'browser',
  'chat',
  'voice',
  'mcp',
  'a2a',
  'acp',
];

const begin = 'createKit';

const common = ['id', 'name', 'description'];

// What has the same meaning everywhere.
const usual = new Map([
  ['id', 'Names it in logs, traces and errors.'],
  ['name', 'What people see.'],
  ['description', 'Says what it is for.'],
  ['needs', 'The dependencies that it uses.'],
  ['signal', 'Stops the work when it aborts.'],
]);

function member({ name, type, optional, doc }: Member, source: Source): string {
  const text = outdent(type);
  const isFunction = name.endsWith('()') || text.startsWith('(');
  const word = optional ? ' · optional' : ' · required';
  const need = isFunction ? '' : word;
  const about = text.length > cfg.wide || text.includes('\n') ? code(text) : `\`${text}\`${need}`;
  return [
    `#### \`${name}\``,
    about,
    doc.text === '' ? (usual.get(name) ?? '') : linked(doc.text, source),
    ...doc.examples,
    related(text, source),
  ]
    .filter((part) => part !== '')
    .join('\n\n');
}

// What everything has comes first, and what can be left out comes last.
function rank({ name, optional }: Member): number {
  const place = common.indexOf(name);
  return place === -1 ? common.length + Number(optional) : place;
}

// A method can have several signatures, which get one heading.
function joined(all: readonly Member[]): readonly Member[] {
  const names = new Map<string, Member>();
  for (const one of all) {
    const before = names.get(one.name);
    names.set(one.name, before ? { ...before, type: `${before.type}\n\n${one.type}` } : one);
  }
  return [...names.values()];
}

function members(title: string, all: readonly Member[], source: Source): readonly string[] {
  const list = joined(all).toSorted((one, two) => rank(one) - rank(two));
  return list.length === 0 ? [] : [`## ${title}`, ...list.map((one) => member(one, source))];
}

function functionpage(all: readonly Item[], source: Source): Page {
  const [item] = all;
  if (!item) {
    throw new Error('There is no function');
  }
  const { doc, name, params, returns } = item;
  const { from } = source;
  const fields = params.flatMap((param) => {
    const found = from.members(param.type);
    const about = doc.params.get(param.name) ?? '';
    const type = param.type ? from.source(param.type) : '';
    return found.length > 0
      ? members(titled(param.name === 'opts' ? 'options' : param.name), found, source)
      : [
          `## ${titled(param.name)}`,
          [`\`${type.replaceAll(/\s+/gu, ' ')}\``, linked(about, source)]
            .filter(Boolean)
            .join('\n\n'),
        ];
  });
  const given = from.members(returns);
  return {
    title: `${name}()`,
    about: first(doc.text),
    parts: [
      `Import it from \`@lyen/${source.folder}\`.`,
      rest(doc, source),
      ...doc.examples,
      ...fields,
      '## Returns',
      linked(doc.returns, source),
      returns && given.length === 0 ? related(from.source(returns), source) : '',
      ...given.map((one) => member(one, source)),
      '## Signature',
      code(all.map((one) => one.code.replace(/^export declare /u, '')).join('\n\n')),
    ],
  };
}

// The functions of a kit are written as properties of a type.
function kitpages(source: Source): readonly (readonly [string, Page])[] {
  const { from, places } = source;
  const [kit] = from.items.get('Kit') ?? [];
  return from.members(kit?.type).map(({ name, type, doc }) => {
    const option = /\((?:opts|def): (?<name>\w+)/u.exec(type)?.groups?.name;
    const result = /[=]> (?<name>\w+)(?:<|$)/u.exec(type)?.groups?.name;
    const base = new Set(from.members(from.items.get('Tool')?.[0]?.type).map((one) => one.name));
    const all = from.members(from.items.get(result ?? '')?.[0]?.type);
    // Most of these are tools, and what a tool has is described once.
    const isTool =
      all.some((one) => one.name === 'needs') && all.some((one) => one.name === 'run()');
    const given = isTool ? all.filter((one) => !base.has(one.name)) : all;
    return [
      name,
      {
        title: `${name}()`,
        about: first(doc.text),
        parts: [
          'It is part of what [`createKit`](/lyen/reference/core/createkit/) returns.',
          rest(doc, source),
          ...doc.examples,
          ...members('Options', from.members(from.items.get(option ?? '')?.[0]?.type), source),
          ...(isTool
            ? [
                '## What you get',
                `A [\`Tool\`](${places.get('Tool') ?? ''}), which agents, workflows and \`start\` take.`,
              ]
            : []),
          ...members(isTool ? 'Methods' : 'What you get', given, source),
          '## Signature',
          code(`${name}${type.replace(/ => (?=[^=]*$)/u, ': ')}`),
        ],
      },
    ] as const;
  });
}

function typespage({ from, folder }: Source, source: Source): Page {
  const names = [...from.exported].filter((name) => from.items.get(name)?.[0]?.kind === 'type');
  return {
    title: 'Types',
    about: `All types that @lyen/${folder} exports.`,
    order: 1000,
    parts: names
      .toSorted((one, two) => one.localeCompare(two))
      .flatMap((name) => {
        const [item] = from.items.get(name) ?? [];
        return item
          ? [`## ${name}`, linked(item.doc.text, source), code(item.code.replace(/^export /u, ''))]
          : [];
      }),
  };
}

function errorspage(all: readonly Item[], source: Source): Page {
  return {
    title: 'Errors',
    about: `The errors that @lyen/${source.folder} throws.`,
    order: 999,
    parts: all.flatMap(({ name, doc, code: text }) => [
      `## ${name}`,
      linked(doc.text, source),
      ...doc.examples,
      code(text.replace(/^export declare /u, '')),
    ]),
  };
}

function indexpage(source: Source, pages: readonly (readonly [string, Page])[]): Page {
  const { folder, about } = source;
  return {
    title: `@lyen/${folder}`,
    label: 'Overview',
    about: `${about}.`,
    order: 0,
    parts: [
      `\`\`\`sh\npnpm add @lyen/${folder}\n\`\`\``,
      `| Export | What it does |\n| --- | --- |\n${pages
        .map(
          ([name, one]) =>
            `| [\`${one.title}\`](${cfg.base}/${folder}/${slug(name)}/) | ${bare(one.about).replaceAll('|', String.raw`\|`)} |`,
        )
        .join('\n')}`,
    ],
  };
}

async function load(folder: string): Promise<Source> {
  const base = path.join(cfg.packages, folder);
  const from = declared(await readFile(path.join(base, 'dist/index.d.mts'), 'utf8'));
  const about: unknown = JSON.parse(await readFile(path.join(base, 'package.json'), 'utf8'));
  const text =
    typeof about === 'object' && about !== null && 'description' in about
      ? String(about.description)
      : '';
  const own = new Set(from.members(from.items.get('Kit')?.[0]?.type).map(({ name }) => name));
  const places = new Map<string, string>();
  for (const name of [...own, ...from.exported]) {
    const kind = from.items.get(name)?.[0]?.kind;
    const at = `${cfg.base}/${folder}`;
    if (kind === 'function' || own.has(name)) {
      places.set(name, `${at}/${slug(name)}/`);
    } else if (kind === 'class') {
      places.set(name, `${at}/errors/#${slug(name)}`);
    } else if (kind === 'type') {
      places.set(name, `${at}/types/#${slug(name)}`);
    }
  }
  return { folder, about: text, from, places };
}

async function write(source: Source): Promise<number> {
  const { folder, from } = source;
  const all = [...from.exported].flatMap((name) => {
    const items = from.items.get(name);
    return items ? [[name, items] as const] : [];
  });
  // Everything else comes from the kit, so it is the first to read about.
  const sorted = all.toSorted(([one], [two]) => Number(two === begin) - Number(one === begin));
  const functions = sorted
    .filter(([, [item]]) => item?.kind === 'function')
    .map(([name, items]) => [name, functionpage(items, source)] as const);
  const pages = [
    ...functions.slice(0, Number(folder === 'core')),
    ...kitpages(source),
    ...functions.slice(Number(folder === 'core')),
  ].map(([name, one], index) => [name, { ...one, order: index + 1 }] as const);
  const errors = all.flatMap(([, items]) => items.filter(({ kind }) => kind === 'class'));
  const files: readonly (readonly [string, Page])[] = [
    ['index', indexpage(source, pages)],
    ...pages,
    ...(errors.length > 0 ? [['errors', errorspage(errors, source)] as const] : []),
    ['types', typespage(source, source)],
  ];
  const out = path.join(cfg.out, folder);
  await mkdir(out, { recursive: true });
  await Promise.all(
    files.map(async ([name, one]) =>
      // The bundler adds such a number to names that are there twice.
      writeFile(path.join(out, `${slug(name)}.md`), page(one).replaceAll(/(?<=\w)\$\d+/gu, '')),
    ),
  );
  return files.length;
}

const folders = await readdir(cfg.packages);
const unknown = folders.filter((folder) => !folder.startsWith('.') && !order.includes(folder));
if (unknown.length > 0) {
  throw new Error(`Add these packages to the reference: ${unknown.join(', ')}`);
}
await rm(cfg.out, { recursive: true, force: true });
const counts = await Promise.all(order.map(async (folder) => write(await load(folder))));
console.log(`Wrote ${counts.reduce((sum, count) => sum + count, 0)} pages of reference`);
