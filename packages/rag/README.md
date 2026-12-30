# @lyen/rag

Let agents search your documents by meaning. It cuts texts into pieces, embeds and stores them, and finds the ones that fit a question.

```sh
pnpm add @lyen/core @lyen/rag
```

```ts
import { createSearch } from '@lyen/rag';

const docs = createSearch({ embedder, vectors, split: { markdown: true } });
await docs.add([{ id: 'guide', text, data: { title: 'Guide', team: 'sales' } }]);
```

`embedder` can come from `@lyen/ai-sdk`, and `vectors` from `@lyen/sqlite` or `createVectors()`. Use one set of vectors for nothing else.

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

Adding a document again replaces it. If embedding fails, the old version stays.
