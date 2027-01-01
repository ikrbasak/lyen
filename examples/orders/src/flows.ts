import { z } from 'zod';
import { graph, paid, workflow } from '#src/kit';
import { check, line, mail, price } from '#src/tools';

const day = 86_400_000;

// `stock` and `price` run at the same time. Each `mail` waits for what it reads.
export const order = graph({
  id: 'order',
  name: 'Order',
  description: 'Checks an order and answers the customer',
  input: z.object({ customer: z.string(), items: z.array(line) }),
})
  .each('stock', check, { with: ({ input }) => input.items })
  .node('price', price, { with: ({ input }) => input.items })
  .node('accept', mail, {
    after: ['stock', 'price'],
    when: ({ results }) => results.stock.every(({ ok }) => ok),
    with: ({ input, results }) => ({ to: input.customer, text: `Please pay $${results.price}` }),
  })
  .node('refuse', mail, {
    after: ['stock'],
    when: ({ results }) => results.stock.some(({ ok }) => !ok),
    with: ({ input }) => ({ to: input.customer, text: 'Something is sold out' }),
  })
  .end(({ results }) => ({ accepted: results.accept !== undefined }));

// Waits for an event, for up to a day, without holding a process.
export const payment = workflow({
  id: 'payment',
  name: 'Payment',
  description: 'Waits for the money and thanks the customer',
  input: z.object({ order: z.string(), customer: z.string() }),
})
  .wait(paid, { match: ({ data }) => ({ order: data.order }), timeout: day })
  .map(({ data: { data, event } }) => ({
    to: data.customer,
    text: event ? `Thank you for $${event.total}` : 'The order is canceled',
  }))
  .step(mail);
