import { openai } from '@ai-sdk/openai';
import { adapt } from '@lyen/ai-sdk';
import { createKit } from '@lyen/core';
import { calls, evaluate, includes, table } from '@lyen/evals';
import { pino } from 'pino';
import { z } from 'zod';

const { agent, start, tool } = createKit<{ cities: Map<string, string> }>();

const capital = tool({
  id: 'capital',
  name: 'Capital',
  description: 'Finds the capital of a country',
  input: z.object({ country: z.string() }),
  needs: ['cities'],
  run: async ({ input, deps }) => deps.cities.get(input.country) ?? 'unknown',
});

const guide = agent({
  id: 'guide',
  name: 'Guide',
  description: 'Knows the capitals of Europe',
  // The key comes from `OPENAI_API_KEY`.
  model: adapt(openai('gpt-6.2-sol')),
  instructions: 'Look up the capital. Say that you do not know it if the tool does not.',
  tools: { capital },
});

const app = start({
  agents: { guide },
  deps: {
    cities: new Map([
      ['France', 'Paris'],
      ['Italy', 'Rome'],
    ]),
  },
  log: pino({ level: 'warn' }),
});

const report = await evaluate({
  id: 'capitals',
  name: 'Capitals',
  description: 'Knows the capitals of Europe',
  cases: [
    { input: 'France', expected: 'Paris' },
    { input: 'Italy', expected: 'Rome' },
    { input: 'Spain', expected: 'Madrid' },
  ],
  run: async ({ input }) => app.run('guide', input),
  scorers: [includes(), calls({ tools: ['capital'] })],
  min: { includes: 0.6 },
});

console.log(table(report));
process.exitCode = report.passed ? 0 : 1;
