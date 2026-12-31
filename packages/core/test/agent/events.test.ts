import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import { log } from '#test/log';

const { agent, tool, start } = createKit<object>();
const about = { name: 'Test', description: 'Tests', needs: [] } as const;

describe('events of the tools of an agent', () => {
  test('tell calls of the same tool apart, and say which one failed', async () => {
    const check = tool({
      ...about,
      id: 'check',
      input: z.number(),
      run: async ({ input, step }) => step(async () => z.number().min(2, 'low').parse(input)),
    });
    const chat = agent({
      id: 'chat',
      name: 'Chat',
      description: 'Chats',
      instructions: '',
      model: mockModel([
        [
          { name: 'check', input: 4 },
          { name: 'check', input: 1 },
        ],
        'Done',
      ]),
      tools: { check },
    });
    const app = start({ agents: { chat }, log });
    const stream = app.stream('chat', 'Hi');
    const all = await Array.fromAsync(stream);
    const events = all.filter(({ path }) => path.length === 2);
    const { messages } = await stream.result;
    const ids = z
      .array(z.object({ id: z.string() }))
      .parse(messages[0]?.content)
      .map(({ id }) => id);

    const calls = z.array(z.object({ type: z.string(), call: z.string() })).parse(events);
    const seen = ids.map((id) => calls.filter(({ call }) => call === id).map(({ type }) => type));

    expect(seen).toStrictEqual([
      ['start', 'end'],
      ['start', 'fail'],
    ]);
    expect(new Set(ids).size).toBe(2);
  });
});
