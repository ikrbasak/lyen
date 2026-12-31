import { describe, expectTypeOf, test } from 'vitest';
import { mockModel } from '#src/index';
import type { Compact } from '#src/index';
import { about, kit } from '#test/long';

const { agent } = kit;
const model = mockModel([]);

describe('compact types', () => {
  test('takes a limit', () => {
    expectTypeOf(agent({ ...about, model, compact: { tokens: 1 } })).toHaveProperty('run');
    expectTypeOf<{ tokens: number }>().toExtend<Compact>();
  });

  test('takes a model for summaries', () => {
    expectTypeOf(agent({ ...about, model, compact: { tokens: 1, model } })).toHaveProperty('run');
  });

  test('takes `true`', () => {
    expectTypeOf(agent({ ...about, model, compact: true })).toHaveProperty('run');
    // @ts-expect-error leave it out instead
    expectTypeOf(agent({ ...about, model, compact: false })).toHaveProperty('run');
  });

  test('fails without a limit, or with one that is not a number', () => {
    // @ts-expect-error a summary needs to know when to begin
    expectTypeOf(agent({ ...about, model, compact: { model } })).toHaveProperty('run');
    // @ts-expect-error tokens is missing
    expectTypeOf(agent({ ...about, model, compact: {} })).toHaveProperty('run');
    // @ts-expect-error tokens is a number
    expectTypeOf(agent({ ...about, model, compact: { tokens: '1' } })).toHaveProperty('run');
  });
});
