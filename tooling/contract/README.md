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

Each case needs a new, empty service. `container` starts a server for tests in Docker on a free port, and removes it with `stop()`. If the test run is cut off, a small program beside it removes the container, and the next run removes what is left all the same. Both only touch containers whose name begins with `lyen-test-` and whose label says so too. A test that starts containers by itself calls `guard()` first, and begins their names with what it returns. This package is private.
