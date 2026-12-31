import { describe, expectTypeOf, test } from 'vitest';
import { createKit, mockModel, pii } from '#src/index';
import { log } from '#test/log';

type Deps = { words: string[]; db: string };

const { agent, guard, start } = createKit<Deps>();
const about = { name: '', description: '' };

describe('guard types', () => {
  test('the needs of a guard reach start', () => {
    const banned = guard({
      ...about,
      id: 'banned',
      on: ['input'],
      needs: ['words'],
      check: ({ text, deps }) => ({ text: text + deps.words.join('') }),
    });
    const model = mockModel([]);
    const chat = agent({ ...about, id: 'chat', model, instructions: '', guards: [pii(), banned] });

    expectTypeOf(chat.needs).toEqualTypeOf<readonly 'words'[]>();
    // @ts-expect-error words is missing
    expectTypeOf(start({ agents: { chat }, log })).toHaveProperty('run');
  });

  test('a guard sees only what it needs, and decides one of three ways', () => {
    const rest = { ...about, id: 'a', on: ['input'], needs: ['words'] } as const;

    // @ts-expect-error db is not in needs
    expectTypeOf(guard({ ...rest, check: ({ deps: { db } }) => db })).toBeObject();
    // @ts-expect-error a verdict is not a boolean
    expectTypeOf(guard({ ...rest, check: () => true })).toBeObject();
  });

  test('a guard that says it changes nothing cannot return another text', () => {
    const rest = { ...about, id: 'a', on: ['output'], needs: [] } as const;

    expectTypeOf(
      guard({ ...rest, changes: false, check: async () => ({ retry: 'Too long' }) }),
    ).toBeObject();
    // @ts-expect-error it can only refuse
    expectTypeOf(guard({ ...rest, changes: false, check: () => ({ text: '' }) })).toBeObject();
    // @ts-expect-error a piece has a size
    expectTypeOf(guard({ ...rest, live: true, check: async () => ({ block: '' }) })).toBeObject();
  });
});
