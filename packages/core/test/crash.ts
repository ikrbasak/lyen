import { createStore } from '#src/index';
import type { Store } from '#src/index';

// What another process finds after a crash. Leases would run out after a while.
export async function crashed(store: Store): Promise<Store> {
  const copy = createStore();
  const list = await store.list('');
  await Promise.all(list.map(async ({ key, value }) => copy.set(key, structuredClone(value))));
  await copy.clear('lease/');
  return copy;
}
