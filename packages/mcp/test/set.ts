import { fileURLToPath } from 'node:url';
import type { Logger } from '@lyen/core';
import { pino } from 'pino';
import { vi } from 'vitest';
import { createClient } from '#src/index';
import type { Client, ClientOptions, RemoteTool } from '#src/index';
import { listen } from '#test/host';
import { modern, older, shop } from '#test/shop';

export const log: Logger = pino({ enabled: false });

const about = { id: 'shop', name: 'Shop', description: 'Orders', log };

// A client of the test server, started as a child process.
export function local(kind: 'modern' | 'older', more: Partial<ClientOptions> = {}): Client {
  const args = [fileURLToPath(import.meta.resolve('#test/stdio')), kind];
  return createClient({ ...about, server: { command: process.execPath, args }, ...more });
}

export function remote(url: string, more: Partial<ClientOptions> = {}): Client {
  return createClient({ ...about, server: { url }, ...more });
}

// What a promise rejects with.
export async function failure(work: Promise<unknown>): Promise<unknown> {
  const [res] = await Promise.allSettled([work]);
  return res.status === 'rejected' ? res.reason : undefined;
}

export const kinds = ['local modern', 'local older', 'remote modern', 'remote older'] as const;

// A client of any kind of server.
export async function reach(
  open: AsyncDisposableStack,
  kind: (typeof kinds)[number],
  more: Partial<ClientOptions> = {},
): Promise<Client> {
  if (kind === 'local modern' || kind === 'local older') {
    return open.use(local(kind === 'local modern' ? 'modern' : 'older', more));
  }
  const host = open.use(await listen(kind === 'remote modern' ? modern(shop()) : older(shop())));
  return open.use(remote(host.url, more));
}

// One tool of a server, which must have it.
export async function pick(
  client: Client,
  name: string,
  approve: Parameters<Client['tools']>[0]['approve'] = false,
): Promise<RemoteTool> {
  const { [name]: tool } = await client.tools({ approve });
  if (!tool) {
    throw new Error(`There is no tool "${name}"`);
  }
  return tool;
}

// Waits for what must happen. Only the time limit of the test ends this, because a busy machine can
// take long. It gives up right before that, so that the failure says what was missing.
export async function until(check: () => unknown): Promise<void> {
  await vi.waitFor(check, { timeout: 19_000 });
}
