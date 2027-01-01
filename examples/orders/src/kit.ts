import { createKit } from '@lyen/core';
import { z } from 'zod';

export type Deps = {
  stock: Map<string, number>;
  mail: { send(to: string, text: string): Promise<void> };
};

export const { graph, start, tool, topic, workflow } = createKit<Deps>();

export const paid = topic({
  id: 'order-paid',
  name: 'Order paid',
  description: 'A customer paid an order',
  data: z.object({ order: z.string(), total: z.number() }),
});
