import { describe, expectTypeOf, test } from 'vitest';
import { createMemory, createStore } from '#src/index';
import type { Memory, StoredMemory, ThreadInfo, ThreadTurn, Threads } from '#src/index';

const memory = createMemory({ store: createStore() });
const { threads } = memory;

describe('thread types', () => {
  test('a stored memory is a memory with threads', () => {
    expectTypeOf(memory).toEqualTypeOf<StoredMemory>();
    expectTypeOf(memory).toExtend<Memory>();
    expectTypeOf<Memory['threads']>().toEqualTypeOf<Pick<Threads, 'get' | 'turns'> | undefined>();
  });

  test('each method says what it gives', () => {
    expectTypeOf(threads.list).returns.resolves.toEqualTypeOf<readonly ThreadInfo[]>();
    expectTypeOf(threads.get).returns.resolves.toEqualTypeOf<ThreadInfo | undefined>();
    expectTypeOf(threads.turns).returns.resolves.toEqualTypeOf<readonly ThreadTurn[]>();
    expectTypeOf(threads.copy).returns.resolves.toEqualTypeOf<ThreadInfo>();
  });

  test('the last thread of a page leads to the next page', () => {
    expectTypeOf<ThreadInfo>().toExtend<
      NonNullable<NonNullable<Parameters<typeof threads.list>[0]>['after']>
    >();
  });

  test('only the name and your own data can change', () => {
    // @ts-expect-error the user of a thread is fixed
    expectTypeOf(threads.set('t1', { user: 'bob' })).not.toBeAny();
    // @ts-expect-error a name is a string
    expectTypeOf(threads.set('t1', { name: 5 })).not.toBeAny();
  });
});
