import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { env } from 'node:process';
import { text } from 'node:stream/consumers';
import { docker } from '#src/index';
import type { DockerOptions, DockerSandboxes } from '#src/index';

/** Alpine 3.24, for all kinds of processors. */
export const image =
  'alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf';

export const limits = { memory: 64, disk: 8, cpus: 1, processes: 64, life: 120_000 };

// Runs Docker directly, to check what is there without the code of this package.
export async function ask(...args: readonly string[]): Promise<string> {
  const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const done = once(child, 'close');
  const [out, err] = await Promise.all([text(child.stdout), text(child.stderr)]);
  await done;
  if (child.exitCode !== 0) {
    throw new Error(err);
  }
  return out.trim();
}

type Own = { readonly boxes: DockerSandboxes; readonly prefix: string } & AsyncDisposable;

// Small sandboxes that are removed at the end of the test.
export function create(opts: Partial<DockerOptions> = {}): Own {
  const prefix = `${env.SANDBOX_PREFIX}-${randomUUID()}`;
  const boxes = docker({ prefix, image, ...opts, limits: { ...limits, ...opts.limits } });
  const res: Own = {
    boxes,
    prefix,
    [Symbol.asyncDispose]: async () => {
      await boxes.clear();
    },
  };
  return res;
}
