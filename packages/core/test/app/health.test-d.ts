import { describe, expectTypeOf, test } from 'vitest';
import { createKit } from '#src/index';
import type { Health } from '#src/index';
import { log } from '#test/log';

const { start } = createKit<Record<never, never>>();

describe('the types of ready and health', () => {
  test('ready is a yes or no, and health a report', () => {
    const app = start({ log, checks: { db: async (signal) => signal.aborted } });

    expectTypeOf(app.ready()).toEqualTypeOf<Promise<boolean>>();
    expectTypeOf(app.health({ timeout: 5 })).toEqualTypeOf<Promise<Health>>();
  });

  test('a check is a function', () => {
    // @ts-expect-error a client is not a check
    expectTypeOf(start({ log, checks: { db: 'postgres://' } })).not.toBeAny();
  });
});
