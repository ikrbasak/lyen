import { setTimeout } from 'node:timers/promises';
import { describe, expect, test } from 'vitest';
import { createKit, judge, length, mockModel, pii } from '#src/index';
import type { Checked, Guard } from '#src/index';
import { log } from '#test/log';

const { agent, guard, start } = createKit();
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: '' };
type Plain = Guard<Record<never, never>, never>;
type Seen = Checked<Record<never, never>>;

async function sent(text: string, guards: readonly Plain[]): Promise<unknown> {
  const model = mockModel(['ok']);
  const chat = agent({ ...about, model, guards });
  await start({ agents: { chat }, log }).run('chat', text);
  return model.requests[0]?.messages[0]?.content;
}

// A guard that refuses after a time, or lets the text pass if there is no reason.
function slow(id: string, delay: number, seen: string[], block?: string): Plain {
  return guard({
    id,
    name: id,
    description: 'Takes a while',
    on: ['input'],
    needs: [],
    changes: false,
    check: async ({ text, signal }: Seen) => {
      seen.push(`${id} ${text}`);
      await setTimeout(delay, undefined, { signal });
      seen.push(`${id} done`);
      return block === undefined ? undefined : { block };
    },
  });
}

function change(from: string, to: string): Plain {
  return guard({
    id: from,
    name: from,
    description: 'Changes a word',
    on: ['input'],
    needs: [],
    check: async ({ text }: Seen) => ({ text: text.replace(from, to) }),
  });
}

describe('guards that run together', () => {
  test('those that only refuse do not wait for each other', async () => {
    const seen: string[] = [];
    await sent('Hi', [slow('a', 400, seen), slow('b', 200, seen), slow('c', 1, seen)]);

    expect(seen).toStrictEqual(['a Hi', 'b Hi', 'c Hi', 'c done', 'b done', 'a done']);
  });

  test('each gets the text of all changes before it, and of none after it', async () => {
    const seen: string[] = [];
    const guards = [
      slow('a', 20, seen),
      change('one', 'two'),
      slow('b', 1, seen),
      change('two', 'three'),
      slow('c', 1, seen),
    ];

    await expect(sent('one', guards)).resolves.toBe('three');
    expect(seen.filter((line) => !line.endsWith('done'))).toStrictEqual([
      'a one',
      'b two',
      'c three',
    ]);
  });

  test('the first in the list decides the error, even if it is the slowest', async () => {
    const seen: string[] = [];
    const guards = [slow('a', 20, seen, 'first'), slow('b', 1, seen, 'second')];

    await expect(sent('Hi', guards)).rejects.toMatchObject({ guard: 'a', reason: 'first' });
  });

  test('one that refuses stops those after it', async () => {
    const seen: string[] = [];
    const guards = [slow('a', 1, seen, 'no'), slow('b', 5000, seen), change('Hi', 'Ho')];

    await expect(sent('Hi', guards)).rejects.toMatchObject({ guard: 'a' });

    await setTimeout(10);

    expect(seen).toStrictEqual(['a Hi', 'b Hi', 'a done']);
  });

  test('one that answers at once keeps the others from starting', async () => {
    const model = mockModel([]);
    const rule = judge({ id: 'rule', name: 'Rule', rule: 'Insults', model });

    await expect(sent('Hello', [length(3), rule])).rejects.toMatchObject({ guard: 'length' });
    expect(model.requests).toHaveLength(0);
  });

  test('a guard that fails, or a run that is stopped, ends them all', async () => {
    const broken = guard({
      id: 'broken',
      name: 'Broken',
      description: 'Fails',
      on: ['input'],
      needs: [],
      changes: false,
      check: () => {
        throw new Error('No database');
      },
    });
    const seen: string[] = [];

    await expect(sent('Hi', [slow('a', 1, seen), broken, pii()])).rejects.toThrow('No database');

    const chat = agent({
      ...about,
      model: mockModel([]),
      guards: [slow('b', 5000, seen), slow('c', 5000, seen)],
    });
    const run = start({ agents: { chat }, log }).run('chat', 'Hi', {
      signal: AbortSignal.timeout(5),
    });

    await expect(run).rejects.toThrow('aborted');
    expect(seen).not.toContain('b done');
  });
});
