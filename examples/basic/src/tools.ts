import { createKit } from '@lyen/core';
import { z } from 'zod';

export type Deps = {
  db: Map<string, { name: string; plan: string }>;
  clock: { now(): Date };
  mail: { send(to: string): Promise<void> };
};

export const { agent, start, tool } = createKit<Deps>();

export const user = tool({
  id: 'get-user',
  name: 'Find a user',
  description: 'Finds a user by id',
  input: z.object({ id: z.string() }),
  // `deps` has only what is named here, so `deps.mail` would not compile.
  needs: ['db'],
  run: async ({ input, deps }) => deps.db.get(input.id) ?? 'There is no such user',
});

export const time = tool({
  id: 'time',
  name: 'Time',
  description: 'Tells the time',
  input: z.object({}),
  needs: ['clock'],
  run: async ({ deps }) => deps.clock.now().toISOString(),
});
