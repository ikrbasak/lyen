import { type } from 'arktype';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { ValidationError, createKit, mockModel } from '#src/index';
import { log } from '#test/log';

type Deps = { db: { find(id: number): string } };

const { tool, start } = createKit<Deps>();

describe('validation', () => {
  describe.each([
    { name: 'zod', input: z.object({ id: z.string().transform(Number) }) },
    { name: 'arktype', input: type({ id: type('string').pipe(Number) }) },
  ])('with $name', ({ input }) => {
    const find = vi.fn<Deps['db']['find']>((id) => `user ${id}`);
    const user = tool({
      id: 'get-user',
      name: 'get-user',
      description: 'get-user',
      input,
      needs: ['db'],
      run: async (ctx) => ctx.deps.db.find(ctx.input.id),
    });
    const app = start({ tools: { user }, deps: { db: { find } }, log });

    test('passes parsed input to run', async () => {
      await expect(app.run('user', { id: '7' })).resolves.toBe('user 7');
    });

    test('throws the typed error and does not call run', async () => {
      find.mockClear();
      // @ts-expect-error id must be a string
      const res = app.run('user', { id: 7 });

      await expect(res).rejects.toBeInstanceOf(ValidationError);
      await expect(res).rejects.toMatchObject({ name: 'ValidationError', tool: 'get-user' });
      await expect(res).rejects.toHaveProperty(['issues', 0, 'message']);
      expect(find).not.toHaveBeenCalled();
    });
  });

  test('the message names the tool and each issue', () => {
    const err = new ValidationError('get-user', [{ message: 'Required' }, { message: 'Too long' }]);

    expect(err.message).toBe('Invalid input for tool "get-user": Required; Too long');
  });

  test('the shape of the answer is worked out once, not in every run', async () => {
    const kit = createKit<Record<never, never>>();
    const output = z.object({ word: z.string() });
    const shape = vi.spyOn(output['~standard'].jsonSchema, 'input');
    const chat = kit.agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model: mockModel(['{"word":"a"}', '{"word":"b"}']),
      instructions: '',
      output,
    });
    const app = kit.start({ agents: { chat }, log });
    await app.run('chat', 'Hi');

    await expect(app.run('chat', 'Hi')).resolves.toMatchObject({ data: { word: 'b' } });
    expect(shape).toHaveBeenCalledTimes(1);
  });
});
