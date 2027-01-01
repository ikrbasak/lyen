import { createStore } from '@lyen/core';
import type { Store } from '@lyen/core';

// What another process finds after a crash. Leases would run out after a while.
export async function crashed(store: Store): Promise<Store> {
  const copy = createStore();
  const list = await store.list('');
  await Promise.all(list.map(async ({ key, value }) => copy.set(key, structuredClone(value))));
  await copy.clear('lease/');
  return copy;
}

/** A store that tells when something under a prefix was saved. */
export type Told = { readonly store: Store; readonly saved: Promise<unknown> };

export function telling(store: Store, prefix: string): Told {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  return {
    saved: promise,
    store: {
      ...store,
      set: async (key, value): Promise<void> => {
        await store.set(key, value);
        if (key.startsWith(prefix)) {
          resolve(true);
        }
      },
    },
  };
}
