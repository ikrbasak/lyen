# @lyen/rag

Let agents search your documents by meaning, by keywords, or by both. It cuts texts into pieces, stores them, and finds the ones that fit a question.

```sh
pnpm add @lyen/core @lyen/rag
```

```ts
import { createSearch } from '@lyen/rag';

const docs = createSearch({ embedder, vectors, split: { markdown: true } });
await docs.add([{ id: 'guide', text, data: { title: 'Guide', team: 'sales' } }]);
```

`embedder` can come from `@lyen/ai-sdk`, and `vectors` from `@lyen/sqlite` or `createVectors()`. Use one set of vectors for nothing else.

## HTML and PDF

`html` and `pdf` of [`@lyen/files`](../files) turn files into text. A document can have `pages` instead of a `text`, and then each hit has the `page` it is on:

```ts
const { title, pages } = await pdf(await readFile('report.pdf'));
await docs.add([{ id: 'report', pages, data: { title } }]);
```

No piece goes over the end of a page.

## Names and codes

Meaning finds other words for the same thing, but misses exact terms such as `AB-1234`. Keywords find those. Pass what you want to search with:

```ts
createSearch({ embedder, vectors }); // by meaning
createSearch({ keywords }); // by keywords, without a model
createSearch({ embedder, vectors, keywords }); // by both
```

`keywords` can come from `@lyen/sqlite`, `@lyen/postgres` or `createKeywords()`. A piece is found if it has one of the words, and rare words count more. Case and accents do not matter, but word forms do: `cats` is not `cat`. What people type is only text, without operators.

The `score` of a hit, which `find` can filter by, depends on the search:

| Search   | Score                                                                                     |
| -------- | ----------------------------------------------------------------------------------------- |
| Meaning  | How close the piece is to the question. 1 is the same, 0 has nothing in common            |
| Keywords | Compared with the best hit, which has 1. It does not say how good that one is             |
| Both     | Its places in the two lists. 1 is the first in both, and about 0.5 the first in only one  |
| `rank`   | What the ranker gave it. With `ranker(model)`, 0 does not help and 1 answers the question |

## Give it to an agent

A search is a dependency like any other, so the tool decides what the current user may see, and tests can pass a fake:

```ts
type Deps = { docs: Search; session: { team: string } };

const search = tool({
  id: 'search',
  name: 'Search',
  description: 'Searches the company handbook',
  input: z.object({ query: z.string() }),
  needs: ['docs', 'session'],
  run: async ({ input, deps, signal }) =>
    deps.docs.find(input.query, { where: { team: deps.session.team }, signal }),
});
```

What a document says can try to mislead an agent. The `injection` guard of `@lyen/core` checks what tools return.

## Better hits

- `split` takes `size` and `overlap` in characters, or your own function. With `markdown`, each piece begins with the headings above it.
- `rank: ranker(model)` lets a model sort four times as many hits as you ask for, and keeps the best. It costs one model call per search.
- `find` takes `top`, a lowest `score`, and `where`, which compares values of `data`.

Adding a document again replaces it. If embedding fails, the old version stays. If a database fails while it is written, `add` rejects: add the document again, because until then it may be missing or be found in only one way. An old version is never found next to a new one.
