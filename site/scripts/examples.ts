// Writes a page for each example, from its README and its files, so that they always agree.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { about as version } from '#src/version';

const cfg = {
  from: path.resolve(import.meta.dirname, '../../examples'),
  out: path.resolve(import.meta.dirname, '../src/content/docs/examples'),
  link: `${version.home}/tree/${version.ref}/examples`,
} as const;

// The examples in the order of the sidebar, each with its files in the order to read them.
const examples: Readonly<Record<string, readonly string[]>> = {
  basic: ['tools.ts', 'main.ts'],
  support: ['kit.ts', 'tools.ts', 'main.ts'],
  orders: ['kit.ts', 'tools.ts', 'flows.ts', 'main.ts'],
  search: ['handbook.html', 'main.ts'],
  'chat-server': ['app.ts', 'server.ts', 'main.ts'],
  evals: ['main.ts'],
  recovery: ['app.ts', 'worker.ts', 'main.ts'],
};

// What `flows.ts` draws of those that have workflows.
const flows = new Map([['orders', ['order', 'payment']]]);

// Those without a model.
const offline = new Set(['orders', 'recovery']);

type Page = { readonly name: string; readonly title: string; readonly about: string };

async function write(name: string, files: readonly string[], order: number): Promise<Page> {
  const text = await readFile(path.join(cfg.from, name, 'README.md'), 'utf8');
  const [head = '', about = '', ...rest] = text.trim().split('\n\n');
  const title = head.replace('# ', '');
  const codes = await Promise.all(
    files.map(async (file) => {
      const code = await readFile(path.join(cfg.from, name, 'src', file), 'utf8');
      const type = path.extname(file).slice(1);
      return `\`\`\`${type} title="src/${file}"\n${code.trim()}\n\`\`\``;
    }),
  );
  const [intro = '', output = ''] = rest.join('\n\n').split('\n\n## Output\n\n');
  const page = [
    `---\ntitle: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(about)}\neditUrl: ${JSON.stringify(`${cfg.link}/${name}`)}\nsidebar:\n  order: ${order}\n---`,
    intro,
    ...(flows.get(name) ?? []).map((flow) => `{{flow ${flow}}}`),
    '## Code',
    ...codes,
    '## Output',
    offline.has(name) ? '' : 'A model does not say the same twice, so yours will differ:',
    output,
    '## Run it',
    offline.has(name)
      ? 'This one has no agent, so it needs no key.'
      : 'Put the key of OpenAI in a file `.env` at the root of the repository, as `OPENAI_API_KEY=…`. Git ignores that file. Another provider works too: change the line with `openai`, as shown in [Models](/lyen/agents/models/).',
    `\`\`\`sh\ngit clone --branch ${version.ref} ${version.home}\ncd lyen\nmise install --locked\npnpm install\npnpm turbo run start --filter=@lyen/example-${name}\n\`\`\``,
  ];
  await writeFile(
    path.join(cfg.out, `${name}.md`),
    `${page.filter((part) => part !== '').join('\n\n')}\n`,
  );
  return { name, title, about };
}

await rm(cfg.out, { recursive: true, force: true });
await mkdir(cfg.out, { recursive: true });
const pages = await Promise.all(
  Object.entries(examples).map(async ([name, files], index) => write(name, files, index + 1)),
);
const list = pages.map(
  ({ name, title, about }) => `- [${title}](/lyen/examples/${name}/): ${about}`,
);
const index = `---
title: Examples
description: Small programs that you can run, read and copy from.
editUrl: false
sidebar:
  label: Overview
  order: 0
---

Each example is a package that uses Lyen as your app would. CI checks their types, and runs each of them against a server that answers like OpenAI.

${list.join('\n')}
`;
await writeFile(path.join(cfg.out, 'index.md'), index);
console.log(`Wrote ${pages.length + 1} pages of examples`);
