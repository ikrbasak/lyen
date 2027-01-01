import { openai } from '@ai-sdk/openai';
import { adapt } from '@lyen/ai-sdk';
import { createKit, createMemory, createStore } from '@lyen/core';
import { pino } from 'pino';
import { z } from 'zod';

const { agent, start, tool } = createKit<{ clock: { now(): Date } }>();

const time = tool({
  id: 'time',
  name: 'Time',
  description: 'Tells the time',
  input: z.object({}),
  needs: ['clock'],
  run: async ({ deps }) => deps.clock.now().toISOString(),
});

const store = createStore();

const chat = agent({
  id: 'chat',
  name: 'Chat',
  description: 'Talks with people',
  // The key comes from `OPENAI_API_KEY`. It stays here: the browser never sees it.
  model: adapt(openai('gpt-6.2-sol')),
  instructions: 'Be brief.',
  tools: { time },
  memory: createMemory({ store }),
});

export const app = start({
  agents: { chat },
  deps: { clock: { now: () => new Date() } },
  store,
  log: pino({ level: 'warn' }),
});
