---
title: Events
description: Start runs when something happens, and let runs wait for it.
words: event, webhook, trigger, topic, wait, signal, pub sub
---

An event says that something has happened. It has a topic with a schema, so what you send and what others get has a type.

{{core#React to events|loose}}

## Wait in a workflow

```ts
const paid = topic({
  id: 'order-paid',
  name: 'Order paid',
  description: 'A customer paid an order',
  data: z.object({ order: z.string(), total: z.number() }),
});

const payment = workflow({
  id: 'payment',
  name: 'Payment',
  description: 'Waits for the money',
  input: z.object({ order: z.string() }),
})
  .wait(paid, { match: ({ data }) => ({ order: data.order }), timeout: 86_400_000 })
  .map(({ data: { event } }) => (event ? `Paid $${event.total}` : 'Canceled'));
```

{{flow payment}}

`match` picks the right event. After `timeout` milliseconds, `event` is `undefined` and the workflow goes on. A queued run that waits holds no process.

## From a webhook

Lyen has no server, so call `app.send` from your own route. Check the signature of the request first:

```ts
const shop = start({ workflows: { payment }, deps: {}, store, log });

async function hook(request: Request): Promise<Response> {
  const body = z.object({ order: z.string(), total: z.number() }).parse(await request.json());
  await shop.send(paid, body);
  return new Response(null, { status: 204 });
}
```

Once `send` has resolved, the event is saved and is not lost.
