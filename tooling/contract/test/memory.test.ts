import { createCache, createEvents, createKeywords, createStore, createVectors } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { cache, events, keywords, store, vectors } from '#src/index';

describe('the services in memory', () => {
  test.each(store)('store: $name', async ({ run, expected }) => {
    await expect(run(createStore())).resolves.toStrictEqual(expected);
  });

  test.each(cache)('cache: $name', async ({ run, expected }) => {
    await expect(run(createCache())).resolves.toStrictEqual(expected);
  });

  test.each(events)('events: $name', async ({ run, expected }) => {
    await expect(run(createEvents())).resolves.toStrictEqual(expected);
  });

  test.each(keywords)('keywords: $name', async ({ run, expected }) => {
    await expect(run(createKeywords())).resolves.toStrictEqual(expected);
  });

  test.each(vectors)('vectors: $name', async ({ run, expected }) => {
    await expect(run(createVectors())).resolves.toStrictEqual(expected);
  });
});
