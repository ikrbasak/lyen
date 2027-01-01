import type { Dirent } from 'node:fs';
import {
  chmod,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { SandboxError, large } from '#src/error';
import { usual } from '#src/limits';
import { outside } from '#src/place';
import { listing } from '#src/listing';
import type { Content, Item, ListOptions, Listing, ReadOptions } from '#src/sandbox';

const missing = new Set(['ENOENT', 'ENOTDIR', 'ELOOP']);

function codeof(error: unknown): unknown {
  return error instanceof Error && 'code' in error ? error.code : undefined;
}

function gone(error: unknown): boolean {
  const code = codeof(error);
  return typeof code === 'string' && missing.has(code);
}

// Says what went wrong without the paths of the machine.
export function translate(error: unknown, name: string): unknown {
  if (
    error instanceof SandboxError ||
    codeof(error) === undefined ||
    codeof(error) === 'ABORT_ERR'
  ) {
    return error;
  }
  if (gone(error)) {
    return new SandboxError('missing', `There is no such file or folder: ${name}`, {
      cause: error,
    });
  }
  return codeof(error) === 'ENOSPC'
    ? new SandboxError('full', 'There is no room left', { cause: error })
    : new SandboxError('denied', `This is not allowed: ${name}`, { cause: error });
}

/** The work folder, and a path in it that has been checked as text. */
export type Spot = { readonly root: string; readonly name: string };

// Follows all links and then checks where they lead.
async function real({ root, name }: Spot): Promise<string> {
  const res = await realpath(path.join(root, name));
  if (res !== root && !res.startsWith(root + path.sep)) {
    throw outside(name);
  }
  return res;
}

export async function read(spot: Spot, opts: ReadOptions = {}): Promise<Content> {
  const { from = 0, size, signal } = opts;
  signal?.throwIfAborted();
  const full = await real(spot);
  const about = await stat(full);
  // Opening a pipe would wait for its other end.
  if (!about.isFile()) {
    throw new SandboxError('type', `This is not a file: ${spot.name}`);
  }
  const rest = Math.max(0, about.size - from);
  if (size === undefined && rest > usual.files.max) {
    throw large(about.size);
  }
  await using file = await open(full);
  const data = new Uint8Array(Math.min(rest, size ?? rest));
  const { bytesRead } = await file.read(data, 0, data.length, from);
  return { data: data.subarray(0, bytesRead), size: about.size };
}

// Makes the folder of a new file. What is there already must be inside, before anything is made.
async function parent({ root, name }: Spot): Promise<string> {
  try {
    const old = await real({ root, name });
    const about = await stat(old);
    if (about.isDirectory()) {
      return old;
    }
  } catch (error) {
    if (!gone(error)) {
      throw error;
    }
  }
  const res = path.join(await parent({ root, name: path.dirname(name) }), path.basename(name));
  try {
    // Someone else may make it at the same time.
    await mkdir(res, { recursive: true });
  } catch (error) {
    throw codeof(error) === 'ENOTDIR' || codeof(error) === 'EEXIST'
      ? new SandboxError('type', `This is not a folder: ${path.dirname(name)}`, { cause: error })
      : error;
  }
  return res;
}

async function info(file: string): Promise<Awaited<ReturnType<typeof lstat>> | undefined> {
  try {
    return await lstat(file);
  } catch (error) {
    if (gone(error)) {
      return undefined;
    }
    throw error;
  }
}

export async function write(
  spot: Spot,
  data: string | Uint8Array,
  signal: AbortSignal | undefined,
): Promise<void> {
  const { root, name } = spot;
  signal?.throwIfAborted();
  const direct = path.join(await parent({ root, name: path.dirname(name) }), path.basename(name));
  const old = await info(direct);
  const file = old ? await real(spot) : direct;
  const target = old && (await stat(file));
  if (target && !target.isFile()) {
    throw new SandboxError('type', `This is not a file: ${name}`);
  }
  // Written next to it first, so that nobody sees half of a file.
  const draft = path.join(path.dirname(file), `.${randomUUID()}.part`);
  try {
    await writeFile(draft, data, { signal, flag: 'wx' });
    if (target) {
      await chmod(draft, target.mode);
    }
    await rename(draft, file);
  } finally {
    await rm(draft, { force: true });
  }
}

export async function remove(spot: Spot, signal: AbortSignal | undefined): Promise<void> {
  const { root, name } = spot;
  signal?.throwIfAborted();
  try {
    // The last part is not followed, so this removes a link and not what it leads to.
    const folder = await real({ root, name: path.dirname(name) });
    await rm(path.join(folder, path.basename(name)), { recursive: true, force: true });
  } catch (error) {
    if (!gone(error)) {
      throw error;
    }
  }
}

function kindof(entry: {
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}): Item['type'] {
  if (entry.isFile()) {
    return 'file';
  }
  if (entry.isDirectory()) {
    return 'folder';
  }
  return entry.isSymbolicLink() ? 'link' : 'other';
}

// A folder can be gone, or no longer readable, by the time it is its turn.
async function entries(folder: string, first: boolean): Promise<readonly Dirent[]> {
  try {
    return await readdir(folder, { withFileTypes: true });
  } catch (error) {
    if (first) {
      throw error;
    }
    return [];
  }
}

export async function list(spot: Spot, opts: ListOptions = {}): Promise<Listing> {
  const { deep = false, skip = [], max = usual.list, signal } = opts;
  const start = await real(spot);
  const about = await stat(start);
  if (!about.isDirectory()) {
    throw new SandboxError('type', `This is not a folder: ${spot.name}`);
  }
  const items: Item[] = [];
  const folders = [start];
  for (let at = 0; at < folders.length && items.length <= max; at += 1) {
    signal?.throwIfAborted();
    const folder = folders[at] ?? start;
    const found = await entries(folder, at === 0);
    for (const one of found.filter(({ name }) => !skip.includes(name))) {
      const full = path.join(folder, one.name);
      const type = kindof(one);
      items.push({ path: path.relative(spot.root, full), type });
      if (deep && type === 'folder') {
        folders.push(full);
      }
    }
  }
  return listing(path.relative(spot.root, start), items, max);
}
