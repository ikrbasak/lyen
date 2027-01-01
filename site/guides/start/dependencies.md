---
title: Dependencies
description: Tools declare the clients they need. The compiler makes sure that they get them.
words: dependency injection, DI, deps, needs, context, createKit, kit, container, session, tenant, request context, runtime context
---

A tool usually needs something from outside: a database, a mail client, the signed-in user. In most frameworks a tool closes over those clients, or reads them from an untyped context. In Lyen it declares them.

## Declare

`createKit` takes the type of everything that exists. It has no value yet, only names and types.

```ts title="kit.ts"
import { createKit } from '@lyen/core';

export type Deps = {
  db: Db;
  mail: { send(to: string, text: string): Promise<void> };
  session: { user: string };
};

export const { tool, agent, workflow, start } = createKit<Deps>();
```

Call it once, in a file of its own, and import the functions from there.

## Need

```ts title="tools.ts"
const receipt = tool({
  id: 'receipt',
  name: 'Send a receipt',
  description: 'Mails the receipt of an order',
  input: z.object({ order: z.string() }),
  needs: ['db', 'mail'],
  run: async ({ input, deps }) => {
    const found = await deps.db.order(input.order);
    await deps.mail.send('ada@shop.example', `You paid $${found?.total}`);
  },
});
```

`deps` has `db` and `mail`. `deps.session` is a compile error, because `needs` does not name it. So `needs` is always the truth about what a tool can touch, which helps in a review.

Needs add up by themselves:

- An agent needs what its tools, skills, guards and subagents need.
- A workflow needs what its steps need.
- `start` needs all of that together.

## Provide

```ts title="app.ts"
const office = agent({ ...rest, tools: { receipt } });

const app = start({ agents: { office }, deps: { db, mail }, log });
```

Nothing here needs `session`, so `start` does not ask for it. Leave out `mail`, and the app does not compile.

## Values that differ for each run

The signed-in user is not known when the app starts. Name such dependencies in `context`, and pass them with each run:

```ts
const mine = tool({
  id: 'my-orders',
  name: 'My orders',
  description: 'Lists the orders of the customer',
  input: z.object({}),
  needs: ['db', 'session'],
  run: async ({ deps }) => deps.db.orders(deps.session.user),
});
const shop = agent({ ...rest, id: 'shop', tools: { mine } });

const shopping = start({ agents: { shop }, deps: { db }, context: ['session'], log });

await shopping.run('shop', 'What did I order?', { context: { session } });
```

Forget `context` here, and that is a compile error too.

:::caution[Never let the model say who is asking]
The input of a tool is written by a model, and people can talk a model into anything. Take the user, the tenant and the rights from `session`, which comes from your own sign-in, and never from `input`.
:::

The context of a queued run is saved in the store together with its input. Keep secrets out of it, and pass clients that hold keys through `deps`.

## Call a tool from your code

Not everything needs a model. Name tools in `start`, and call them like agents:

```ts
const mailer = start({ tools: { receipt }, deps: { db, mail }, log });

await mailer.run('receipt', { order: '7' });
```

To call one tool from another and keep the trace, the stop signal and the saved progress, pass on `scope`:

```ts
const both = tool({
  id: 'both',
  name: 'Several receipts',
  description: 'Mails the receipts of several orders',
  input: z.object({ orders: z.array(z.string()) }),
  needs: ['db', 'mail'],
  run: async ({ input, deps, ...ctx }) => {
    for (const one of input.orders) {
      await receipt.run({ ...ctx, input: { order: one }, deps });
    }
  },
});
```
