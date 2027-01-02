---
title: Introduction
description: What Lyen is, what it takes care of, and when something else fits better.
words: overview, what is lyen, why, about, compare, alternative
---

Lyen is a TypeScript library for AI agents and workflows. You write tools, agents and workflows as plain objects, and `start` turns them into an app that you call from your own code.

```ts title="app.ts"
import { openai } from '@ai-sdk/openai';
import { adapt } from '@lyen/ai-sdk';
import { createKit } from '@lyen/core';
import { pino } from 'pino';
import { z } from 'zod';

type Deps = { db: Db };
const { tool, agent, start } = createKit<Deps>();

const order = tool({
  id: 'order',
  name: 'Find an order',
  description: 'Finds an order by its id',
  input: z.object({ id: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => deps.db.order(input.id),
});

const support = agent({
  id: 'support',
  name: 'Support',
  description: 'Answers questions about orders',
  model: adapt(openai('gpt-6.2-sol')),
  instructions: 'Help the customer. Look the order up before you answer.',
  tools: { order },
});

const app = start({ agents: { support }, deps: { db }, log: pino() });

const { text } = await app.run('support', 'Where is order 7?');
```

:::tip
Point at any name in the code of this site to see its type. With the keyboard, press <kbd>t</kbd> to go to the code, and the arrow keys to go from name to name.

In later pages, `...rest` stands for the options that are not the topic: `id`, `name`, `description`, and for an agent also `model` and `instructions`.
:::

## What makes it different

**Tools declare what they need.** `order` says `needs: ['db']`, so it gets `db` and nothing else. The agent needs what its tools need, and `start` needs what the agents need. If you forget a client, the app does not compile. [Dependencies](/lyen/start/dependencies/) shows how far this goes.

**A run outlives its process.** Each finished step is saved. After a crash or a deploy, a run goes on where it was, and it can wait days for a person without holding a process. See [Recovery](/lyen/workflows/recovery/).

**It is only a library.** There is no server, no dashboard and no account. Runs, queues, schedules and conversations are kept in the database that you already have. What Lyen leaves out on purpose is in [Scope](/lyen/project/scope/).

## What is in it

| You want                                     | Read                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------- |
| An agent that uses your code                 | [Tools](/lyen/agents/tools/), then [Agents](/lyen/agents/agents/)               |
| A person who approves what an agent does     | [People in the loop](/lyen/agents/people/)                                      |
| Fixed steps, with or without a model in them | [Workflows](/lyen/workflows/workflows/) and [Graphs](/lyen/workflows/graphs/)   |
| A chat that remembers                        | [Memory](/lyen/memory/memory/) and [Conversations](/lyen/memory/conversations/) |
| Answers from your documents                  | [Search in documents](/lyen/memory/search/)                                     |
| Agents in Slack, Teams or an editor          | [Chat platforms](/lyen/connect/chat-platforms/) and [ACP](/lyen/connect/acp/)   |
| To know whether it works well                | [Evals](/lyen/quality/evals/)                                                   |

## When to use something else

- **One question to one model, without tools.** The AI SDK does that on its own.
- **People without TypeScript should build the workflows.** In Lyen, workflows are code.
- **You need something proven today.** Lyen is in active development, and its API still changes.

## Next

[Build your first agent](/lyen/start/quickstart/). It takes a few minutes and a key of a model provider.
