import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { contract, docker } from '#src/index';
import { ask, create, image } from '#test/boxes';
import { crash } from '#test/crash';

const mark = 'dev.lyen.sandbox';

async function why(work: Promise<unknown>): Promise<unknown> {
  try {
    return await work;
  } catch (error) {
    return error;
  }
}

describe('sandboxes in Docker', () => {
  test.each(contract.sandbox)('$name', async ({ run, expected }) => {
    await using own = create();
    const box = await own.boxes.open('a');

    await expect(run(box)).resolves.toStrictEqual(expected);
  });

  test.each(contract.sandboxes)('$name', { timeout: 30_000 }, async ({ run, expected }) => {
    await using own = create();

    await expect(run(own.boxes)).resolves.toStrictEqual(expected);
  });

  test('one that was opened by a process that crashed is found, and its program has ended', async () => {
    await using own = create();
    await crash({ prefix: own.prefix });
    const box = await own.boxes.open('a');
    await box.delete('alive');
    await box.run(['sleep', '1']);
    const { items } = await box.list('.');
    const list = await box.run(['ps', '-o', 'args']);

    expect(items).toStrictEqual([{ path: 'kept', type: 'file' }]);
    expect(list.out).not.toContain('sleep 0.1');
  });

  test('one that nobody closes ends by itself', async () => {
    await using own = create({ limits: { life: 1000 } });
    // Nothing else is asked of it, because on a slow machine it can end at that moment.
    const box = await own.boxes.open('a');
    await vi.waitFor(async () => {
      await expect(ask('ps', '-aq', '--filter', `label=${mark}=${own.prefix}`)).resolves.toBe('');
    }, 10_000);

    await expect(box.read('a')).rejects.toMatchObject({ reason: 'lost' });

    const fresh = await own.boxes.open('a');

    await expect(fresh.list('.')).resolves.toMatchObject({ items: [] });
  });

  test('clear removes old ones of its own app only', async () => {
    await using own = create();
    await using other = create();
    await own.boxes.open('a');
    await own.boxes.open('b');
    const box = await other.boxes.open('a');

    await expect(own.boxes.clear({ age: 60_000 })).resolves.toBe(0);
    await expect(own.boxes.clear()).resolves.toBe(2);
    await expect(own.boxes.clear()).resolves.toBe(0);
    await expect(box.run(['true'])).resolves.toMatchObject({ code: 0 });
  });

  test('other settings never get an older sandbox, and close ends both', async () => {
    await using own = create();
    const open = docker({ prefix: own.prefix, image, limits: { memory: 32, disk: 4 } });
    const [one, other] = [await own.boxes.open('a'), await open.open('a')];
    await one.write('a', '');

    expect(one.key).not.toBe(other.key);
    await expect(other.list('.')).resolves.toMatchObject({ items: [] });

    await open.close('a');

    await expect(own.boxes.clear()).resolves.toBe(0);
  });

  test('one that was never started is replaced', async () => {
    await using own = create();
    const { key } = await own.boxes.open('a');
    await own.boxes.close('a');
    await ask('create', '--name', key, '--label', `${mark}=${own.prefix}`, image, 'true');
    const box = await own.boxes.open('a');

    await expect(box.run(['id', '-u'])).resolves.toMatchObject({ out: '65534\n' });
  });

  test('has the variables you give it, and no others change', async () => {
    await using own = create({ env: { TOKEN: 'a b', HTTP_PROXY: 'mine' } });
    const box = await own.boxes.open('a');
    const { out } = await box.run(['sh', '-c', 'echo $TOKEN $HTTP_PROXY $HOME']);

    expect(out).toBe('a b mine /work\n');
  });

  test('an open that is aborted does not begin', async () => {
    await using own = create();
    const signal = AbortSignal.abort(new Error('stop'));

    await expect(own.boxes.open('a', { signal })).rejects.toThrow('stop');
    await expect(own.boxes.clear()).resolves.toBe(0);
  });

  test('says how to get an image that is missing', async () => {
    await using own = create({ image: 'lyen-no-such-image:1' });

    await expect(own.boxes.open('a')).rejects.toThrow('docker pull lyen-no-such-image:1');
  });

  test('refuses an image with volumes or without the programs it needs', async () => {
    const tag = `lyen-test-${randomUUID()}`;
    const folder = await mkdtemp(path.join(tmpdir(), 'lyen-image-'));
    await writeFile(
      path.join(folder, 'Dockerfile'),
      `FROM ${image} AS disk\nVOLUME /data\nFROM ${image} AS bare\nRUN rm /usr/bin/setsid\n`,
    );
    await ask('build', '-q', '--target', 'disk', '-t', `${tag}:disk`, folder);
    await ask('build', '-q', '--target', 'bare', '-t', `${tag}:bare`, folder);
    await using disk = create({ image: `${tag}:disk` });
    await using bare = create({ image: `${tag}:bare` });
    const errors = [await why(disk.boxes.open('a')), await why(bare.boxes.open('a'))];
    await ask('rmi', `${tag}:disk`, `${tag}:bare`);
    await rm(folder, { recursive: true });

    expect(String(errors[0])).toContain('has volumes');
    expect(errors[1]).toMatchObject({ reason: 'down', cause: { message: 'setsid' } });
    await expect(bare.boxes.clear()).resolves.toBe(0);
  });

  test('says when Docker is missing or does not run', async () => {
    await using own = create();
    vi.stubEnv('PATH', '/nowhere');
    const missing = await why(own.boxes.open('a'));
    vi.unstubAllEnvs();
    vi.stubEnv('DOCKER_HOST', 'unix:///nowhere.sock');
    const down = await why(own.boxes.open('a'));
    vi.unstubAllEnvs();

    expect(String(missing)).toContain('The command `docker` is not');
    expect(down).toMatchObject({ reason: 'down', message: 'Docker does not answer' });
  });

  test('a prefix cannot be a flag', () => {
    expect(() => docker({ prefix: '--privileged', image })).toThrow('A prefix has only');
  });
});
