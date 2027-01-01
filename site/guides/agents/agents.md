---
title: Agents
description: A model with instructions that calls tools until it has an answer.
words: agent, system prompt, instructions, loop, temperature, reasoning, settings, plan, steps
---

```ts
const support = agent({
  id: 'support',
  name: 'Support',
  description: 'Answers questions about orders',
  model,
  instructions: 'Help the customer. Look the order up before you answer.',
  tools: { order, refund },
});

const desk = start({ agents: { support }, deps: { db, bank }, log });
const { text, usage, steps } = await desk.run('support', 'Where is order 7?');
```

The model reads the instructions, the question and the list of tools. It either answers or calls tools. Tools that it calls together run at the same time. Their results go back to the model, and this repeats until it answers.

## What comes back

| Field              | What it is                                                                     |
| ------------------ | ------------------------------------------------------------------------------ |
| `text`             | The answer                                                                     |
| `data`             | The answer as data, if the agent has an [`output`](/lyen/agents/output/)       |
| `messages`         | Everything that was added, with the calls and results of tools                 |
| `usage`            | Tokens in and out, those from the cache, and the cost if the model has a price |
| `steps`            | How often the model was asked                                                  |
| `reason`           | Why it stopped, such as `stop` or `length`                                     |
| `sources`, `files` | Pages that the provider has searched, and files that the model made            |
| `goal`             | Whether the [goal](/lyen/agents/goals/) was reached                            |

## Instructions that depend on the run

`instructions`, `model` and `approve` can be functions. They get the clients that the agent itself declares in `needs`:

```ts
const greeter = agent({
  ...rest,
  needs: ['db', 'session'],
  instructions: async ({ deps }) => {
    const found = await deps.db.user(deps.session.user);
    return `Help ${found?.name ?? 'the customer'}. Today is ${new Date().toDateString()}.`;
  },
});
```

Providers reuse the beginning of a request if it stays the same, which is cheaper and faster. So put what changes often, such as the time, into a tool or at the end.

## Pass a conversation

```ts
await app.run('chat', {
  messages: [
    { role: 'user', content: 'I ordered a lamp.' },
    { role: 'assistant', content: [{ type: 'text', text: 'Which color?' }] },
    { role: 'user', content: 'Red.' },
  ],
});
```

To let Lyen keep conversations, give the agent a [memory](/lyen/memory/memory/).

## Limits

An agent stops with a `LimitError` after 20 steps. Change that, or limit tokens and cost:

```ts
import { LimitError } from '@lyen/core';

const careful = agent({ ...rest, limit: { steps: 8, tokens: 50_000 }, timeout: 60_000 });
const small = start({ agents: { careful }, deps: {}, log });

try {
  await small.run('careful', 'Plan my trip');
} catch (error) {
  if (error instanceof LimitError) {
    console.log(`Gave up after ${error.max} ${error.kind}`);
  }
}
```

[Cost and limits](/lyen/agents/limits/) has more.

## Change a step

`plan` runs before each step. It can change the model, the tools, the messages or the settings for that step:

```ts
const planner = agent({
  ...rest,
  tools: { order, refund },
  plan: ({ steps }) => (steps === 0 ? { tools: ['order'], choice: 'required' } : {}),
});
```

Here the first step must look up an order, and only then can the model refund it.

## Settings of the model

```ts
const exact = agent({
  ...rest,
  settings: {
    reasoning: 'high',
    tokens: 2000,
    extra: { openai: { serviceTier: 'flex' } },
  },
});
```

`extra` goes to one provider as it is. A model that does not know a setting ignores it, and the log says so.

## An agent is a tool

An agent has an `input`, `needs` and a `run`, as a tool has. So it can be a step of a [workflow](/lyen/workflows/workflows/) or a tool of [another agent](/lyen/agents/subagents/).
