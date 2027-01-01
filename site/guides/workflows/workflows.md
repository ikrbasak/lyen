---
title: Workflows
description: Steps in one line, each with typed data from the one before.
words: workflow, pipeline, chain, parallel, branch, loop, steps, sequence
---

Use a workflow when you know the steps. It is cheaper than an agent, does the same each time, and is easier to follow when something goes wrong. Each step can still be an agent.

```ts
const load = tool({
  id: 'load-order',
  name: 'Load an order',
  description: 'Loads an order',
  input: z.object({ id: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => {
    const found = await deps.db.order(input.id);
    if (!found) {
      throw new Error(`There is no order ${input.id}`);
    }
    return found;
  },
});

const write = agent({
  id: 'write',
  name: 'Writer',
  description: 'Writes a mail to a customer',
  model,
  instructions: 'Write a short, friendly mail.',
});

const post = tool({
  id: 'post',
  name: 'Send a mail',
  description: 'Sends a mail',
  input: z.object({ to: z.string(), text: z.string() }),
  needs: ['mail'],
  run: async ({ input, deps }) => deps.mail.send(input.to, input.text),
});

const thanks = workflow({
  id: 'thanks',
  name: 'Thank a customer',
  description: 'Writes a mail about an order and sends it',
  input: z.object({ id: z.string(), to: z.string() }),
})
  .step(load)
  .map(({ data }) => `Thank the customer for an order of $${data.total}`)
  .step(write)
  .map(({ data, input }) => ({ to: input.to, text: data.text }))
  .step(post);

const office = start({ workflows: { thanks }, deps: { db, mail }, log });
await office.run('thanks', { id: '7', to: 'ada@shop.example' });
```

{{flow thanks}}

A step gets what the one before it returned. If the types do not fit, it does not compile. `map` changes the data between two steps, and `input` is always what the workflow began with.

## Stages

| Method                      | What it does                                                      |
| --------------------------- | ----------------------------------------------------------------- |
| `.step(tool)`               | Runs a tool, an agent or another workflow                         |
| `.map(change)`              | Changes the data with a function                                  |
| `.parallel({ a, b })`       | Runs several with the same data, and returns their results by key |
| `.branch(choose, { a, b })` | Runs the one whose key `choose` returns                           |
| `.each(tool, { limit })`    | Runs a tool for each item of a list, in order, some at a time     |
| `.loop(tool, until)`        | Runs a tool on its own result until `until` returns true          |
| `.sleep(ms)`                | Waits                                                             |
| `.wait(topic)`              | Waits for an [event](/lyen/workflows/events/)                     |
| `.ask(question, schema)`    | Waits for a [person](/lyen/agents/people/)                        |
| `.exit(when, make)`         | Ends the workflow early                                           |

Every stage is saved when it is done. A run that is cut off goes on after the last one. See [Recovery](/lyen/workflows/recovery/).

## At the same time, or one of them

```ts
const text = z.string();
const short = agent({ ...rest, id: 'short', instructions: 'Sum it up in one sentence.' });
const risks = agent({ ...rest, id: 'risks', instructions: 'List the risks.' });

const review = workflow({
  id: 'review',
  name: 'Review',
  description: 'Reviews a contract from two sides',
  input: text,
})
  .parallel({ short, risks })
  .map(({ data }) => `${data.short.text}\n\n${data.risks.text}`);

const answer = workflow({
  id: 'answer',
  name: 'Answer',
  description: 'Lets the right agent answer',
  input: text,
}).branch(({ data }) => (data.includes('risk') ? 'risks' : 'short'), { short, risks });
```

{{flow review}}

{{flow answer}}

## For each item

```ts
const all = workflow({
  id: 'load-all',
  name: 'Load all',
  description: 'Loads many orders',
  input: z.array(z.string()),
})
  .map(({ data }) => data.map((id) => ({ id })))
  .each(load, { limit: 5 })
  .map(({ data }) => data.reduce((sum, { total }) => sum + total, 0));
```

{{flow all}}

## Ask a person

```ts
const release = workflow({
  id: 'release',
  name: 'Release',
  description: 'Releases a version once someone agrees',
  input: z.object({ version: z.string() }),
})
  .ask(({ data }) => ({ text: `Release ${data.version}?` }), z.boolean())
  .exit(
    ({ data }) => !data.answer,
    () => 'Not released',
  )
  .map(({ data }) => `Released ${data.data.version}`);
```

{{flow release}}

## Go back to a step

`app.restart` goes back to a stage of a run that failed or is paused, and does it and all that follows again. The names are in `release.steps`:

```ts
const shop = start({ workflows: { release }, deps: {}, store, log });
await shop.restart('release', 'the-id-of-the-run', { from: 'ask' });
```

## When steps do not fit in one line

If a step needs the results of several others, use a [graph](/lyen/workflows/graphs/).
