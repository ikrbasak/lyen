import { ContextError, createKit } from '@lyen/core';
import { apis } from '@lyen/providers';
import type { Answer } from '@lyen/providers';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { about, live, log, weather } from '#test/live/setup';

const { agent, start } = createKit();

const good: Answer = { say: [{ text: 'Hi' }] };

const every = apis.flatMap((api) =>
  (['busy', 'broken', 'overloaded'] as const).map((why) => ({ api, why })),
);

describe('trouble with real providers', () => {
  test.each(every)('tries again after an error: $api, $why', async ({ api, why }) => {
    const { server, model } = await live(api, [{ fail: why }, good]);
    const chat = agent({ ...about, model, retry: { max: 1 } });
    const res = await start({ agents: { chat }, log }).run('chat', 'Hello');

    expect(res.text).toBe('Hi');
    expect(server.requests).toHaveLength(2);
  });

  test.each(every)('tries again after an error in a stream: $api, $why', async ({ api, why }) => {
    const { server, model } = await live(api, [{ say: [{ text: 'H' }], cut: why }, good]);
    const chat = agent({ ...about, model, retry: { max: 1 } });
    const res = await start({ agents: { chat }, log }).run('chat', 'Hello');

    expect(res.text).toBe('Hi');
    expect(server.requests).toHaveLength(2);
  });

  test.each(every)('says what went wrong in a stream: $api, $why', async ({ api, why }) => {
    const { model } = await live(api, [{ say: [{ text: 'H' }], cut: why }]);
    const chat = agent({ ...about, model });
    const run = start({ agents: { chat }, log }).run('chat', 'Hello');

    await expect(run).rejects.toThrow(/overloaded|limit|quota|error/iu);
    await expect(run).rejects.toBeInstanceOf(Error);
  });

  // Core waits for as long as this says before it tries again.
  test.each(apis)('keeps what a provider says about waiting: %s', async (api) => {
    const headers = { 'retry-after': '7' };
    const { model } = await live(api, [{ fail: 'busy', headers }]);
    const chat = agent({ ...about, model });
    const run = start({ agents: { chat }, log }).run('chat', 'Hello');

    await expect(run).rejects.toMatchObject({ responseHeaders: headers });
  });

  test.each(apis)('does not try again with a wrong key: %s', async (api) => {
    const { server, model } = await live(api, [{ fail: 'key' }, good]);
    const chat = agent({ ...about, model, retry: { max: 1 } });
    const run = start({ agents: { chat }, log }).run('chat', 'Hello');

    await expect(run).rejects.toThrow(/key/iu);
    expect(server.requests).toHaveLength(1);
  });

  test.each(apis)('knows that a request is too long: %s', async (api) => {
    const { model } = await live(api, [{ fail: 'full' }]);
    const chat = agent({ ...about, model });
    const run = start({ agents: { chat }, log }).run('chat', 'Hello');

    await expect(run).rejects.toBeInstanceOf(ContextError);
  });

  test.each(apis)('knows it in the middle of a stream too: %s', async (api) => {
    const { model } = await live(api, [{ cut: 'full' }]);
    const chat = agent({ ...about, model });
    const run = start({ agents: { chat }, log }).run('chat', 'Hello');

    await expect(run).rejects.toBeInstanceOf(ContextError);
  });

  // `drop` breaks the connection. With `close` the response ends the way a good one does.
  test.each(apis.flatMap((api) => (['drop', 'close'] as const).map((cut) => ({ api, cut }))))(
    'does not take half an answer for a whole one: $api, $cut',
    async ({ api, cut }) => {
      const { server, model } = await live(api, [{ say: [{ text: 'Do not' }], cut }, good]);
      const chat = agent({ ...about, model, retry: { max: 1 } });
      const res = await start({ agents: { chat }, log }).run('chat', 'Hello');

      expect(res.text).toBe('Hi');
      expect(server.requests).toHaveLength(2);
    },
  );

  test.each(apis)('fixes a call with broken JSON: %s', async (api) => {
    const { server, model } = await live(api, [
      { say: [{ call: 'weather', raw: '{"city": "Ro' }] },
      { say: [{ call: 'weather', input: { city: 'Rome' } }] },
      { say: [{ text: 'Clear.' }] },
    ]);
    const chat = agent({ ...about, model, tools: { weather }, retry: { max: 1 } });
    const res = await start({ agents: { chat }, log }).run('chat', 'Weather?');

    expect(server.refused).toStrictEqual([]);
    expect(res.text).toBe('Clear.');
  });

  test.each(apis)('stops at the limit of tokens: %s', async (api) => {
    const { model } = await live(api, [{ say: [{ text: 'Once upon' }], end: 'length' }]);
    const chat = agent({ ...about, model });
    const res = await start({ agents: { chat }, log }).run('chat', 'A story');

    expect(res).toMatchObject({ text: 'Once upon', reason: 'length' });
  });

  test.each(apis)('says that an answer was filtered: %s', async (api) => {
    const { model } = await live(api, [{ say: [{ text: 'I' }], end: 'filter' }]);
    const chat = agent({ ...about, model });
    const res = await start({ agents: { chat }, log }).run('chat', 'Bad');

    expect(res).toMatchObject({ text: 'I', reason: 'filter' });
  });

  test.each(apis)('does not ask again for data that was filtered: %s', async (api) => {
    const { server, model } = await live(api, [{ end: 'filter' }, good, good]);
    const chat = agent({ ...about, model, output: z.object({ ok: z.boolean() }) });
    const run = start({ agents: { chat }, log }).run('chat', 'Bad');

    await expect(run).rejects.toThrow(/filtered/u);
    expect(server.requests).toHaveLength(1);
  });

  test.each(apis)('closes the connection when a person stops it: %s', async (api) => {
    const { server, model } = await live(api, [{ say: [{ text: 'Hello you' }], cut: 'hold' }]);
    const chat = agent({ ...about, model, retry: { max: 3 } });
    const stop = new AbortController();
    const app = start({ agents: { chat }, log });
    const stream = app.stream('chat', 'Hello', { signal: stop.signal });
    const [text] = await Array.fromAsync(stream.text(), (piece) => {
      stop.abort();
      return piece;
    });
    await server.left();

    expect('Hello you').toContain(text);
    await expect(stream.result).rejects.toMatchObject({ name: 'AbortError' });
    expect(server.requests).toHaveLength(1);
  });
});
