import { readFile } from 'node:fs/promises';
import { openai } from '@ai-sdk/openai';
import { adapt } from '@lyen/ai-sdk';
import { createKeywords, createKit } from '@lyen/core';
import { html } from '@lyen/files';
import { createSearch } from '@lyen/rag';
import type { Search } from '@lyen/rag';
import { pino } from 'pino';
import { z } from 'zod';

type Deps = { docs: Search; session: { team: string } };
const { agent, start, tool } = createKit<Deps>();

// By words only. Add `embedder` and `vectors` to find other words with the same meaning too.
const docs = createSearch({ keywords: createKeywords(), split: { markdown: true } });
const page = html(await readFile(new URL('handbook.html', import.meta.url), 'utf8'));
await docs.add([{ id: 'handbook', text: page.text, data: { title: page.title, team: 'support' } }]);

const search = tool({
  id: 'search',
  name: 'Search',
  description: 'Searches the handbook of the company',
  input: z.object({ query: z.string() }),
  needs: ['docs', 'session'],
  // The tool decides what this person may see, and not the model.
  run: async ({ input, deps, signal }) =>
    deps.docs.find(input.query, { top: 1, where: { team: deps.session.team }, signal }),
  show: (hits) => hits.map(({ text }) => text).join('\n\n'),
});

const helper = agent({
  id: 'helper',
  name: 'Helper',
  description: 'Answers questions about the handbook',
  // The key comes from `OPENAI_API_KEY`.
  model: adapt(openai('gpt-6.2-sol')),
  instructions: 'Search before you answer. Say so if the handbook does not have the answer.',
  tools: { search },
});

const app = start({
  agents: { helper },
  deps: { docs },
  context: ['session'],
  log: pino({ level: 'warn' }),
});

const question = 'How long does a refund take?';
const { text } = await app.run('helper', question, { context: { session: { team: 'support' } } });
console.log(text);
