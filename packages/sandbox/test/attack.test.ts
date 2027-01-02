import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import type { Sandbox } from '#src/index';
import { ask, create } from '#test/boxes';

async function sh(box: Sandbox, script: string, timeout = 10_000): Promise<string> {
  const { out, err } = await box.run(['sh', '-c', script], { timeout });
  return out + err;
}

describe('a program that attacks its sandbox', () => {
  test('has no network', async () => {
    await using own = create();
    const box = await own.boxes.open('a');
    const links = await sh(box, 'ls /sys/class/net; cat /proc/net/route | wc -l');
    const web = await box.run(['wget', '-q', '-T', '3', '-O', '-', 'http://1.1.1.1']);
    const names = await box.run(['nslookup', 'example.com']);
    const host = await box.run(['nc', '-z', '-w', '2', 'host.docker.internal', '22']);

    expect(links).toMatch(/lo\n/u);
    expect(links).not.toContain('eth');
    expect(web.err).toContain('unreachable');
    expect(names.code).not.toBe(0);
    expect(host.code).not.toBe(0);
  });

  test('is nobody, without rights and without a way to get some', async () => {
    await using own = create();
    const box = await own.boxes.open('a');
    const about = await sh(
      box,
      'id -u; grep -E "CapEff|CapBnd|NoNewPrivs|Seccomp:" /proc/self/status',
    );

    expect(about.replaceAll(/\s+/gu, ' ')).toBe(
      '65534 CapEff: 0000000000000000 CapBnd: 0000000000000000 NoNewPrivs: 1 Seccomp: 2 ',
    );
    await expect(sh(box, 'mount -t tmpfs x /mnt')).resolves.toMatch(/denied|not permitted/u);
    await expect(sh(box, 'ls /var/run/docker.sock')).resolves.toContain('No such file');
  });

  test('writes nowhere but in the work folder', async () => {
    await using own = create();
    const box = await own.boxes.open('a');
    const find = 'find / -type d -not -path "/proc/*" 2>/dev/null';
    // One program tries all folders, because one for each takes too long on a busy machine.
    const write = `${find} | sed 's|$|/.x|' | xargs touch 2>/dev/null`;
    const all = await sh(
      box,
      `${write}; for d in $(${find}); do [ -e "$d/.x" ] && echo "$d"; done`,
    );
    const tests = await sh(box, 'echo x > /dev/shm/x; mount | grep -c "on /tmp "');

    expect(all).toBe('/work\n');
    expect(tests).toContain('0\n');
  });

  test('sees nothing of the environment of this process, nor the proxy that Docker would pass on', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'lyen-docker-'));
    const proxy = 'http://ada:hunter2@proxy:1';
    const proxies = {
      default: { httpProxy: proxy, httpsProxy: proxy, noProxy: proxy, allProxy: proxy },
    };
    await writeFile(path.join(folder, 'config.json'), JSON.stringify({ proxies }));
    await using own = create();
    // Another folder for the settings hides where Docker is.
    vi.stubEnv('DOCKER_HOST', await ask('context', 'inspect', '-f', '{{.Endpoints.docker.Host}}'));
    vi.stubEnv('DOCKER_CONFIG', folder);
    vi.stubEnv('SECRET_KEY', 'hunter2');
    const box = await own.boxes.open('a');
    const vars = await sh(box, 'env; cat /proc/1/environ');
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true });

    expect(vars).toContain('HOME=/work');
    expect(vars).toMatch(/^HTTP_PROXY=$/mu);
    expect(vars).not.toMatch(/hunter2|SECRET/u);
  });

  test('a fork bomb ends at its time, and the sandbox still works', async () => {
    await using own = create();
    const box = await own.boxes.open('a');
    await box.write('kept', 'yes');
    // The bomb ends itself when there is no room. The others stay, unless they are killed. The first
    // shell starts the bomb with one fork, and needs none after it, or it could end early itself.
    const bomb = 'for i in 1 2 3 4 5; do sleep 60 & done; b() { b | b & }; (b) & exec sleep 60';
    const { stopped, err } = await box.run(['sh', '-c', bomb], { timeout: 2000 });

    expect(stopped).toBe('time');
    expect(err).toContain("can't fork");
    // All of them are killed at once, but each one takes its time to be gone.
    await expect
      .poll(async () => sh(box, 'cat kept; ls /proc | grep -c "^[0-9]"'), { timeout: 5000 })
      .toMatch(/^yes[3-7]\n$/u);
  });

  test('that leaves no room for others gives a clear error until its sandbox is closed', async () => {
    await using own = create({ limits: { processes: 16 } });
    const box = await own.boxes.open('a');
    const many = 'i=0; while [ $i -lt 40 ]; do setsid sleep 60 & i=$((i+1)); done; sleep 0.3';
    // Once it is full, starting more of them is refused too.
    async function crowd(): Promise<void> {
      await box.run(['sh', '-c', many]);
      await box.write('a', '');
    }
    await vi.waitFor(async () => {
      await expect(crowd()).rejects.toMatchObject({ reason: 'full' });
    }, 10_000);

    await own.boxes.close('a');
    const again = await own.boxes.open('a');

    await expect(sh(again, 'echo new')).resolves.toBe('new\n');
  });

  test('cannot use more memory than it has', async () => {
    await using own = create();
    const box = await own.boxes.open('a');
    const { code } = await box.run(['sh', '-c', 'x=aaaaaaaa; while :; do x=$x$x; done']);

    expect(code).not.toBe(0);
    await expect(box.run(['cat', '/sys/fs/cgroup/memory.max'])).resolves.toMatchObject({
      out: `${64 * 1024 * 1024}\n`,
    });
    await expect(sh(box, 'echo alive')).resolves.toBe('alive\n');
  });

  test('cannot fill the disk, and a full one leaves files as they were', async () => {
    await using own = create();
    const box = await own.boxes.open('a');
    await box.write('a', 'old');
    const { err } = await box.run(['dd', 'if=/dev/zero', 'of=big', 'bs=1M', 'count=50']);

    expect(err).toContain('No space left');
    await expect(box.write('a', 'x'.repeat(100_000))).rejects.toMatchObject({ reason: 'full' });
    await expect(sh(box, 'cat a; ls -A')).resolves.toBe('olda\nbig\n');

    await box.delete('big');

    await expect(
      sh(box, 'i=0; while [ $i -lt 2000 ]; do : > f$i || exit; i=$((i+1)); done'),
    ).resolves.toContain('No space left');
  });

  test('that detaches itself ends with the sandbox', async () => {
    await using own = create();
    const box = await own.boxes.open('a');
    const { code } = await box.run(['sh', '-c', 'setsid sleep 77 & sleep 0.2']);

    expect(code).toBe(0);
    await expect(sh(box, 'ps -o args | grep -c "^sleep 77"')).resolves.toBe('1\n');

    await own.boxes.close('a');

    await expect(box.run(['true'])).rejects.toMatchObject({ reason: 'lost' });
  });

  test.each([
    ['Error response from daemon: No such container', 1],
    ['OCI runtime exec failed: exec failed', 1],
  ])('cannot pretend that Docker failed: %s', async (text, code) => {
    await using own = create();
    const box = await own.boxes.open('a');
    const script = 'echo "$0"; echo "$0" >&2; exit 1';

    await expect(box.run(['sh', '-c', script, text])).resolves.toStrictEqual({
      code,
      out: `${text}\n`,
      err: `${text}\n`,
    });
  });

  test('that ends every process ends only its own sandbox', async () => {
    await using own = create();
    const ada = await own.boxes.open('ada');
    const bob = await own.boxes.open('bob');
    await bob.write('a', 'kept');

    await expect(ada.run(['sh', '-c', 'kill -9 -1; sleep 5'])).rejects.toMatchObject({
      reason: 'lost',
    });
    await expect(sh(bob, 'cat a')).resolves.toBe('kept');

    const again = await own.boxes.open('ada');

    await expect(sh(again, 'ls -A; echo new')).resolves.toBe('new\n');
  });

  test('that ends what watches it is still stopped at its time', async () => {
    await using own = create();
    const box = await own.boxes.open('a');
    const evil = 'kill -9 $PPID; while :; do echo x; sleep 0.1; done';
    const begun = Date.now();
    const { stopped, code } = await box.run(['sh', '-c', evil], { timeout: 1000 });

    expect([stopped, code]).not.toStrictEqual([undefined, 0]);
    expect(Date.now() - begun).toBeLessThan(7000);
  });

  test('two customers at the same time do not see each other', async () => {
    await using own = create();
    const [ada, bob] = await Promise.all([own.boxes.open('ada'), own.boxes.open('bob')]);
    await Promise.all([ada.write('name', 'ada'), bob.write('name', 'bob')]);
    const busy = ada.run(['sleep', '43'], { timeout: 1500 });
    await setTimeout(300);
    const seen = await sh(bob, 'ps -o args; cat name; hostname; cat /proc/[0-9]*/environ');
    await busy;

    expect(seen).toContain('bob');
    expect(seen).not.toMatch(/sleep 43|ada/u);
    await expect(sh(ada, 'cat name')).resolves.toBe('ada');
  });
});
