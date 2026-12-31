import { describe, expectTypeOf, test } from 'vitest';
import { contract, docker, unsandboxed } from '#src/index';
import type { ContractCase, DockerSandboxes, Exit, Sandbox, Sandboxes } from '#src/index';

declare const box: Sandbox;

describe('the types of a sandbox', () => {
  test('a folder is used like a sandbox', () => {
    expectTypeOf(unsandboxed).returns.toEqualTypeOf<Sandbox>();
    // @ts-expect-error the folder is missing
    expectTypeOf(unsandboxed({})).not.toBeAny();
  });

  test('docker needs a prefix and an image', () => {
    expectTypeOf(docker).returns.toEqualTypeOf<DockerSandboxes>();
    expectTypeOf<DockerSandboxes>().toExtend<Sandboxes>();
    // @ts-expect-error the prefix is missing
    expectTypeOf(docker({ image: 'alpine' })).not.toBeAny();
    // @ts-expect-error there is no such limit
    expectTypeOf(docker({ prefix: 'a', image: 'b', limits: { time: 1 } })).not.toBeAny();
  });

  test('a command is a list with a program', () => {
    expectTypeOf(box.run(['ls', '-l'])).resolves.toEqualTypeOf<Exit>();
    // @ts-expect-error there is no program
    expectTypeOf(box.run([])).not.toBeAny();
    // @ts-expect-error no shell takes this apart
    expectTypeOf(box.run('ls -l')).not.toBeAny();
  });

  test('a program is only stopped for its time or its output', () => {
    expectTypeOf<Exit['stopped']>().toEqualTypeOf<'time' | 'output' | undefined>();
  });

  test('a backend must be able to do everything', () => {
    expectTypeOf<Omit<Sandbox, 'delete'>>().not.toExtend<Sandbox>();
    expectTypeOf<Omit<Sandboxes, 'close'>>().not.toExtend<Sandboxes>();
  });

  test('there are cases for one sandbox and for many', () => {
    expectTypeOf(contract.sandbox).toEqualTypeOf<readonly ContractCase<Sandbox>[]>();
    expectTypeOf(contract.sandboxes).toEqualTypeOf<readonly ContractCase<Sandboxes>[]>();
  });
});
