import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createKit, createStore } from '#src/index';
import { log } from '#test/log';

const { tool, start } = createKit();
const look = tool({
  id: 'look',
  name: 'Look',
  description: 'Returns the ids of its run',
  input: z.string(),
  needs: [],
  run: async ({ run }) => run.id,
});
const seventh = /^(?<time>[\da-f]{8}-[\da-f]{4})-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u;

// The part of an id that says when it was made, if it is one of version 7.
function timeof(id: string): string {
  return seventh.exec(id)?.groups?.time ?? '';
}

describe('ids that Lyen makes', () => {
  test('are UUIDs of version 7, so they sort by time', async () => {
    const app = start({ tools: { look }, store: createStore(), log });
    const ids: string[] = [];
    for (const input of ['a', 'b', 'c']) {
      ids.push(await app.run('look', input), await app.queue('look', input));
    }

    const times = ids.map((id) => timeof(id));

    expect(times).not.toContain('');
    expect(times.toSorted()).toStrictEqual(times);
  });
});
