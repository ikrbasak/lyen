import path from 'node:path';
import { call, nothing } from '#src/docker/call';
import { home, remove, running } from '#src/docker/container';
import { codes, run, scripts } from '#src/docker/script';
import { SandboxError, large } from '#src/error';
import { exit } from '#src/exit';
import type { Done, Task } from '#src/launch';
import { usual } from '#src/limits';
import { listing } from '#src/listing';
import { entry, outside, place } from '#src/place';
import type { Item, ListOptions, Listing, Sandbox } from '#src/sandbox';

const cfg = { head: 32, killed: 137 } as const;

const kinds = ['folder', 'file', 'link', 'other'] as const;

function lost(cause?: Error): SandboxError {
  return new SandboxError('lost', 'The sandbox has ended, and its files are gone', { cause });
}

function crowded(cause: Error): SandboxError {
  return new SandboxError('full', 'The sandbox cannot start another program', { cause });
}

// What Docker says when it is not the program that failed.
function complaint({ out, err }: Done): boolean {
  return [out, err].some((text) =>
    /^(?:Error response from daemon|OCI runtime exec)/u.test(text.toString()),
  );
}

// Throws if it was not the program that failed.
async function check(name: string, done: Done, signal: AbortSignal | undefined): Promise<void> {
  const cause = new Error(done.err.toString().trim());
  if (done.stuck) {
    // Nothing else is sure to end what still runs in it.
    await remove([name]);
  }
  if (done.stopped === 'abort') {
    signal?.throwIfAborted();
  }
  if (done.stuck) {
    throw lost(cause);
  }
  const odd = complaint(done);
  if ((odd || done.code === cfg.killed) && !(await running(name))) {
    throw lost(cause);
  }
  if (odd) {
    throw crowded(cause);
  }
}

function problem({ code, err }: Done, file: string): SandboxError {
  const cause = new Error(err.toString().trim());
  if (err.includes('No space left')) {
    return new SandboxError('full', 'There is no room left', { cause });
  }
  // What a shell says when there are too many processes already.
  if (/fork/u.test(err.toString())) {
    return crowded(cause);
  }
  switch (code) {
    case codes.missing: {
      return new SandboxError('missing', `There is no such file or folder: ${file}`);
    }
    case codes.outside: {
      return outside(file);
    }
    case codes.type: {
      return new SandboxError('type', `This is not of the right kind: ${file}`);
    }
    default: {
      return new SandboxError('denied', `This is not allowed: ${file}`, { cause });
    }
  }
}

type Step = {
  readonly script: string;
  readonly file: string;
  readonly args?: readonly string[];
} & Partial<Pick<Task, 'input' | 'max' | 'signal'>>;

// Does something with a file. The path is checked again in the container, where links are.
async function act(name: string, step: Step): Promise<Done> {
  const { script, file, args = [], input = nothing, max = usual.files.max, signal } = step;
  const command = ['exec', '--interactive', name, 'sh', '-c', script, 'sh', file, ...args];
  const done = await call(command, { input, max, signal });
  await check(name, done, signal);
  if (done.stopped === 'time') {
    throw new SandboxError('down', 'The sandbox does not answer');
  }
  if (done.code !== 0 && done.stopped === undefined) {
    throw problem(done, file);
  }
  return done;
}

// For `find`, which would read some letters as a pattern.
function exact(name: string): string {
  return name.replaceAll(/[\\*?[\]]/gu, String.raw`\$&`);
}

function filters({ deep = false, skip = [] }: ListOptions): readonly string[] {
  const depth = deep ? [] : ['-maxdepth', '1'];
  const names = skip.flatMap((name) => ['-o', '-name', exact(name)]);
  return names.length === 0 ? depth : [...depth, '(', ...names.slice(1), ')', '-prune', '-o'];
}

function parse({ out, stopped }: Done, max: number): Listing {
  // The last one may be cut off.
  const [root = '', ...names] = out.toString().split('\0').slice(0, -1);
  const start = path.posix.relative(home.folder, root);
  const items: Item[] = [];
  let kind = 0;
  for (const name of names) {
    if (name === '') {
      kind += 1;
    } else {
      items.push({ path: path.posix.join(start, name), type: kinds[kind] ?? 'other' });
    }
  }
  const res = listing(start, items, max);
  return stopped ? { ...res, more: true } : res;
}

// The sandbox in a container that runs.
export function box(name: string): Sandbox {
  const root = home.folder;
  const res: Sandbox = {
    key: name,
    run: async (command, { signal, output, ...limits } = {}) => {
      const { timeout = usual.run.timeout, max = usual.run.max } = limits;
      const args = ['exec', '--interactive', name, 'sh', '-c', run, 'sh', ...command];
      const done = await call(args, { timeout, max, signal, output });
      await check(name, done, signal);
      return exit(done, signal);
    },
    read: async (file, { from = 0, size, signal } = {}) => {
      const want = size ?? usual.files.max;
      const args = [String(from + 1), String(want)];
      const max = want + cfg.head;
      const { out } = await act(name, {
        script: scripts.read,
        file: place(root, file),
        args,
        max,
        signal,
      });
      const end = out.indexOf('\n');
      const total = Number(out.subarray(0, end).toString());
      if (size === undefined && total - from > want) {
        throw large(total);
      }
      return { data: new Uint8Array(out.subarray(end + 1)), size: total };
    },
    write: async (file, data, { signal } = {}) => {
      const input = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      const args = [String(input.length)];
      await act(name, { script: scripts.write, file: entry(root, file), args, input, signal });
    },
    list: async (file, opts = {}) => {
      const { max = usual.list, signal } = opts;
      const args = filters(opts);
      return parse(
        await act(name, { script: scripts.list, file: place(root, file), args, signal }),
        max,
      );
    },
    delete: async (file, { signal } = {}) => {
      try {
        await act(name, { script: scripts.remove, file: entry(root, file), signal });
      } catch (error) {
        if (!(error instanceof SandboxError && error.reason === 'missing')) {
          throw error;
        }
      }
    },
  };
  return res;
}
