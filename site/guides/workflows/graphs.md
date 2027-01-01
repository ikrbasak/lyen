---
title: Graphs
description: Named nodes that run as soon as what they wait for is done.
words: graph, dag, nodes, edges, langgraph, fan-out, map reduce
---

In a [workflow](/lyen/workflows/workflows/) each step sees only the one before it. In a graph, each node names what it waits for, and reads the results by name. What can run at the same time does.

```ts
const line = z.object({ item: z.string(), count: z.number() });

const check = tool({
  id: 'check-stock',
  name: 'Check the stock',
  description: 'Says whether there is enough of an item',
  input: line,
  needs: ['db'],
  run: async ({ input, deps }) => Boolean(await deps.db.query(input.item)),
});

const price = tool({
  id: 'price',
  name: 'Price',
  description: 'Adds up an order',
  input: z.array(line),
  needs: [],
  run: async ({ input }) => input.reduce((sum, { count }) => sum + count, 0),
});

const write = tool({
  id: 'write',
  name: 'Write to a customer',
  description: 'Sends a mail to a customer',
  input: z.object({ to: z.string(), text: z.string() }),
  needs: ['mail'],
  run: async ({ input, deps }) => deps.mail.send(input.to, input.text),
});

const checkout = graph({
  id: 'checkout',
  name: 'Checkout',
  description: 'Checks an order and answers the customer',
  input: z.object({ customer: z.string(), items: z.array(line) }),
})
  .each('stock', check, { with: ({ input }) => input.items, limit: 5 })
  .node('price', price, { with: ({ input }) => input.items })
  .node('accept', write, {
    after: ['stock', 'price'],
    when: ({ results }) => results.stock.every(Boolean),
    with: ({ input, results }) => ({ to: input.customer, text: `Please pay $${results.price}` }),
  })
  .node('refuse', write, {
    after: ['stock'],
    when: ({ results }) => results.stock.some((ok) => !ok),
    with: ({ input }) => ({ to: input.customer, text: 'Something is sold out' }),
  })
  .end(({ results }) => ({ total: results.price }));
```

{{flow checkout}}

`stock` and `price` start at once. `accept` waits for both, and `refuse` only for the stock.

| Option  | What it says                                                                            |
| ------- | --------------------------------------------------------------------------------------- |
| `after` | The nodes to wait for. Only their results can be read, so a wrong name does not compile |
| `with`  | Makes the input of the tool                                                             |
| `when`  | Skips the node if it returns false. Its result is then `undefined`                      |
| `limit` | For `each`: how many run at the same time                                               |

`end` makes the result. Without it, the result has what every node returned.

## Look at it

`checkout.graph` is the shape as plain data: nodes, edges and names. Use it to draw the graph with a library of your choice, or to compare two versions. `checkout.steps` has the names that `app.restart` can go back to.

```ts
console.log(JSON.stringify(checkout.graph, null, 2));
```

## When a node fails

The run rejects, and what other nodes have done is saved. `app.continue` goes on from there, and only the failed node runs again. To try again by itself, set `retry` on the tool.

The whole program is in the [examples](/lyen/examples/orders/).
