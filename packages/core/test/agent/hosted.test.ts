import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore } from '#src/index';
import type { Event, ModelPart, Reply, Span, Stream } from '#src/index';
import {
  finish,
  found,
  image,
  late,
  page,
  result,
  scripted,
  search,
  web,
  words,
} from '#test/hosted';
import { log } from '#test/log';

const { tool, agent, start } = createKit();
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: '' };
const run = vi.fn<(input: string) => Promise<string>>(async (input) => `own ${input}`);
const own = tool({
  id: 'own',
  name: 'Own',
  description: 'Runs here',
  input: z.string(),
  needs: [],
  run: async ({ input }) => run(input),
});
const ask = { type: 'call', id: 'o1', name: 'own', input: 'a' } as const;
const cited = { type: 'source', id: '2', url: 'https://a.test', title: 'A', cited: true } as const;

type Heard = { readonly events: readonly Event[]; readonly reply: Reply<string> };

async function hear(stream: Stream<Reply<string>>): Promise<Heard> {
  const events = await Array.fromAsync(stream);
  return { events, reply: await stream.result };
}

describe('tools that the provider runs', () => {
  test('what they found is in the reply, the messages and the stream, and is never run', async () => {
    const { model, requests } = scripted([
      search,
      found,
      page,
      words('In '),
      cited,
      words('May'),
      image,
      finish(),
    ]);
    const chat = agent({ ...about, model, tools: { own }, hosted: { web } });
    const { events, reply } = await hear(start({ agents: { chat }, log }).stream('chat', 'When?'));

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      tools: [{ name: 'own' }],
      hosted: [{ ...web, name: 'web' }],
    });
    expect(reply).toMatchObject({ text: 'In May', steps: 1, files: [image] });
    expect(reply.sources).toStrictEqual([cited]);
    expect(reply.messages).toStrictEqual([
      {
        role: 'assistant',
        content: [search, found, page, { type: 'text', text: 'In May' }, cited, image],
      },
    ]);

    const path = ['chat', 'web'];

    expect(events.slice(1, -1)).toMatchObject([
      { type: 'start', call: 's1', input: { query: 'May' }, by: 'acme', path },
      { type: 'end', call: 's1', data: [{ url: 'https://a.test' }], by: 'acme', path },
      { type: 'source', source: page, path: ['chat'] },
      { type: 'text', text: 'In ' },
      { type: 'source', source: cited },
      { type: 'text', text: 'May' },
      { type: 'file', file: image, path: ['chat'] },
    ]);
  });

  test('a failure of one is told, and the model goes on by itself', async () => {
    const error: ModelPart = { ...result, data: { code: 'busy' }, failed: true };
    const { model } = scripted([search, error, words('Sorry'), finish()]);
    const chat = agent({ ...about, model, hosted: { web } });
    const { events, reply } = await hear(start({ agents: { chat }, log }).stream('chat', 'Hi'));

    expect(events[2]).toMatchObject({ type: 'fail', error: '{"code":"busy"}', by: 'acme' });
    expect(reply.text).toBe('Sorry');
  });

  test('own tools run beside them, and a late result comes in the next answer', async () => {
    const { model, requests } = scripted(
      [search, ask, finish('calls')],
      [found, words('Done'), finish()],
    );
    const chat = agent({ ...about, model, tools: { own }, hosted: { web: late } });
    const reply = await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(run).toHaveBeenCalledExactlyOnceWith('a');
    expect(requests[1]?.messages.slice(1)).toStrictEqual([
      { role: 'assistant', content: [search, ask] },
      {
        role: 'tool',
        content: [{ type: 'result', id: 'o1', name: 'own', data: 'own a', failed: false }],
      },
    ]);
    expect(reply).toMatchObject({ text: 'Done', steps: 2 });
  });

  test('a turn that stops before a late result goes on', async () => {
    const { model, requests } = scripted([search, finish()], [found, words('Done'), finish()]);
    const chat = agent({ ...about, model, hosted: { web: late } });
    const { events, reply } = await hear(start({ agents: { chat }, log }).stream('chat', 'Hi'));

    expect(requests[1]?.messages.at(-1)).toStrictEqual({ role: 'assistant', content: [search] });
    expect(reply.text).toBe('Done');
    expect(events.filter(({ path }) => path.length > 1).map(({ type }) => type)).toStrictEqual([
      'start',
      'end',
    ]);
  });

  test('a call that gets no result ends with the answer', async () => {
    const { model, requests } = scripted([search, words('Done'), finish()]);
    const chat = agent({ ...about, model, hosted: { web } });
    const { events } = await hear(start({ agents: { chat }, log }).stream('chat', 'Hi'));

    expect(requests).toHaveLength(1);
    expect(events.at(-2)).toMatchObject({ type: 'end', call: 's1', data: undefined });
  });

  test('they come back unchanged after a failure', async () => {
    const parts = [search, found, image, ask, finish('calls')];
    const { model, requests } = scripted(parts);
    const store = createStore();
    const chat = agent({ ...about, model, tools: { own }, hosted: { web } });

    await expect(
      start({ agents: { chat }, store, log }).run('chat', 'Hi', { id: 'one' }),
    ).rejects.toThrow('overloaded');

    const next = scripted([words('Done'), finish()]);
    const again = agent({ ...about, model: next.model, tools: { own }, hosted: { web } });
    const reply = await start({ agents: { chat: again }, store, log }).continue('chat', 'one');

    expect(next.requests[0]?.messages).toStrictEqual(requests[1]?.messages);
    expect(reply).toMatchObject({ text: 'Done', files: [image] });
  });

  test('plan can leave them out, and a search of tools does not hide them', async () => {
    const { model, requests } = scripted([ask, finish('calls')], [words('Done'), finish()]);
    const chat = agent({
      ...about,
      model,
      tools: { own },
      hosted: { web },
      search: true,
      plan: ({ steps }) => ({ tools: ['web', 'toolbox', 'own'].slice(steps * 2) }),
    });
    await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(requests[0]).toMatchObject({ tools: [{ name: 'toolbox' }], hosted: [{ name: 'web' }] });
    expect(requests[1]).not.toHaveProperty('hosted');
  });

  test('two tools cannot have one name', () => {
    const { model } = scripted();
    const names = [{ own: web }, { toolbox: web }];
    for (const hosted of names) {
      expect(() => agent({ ...about, model, tools: { own }, search: true, hosted })).toThrow(
        'two tools named',
      );
    }
  });

  test('a tool for one run cannot have the name of one', async () => {
    const { model } = scripted();
    const chat = agent({
      ...about,
      model,
      hosted: { web },
      extra: () => ({ tools: { web: own } }),
    });

    await expect(start({ agents: { chat }, log }).run('chat', 'Hi')).rejects.toThrow(
      'Agent "chat" has two tools named "web"',
    );
  });

  test('a trace counts them', async () => {
    const end = vi.fn<Span['end']>();
    const { model } = scripted([search, found, words('Done'), finish()]);
    const chat = agent({ ...about, model, hosted: { web } });
    const span: Span = { end, fail: vi.fn<Span['fail']>() };
    await start({ agents: { chat }, trace: { start: () => span }, log }).run('chat', 'Hi');

    expect(end).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'stop', hosted: 1 }),
      expect.objectContaining({ role: 'assistant' }),
    );
  });
});
