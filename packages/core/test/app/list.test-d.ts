import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import type { RunInfo, Workload, WorkloadDetails } from '#src/index';
import { log } from '#test/log';

const { tool, start } = createKit();
const echo = tool({
  id: 'echo',
  name: 'Echo',
  description: 'Echo',
  input: z.string(),
  needs: [],
  run: async ({ input }) => input,
});

declare const name: string;

describe('list types', () => {
  const app = start({ tools: { echo, other: echo }, log });

  test('the keys are those of the app, and a name can come from outside', () => {
    expectTypeOf(app.list()).toEqualTypeOf<readonly Workload<'echo' | 'other'>[]>();
    expectTypeOf(app.about(name)).toEqualTypeOf<WorkloadDetails<'echo' | 'other'>>();
  });

  test('a filter of runs takes only states that a saved run can have', () => {
    expectTypeOf(app.runs({ name, status: ['paused'] })).toEqualTypeOf<
      Promise<readonly RunInfo[]>
    >();

    // @ts-expect-error a finished run is not kept
    void app.runs({ status: 'done' });
  });
});
