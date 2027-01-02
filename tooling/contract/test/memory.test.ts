import {
  createArchive,
  createCache,
  createEvents,
  createKeywords,
  createStore,
  createVectors,
} from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { archive, cache, events, keywords, pruning, store, talking, vectors } from '#src/index';

describe('the services in memory', () => {
  test.each(archive)('archive: $name', async ({ run, expected }) => {
    await expect(run(createArchive())).resolves.toStrictEqual(expected);
  });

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

  test.each(pruning)('prune: $name', async ({ run, expected }) => {
    const own = { store: createStore(), cache: createCache(), vectors: createVectors() };

    await expect(run(own)).resolves.toStrictEqual(expected);
  });

  test.each(talking)('talk: $name', async ({ run, expected }) => {
    const own = { store: createStore(), events: createEvents() };

    await expect(run([own, own])).resolves.toStrictEqual(expected);
  });

  test.each(vectors)('vectors: $name', async ({ run, expected }) => {
    await expect(run(createVectors())).resolves.toStrictEqual(expected);
  });
});
