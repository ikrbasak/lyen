import { appendFileSync } from 'node:fs';
import { createKit } from '@lyen/core';
import { z } from 'zod';
import { job } from '#src/job';

export const { agent, tool, workflow, start } = createKit();

// What really happened in the world, also in a process that was killed.
function note(text: string): void {
  appendFileSync(`${job.file}.log`, `${text}\n`);
}

export const look = tool({
  id: 'look',
  name: 'Look',
  description: 'Looks up an order',
  input: z.object({ order: z.string() }),
  needs: [],
  run: async ({ input: { order } }) => {
    note(`look ${order}`);
    return { order, price: 20 };
  },
});
export const refund = tool({
  id: 'refund',
  name: 'Refund',
  description: 'Gives the money for an order back',
  input: z.object({ order: z.string() }),
  needs: [],
  approve: true,
  run: async ({ input: { order } }) => {
    note(`refund ${order}`);
    return { refunded: order };
  },
});
