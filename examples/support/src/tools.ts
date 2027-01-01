import { z } from 'zod';
import { tool } from '#src/kit';
import type { Deps, Order } from '#src/kit';

const limit = { refund: 100 } as const;

// The order, if it belongs to the customer who is signed in.
function find(
  id: string,
  { orders, session }: Pick<Deps, 'orders' | 'session'>,
): Order | undefined {
  const order = orders.get(id);
  return order?.user === session.user ? order : undefined;
}

export const list = tool({
  id: 'list-orders',
  name: 'List orders',
  description: 'Lists the orders of the customer',
  input: z.object({}),
  needs: ['orders', 'session'],
  // The customer comes from the session. The model cannot ask for someone else.
  run: async ({ deps }) =>
    [...deps.orders.values()].filter(({ user }) => user === deps.session.user),
});

export const refund = tool({
  id: 'refund',
  name: 'Refund an order',
  description: 'Pays the money of an order back',
  input: z.object({ order: z.string() }),
  needs: ['orders', 'session', 'bank'],
  // A person has to say yes to large refunds, before anything happens.
  approve: ({ input, deps }) => (find(input.order, deps)?.total ?? 0) > limit.refund,
  run: async ({ input, deps, step }) => {
    const order = find(input.order, deps);
    if (!order) {
      return 'There is no such order';
    }
    // Saved once it is done, so a run that goes on after a crash does not pay twice.
    return step(async () => {
      await deps.bank.refund(order.id, order.total);
      return `Paid back $${order.total}`;
    });
  },
});
