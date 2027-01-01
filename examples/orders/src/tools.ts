import { z } from 'zod';
import { tool } from '#src/kit';

export const line = z.object({ item: z.string(), count: z.number() });

export const check = tool({
  id: 'check-stock',
  name: 'Check the stock',
  description: 'Says whether there is enough of an item',
  input: line,
  needs: ['stock'],
  run: async ({ input, deps }) => ({
    item: input.item,
    ok: (deps.stock.get(input.item) ?? 0) >= input.count,
  }),
});

export const price = tool({
  id: 'price',
  name: 'Price',
  description: 'Adds up an order, in which each item costs $1',
  input: z.array(line),
  needs: [],
  run: async ({ input }) => input.reduce((sum, { count }) => sum + count, 0),
});

export const mail = tool({
  id: 'send-mail',
  name: 'Send a mail',
  description: 'Sends a mail to a customer',
  input: z.object({ to: z.string(), text: z.string() }),
  needs: ['mail'],
  run: async ({ input, deps }) => {
    await deps.mail.send(input.to, input.text);
    return input.to;
  },
});
