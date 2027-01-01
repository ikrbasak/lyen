The code of the first page. `scripts/snippets.ts` compiles it, and `src/socket.ts` shows its last block.

```ts
import { createKit } from '@lyen/core';

type Order = { id: string; total: number };
type Deps = { db: { find: (id: string) => Promise<Order> } };
const { agent, start, tool } = createKit<Deps>();
const db = { find: async (id: string): Promise<Order> => ({ id, total: 240 }) };
```

```ts
const order = tool({
  id: 'order',
  name: 'Order',
  description: 'Finds an order',
  input: z.object({ id: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => {
    return deps.db.find(input.id);
  },
});

const support = agent({
  ...rest,
  tools: { order },
});

const app = start({
  agents: { support },
  deps: { db },
  log,
});
```
