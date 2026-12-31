import { env } from 'node:process';
import { container } from '@lyen/contract';
import { Client } from 'pg';
import { ignore } from '#test/pools';

function link(address: string): string {
  return `postgres://postgres@${address}/postgres`;
}

async function ping(address: string): Promise<void> {
  const client = new Client({ connectionString: link(address) });
  client.on('error', ignore);
  await client.connect();
  await client.end();
}

// Uses the server at `POSTGRES_URL`, or starts one in Docker. The tests inherit the variable.
export async function setup(): Promise<(() => Promise<void>) | undefined> {
  if (env.POSTGRES_URL !== undefined) {
    return undefined;
  }
  const { address, stop } = await container({
    image: 'pgvector/pgvector:1.0.0-pg19',
    port: 5432,
    env: { POSTGRES_HOST_AUTH_METHOD: 'trust' },
    args: ['-c', 'fsync=off'],
    ping,
  });
  env.POSTGRES_URL = link(address);
  return stop;
}
