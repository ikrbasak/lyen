---
title: Tools
description: A function with a checked input and typed clients, which a model, a workflow or your code can call.
words: tool, function calling, tool calling, define a tool, action, retry, timeout, show, step
---

```ts
const refund = tool({
  id: 'refund',
  name: 'Refund an order',
  description: 'Pays the money of an order back. Use it only after the order was found.',
  input: z.object({ order: z.string(), amount: z.number().positive() }),
  needs: ['bank'],
  run: async ({ input, deps }) => {
    await deps.bank.refund(input.order, input.amount);
    return { paid: input.amount };
  },
});
```

- `description` is what the model decides by. Say what the tool does and when to use it.
- `input` is a schema of Zod or ArkType. The model sees it as JSON Schema, and `run` gets only what has passed it. If the model sends something else, it reads what was wrong and tries again.
- `needs` names the clients that `run` gets. See [Dependencies](/lyen/start/dependencies/).
- `id` must be unique in the app. The key under which an agent lists the tool is what its model sees.

## What the model reads

The model gets the whole result as JSON. With `show` it gets less, or something that reads better, while your code still gets everything:

```ts
const orders = tool({
  id: 'orders',
  name: 'List orders',
  description: 'Lists the orders of a user',
  input: z.object({ user: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => deps.db.orders(input.user),
  show: (list) => list.map(({ id, total }) => `${id}: $${total}`).join('\n'),
});
```

A short result costs fewer tokens in every step that follows. For pictures, see [Pictures and files](/lyen/agents/files/).

## When a tool fails

If `run` throws, the model reads the message of the error and decides what to do. It can try something else, or say that it did not work. So write messages that help, and leave out what nobody should see:

```ts
const cancel = tool({
  id: 'cancel',
  name: 'Cancel an order',
  description: 'Cancels an order that was not sent yet',
  input: z.object({ order: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => {
    const found = await deps.db.order(input.order);
    if (!found) {
      throw new Error(`There is no order ${input.order}. Ask the customer for the number.`);
    }
    return `Order ${found.id} is canceled`;
  },
  // Tries again by itself before the model hears of an error.
  retry: { max: 2, delay: 500 },
  // Gives up after 10 seconds.
  timeout: 10_000,
});
```

In `app.run`, the error reaches your code as it is.

## Do work only once

A run can pause or be cut off, and its tool then starts again from the top. What is in a `step` is saved, and not done again:

```ts
const settle = tool({
  id: 'settle',
  name: 'Settle a complaint',
  description: 'Pays money back and mails the customer',
  input: z.object({ order: z.string(), total: z.number(), to: z.string() }),
  needs: ['bank', 'mail'],
  run: async ({ input, deps, step, ask }) => {
    const sure = await ask({ text: `Pay $${input.total} back?` }, z.boolean());
    if (!sure) {
      return 'Nobody agreed';
    }
    await step(async () => deps.bank.refund(input.order, input.total));
    await step(async () => deps.mail.send(input.to, 'Your money is on its way'));
    return 'Paid back';
  },
});
```

Steps must come in the same order each time, and return plain data. [Recovery](/lyen/workflows/recovery/) explains what happens in a crash.

## What `run` gets

| Name                    | What it is for                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `input`, `deps`         | The checked input, and the clients in `needs`                                             |
| `step(work)`            | Does something once, also if the tool runs again                                          |
| `ask(question, schema)` | Pauses until a person answers. See [People in the loop](/lyen/agents/people/)             |
| `sleep(ms)`             | Waits, without holding a process if the run was queued                                    |
| `wait(topic)`           | Waits for an [event](/lyen/workflows/events/)                                             |
| `emit(data)`            | Sends progress to whoever [streams](/lyen/agents/streaming/) the run                      |
| `signal`                | Aborts when the run is stopped or takes too long. Pass it to `fetch` and to your database |
| `log`                   | Your logger, with the tool and the run added to each line                                 |
| `run`                   | The id of the run, and the id of the call of the model                                    |

## Keep results

```ts
const rate = tool({
  id: 'rate',
  name: 'Exchange rate',
  description: 'Says how much a currency is worth in dollars',
  input: z.object({ currency: z.string() }),
  needs: [],
  cache: { ttl: 60_000, key: ({ input }) => input.currency },
  run: async ({ input, signal }) => {
    const res = await fetch(`https://rates.example/${input.currency}`, { signal });
    return z.object({ rate: z.number() }).parse(await res.json());
  },
});
```

The result is kept for a minute, in the `cache` of the app. Put everything in `key` that the result depends on. If that is the customer, and the key leaves it out, one customer sees the data of another.

## More

- All options are in the [reference](/lyen/reference/core/tool/).
- `approve` asks a person first: [People in the loop](/lyen/agents/people/).
- `background` lets an agent go on meanwhile: [Slow tools](/lyen/agents/background/).
