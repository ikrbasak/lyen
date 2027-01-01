---
title: Memory
description: Conversations, facts about a person, and earlier turns found by meaning.
words: memory, chat history, threads, notes, working memory, semantic recall, remember, gdpr
---

Without a memory, an agent forgets everything after a run. With one, it continues the conversation that you name.

```ts
import { createMemory } from '@lyen/core';

const keep = createMemory({
  store,
  // Facts about the person, across conversations.
  notes: true,
  // Earlier turns that mean something similar.
  recall: { embedder, vectors },
  // Sums old turns up once the conversation is long.
  compact: { model: small, tokens: 50_000 },
});

const guide = agent({ ...rest, memory: keep });
const travel = start({ agents: { guide }, deps: {}, store, log });

await travel.run('guide', { prompt: 'I do not eat meat.', thread: 't1', user: 'ada' });
await travel.run('guide', { prompt: 'Where should I have dinner?', thread: 't2', user: 'ada' });
```

`thread` is the conversation, and `user` is the person. In the second conversation, the agent knows about the meat from its notes.

:::caution
Take `user` from your own session. Whoever can choose it can read what is known about somebody else.
:::

## What the model sees

| Part      | What it is                                                              | Default |
| --------- | ----------------------------------------------------------------------- | ------- |
| `last`    | The last turns of this conversation. A turn is one run                  | 20      |
| `notes`   | What the agent has written down. It gets a tool to change them          | off     |
| `recall`  | Turns that fit the question, however old. Needs an embedder and vectors | off     |
| `compact` | A summary of what came before, instead of cutting it off at `last`      | off     |

## Notes with a shape

```ts
const shaped = createMemory({
  store,
  notes: z.object({
    diet: z.string().optional(),
    city: z.string().optional(),
    budget: z.number().optional(),
  }),
});
```

## Lists, names and branches

{{core#Remember conversations|loose}}

## Forget

```ts
await keep.delete({ thread: 't1' });
await keep.delete({ user: 'ada' });
```

The second line forgets everything about a person: all conversations, the notes and the vectors. To remove old conversations of everyone, see [Cleaning up](/lyen/production/cleaning/).
