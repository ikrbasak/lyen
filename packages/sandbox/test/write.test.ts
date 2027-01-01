import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { describe, expect, test } from 'vitest';
import { scripts } from '#src/docker/script';
import { create } from '#test/boxes';

const limit = { timeout: 5000, killSignal: 'SIGKILL' } as const;

describe('writes in Docker', () => {
  test('one is done once all of it came, because Docker can lose the end of the input', async () => {
    await using own = create();
    const box = await own.boxes.open('a');
    const args = ['exec', '-i', box.key, 'sh', '-c', scripts.write, 'sh'];
    const codes = ['', 'text'].map(async (data) => {
      const child = spawn('docker', [...args, `a${data}`, String(data.length)], limit);
      child.stdin.write(data);
      await once(child, 'exit');
      child.stdin.destroy();
      return child.exitCode;
    });

    await expect(Promise.all(codes)).resolves.toStrictEqual([0, 0]);
    await expect(box.read('atext')).resolves.toMatchObject({ size: 4 });
  });
});
