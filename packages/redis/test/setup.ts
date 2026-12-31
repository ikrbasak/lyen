import { env } from 'node:process';
import { container } from '@lyen/contract';
import { createClient } from 'redis';
import { ignore } from '#test/clients';

function link(address: string): string {
  return `redis://${address}`;
}

async function ping(address: string): Promise<void> {
  const client = createClient({ url: link(address), socket: { reconnectStrategy: false } });
  client.on('error', ignore);
  await client.connect();
  await client.ping();
  await client.close();
}

// Uses the server at `REDIS_URL`, or starts one in Docker. The tests inherit the variable.
export async function setup(): Promise<(() => Promise<void>) | undefined> {
  if (env.REDIS_URL !== undefined) {
    return undefined;
  }
  const { address, stop } = await container({
    image: 'redis:8.12.2-alpine3.23',
    port: 6379,
    ping,
  });
  env.REDIS_URL = link(address);
  return stop;
}
