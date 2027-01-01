import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import type { Model, Reason } from '#src/index';
import { log } from '#test/log';

const { agent, start } = createKit();

describe('an answer that was cut off', () => {
  test.each([
    ['length', /not valid JSON/u],
    ['filter', /filtered/u],
  ] as const)('is not asked for again: %s', async (reason: Reason, message) => {
    const asked: string[] = [];
    const model: Model = {
      id: 'mock',
      async *stream() {
        asked.push(reason);
        yield { type: 'finish', reason, usage: { input: 1, output: 0, cached: 0 } };
      },
    };
    const chat = agent({
      id: 'chat',
      name: 'Chat',
      description: 'Answers',
      instructions: '',
      model,
      output: z.object({ ok: z.boolean() }),
    });

    await expect(start({ agents: { chat }, log }).run('chat', 'Hi')).rejects.toThrow(message);
    expect(asked).toStrictEqual([reason]);
  });
});
