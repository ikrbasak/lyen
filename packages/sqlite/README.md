# @lyen/sqlite

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Keep the runs, conversations, cache, history, vectors and keywords of a Lyen app in one SQLite file. It uses the SQLite that is part of Node, so there is nothing else to install.

```sh
pnpm add @lyen/core @lyen/sqlite
```

```ts
import { sqlite } from '@lyen/sqlite';

const db = sqlite('app.db');
const memory = createMemory({ store: db.store, recall: { embedder, vectors: db.vectors } });

const app = start({ agents: { chat }, store: db.store, cache: db.cache, log });
const worker = app.work();
```

| Part       | For                                                            |
| ---------- | -------------------------------------------------------------- |
| `store`    | Paused and queued runs, and conversations                      |
| `cache`    | Results of tools with a `cache`                                |
| `vectors`  | Finding things by meaning                                      |
| `keywords` | Finding texts by the words, with the FTS5 index of SQLite      |
| `archive`  | The history of all runs, for `createHistory`                   |
| `close()`  | Closes the file, after `worker.stop()` and before the app ends |

## Good to know

- Several processes on one machine can share a file. Do not put it on a network drive.
- Values are kept as JSON, so a `Date` comes back as text.
- `vectors.find` compares every vector that fits `where`. For 100,000 vectors of 768 numbers that takes about a quarter of a second on a laptop, so use a vector database for much more.
- `keywords` does not know word forms: `cats` is not `cat`. Use them, like the vectors, for one search only.
- After a power failure the last few writes can be missing, but the file stays intact.
