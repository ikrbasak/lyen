import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import type { CronInfo, Peeked, WorkOptions, Worker } from '#src/index';
import { log } from '#test/log';

type Deps = { user: { name: string } };

const { tool, start } = createKit<Deps>();
const report = tool({
  id: 'report',
  name: 'Report',
  description: 'Writes a report',
  input: z.object({ month: z.number() }),
  needs: [],
  run: async () => 'ok',
});
const mail = tool({
  id: 'mail',
  name: 'Mail',
  description: 'Sends a mail',
  input: z.string(),
  needs: ['user'],
  run: async () => 'ok',
});
const app = start({ tools: { report, mail }, context: ['user'], log });
type Crons = NonNullable<NonNullable<Parameters<typeof app.work>[0]>['crons']>;
const cron = '0 9 * * *';
const about = { id: 'a', name: 'A', description: 'Runs a tool' } as const;
const user = { name: 'Ada' };

describe('queue and work', () => {
  test('a queued run needs its input and context', () => {
    expectTypeOf(app.queue('report', { month: 5 }, { delay: 5 })).toEqualTypeOf<Promise<string>>();
    expectTypeOf(app.queue('mail', 'a', { context: { user } })).toEqualTypeOf<Promise<string>>();
    // @ts-expect-error month must be a number
    expectTypeOf(app.queue('report', { month: '5' })).not.toBeAny();
    // @ts-expect-error the user is missing
    expectTypeOf(app.queue('mail', 'a')).not.toBeAny();
    // @ts-expect-error there is no such tool
    expectTypeOf(app.queue('other', 'a')).not.toBeAny();
  });

  test('a result has the type of its tool', () => {
    expectTypeOf(app.result('report', 'id')).toEqualTypeOf<Promise<string>>();
    // @ts-expect-error there is no such tool
    expectTypeOf(app.result('other', 'id')).not.toBeAny();
  });

  test('a look at a run has the type of its tool', () => {
    expectTypeOf(app.peek('report', 'id')).toEqualTypeOf<Promise<Peeked<string>>>();
    expectTypeOf<Extract<Peeked<string>, { status: 'done' }>['data']>().toEqualTypeOf<string>();
    // @ts-expect-error there is no such tool
    expectTypeOf(app.peek('other', 'id')).not.toBeAny();
  });

  test('a cron needs the input and context of its tool', () => {
    expectTypeOf(app.work).returns.toEqualTypeOf<Worker>();
    expectTypeOf({ ...about, run: 'report', input: { month: 5 }, cron } as const).toExtend<
      Crons[number]
    >();
    expectTypeOf({ ...about, run: 'mail', input: 'a', cron, context: { user } } as const).toExtend<
      Crons[number]
    >();
    expectTypeOf({ ...about, run: 'report', input: 'a', cron } as const).not.toExtend<
      Crons[number]
    >();
    expectTypeOf({ ...about, run: 'mail', input: 'a', cron } as const).not.toExtend<
      Crons[number]
    >();
  });

  test('a schedule added later is typed the same way', () => {
    expectTypeOf(app.crons.set).parameter(0).toEqualTypeOf<Crons[number]>();
    expectTypeOf(app.crons.list).returns.toEqualTypeOf<Promise<readonly CronInfo[]>>();
  });

  test('limits name the tools of the app', () => {
    type Own = NonNullable<WorkOptions<{ report: typeof report }, unknown>['limits']>;

    expectTypeOf<keyof Own>().toEqualTypeOf<'report'>();
    expectTypeOf<{ report: 5 }>().toExtend<Own>();
    expectTypeOf<{ report: '5' }>().not.toExtend<Own>();
    expectTypeOf<{ report: { rate: { max: 5 } } }>().not.toExtend<Own>();
  });

  test('the key of a limit gets the input and context of its tool', () => {
    expectTypeOf(app.work).toBeCallableWith({
      limits: {
        report: { total: 5, key: ({ input }) => String(input.month) },
        mail: { rate: { max: 5, per: 1000 }, key: ({ context }) => context.user.name },
      },
    });
    expectTypeOf<Parameters<typeof app.work>[0]>().not.toBeAny();

    // @ts-expect-error a report has no user
    app.work({ limits: { report: { key: ({ context }) => String(context.user) } } });
  });
});
