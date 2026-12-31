import { SuspendedError, attach, createKit, mockModel } from '@lyen/core';
import type { Message, ResultBlock, Turn } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { show } from '#src/index';
import type { Client } from '#src/index';
import { listen } from '#test/host';
import { failure, kinds, log, pick, reach, remote } from '#test/set';
import { dot, modern, shop } from '#test/shop';

function resultsof({ role, content }: Message): readonly ResultBlock[] {
  return role === 'tool' ? content : [];
}

describe('client', () => {
  test.each(kinds)('uses the tools of a server: %s', async (kind) => {
    await using open = new AsyncDisposableStack();
    const client = await reach(open, kind);
    const add = await pick(client, 'shop_add');
    const app = createKit().start({ tools: { add }, log });
    const res = await app.run('add', { left: 1, right: 2 });

    expect(res).toStrictEqual({
      text: '{"sum":3}',
      data: { sum: 3 },
      content: [{ type: 'text', text: '{"sum":3}' }],
    });
    await expect(app.run('add', { left: 'x' })).rejects.toThrow('Invalid input for tool');
    await expect(client.read('shop://note')).resolves.toStrictEqual([
      { type: 'text', text: 'A note' },
    ]);
    await expect(client.check()).resolves.toBeUndefined();
  });

  test('gives each tool a name that a model can use and that never clashes', async () => {
    await using open = new AsyncDisposableStack();
    const state = shop();
    const { url } = open.use(await listen(modern(state)));
    const one = await open.use(remote(url)).tools({ approve: false });
    const two = await open.use(remote(url, { id: 'other' })).tools({ approve: false });

    expect(Object.keys({ ...one, ...two })).toHaveLength(
      Object.keys(one).length + Object.keys(two).length,
    );
    expect(Object.keys(one).filter((name) => name.includes('fail'))).toStrictEqual([
      expect.stringMatching(/^shop_shop_fail_[0-9a-f]{8}$/u),
    ]);
    expect(() => remote(url, { id: 'a b' })).toThrow('letters');
  });

  test('takes only some tools', async () => {
    await using open = new AsyncDisposableStack();
    const { url } = open.use(await listen(modern(shop())));
    const client = open.use(remote(url));
    const warn = vi.spyOn(log, 'warn');
    const named = await client.tools({ approve: false, only: ['add', 'gone'] });

    expect(Object.keys(named)).toStrictEqual(['shop_add']);
    expect(warn).toHaveBeenCalledWith({ server: 'shop', tools: ['gone'] }, expect.any(String));

    const safe = await client.tools({
      approve: false,
      only: ({ hints }) => hints.readonly === true,
    });

    expect(Object.keys(safe)).toStrictEqual(['shop_add']);
  });

  test('asks for approval by a rule of the user', async () => {
    await using open = new AsyncDisposableStack();
    const { url } = open.use(await listen(modern(shop())));
    const approve = vi.fn<() => boolean>(() => true);
    const add = await pick(open.use(remote(url)), 'shop_add', approve);
    const app = createKit().start({ tools: { add }, log });
    const pause = await failure(app.run('add', { left: 1, right: 2 }));

    expect(pause).toBeInstanceOf(SuspendedError);
    expect(pause).toMatchObject({ question: { type: 'approval', input: { left: 1, right: 2 } } });
    expect(approve).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: {
          tool: 'add',
          name: 'Add numbers',
          description: 'Adds two numbers',
          hints: { readonly: true, destructive: false },
        },
        input: { left: 1, right: 2 },
      }),
    );
  });

  test('gives an agent the tools of one customer for one run', async () => {
    await using open = new AsyncDisposableStack();
    const { url } = open.use(await listen(modern(shop())));
    type Deps = { mcp: (token: string) => Client; token: string };
    const { agent, start } = createKit<Deps>();
    const turns: Turn[] = [
      [{ name: 'shop_who', input: {} }],
      [{ name: 'shop_picture', input: {} }],
      'Done',
    ];
    const model = mockModel(turns);
    const chat = agent({
      id: 'chat',
      name: 'Chat',
      description: 'Chats',
      model,
      instructions: 'Help.',
      needs: ['mcp', 'token'],
      extra: async ({ deps }) => ({ tools: await deps.mcp(deps.token).tools({ approve: false }) }),
    });
    const app = start({
      agents: { chat },
      context: ['token'],
      deps: {
        mcp: (token) =>
          open.use(remote(url, { server: { url, headers: { authorization: `Bearer ${token}` } } })),
      },
      log,
    });
    const res = await app.run('chat', 'Hi', { context: { token: 'ada' } });
    const results = res.messages.flatMap((message) => resultsof(message));

    expect(results.map(({ files }) => files)).toStrictEqual([
      undefined,
      [{ type: 'file', data: dot, media: 'image/png' }],
    ]);
    expect(results.map(({ data }) => data)).toStrictEqual([
      'Bearer ada',
      [
        'Here',
        'A note',
        '[A file of type image/png, which you cannot see]',
        '[A link: Order 7, shop://orders/7]',
        '[A file of type a/b, which you cannot see]',
      ].join('\n'),
    ]);
  });

  test('calls a tool whose input the user knows', async () => {
    await using open = new AsyncDisposableStack();
    const { url } = open.use(await listen(modern(shop())));
    const { tool, start } = createKit<{ shop: Client }>();
    const sum = tool({
      id: 'sum',
      name: 'Sum',
      description: 'My own words',
      input: z.object({ left: z.number(), right: z.number() }),
      needs: ['shop'],
      run: async ({ input, deps, ...ctx }) =>
        deps.shop.call('add', input, { ...ctx, output: z.object({ sum: z.number() }) }),
    });
    const app = start({ tools: { sum }, deps: { shop: open.use(remote(url)) }, log });

    await expect(app.run('sum', { left: 1, right: 2 })).resolves.toStrictEqual({ sum: 3 });

    const wrong = open
      .use(remote(url))
      .call('add', { left: 1, right: 2 }, { output: z.object({ total: z.number() }) });

    await expect(wrong).rejects.toThrow('The result does not fit');
  });

  test('lists and fills in prompts, and lists resources', async () => {
    await using open = new AsyncDisposableStack();
    const { url } = open.use(await listen(modern(shop())));
    const client = open.use(remote(url));

    await expect(client.prompts()).resolves.toStrictEqual([
      {
        prompt: 'greet',
        name: 'greet',
        description: 'Greets',
        args: [{ name: 'name', required: true }],
      },
    ]);
    await expect(client.prompt('greet', { name: 'Ada' })).resolves.toStrictEqual([
      { role: 'user', content: [{ type: 'text', text: 'Greet Ada' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'Hello' }] },
      { role: 'user', content: [{ type: 'file', data: 'aGk=', media: 'image/png' }] },
    ]);
    await expect(client.resources()).resolves.toStrictEqual([
      { uri: 'shop://note', name: 'note', media: 'text/plain' },
    ]);
  });

  test('shows a model only pictures that its provider will take', () => {
    const file = { type: 'file', data: dot, media: 'image/png' } as const;
    const line = '[A file of type image/png, which you cannot see]';
    const wrong = [
      { ...file, data: 'https://a.example/x.png' },
      { ...file, data: `${dot}!` },
      { ...file, data: dot.padEnd(5_000_001, 'A') },
    ];
    const many = Array.from({ length: 11 }, () => ({ ...file }));

    expect(show({ text: 'x', data: { sum: 1 }, content: [file] })).toStrictEqual(
      attach({ sum: 1 }, [file]),
    );
    expect(show({ text: '', content: wrong })).toBe([line, line, line].join('\n'));
    expect(show({ text: 'x', content: many })).toStrictEqual(
      attach(`x\n${line}`, many.slice(0, 10)),
    );
  });

  test('limits all files of a result together', () => {
    const file = { type: 'file', media: 'image/png' } as const;
    const large = { ...file, data: dot.replace('==', '').padEnd(3_000_000, 'A') };
    const small = { ...file, data: dot };

    expect(show({ text: 'x', content: [large, { ...large }, small] })).toStrictEqual(
      attach('x\n[A file of type image/png, which you cannot see]', [large, small]),
    );
  });

  test('shows data to a model, with a line for what it cannot see', () => {
    const file = { type: 'file', data: 'aGk=', media: 'image/png' } as const;

    expect(show({ text: '', content: [] })).toBe('Done');
    expect(show({ text: 'x', data: { sum: 1 }, content: [file] })).toStrictEqual({
      data: { sum: 1 },
      notes: ['[A file of type image/png, which you cannot see]'],
    });
  });
});
