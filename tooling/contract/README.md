# @lyen/contract

What every store, cache and set of vectors must do, as test cases. An adapter runs them against its own backend:

```ts
import { store } from '@lyen/contract';

test.each(store)('store: $name', async ({ run, expected }) => {
  await expect(run(create())).resolves.toStrictEqual(expected);
});
```

Each case needs a new, empty service. This package is private.
