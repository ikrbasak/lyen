import { spawn } from 'node:child_process';
import { text } from 'node:stream/consumers';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';

const cfg = { tries: 300, pause: 100 } as const;

/** What to start, and with which arguments for Docker and for the program in it. */
export type ContainerOptions = {
  readonly image: string;
  readonly port: number;
  readonly env?: Readonly<Record<string, string>>;
  readonly args?: readonly string[];
  /** Connects once, and rejects while the server is not ready. */
  readonly ping: (address: string) => Promise<void>;
};

export type Container = {
  /** Where the port can be reached from this machine, such as `127.0.0.1:49153`. */
  readonly address: string;
  /** Removes the container with its data. */
  readonly stop: () => Promise<void>;
};

async function docker(args: readonly string[]): Promise<string> {
  const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const done = once(child, 'close');
  const [out, problem] = await Promise.all([text(child.stdout), text(child.stderr)]);
  await done;
  if (child.exitCode !== 0) {
    throw new Error(`docker ${args.join(' ')} failed: ${problem}`);
  }
  return out.trim();
}

async function retry(fn: () => Promise<void>, tries: number = cfg.tries): Promise<void> {
  try {
    await fn();
  } catch (error) {
    if (tries <= 1) {
      throw error;
    }
    await setTimeout(cfg.pause);
    await retry(fn, tries - 1);
  }
}

// Starts a server for tests in Docker, on a free port, and waits until it is ready.
export async function container(opts: ContainerOptions): Promise<Container> {
  const { image, port, env = {}, args = [], ping } = opts;
  const vars = Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
  const flags = ['run', '--rm', '--detach', '--publish', `127.0.0.1::${port}`, ...vars];
  const id = await docker([...flags, image, ...args]);
  async function stop(): Promise<void> {
    await docker(['rm', '--force', '--volumes', id]);
  }
  try {
    const address = await docker(['port', id, String(port)]);
    await retry(async () => ping(address));
    return { address, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
