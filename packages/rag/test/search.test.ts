import { createVectors, mockModel } from '@lyen/core';
import type { Embedder } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { createSearch, ranker } from '#src/index';

const words = ['cat', 'dog', 'car'];

// Counts known words, so that texts about the same thing are close.
const embed = vi.fn<Embedder['embed']>(async (texts) =>
  texts.map((text) => words.map((word) => text.toLowerCase().split(word).length - 1)),
);
const embedder: Embedder = { id: 'fake', embed };

const docs = [
  { id: 'pets', text: 'The cat sleeps.\n\nThe dog barks.', data: { team: 'home' } },
  { id: 'cars', text: 'The car is fast.', data: { team: 'work' } },
];

describe('search', () => {
  test('finds pieces with the document and data', async () => {
    const search = createSearch({ embedder, vectors: createVectors(), split: { size: 16 } });
    await search.add(docs);

    await expect(search.find('A dog?', { top: 1 })).resolves.toMatchObject([
      { doc: 'pets', part: 1, text: 'The dog barks.', data: { team: 'home' } },
    ]);
    await expect(
      search.find('car', { where: { team: 'home' }, score: 0.1 }),
    ).resolves.toStrictEqual([]);
  });

  test('adding again replaces every old piece, and a failure keeps them', async () => {
    const search = createSearch({
      embedder,
      vectors: createVectors(),
      split: { size: 16 },
      retry: { max: 0 },
    });
    await search.add(docs);
    embed.mockRejectedValueOnce(new Error('offline'));

    await expect(search.add([{ id: 'pets', text: 'A car' }])).rejects.toThrow('offline');
    await expect(search.find('dog', { score: 0.5 })).resolves.toHaveLength(1);

    await search.add([{ id: 'pets', text: 'Only a cat' }]);

    await expect(search.find('dog', { score: 0.5 })).resolves.toStrictEqual([]);

    await search.delete('pets');

    await expect(search.find('cat', { score: 0.5 })).resolves.toStrictEqual([]);
  });

  test('a document with pages gives hits that name the page', async () => {
    const search = createSearch({ embedder, vectors: createVectors(), split: { size: 16 } });
    const pages = [
      { page: 1, text: 'The cat sleeps.\n\nIt snores.' },
      { page: 2, text: '' },
      { page: 3, text: 'The dog barks.' },
    ];
    await search.add([{ id: 'pets', pages, data: { team: 'home' } }]);

    await expect(search.find('dog', { top: 1 })).resolves.toStrictEqual([
      { doc: 'pets', part: 2, page: 3, text: 'The dog barks.', score: 1, data: { team: 'home' } },
    ]);

    await search.add([{ id: 'pets', pages: pages.slice(0, 1) }]);

    await expect(search.find('dog', { score: 0.5 })).resolves.toStrictEqual([]);
  });

  test('a model can sort the hits', async () => {
    const model = mockModel(['{"scores": [2, 9, 0]}', '{"scores": [1]}']);
    const search = createSearch({
      embedder,
      vectors: createVectors(),
      split: ({ text }) => text.split('\n\n'),
      rank: ranker(model),
    });
    await search.add(docs);
    const hits = await search.find('cat', { top: 2 });

    expect(hits.map(({ score }) => score)).toStrictEqual([0.9, 0.2]);
    await expect(search.find('cat')).rejects.toThrow('did not score every text');
  });
});
