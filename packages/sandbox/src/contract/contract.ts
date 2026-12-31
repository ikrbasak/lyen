import type { ContractCase } from '#src/contract/case';
import { files } from '#src/contract/files';
import { many } from '#src/contract/many';
import { programs } from '#src/contract/programs';
import type { Sandbox, Sandboxes } from '#src/sandbox';

/**
 * What every backend must do, as test cases for the test runner you use. Each
 * case needs a new, empty sandbox, or new sandboxes. The programs `sh`, `cat`,
 * `chmod`, `date`, `ln`, `mkfifo`, `printf`, `sleep` and `yes` must be there.
 *
 * @example
 * ```ts
 * test.each(contract.sandbox)("$name", async ({ run, expected }) => {
 *   await expect(run(await create())).resolves.toStrictEqual(expected);
 * });
 * ```
 */
export const contract: {
  /** For a single sandbox. */
  readonly sandbox: readonly ContractCase<Sandbox>[];
  /** For what opens and closes many. */
  readonly sandboxes: readonly ContractCase<Sandboxes>[];
} = { sandbox: [...files, ...programs], sandboxes: many };
