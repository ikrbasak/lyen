---
title: Search in documents
description: Let agents answer from your texts, web pages, PDF, Word, PowerPoint and Excel files.
words: rag, retrieval, embeddings, semantic search, hybrid search, pdf, html, docx, word, pptx, powerpoint, xlsx, excel, spreadsheet, chunking, rerank, documents, vector search
---

```sh
pnpm add @lyen/rag @lyen/files
```

```ts
import { readFile } from 'node:fs/promises';
import { pdf } from '@lyen/files';
import { createSearch } from '@lyen/rag';

const docs = createSearch({ embedder, vectors, keywords, split: { markdown: true } });

const { title, pages } = await pdf(await readFile('handbook.pdf'));
await docs.add([{ id: 'handbook', pages, data: { title, team: 'support' } }]);

const hits = await docs.find('How long does a refund take?', { where: { team: 'support' } });
```

`add` cuts the text into pieces and stores them. Adding the same `id` again replaces it. `find` returns the pieces that fit best, with their page.

## Where the parts come from

```ts
import { openai } from '@ai-sdk/openai';
import { embedder as adapted } from '@lyen/ai-sdk';

const meaning = adapted(openai.embedding('text-embedding-3-small'));
```

`vectors` and `keywords` are in memory with `createVectors()` and `createKeywords()`, and in a database with a [storage package](/lyen/production/storage/). Changing the embedder means adding all documents again.

## By meaning, by words, or both

{{rag#Names and codes|loose}}

## Give it to an agent

```ts
const search = tool({
  id: 'search',
  name: 'Search',
  description: 'Searches the handbook of the company',
  input: z.object({ query: z.string() }),
  needs: ['docs', 'session'],
  run: async ({ input, deps, signal }) =>
    deps.docs.find(input.query, { top: 5, where: { team: deps.session.team }, signal }),
  show: (found) => found.map(({ text }) => text).join('\n\n'),
});

const helper = agent({
  ...rest,
  instructions: 'Search before you answer. Say so if the handbook does not have the answer.',
  tools: { search },
});
```

The filter comes from the session, so a model cannot ask for the pages of another team.

## Files

### HTML

{{files#HTML}}

### PDF

{{files#PDF}}

### Word, PowerPoint and Excel

{{files#Word, PowerPoint and Excel}}

### Files that you do not trust

{{files#Files that you do not trust}}

## Better hits

{{rag#Better hits|loose}}

## Only embeddings

{{rag#Without agents|loose}}
