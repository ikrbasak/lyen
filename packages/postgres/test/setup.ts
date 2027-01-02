import { env } from 'node:process';
import { PostgreSqlContainer } from '@testcontainers/postgresql';

const image = 'pgvector/pgvector:1.0.0-pg19';

// Uses the server at `POSTGRES_URL`, or starts one in Docker. The tests inherit the variable.
export async function setup(): Promise<(() => Promise<void>) | undefined> {
  if (env.POSTGRES_URL !== undefined) {
    return undefined;
  }
  const server = await new PostgreSqlContainer(image)
    .withCommand(['postgres', '-c', 'fsync=off'])
    .start();
  env.POSTGRES_URL = server.getConnectionUri();
  return async () => {
    await server.stop();
  };
}
