import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createLibrary, createStore, mockModel } from '#src/index';
import type { Agent, Library, MockModel, Store, Tool, Turn } from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { mail: string };
type Send = Tool<Deps, 'mail', z.ZodString, string>;

const { tool, agent, start } = createKit<Deps>();
const send: Send = tool({
  id: 'send',
  name: 'Send',
  description: 'Sends a letter',
  input: z.string(),
  needs: ['mail'],
  approve: ({ input }) => input === 'big',
  run: async ({ input, deps }) => `${deps.mail} ${input}`,
});
const deps: Deps = { mail: 'Sent' };
const about = { id: 'chat', name: 'Chat', description: 'Chats' } as const;
const load: Turn = [{ name: 'skill', input: { name: 'letters' } }];

function open(store: Store): Library<{ send: Send }> {
  const own = { id: 'desk', name: 'Desk', description: 'Skills of the desk', log };
  return createLibrary({ ...own, store, tools: { send } });
}

async function filled(store: Store): Promise<Library<{ send: Send }>> {
  const library = open(store);
  const text = { description: 'Writes letters', tools: ['send'] };
  await library.save('letters', { ...text, instructions: 'One' });
  await library.save('letters', { ...text, description: 'Writes more', instructions: 'Two' });
  await library.activate('letters', 1);
  return library;
}

function make(library: Library<{ send: Send }>, model: MockModel): Agent<Deps, 'mail', string> {
  return agent({
    ...about,
    model,
    needs: ['mail'],
    instructions: async (ctx) => (await library.text(ctx, 'letters')) ?? 'None',
    extra: async (ctx) => ({ skills: await library.skills(ctx, { by: ctx.input.user }) }),
  });
}

describe('an agent with stored skills', () => {
  test('the model sees them, loads one and calls its tools, with few store reads', async () => {
    const shelf = createStore();
    await filled(shelf);
    const list = vi.spyOn(shelf, 'list');
    const get = vi.spyOn(shelf, 'get');
    const model = mockModel([load, [{ name: 'send', input: 'a' }], 'Done', 'Done']);
    const app = start({ agents: { chat: make(open(shelf), model) }, deps, log });
    await app.run('chat', 'Hi');

    expect(model.requests[0]?.tools[0]?.description).toContain('- letters: Writes letters');
    expect(model.requests[1]?.messages.at(-1)).toMatchObject({
      content: [{ data: { skill: 'letters', instructions: 'One' } }],
    });
    expect(model.requests[2]?.messages.at(-1)).toMatchObject({ content: [{ data: 'Sent a' }] });

    const before = get.mock.calls.length;
    await app.run('chat', 'Hi');

    // Versions never change, so only what is active is read again.
    expect(list).toHaveBeenCalledTimes(2);
    expect(get.mock.calls.length - before).toBe(1);
  });

  test('a run that has begun keeps its version, also in another process', async () => {
    const shelf = createStore();
    const library = await filled(shelf);
    const store = createStore();
    const first = make(library, mockModel([load, [{ name: 'send', input: 'big' }]]));
    const { id } = await paused(
      start({ agents: { chat: first }, deps, store, log }).run('chat', 'Hi'),
    );
    await library.activate('letters', 2);
    const model = mockModel(['Done', 'Done']);
    const second = make(open(shelf), model);
    const app = start({ agents: { chat: second }, deps, store: await crashed(store), log });
    await app.resume('chat', id, true);

    expect(model.requests[0]?.messages[0]).toStrictEqual({ role: 'system', content: 'One' });
    expect(model.requests[0]?.tools.at(-1)?.description).toContain('- letters: Writes letters');
    expect(model.requests[0]?.messages.at(-1)).toMatchObject({ content: [{ data: 'Sent big' }] });

    await app.run('chat', 'Hi');

    expect(model.requests[1]?.messages[0]).toStrictEqual({ role: 'system', content: 'Two' });
    expect(model.requests[1]?.tools.at(-1)?.description).toContain('- letters: Writes more');
  });

  test('a run that has begun keeps a skill that was turned off, and new runs do not get it', async () => {
    const library = await filled(createStore());
    const model = mockModel([load, [{ name: 'send', input: 'big' }], 'Done', 'Done']);
    const app = start({ agents: { chat: make(library, model) }, deps, log });
    const { id } = await paused(app.run('chat', 'Hi'));
    await library.deactivate('letters');
    await app.resume('chat', id, true);

    expect(model.requests[2]?.tools.map(({ name }) => name)).toStrictEqual(['send', 'skill']);
    expect(model.requests[2]?.messages.at(-1)).toMatchObject({ content: [{ data: 'Sent big' }] });

    await app.run('chat', 'Hi');

    expect(model.requests[3]?.tools).toStrictEqual([]);
    expect(model.requests[3]?.messages[0]).toStrictEqual({ role: 'system', content: 'None' });
  });
});
