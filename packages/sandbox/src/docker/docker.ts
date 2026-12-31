import { box } from '#src/docker/box';
import { all, find, remove } from '#src/docker/container';
import type { Room } from '#src/docker/container';
import type { Sandboxes } from '#src/sandbox';

const usual = { memory: 512, disk: 256, cpus: 1, processes: 128, life: 3_600_000 } as const;

/** What {@link docker} takes. */
export type DockerOptions = {
  /** Begins the name of each container. Two apps on one machine need different ones. */
  readonly prefix: string;
  /**
   * What programs there are, such as `python:3.14-slim`. It must be on the machine already, because
   * a run should not wait for a download. Name it by its digest to be sure what it is.
   */
  readonly image: string;
  readonly limits?: {
    /** Megabytes of memory, with the files. 512 by default. */
    readonly memory?: number;
    /** Megabytes of files, which are kept in memory. 256 by default. */
    readonly disk?: number;
    /** How many processors it may keep busy. One by default. */
    readonly cpus?: number;
    /** How many processes and threads there can be. 128 by default. */
    readonly processes?: number;
    /** Milliseconds after which a sandbox ends, used or not. One hour by default. */
    readonly life?: number;
  };
  /** The Docker network to join. By default there is none, not even to this machine. */
  readonly network?: string;
  /** Environment variables for all programs. Agents, and everyone who may use Docker, can read them. */
  readonly env?: Readonly<Record<string, string>>;
};

/** Sandboxes in Docker. Returned by {@link docker}. */
export type DockerSandboxes = {
  /**
   * Removes all sandboxes with this prefix, also those that other processes use, or only those
   * that are older than `age` milliseconds. Returns how many there were.
   */
  readonly clear: (opts?: { readonly age?: number }) => Promise<number>;
} & Sandboxes;

/**
 * Runs programs in Docker containers that begin with nothing: no network, no
 * environment variables of yours, no root, and one folder to write to. Uses the
 * `docker` command of this machine.
 *
 * Containers share the kernel of the machine that Docker runs on. An attacker
 * who knows a hole in the kernel or in Docker can get out, so use a service with
 * virtual machines for people you do not trust at all.
 *
 * @param opts - The image, and what a sandbox may use.
 * @returns Opens and closes sandboxes. Nothing starts until `open` is called.
 *
 * @example
 * ```ts
 * const boxes = docker({ prefix: "shop", image: "python:3.14-slim" });
 * const box = await boxes.open(session.user);
 * await box.run(["python3", "-c", "print(6 * 7)"]);
 * ```
 */
export function docker(opts: DockerOptions): DockerSandboxes {
  const { prefix, image, limits, network = 'none', env = {} } = opts;
  if (!/^[a-zA-Z0-9][\w.-]*$/u.test(prefix)) {
    throw new TypeError(`A prefix has only letters, numbers, dots and dashes: ${prefix}`);
  }
  const room: Room = { ...usual, ...limits, image, network, env };
  const res: DockerSandboxes = {
    open: async (key, { signal } = {}) => box(await find({ prefix, key, room }, signal)),
    close: async (key) => {
      const old = await all(prefix, key);
      await remove(old.map(({ name }) => name));
    },
    clear: async ({ age = 0 } = {}) => {
      const until = Date.now() - age;
      const old = await all(prefix);
      const names = old.filter(({ time }) => time <= until).map(({ name }) => name);
      await remove(names);
      return names.length;
    },
  };
  return res;
}
