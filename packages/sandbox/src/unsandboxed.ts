import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { env as own } from 'node:process';
import { list, read, remove, translate, write } from '#src/disk';
import type { Spot } from '#src/disk';
import { exit } from '#src/exit';
import { launch } from '#src/launch';
import { usual } from '#src/limits';
import { entry, place } from '#src/place';
import type { Sandbox } from '#src/sandbox';

// Ends the whole group if the input ends, which it also does when this process dies. `nice` changes
// nothing, but starts only real programs and none of the commands that are part of the shell.
const script = `exec 3<&0
(read -r _ <&3; kill -9 0) >/dev/null 2>&1 &
exec 3<&-
nice -n 0 -- "$@" </dev/null`;

/** What {@link unsandboxed} takes. */
export type UnsandboxedOptions = {
  /** The work folder. It must be there. */
  readonly folder: string;
  /**
   * The environment variables of programs. By default they get only `PATH`, `HOME`, `LANG` and
   * `TMPDIR` of this process, so that keys of your app are not handed on by accident.
   */
  readonly env?: Readonly<Record<string, string | undefined>>;
};

/**
 * Lets an agent work in a folder of this machine, with **no sandbox around it**.
 * Programs run as you, with your files, your network and your rights. Use it
 * only where you would run the commands yourself, such as for a coding agent on
 * your own machine, and set `approve` so that you see them first.
 *
 * Only reading, writing, listing and deleting files is kept inside the folder.
 * A program can leave it. Needs macOS or Linux.
 *
 * @param opts - The folder, and what programs may know.
 * @returns The folder, to use like a sandbox.
 *
 * @example
 * ```ts
 * const box = unsandboxed({ folder: "/home/ada/shop" });
 * const { out } = await box.run(["git", "status"]);
 * ```
 */
export function unsandboxed(opts: UnsandboxedOptions): Sandbox {
  const key = path.resolve(opts.folder);
  const { PATH, HOME, LANG, TMPDIR } = own;
  const env = { ...(opts.env ?? { PATH, HOME, LANG, TMPDIR }) };

  async function use<TData>(
    name: string,
    check: typeof place,
    work: (spot: Spot) => Promise<TData>,
  ): Promise<TData> {
    try {
      const root = await realpath(key);
      // A program can print either of its names.
      const base = name.startsWith(root) ? root : key;
      return await work({ root, name: check(base, name) });
    } catch (error) {
      throw translate(error, name);
    }
  }

  const box: Sandbox = {
    key,
    run: async (command, { signal, output, ...limits } = {}) => {
      const { timeout = usual.run.timeout, max = usual.run.max } = limits;
      const cwd = await use('.', place, async ({ root }) => root);
      const args = ['-c', script, 'sh', ...command];
      const task = { program: 'sh', args, cwd, env, group: true, timeout, max, signal, output };
      return exit(await launch(task), signal);
    },
    read: async (name, options) => use(name, place, async (spot) => read(spot, options)),
    write: async (name, data, { signal } = {}) =>
      use(name, entry, async (spot) => write(spot, data, signal)),
    list: async (name, options) => use(name, place, async (spot) => list(spot, options)),
    delete: async (name, { signal } = {}) => use(name, entry, async (spot) => remove(spot, signal)),
  };
  return box;
}
