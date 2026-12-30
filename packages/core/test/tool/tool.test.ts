import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';

type Db = { find(id: string): Promise<string> };
type Deps = { db: Db; redis: { get(key: string): Promise<string> } };

describe('tool', () => {
  test('a tool runs alone with fake deps', async () => {
    const { tool } = createKit<Deps>();
    const user = tool({
      id: 'get-user',
      name: 'get-user',
      description: 'get-user',
      input: z.object({ id: z.string() }),
      needs: ['db'],
      run: async ({ input, deps }) => deps.db.find(input.id),
    });
    const db: Db = { find: async (id) => `user ${id}` };

    await expect(user.run({ input: { id: '7' }, deps: { db } })).resolves.toBe('user 7');
    expect(user).toMatchObject({ id: 'get-user', needs: ['db'] });
  });
});
