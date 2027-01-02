import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import type { Named, Stream } from '#src/index';
import { log } from '#test/log';

const { tool, start } = createKit<{ session: { user: string } }>();
const whose = tool({
  id: 'whose',
  name: 'Whose',
  description: 'Whose',
  input: z.string(),
  needs: ['session'],
  run: async ({ deps }) => deps.session.user,
});

declare const name: string;
declare const input: unknown;

describe('named types', () => {
  test('takes any name and input, and gives back what is not known', () => {
    const named = start({ tools: { whose }, deps: { session: { user: 'a' } }, log }).named(name);

    expectTypeOf(named).toEqualTypeOf<Named<Pick<{ session: { user: string } }, never>>>();
    expectTypeOf(named.run(input)).toEqualTypeOf<Promise<unknown>>();
    expectTypeOf(named.stream(input)).toEqualTypeOf<Stream<unknown>>();
    expectTypeOf(named.queue(input)).toEqualTypeOf<Promise<string>>();
  });

  test('asks for the context of the app, because nobody knows which tool it is', () => {
    const named = start({ tools: { whose }, context: ['session'], log }).named(name);

    expectTypeOf(named.run).toBeCallableWith(input, { context: { session: { user: 'a' } } });
    // @ts-expect-error the context is missing
    expectTypeOf(named.run).toBeCallableWith(input);
    // @ts-expect-error the context is missing
    expectTypeOf(named.continue).toBeCallableWith('1', {});
  });
});
