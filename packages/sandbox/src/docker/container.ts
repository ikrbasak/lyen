import { createHash } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { SandboxError } from '#src/error';
import { ask, failed } from '#src/docker/call';
import { ready, tools } from '#src/docker/script';

const cfg = {
  /** How often to look for a container that another process is starting, and how long to wait. */
  look: { tries: 100, pause: 100, patience: 50 },
  hash: 32,
  /** How many files there can be for each megabyte, because empty ones take memory too. */
  files: 100,
  second: 1000,
} as const;

/** The work folder of every container, and the user that owns it: nobody. */
export const home = { folder: '/work', user: 65_534 } as const;

export const label = {
  app: 'dev.lyen.sandbox',
  key: 'dev.lyen.key',
  time: 'dev.lyen.time',
} as const;

/** What a container may do and use. */
export type Room = {
  readonly image: string;
  readonly network: string;
  readonly env: Readonly<Record<string, string>>;
  readonly memory: number;
  readonly disk: number;
  readonly cpus: number;
  readonly processes: number;
  readonly life: number;
};

// Docker hands these to every container if the user has set a proxy, sometimes with a password.
const proxies = ['HTTP', 'HTTPS', 'FTP', 'NO', 'ALL'].flatMap((name) => [
  `${name}_PROXY`,
  `${name.toLowerCase()}_proxy`,
]);

function digest(...parts: readonly unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, cfg.hash);
}

function flags(room: Room): readonly string[] {
  const { network, memory, disk, cpus, processes } = room;
  const { folder, user } = home;
  const vars = {
    ...Object.fromEntries(proxies.map((name) => [name, ''])),
    HOME: folder,
    TMPDIR: folder,
    ...room.env,
  };
  const mount = `rw,exec,nosuid,nodev,size=${disk}m,nr_inodes=${disk * cfg.files},mode=0700,uid=${user},gid=${user}`;
  const safe = `--rm --init --pull never --no-healthcheck --log-driver none --ipc none --read-only
    --hostname sandbox --user ${user}:${user} --cap-drop ALL --security-opt no-new-privileges
    --workdir ${folder} --tmpfs ${folder}:${mount} --ulimit core=0 --ulimit msgqueue=0
    --memory ${memory}m --memory-swap ${memory}m --cpus ${cpus} --pids-limit ${processes}`;
  const env = Object.entries(vars).flatMap(([name, value]) => ['--env', `${name}=${value}`]);
  return [...safe.split(/\s+/u), '--network', network, ...env];
}

async function status(name: string): Promise<string | undefined> {
  const res = await ask(['container', 'inspect', '--format', '{{.State.Status}}', name]);
  if (res.code === 0) {
    return res.text;
  }
  if (res.err.includes('No such container')) {
    return undefined;
  }
  throw failed('Docker does not answer', res);
}

export async function running(name: string): Promise<boolean> {
  const now = await status(name);
  return now === 'running';
}

export async function remove(names: readonly string[]): Promise<void> {
  if (names.length === 0) {
    return;
  }
  const res = await ask(['rm', '--force', '--volumes', ...names]);
  // Another process may be removing it, or it has just ended by itself.
  if (res.code !== 0 && !/already in progress|No such container/u.test(res.err.toString())) {
    throw failed('A sandbox could not be removed', res);
  }
}

// A volume of the image would be a second folder to write to, on the disk and without a limit.
async function inspect(image: string): Promise<void> {
  const res = await ask(['image', 'inspect', '--format', '{{json .Config.Volumes}}', image]);
  if (res.code !== 0) {
    throw failed(`The image is not on this machine. Get it with: docker pull ${image}`, res);
  }
  if (!['null', '{}'].includes(res.text)) {
    throw new SandboxError('down', `The image ${image} has volumes, which have no limit`);
  }
}

type Place = { readonly prefix: string; readonly key: string; readonly room: Room };

function nameof({ prefix, key, room }: Place): string {
  return `${prefix}-${digest(prefix, key, room)}`;
}

// Starts a container, unless another process was faster.
async function start(name: string, { prefix, key, room }: Place): Promise<boolean> {
  const { image, life } = room;
  await inspect(image);
  const marks = [
    `${label.app}=${prefix}`,
    `${label.key}=${digest(prefix, key)}`,
    `${label.time}=${Date.now()}`,
  ];
  const labels = marks.flatMap((mark) => ['--label', mark]);
  // The only program of its own is a clock, so a container that everyone forgot ends by itself.
  const clock = String(Math.ceil(life / cfg.second));
  const args = ['--detach', '--name', name, ...labels, ...flags(room), '--entrypoint', 'sleep'];
  const res = await ask(['run', ...args, image, clock]);
  if (res.err.includes('is already in use')) {
    return false;
  }
  if (res.code !== 0) {
    await remove([name]);
    throw failed('The sandbox could not be started', res);
  }
  const test = await ask(['exec', name, 'sh', '-c', ready, 'sh', ...tools]);
  if (test.code !== 0) {
    await remove([name]);
    throw failed(`The image ${image} lacks a program that a sandbox needs`, test);
  }
  return true;
}

// Finds the container of a key or starts it, and gives its name.
export async function find(place: Place, signal: AbortSignal | undefined): Promise<string> {
  const name = nameof(place);
  for (let tries = 0; tries < cfg.look.tries; tries += 1) {
    signal?.throwIfAborted();
    const now = await status(name);
    if (now === 'running' || (now === undefined && (await start(name, place)))) {
      return name;
    }
    if (tries > cfg.look.patience) {
      // Whoever began to start it has crashed.
      await remove([name]);
    }
    await setTimeout(cfg.look.pause, undefined, { signal });
  }
  throw new SandboxError('down', 'The sandbox does not start');
}

type Old = { readonly name: string; readonly time: number };

// All containers of an app, or only those of a key, whatever their settings were.
export async function all(prefix: string, key?: string): Promise<readonly Old[]> {
  const marks = [
    `label=${label.app}=${prefix}`,
    ...(key === undefined ? [] : [`label=${label.key}=${digest(prefix, key)}`]),
  ];
  const filters = marks.flatMap((mark) => ['--filter', mark]);
  const format = `{{.Names}} {{.Label "${label.time}"}}`;
  const res = await ask(['ps', '--all', ...filters, '--format', format]);
  if (res.code !== 0) {
    throw failed('Docker does not answer', res);
  }
  return res.text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const [name = '', time] = line.split(' ');
      return { name, time: Number(time) };
    });
}
