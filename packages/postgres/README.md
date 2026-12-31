# @lyen/postgres

Keep the runs, conversations, cache, vectors and events of a Lyen app in Postgres, so that workers on many machines share them. You pass your own [`pg`](https://node-postgres.com) pool.

```sh
pnpm add @lyen/core @lyen/postgres pg
```

```ts
import { pgvector, postgres } from '@lyen/postgres';
import { Pool } from 'pg';

const pool = new Pool({ connectionString });
pool.on('error', (error) => log.error(error));

const db = await postgres(pool);
const vectors = await pgvector(pool, { size: 1536 });
const memory = createMemory({ store: db.store, recall: { embedder, vectors } });

const app = start({ agents: { chat }, store: db.store, cache: db.cache, events: db.events, log });
const worker = app.work();
```

| Part       | For                                                                          |
| ---------- | ---------------------------------------------------------------------------- |
| `store`    | Paused and queued runs, and conversations                                    |
| `cache`    | Results of tools with a `cache`                                              |
| `events`   | Following, stopping and nudging a run from another process                   |
| `close()`  | Gives back the connection of `events`, after `worker.stop()`                 |
| `pgvector` | Finding things by meaning, with the `vector` extension, version 0.8 or later |

To shut down, call `worker.stop()`, then `db.close()`, then `pool.end()`.

## Good to know

- `postgres` and `pgvector` create their tables when they are missing. The names start with `lyen_`.
- The first subscription takes one connection of the pool and keeps it, so give the pool at least two. Use a direct connection or a pooler in session mode: one in transaction mode, such as PgBouncer, does not support `LISTEN`.
- When that connection is lost, it is opened again within a second or so. Messages sent in between are missed, but no queued work is.
- Values are kept as JSON, so a `Date` comes back as text. Postgres cannot keep the character `\0` in a key or in the data of a vector.
- Without `where`, vectors of up to 4000 numbers are found through an index, which may miss a few. Above 2000 numbers they are kept in half precision. With `where`, every vector that fits is compared, so nothing is missed.
- Use one `table` per embedding model: `pgvector(pool, { size: 768, table: 'docs' })`.
