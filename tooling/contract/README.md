# @lyen/contract

> [!WARNING]
> Lyen is in early alpha. Anything can change without notice, and it has not been proven in production yet.

What every store, cache, set of events, set of keywords and set of vectors must do, as test cases. An adapter runs them against its own backend:

```ts
import { store } from '@lyen/contract';

test.each(store)('store: $name', async ({ run, expected }) => {
  await expect(run(create())).resolves.toStrictEqual(expected);
});
```

Each case needs a new, empty service. An adapter for a server starts one with a module of [Testcontainers](https://node.testcontainers.org), as `packages/redis/test/setup.ts` does. This package is private.
