import type { HostedTool } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { hosted } from '#src/index';

const base = { type: 'provider', id: 'acme.bash', args: {} } as const;

describe('types of `hosted`', () => {
  test('takes a tool that the provider runs', () => {
    const web = hosted({ ...base, isProviderExecuted: true }, { providers: ['mine'] });

    expectTypeOf(web).toEqualTypeOf<HostedTool>();
  });

  test('refuses a tool that the user has to run', () => {
    // @ts-expect-error The provider only describes this one, such as a shell.
    const shell = hosted({ ...base, isProviderExecuted: false });

    expectTypeOf(shell).toEqualTypeOf<HostedTool>();
  });
});
