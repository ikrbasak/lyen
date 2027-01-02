import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import { log } from '#test/log';

type Deps = { session: { name: string }; mail: { from: string }; db: { name: string } };

const { tool, workflow, start } = createKit<Deps>();
const ada = { context: { session: { name: 'Ada' } } };
const about = { name: 'Tool', description: 'Tests', input: z.string() };

const who = tool({
  ...about,
  id: 'who',
  needs: ['session', 'db'],
  run: async ({ deps }) => `${deps.session.name} in ${deps.db.name}`,
});
const send = tool({
  ...about,
  id: 'send',
  needs: ['session', 'mail'],
  run: async ({ deps }) => `${deps.session.name} by ${deps.mail.from}`,
});
const plain = tool({
  ...about,
  id: 'plain',
  needs: ['db'],
  run: async ({ deps }) => deps.db.name,
});
const asks = workflow({ ...about, id: 'asks' }).step(who);
const sends = workflow({ ...about, id: 'sends' }).step(send);
const tools = { who, send, plain };
const late = { context: ['session'], log } as const;

// Notes each time the mail client is read.
function counted(): { readonly made: string[]; readonly deps: Pick<Deps, 'db' | 'mail'> } {
  const made: string[] = [];
  const deps = {
    db: { name: 'main' },
    get mail(): { from: string } {
      made.push('mail');
      return { from: 'shop' };
    },
  };
  return { made, deps };
}

describe('a dependency behind a getter', () => {
  test('is read only by a run that needs it', async () => {
    const { made, deps } = counted();
    const app = start({ tools, deps, ...late });

    await expect(app.run('who', 'a', ada)).resolves.toBe('Ada in main');
    await expect(app.run('plain', 'a')).resolves.toBe('main');
    expect(made).toStrictEqual([]);
    await expect(app.run('send', 'a', ada)).resolves.toBe('Ada by shop');
    expect(made).toStrictEqual(['mail']);
  });

  test('is read only by a stream that needs it', async () => {
    const { made, deps } = counted();
    const app = start({ tools, deps, ...late });

    await expect(app.stream('who', 'a', ada).result).resolves.toBe('Ada in main');
    expect(made).toStrictEqual([]);
    await expect(app.stream('send', 'a', ada).result).resolves.toBe('Ada by shop');
    expect(made).toStrictEqual(['mail']);
  });

  test('is read only by a workflow with a step that needs it', async () => {
    const { made, deps } = counted();
    const app = start({ workflows: { asks, sends }, deps, ...late });

    await expect(app.run('asks', 'a', ada)).resolves.toBe('Ada in main');
    expect(made).toStrictEqual([]);
    await expect(app.run('sends', 'a', ada)).resolves.toBe('Ada by shop');
    expect(made).not.toStrictEqual([]);
  });

  test('is read only by a queued run that needs it', async () => {
    const { made, deps } = counted();
    const app = start({ tools, deps, ...late });
    const done = vi.fn<(run: { data: unknown }) => void>();
    const worker = app.work({ poll: 5, done });

    await app.queue('who', 'a', ada);
    await vi.waitFor(() => {
      expect(done).toHaveBeenCalledWith(expect.objectContaining({ data: 'Ada in main' }));
    });

    expect(made).toStrictEqual([]);

    await app.queue('send', 'a', ada);
    await vi.waitFor(() => {
      expect(done).toHaveBeenCalledWith(expect.objectContaining({ data: 'Ada by shop' }));
    });
    await worker.stop();
  });
});
