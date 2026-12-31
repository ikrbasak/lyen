import { createKeywords, createVectors } from '@lyen/core';
import type { Embedder, Keywords, Vectors } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { createSearch } from '#src/index';
import type { Ranker, Search } from '#src/index';

const topics = ['animal', 'vehicle', 'tool'];

// Knows what a text is about, but not which code or name is in it.
const embedder: Embedder = {
  id: 'fake',
  embed: async (texts) =>
    texts.map((text) => [
      0.1,
      ...topics.map((word) => (text.toLowerCase().includes(word) ? 1 : 0)),
    ]),
};

const docs = [
  { id: 'drill', text: 'The tool AB-1234 makes holes.', data: { team: 'home' } },
  { id: 'saw', text: 'The tool AB-99 cuts.', data: { team: 'home' } },
  { id: 'van', text: 'A vehicle that needs AB-1234 inside.', data: { team: 'work' } },
  { id: 'cat', text: 'An animal.', data: { team: 'home' } },
];

type Setup = { readonly keywords: Keywords; readonly vectors: Vectors; readonly search: Search };

function setup(): Setup {
  const keywords = createKeywords();
  const vectors = createVectors();
  return { keywords, vectors, search: createSearch({ embedder, vectors, keywords }) };
}

describe('search by keywords', () => {
  test('works without an embedder, and scores against the best hit', async () => {
    const search = createSearch({ keywords: createKeywords() });
    await search.add(docs);
    const hits = await search.find('holes ab-1234');

    expect(hits.map(({ doc }) => doc)).toStrictEqual(['drill', 'van', 'saw']);
    expect(hits[0]).toStrictEqual({
      doc: 'drill',
      part: 0,
      text: 'The tool AB-1234 makes holes.',
      score: 1,
      data: { team: 'home' },
    });
    await expect(search.find('holes ab-1234', { score: 0.9 })).resolves.toHaveLength(1);
    await expect(search.find('"?!')).resolves.toStrictEqual([]);
    await expect(search.find('ab', { signal: AbortSignal.abort() })).rejects.toThrow('aborted');
  });

  test('filters, replaces and deletes', async () => {
    const search = createSearch({ keywords: createKeywords(), split: { size: 20 } });
    await search.add(docs);
    const work = await search.find('ab', { where: { team: 'work' } });
    await search.add([{ id: 'drill', text: 'Gone' }]);
    const after = await search.find('holes');
    await search.delete('saw');

    expect(work.map(({ doc }) => doc)).toStrictEqual(['van']);
    expect(after).toStrictEqual([]);
    await expect(search.find('99')).resolves.toStrictEqual([]);
  });

  test('a mix puts what both find first, and keeps what only one finds', async () => {
    const { search } = setup();
    await search.add(docs);
    const hits = await search.find('Which tool is AB-1234?');

    expect(hits[0]).toMatchObject({ doc: 'drill', score: 1 });
    expect(hits.map(({ doc }) => doc)).toContain('van');
    // Only its meaning fits, and only in the first place.
    await expect(search.find('animal')).resolves.toMatchObject([{ doc: 'cat' }, {}, {}, {}]);
    await expect(search.find('ab', { top: 2 })).resolves.toHaveLength(2);
  });

  test('a mix filters both, and a ranker gets both', async () => {
    const rank = vi.fn<Ranker>(async (_query, hits) => hits.map((hit) => ({ ...hit, score: 0.5 })));
    const search = createSearch({
      embedder,
      vectors: createVectors(),
      keywords: createKeywords(),
      rank,
    });
    await search.add(docs);
    const hits = await search.find('ab-1234 tool', { where: { team: 'work' }, top: 1 });

    expect(hits).toMatchObject([{ doc: 'van', score: 0.5 }]);
    expect(rank).toHaveBeenCalledTimes(1);
  });

  test('a failed write to one index never leaves an old version next to a new one', async () => {
    const { keywords, vectors, search } = setup();
    await search.add(docs);
    vi.spyOn(keywords, 'set').mockRejectedValueOnce(new Error('disk full'));
    const next = [{ id: 'drill', text: 'The tool CD-5 makes holes.' }];

    await expect(search.add(next)).rejects.toThrow('disk full');

    const half = await search.find('AB-1234 CD-5 tool holes');
    const texts = half.filter(({ doc }) => doc === 'drill').map(({ text }) => text);

    expect(texts).toStrictEqual(['The tool CD-5 makes holes.']);

    vi.spyOn(vectors, 'set').mockRejectedValueOnce(new Error('offline'));

    await expect(search.add(next)).rejects.toThrow('offline');

    await search.add(next);

    await expect(search.find('CD-5', { top: 1 })).resolves.toMatchObject([{ doc: 'drill' }]);
  });

  test('a failed write waits for the other index, so that trying again is safe', async () => {
    const { keywords, vectors, search } = setup();
    const { promise, resolve } = Promise.withResolvers<string>();
    const seen: string[] = [];
    vi.spyOn(vectors, 'set').mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(keywords, 'set').mockImplementationOnce(async () => {
      seen.push(await promise);
    });
    const added = search.add(docs);
    setImmediate(() => {
      resolve('written');
    });

    await expect(added).rejects.toThrow('offline');
    expect(seen).toStrictEqual(['written']);
  });

  test('a delete that fails in one index still happens in the other', async () => {
    const { keywords, vectors, search } = setup();
    await search.add(docs);
    vi.spyOn(vectors, 'delete').mockRejectedValueOnce(new Error('offline'));

    await expect(search.delete('drill')).rejects.toThrow('offline');
    await expect(keywords.find({ text: 'holes', top: 5 })).resolves.toStrictEqual([]);
  });
});
