# @lyen/redis

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Keep the runs, conversations, cache and events of a Lyen app in Redis, so that workers on many machines share them. You pass your own [`redis`](https://github.com/redis/node-redis) client.

```sh
pnpm add @lyen/core @lyen/redis redis
```

```ts
import { redis } from '@lyen/redis';
import { createClient } from 'redis';

const client = createClient({ url });
client.on('error', (error) => log.error(error));
await client.connect();

const db = redis(client);
const app = start({ agents: { chat }, store: db.store, cache: db.cache, events: db.events, log });
const worker = app.work();
```

| Part      | For                                                        |
| --------- | ---------------------------------------------------------- |
| `store`   | Paused and queued runs, and conversations                  |
| `cache`   | Results of tools with a `cache`                            |
| `events`  | Following, stopping and nudging a run from another process |
| `close()` | Closes the connection of `events`, after `worker.stop()`   |

To shut down, call `worker.stop()`, then `db.close()`, then `client.close()`.

You can mix backends, such as a store in [Postgres](../postgres) with the cache and events in Redis.

## Good to know

- Runs are only as safe as the server. For the `store`, turn on `appendonly` and set `maxmemory-policy` to `noeviction`, or a restart or full memory can lose them.
- Keys and channels start with `lyen`. Apps that share a server need different names: `redis(client, { prefix: 'shop' })`.
- The first subscription opens a second connection. When it is lost, the client opens it again. Messages sent in between are missed, but no queued work is.
- Values are kept as JSON, so a `Date` comes back as text.
- It takes a client for one server, not a cluster client.
- It has no `vectors`, no `keywords` and no `archive`. Use those of `@lyen/postgres` or `@lyen/sqlite`.
