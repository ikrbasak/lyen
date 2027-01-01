import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { contract, unsandboxed } from '#src/index';
import type { Sandbox } from '#src/index';
import { crash } from '#test/crash';

type Place = { readonly folder: string; readonly box: Sandbox } & AsyncDisposable;

async function create(env?: Record<string, string>): Promise<Place> {
  const folder = await mkdtemp(path.join(tmpdir(), 'lyen-box-'));
  const res: Place = {
    folder,
    box: unsandboxed({ folder, ...(env && { env }) }),
    [Symbol.asyncDispose]: async () => rm(folder, { recursive: true, force: true }),
  };
  return res;
}

describe('a folder without a sandbox', () => {
  test.each(contract.sandbox)('$name', async ({ run, expected }) => {
    await using own = await create();

    await expect(run(own.box)).resolves.toStrictEqual(expected);
  });

  test('programs do not get the keys of the app', async () => {
    vi.stubEnv('SECRET_KEY', 'abc');
    await using own = await create();
    const { out } = await own.box.run(['env']);
    vi.unstubAllEnvs();

    expect(out).toContain('PATH=');
    expect(out).not.toContain('SECRET_KEY');
  });

  test('programs get what you give them', async () => {
    await using own = await create({ PATH: '/usr/bin:/bin', TOKEN: 'abc' });
    const { out } = await own.box.run(['env']);

    expect(out).toContain('TOKEN=abc');
    expect(out).not.toContain('HOME=');
  });

  test('takes whole paths by both names of the folder', async () => {
    await using own = await create();
    await own.box.write(path.join(own.folder, 'a'), 'one');
    const { data } = await own.box.read(path.join(await realpath(own.folder), 'a'));

    expect(new TextDecoder().decode(data)).toBe('one');
  });

  test('a neighbor whose name begins the same is outside', async () => {
    await using own = await create();
    await using other = await create();
    const twin = `${own.folder}-twin`;
    await symlink(other.folder, twin);
    await writeFile(path.join(other.folder, 'a'), 'secret');
    const work = own.box.read(`${twin}/a`);

    await expect(work).rejects.toMatchObject({ reason: 'outside' });

    await rm(twin);
  });

  test('an aborted write leaves the old file and no other', async () => {
    await using own = await create();
    await own.box.write('a', 'old');
    const signal = AbortSignal.abort(new Error('stop'));

    await expect(own.box.write('a', 'new', { signal })).rejects.toThrow('stop');
    await expect(readFile(path.join(own.folder, 'a'), 'utf8')).resolves.toBe('old');
    await expect(own.box.list('.')).resolves.toMatchObject({ items: [{ path: 'a' }] });
  });

  test('says that the folder is missing, without where it was', async () => {
    const box = unsandboxed({ folder: '/no/such/folder' });
    const error: unknown = await box.run(['true']).catch((error_: unknown) => error_);

    expect(error).toMatchObject({ name: 'SandboxError', reason: 'missing' });
    expect(String(error)).not.toContain('/no/such');
  });

  test('programs end when this process crashes', async () => {
    await using own = await create();
    await crash({ folder: own.folder });
    await own.box.delete('alive');
    await setTimeout(500);

    await expect(own.box.list('.')).resolves.toMatchObject({ items: [{ path: 'kept' }] });
  });

  test('a function for output that throws stops the program', async () => {
    await using own = await create();
    const work = own.box.run(['yes'], {
      output: () => {
        throw new Error('full');
      },
    });

    await expect(work).rejects.toThrow('full');
  });

  test('a file that is too large for one piece is an error, and parts of it are not', async () => {
    await using own = await create();
    await own.box.write('big', new Uint8Array(10_000_001));

    await expect(own.box.read('big')).rejects.toMatchObject({ reason: 'large' });
    await expect(own.box.read('big', { from: 10_000_000, size: 5 })).resolves.toStrictEqual({
      data: new Uint8Array(1),
      size: 10_000_001,
    });
  });
});
