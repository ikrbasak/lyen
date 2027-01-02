import { describe, expectTypeOf, test } from 'vitest';
import { createMemory, createStore } from '#src/index';
import type { Notes, ThreadInfo } from '#src/index';

const memory = createMemory({ store: createStore(), notes: true });

describe('notes types', () => {
  test('belong to a person or a conversation, in a shape that is not known', () => {
    expectTypeOf(memory.notes).toEqualTypeOf<Notes>();
    expectTypeOf(memory.notes.get({ user: 'ada' })).toEqualTypeOf<Promise<unknown>>();
    expectTypeOf(memory.notes.delete).toBeCallableWith({ thread: 't1' });
    // @ts-expect-error nobody is named
    expectTypeOf(memory.notes.get).toBeCallableWith({});
  });

  test('all threads go on after an id', () => {
    expectTypeOf(memory.threads.all({ after: 't1' })).toEqualTypeOf<
      Promise<readonly ThreadInfo[]>
    >();
    // @ts-expect-error it takes the id, not the thread
    expectTypeOf(memory.threads.all).toBeCallableWith({ after: { id: 't1' } });
  });
});
