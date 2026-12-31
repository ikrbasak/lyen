import type { Tracer } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { otel } from '#src/index';

describe('otel types', () => {
  test('fits `trace`, and takes only a tracer', () => {
    expectTypeOf(otel()).toEqualTypeOf<Tracer>();
    // @ts-expect-error this is a name, not a tracer
    expectTypeOf(otel({ tracer: 'app' })).toEqualTypeOf<Tracer>();
  });
});
