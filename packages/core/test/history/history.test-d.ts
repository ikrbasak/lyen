import { describe, expectTypeOf, test } from 'vitest';
import { createArchive, createHistory } from '#src/index';
import type { History, PastCount, PastDetails, PastRun, PastTotals } from '#src/index';
import { log } from '#test/log';

const history = createHistory({ archive: createArchive(), log });

describe('history types', () => {
  test('what it gives is typed', () => {
    expectTypeOf(history).toEqualTypeOf<History>();
    expectTypeOf(history.get('1')).toEqualTypeOf<Promise<PastDetails | undefined>>();
    expectTypeOf(history.list({ status: ['done', 'failed'], tags: { plan: 'pro' } })).toExtend<
      Promise<readonly PastRun[]>
    >();
    expectTypeOf(history.count({ since: 1 })).toEqualTypeOf<Promise<PastCount>>();
    expectTypeOf(history.totals({ by: 'model', every: 60_000 })).toEqualTypeOf<
      Promise<readonly PastTotals[]>
    >();
  });

  test('a page can go on after any run of the one before', async () => {
    const page = await history.list();

    expectTypeOf(history.list).toBeCallableWith({ after: page.at(-1) });
  });

  test('what does not exist is an error', () => {
    // @ts-expect-error a history needs an archive
    expectTypeOf(createHistory).toBeCallableWith({ log });
    // @ts-expect-error a history needs a logger
    expectTypeOf(createHistory).toBeCallableWith({ archive: createArchive() });
    // @ts-expect-error there is no such status
    expectTypeOf(history.list).toBeCallableWith({ status: 'finished' });
    // @ts-expect-error runs cannot be added up by this
    expectTypeOf(history.totals).toBeCallableWith({ by: 'color' });
    // @ts-expect-error nobody is named
    expectTypeOf(history.delete).toBeCallableWith({});
  });
});
