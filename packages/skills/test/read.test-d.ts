import { createKit } from '@lyen/core';
import type { Skill, Skills, Tool } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import type { z } from 'zod';
import type { FileSkill } from '#src/index';

type Deps = { shop: string; db: string };

const { skill } = createKit<Deps>();
declare const file: FileSkill;
declare const refund: Tool<Deps, 'shop', z.ZodString, string>;

describe('file skill types', () => {
  test('fits every agent', () => {
    expectTypeOf<Record<string, FileSkill>>().toExtend<Skills<Deps>>();
  });

  test('needs what its added tools need', () => {
    const made = skill({ ...file, tools: { ...file.tools, refund } });

    expectTypeOf(made).toEqualTypeOf<Skill<Deps, 'shop'>>();
    // @ts-expect-error it needs the shop
    expectTypeOf(made).toEqualTypeOf<Skill<Deps, never>>();
  });
});
