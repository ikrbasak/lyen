import { setTimeout } from 'node:timers/promises';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { ConnectionError, RemoteError } from '#src/index';
import { listen } from '#test/host';
import { failure, kinds, local, reach, remote, until } from '#test/set';
import { modern, older, shop } from '#test/shop';

const answers = { modern, older } as const;

describe('a connection', () => {
  test('tells an error of a tool from one of the connection', async () => {
    await using open = new AsyncDisposableStack();
    const state = shop();
    const { url } = open.use(await listen(modern(state)));
    const client = open.use(remote(url));
    const failed = await failure(client.call('shop.fail', {}));

    expect(failed).toBeInstanceOf(RemoteError);
    expect(failed).toMatchObject({ message: 'No such order', isRetryable: false });
    await expect(client.call('nothing', {})).rejects.toBeInstanceOf(RemoteError);

    const down = await failure(open.use(remote('http://127.0.0.1:1/mcp')).call('add', {}));

    expect(down).toBeInstanceOf(ConnectionError);
    expect(down).toMatchObject({
      message: 'The MCP server "shop" cannot be reached',
      reason: 'offline',
      isRetryable: true,
    });

    const missing = open.use(remote('', { server: { command: 'no-such-program' } }));

    await expect(missing.list()).rejects.toMatchObject({ reason: 'offline' });
  });

  test('goes on without a server that is down, if it is optional', async () => {
    await using open = new AsyncDisposableStack();
    const client = open.use(remote('http://127.0.0.1:1/mcp'));

    await expect(client.tools({ approve: false, optional: true })).resolves.toStrictEqual({});
    await expect(client.tools({ approve: false })).rejects.toBeInstanceOf(ConnectionError);
  });

  test.each(kinds)('ends a call by time and by signal, and reports progress: %s', async (kind) => {
    await using open = new AsyncDisposableStack();
    const client = await reach(open, kind, { timeout: 60_000 });
    await client.check();
    const begun = Promise.withResolvers<boolean>();
    const emit = vi.fn<(data: unknown) => void>(() => {
      begun.resolve(true);
    });
    // The minute passes at once, but only when the server is at work, however long that takes.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const late = failure(client.call('slow', {}, { emit }));
    await begun.promise;
    await vi.advanceTimersByTimeAsync(60_000);

    await expect(late).resolves.toMatchObject({ reason: 'timeout' });

    vi.useRealTimers();

    expect(emit).toHaveBeenCalledWith({
      type: 'progress',
      server: 'shop',
      tool: 'slow',
      progress: 1,
      total: 2,
      message: 'Half',
    });

    const stop = new AbortController();
    const work = failure(client.call('slow', {}, { signal: stop.signal }));
    const why = new Error('Enough');
    await setTimeout(50);
    stop.abort(why);

    await expect(work).resolves.toBe(why);
    await expect(client.call('add', { left: 1, right: 1 })).resolves.toMatchObject({
      data: { sum: 2 },
    });
  });

  test('tells the server that a call was cancelled', async () => {
    await using open = new AsyncDisposableStack();
    const state = shop();
    const { url } = open.use(await listen(modern(state)));
    const stop = new AbortController();
    const work = failure(open.use(remote(url)).call('slow', {}, { signal: stop.signal }));
    await until(() => {
      expect(state.calls).toContain('slow');
    });
    stop.abort(new Error('Enough'));
    await work;
    await until(() => {
      expect(state.calls).toStrictEqual(['slow', 'aborted']);
    });
  });

  test.each(['modern', 'older'] as const)(
    'starts a program again that crashed, without repeating the call: %s',
    async (kind) => {
      await using open = new AsyncDisposableStack();
      const client = open.use(local(kind));

      await expect(client.call('crash', {})).rejects.toMatchObject({ reason: 'offline' });
      await expect(client.call('add', { left: 2, right: 2 })).resolves.toMatchObject({
        data: { sum: 4 },
      });
    },
  );

  test.each(['modern', 'older'] as const)(
    'connects again to a server that was restarted: %s',
    async (kind) => {
      await using open = new AsyncDisposableStack();
      const state = shop();
      const first = open.use(await listen(answers[kind](state)));
      const client = open.use(remote(first.url));
      await client.call('add', { left: 1, right: 1 });
      // The new one does not know the old session.
      first.answer = answers[kind](state);

      await expect(client.call('add', { left: 1, right: 1 })).resolves.toMatchObject({
        data: { sum: 2 },
      });
      expect(state.calls).toStrictEqual(['add', 'add']);

      await first[Symbol.asyncDispose]();

      await expect(client.list()).rejects.toMatchObject({ reason: 'offline' });

      const again = await listen(first.answer, Number(new URL(first.url).port));
      open.use(again);

      await expect(client.call('add', { left: 1, right: 1 })).resolves.toMatchObject({
        data: { sum: 2 },
      });
    },
  );

  test.each(['modern', 'older'] as const)(
    'ends a call at once when the server is gone: %s',
    async (kind) => {
      await using open = new AsyncDisposableStack();
      const state = shop();
      const server = open.use(await listen(answers[kind](state)));
      const work = failure(open.use(remote(server.url)).call('slow', {}));
      await until(() => {
        expect(state.calls).toContain('slow');
      });
      await server[Symbol.asyncDispose]();

      await expect(work).resolves.toMatchObject({ reason: 'offline' });
    },
  );

  test('sees tools that are added while it runs', async () => {
    await using open = new AsyncDisposableStack();
    const state = shop();
    const { url } = open.use(await listen(modern(state)));
    const old = open.use(await listen(older(state)));
    // The first server says itself that its list must not be kept.
    const client = open.use(remote(url));
    const lazy = open.use(remote(old.url));
    const [{ length: count }] = await Promise.all([client.list(), lazy.list()]);
    state.grown = true;
    const after = await Promise.all([client.list(), lazy.list()]);

    expect(after.map(({ length }) => length)).toStrictEqual([count + 1, count]);
  });

  test('closes, also when nothing uses it for a while', async () => {
    await using open = new AsyncDisposableStack();
    const state = shop();
    const answer = vi.fn<(request: Request) => Promise<Response>>(modern(state));
    const server = open.use(await listen(modern(state)));
    server.answer = answer;
    const client = open.use(remote(server.url, { idle: 30 }));
    await client.check();
    const { length } = answer.mock.calls;
    await setTimeout(100);
    await client.check();

    // Connecting again takes one more request.
    expect(answer.mock.calls.length - length).toBe(2);

    await client.close();

    await expect(client.check()).rejects.toMatchObject({ reason: 'closed' });
  });

  test('stops reading a reply that is too large', async () => {
    await using open = new AsyncDisposableStack();
    const server = open.use(await listen(modern(shop())));
    const client = open.use(remote(server.url, { max: 5000 }));
    await client.check();
    const chunk = new TextEncoder().encode('x'.repeat(1000));
    const sent = vi.fn<() => Uint8Array>(() => chunk);
    server.answer = async (): Promise<Response> =>
      new Response(
        new ReadableStream({
          pull: (out): void => {
            out.enqueue(sent());
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );

    await expect(client.call('add', { left: 1, right: 1 })).rejects.toMatchObject({
      reason: 'invalid',
      cause: new RangeError('A reply is larger than 5000 bytes'),
    });
    expect(sent.mock.calls.length).toBeLessThan(3000);
  });
});
