import type { Tracer } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { otel } from '#src/index';

describe('otel types', () => {
  test('fits `trace`, and checks its settings', () => {
    expectTypeOf(otel()).toEqualTypeOf<Tracer>();
    expectTypeOf(otel({ content: (text) => text.trim(), owner: true })).toEqualTypeOf<Tracer>();
    // @ts-expect-error a text must come back
    expectTypeOf(otel({ content: (text: string) => text.length })).toEqualTypeOf<Tracer>();
    // @ts-expect-error this is a name, not a tracer
    expectTypeOf(otel({ tracer: 'app' })).toEqualTypeOf<Tracer>();
  });
});
