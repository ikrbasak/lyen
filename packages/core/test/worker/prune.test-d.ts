import { describe, expectTypeOf, test } from 'vitest';
import { createMemory, createStore, prune } from '#src/index';
import type { Pruned } from '#src/index';

const store = createStore();

describe('prune types', () => {
  test('each kind needs an age, and a status must exist', () => {
    expectTypeOf(
      prune({ store, runs: { age: 1, status: ['paused'] } }),
    ).resolves.toEqualTypeOf<Pruned>();
    // @ts-expect-error without an age it is not clear what is old
    expectTypeOf(prune({ store, runs: {} })).toBeObject();
    // @ts-expect-error there is no such status
    expectTypeOf(prune({ store, runs: { age: 1, status: ['done'] } })).toBeObject();
    // @ts-expect-error a conversation needs an age too
    expectTypeOf(createMemory({ store }).prune({})).toBeObject();
  });
});
