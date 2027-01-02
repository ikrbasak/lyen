import { env } from 'node:process';
import { RedisContainer } from '@testcontainers/redis';

const image = 'redis:8.12.2-alpine3.23';

// Uses the server at `REDIS_URL`, or starts one in Docker. The tests inherit the variable.
export async function setup(): Promise<(() => Promise<void>) | undefined> {
  if (env.REDIS_URL !== undefined) {
    return undefined;
  }
  const server = await new RedisContainer(image).start();
  env.REDIS_URL = server.getConnectionUrl();
  return async () => {
    await server.stop();
  };
}
