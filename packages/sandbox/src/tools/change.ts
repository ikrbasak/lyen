import { SandboxError } from '#src/error';
import type { Sandbox } from '#src/sandbox';
import type { Editing, Writing } from '#src/tools/input';
import { open } from '#src/tools/text';

/** Lets one change after the other happen in a sandbox, as an agent can call tools all at once. */
export type Queue = <TData>(key: string, work: () => Promise<TData>) => Promise<TData>;

export function queue(): Queue {
  const last = new Map<string, Promise<unknown>>();
  return async (key, work) => {
    const before = last.get(key);
    const { promise, resolve } = Promise.withResolvers<boolean>();
    last.set(key, promise);
    try {
      await before;
      return await work();
    } finally {
      resolve(true);
      if (last.get(key) === promise) {
        last.delete(key);
      }
    }
  };
}

// Writes a whole file.
export async function save(
  box: Sandbox,
  { path, text }: Writing,
  signal: AbortSignal | undefined,
): Promise<{ readonly path: string }> {
  await box.write(path, text, { signal });
  return { path };
}

/** What an edit did. */
export type Edited = { readonly path: string; readonly count: number };

// Replaces a text that is in a file exactly like this.
export async function edit(
  box: Sandbox,
  { path, old, new: next, all }: Editing,
  signal: AbortSignal | undefined,
): Promise<Edited> {
  const text = await open(box, path, signal);
  const count = old === '' ? 0 : text.split(old).length - 1;
  if (count === 0) {
    throw new SandboxError('match', `The file does not have this text. Read it again: ${path}`);
  }
  if (count > 1 && !all) {
    throw new SandboxError(
      'match',
      `The file has this text ${count} times. Give more of the text around it, or set \`all\``,
    );
  }
  await box.write(path, text.split(old).join(next), { signal });
  return { path, count };
}
