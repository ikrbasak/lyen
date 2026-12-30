import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';

type Session = { name: string };
type Deps = { db: { find(id: string): string }; session: Session };

declare const db: Deps['db'];
declare const session: Session;

const { tool, agent, start } = createKit<Deps>();
const mine = tool({
  id: 'mine',
  input: z.string(),
  needs: ['db', 'session'],
  run: async ({ deps }) => deps.db.find(deps.session.name),
});
const open = tool({ id: 'open', input: z.string(), needs: ['db'], run: async () => 1 });
const chat = agent({ id: 'chat', model: mockModel([]), instructions: '', tools: { mine } });

describe('context types', () => {
  const app = start({ tools: { mine, open, chat }, deps: { db }, context: ['session'] });

  test('a run takes the context its tool needs', () => {
    expectTypeOf(app.run('mine', '', { context: { session } })).toEqualTypeOf<Promise<string>>();
    expectTypeOf(app.run('chat', '', { context: { session } })).resolves.toHaveProperty('text');

    // @ts-expect-error mine needs a session
    void app.run('mine', '');
    // @ts-expect-error so does an agent whose tool needs it
    void app.stream('chat', '');
    // @ts-expect-error and a run that continues
    void app.resume('mine', 'id', true);
  });

  test('a tool that does not need it takes none', () => {
    expectTypeOf(app.run('open', '')).toEqualTypeOf<Promise<number>>();
  });

  test('without context, start asks for everything', () => {
    // @ts-expect-error session is missing
    expectTypeOf(start({ tools: { mine }, deps: { db } })).toHaveProperty('run');
  });
});
