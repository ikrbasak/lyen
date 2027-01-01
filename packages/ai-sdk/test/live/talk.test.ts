import { attach, createKit } from '@lyen/core';
import { apis } from '@lyen/providers';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { about, live, log, weather } from '#test/live/setup';

const { agent, start, tool } = createKit();

const png = 'iVBORw0KGgo=';
const pdf = 'JVBERi0xLjQK';
const long = 'Grüße aus Köln 👩‍🚀, 日本語, and "quotes"\nwith lines.';

describe('real providers', () => {
  // One byte at a time cuts every event and every letter that has more than one.
  test.each(apis.flatMap((api) => [1, 7, 100_000].map((bytes) => ({ api, bytes }))))(
    'streams text: $api, $bytes bytes at a time',
    async ({ api, bytes }) => {
      const say = [{ text: long }];
      const { server, model } = await live(api, [{ say, bytes }]);
      const chat = agent({ ...about, model });
      const stream = start({ agents: { chat }, log }).stream('chat', 'Hello');
      const pieces = await Array.fromAsync(stream.text());

      expect(pieces.join('')).toBe(long);
      expect(pieces.length).toBeGreaterThan(5);
      await expect(stream.result).resolves.toMatchObject({ text: long, reason: 'stop' });
      expect(server.refused).toStrictEqual([]);
    },
  );

  test.each(apis)('calls several tools at once, and gives thoughts back: %s', async (api) => {
    const calls = ['Rome', 'Zürich'].map((city) => ({ call: 'weather', input: { city } }));
    const { server, model } = await live(api, [
      { say: [{ think: 'I need both.' }, ...calls], bytes: 5 },
      { say: [{ think: 'One more.' }, { call: 'weather', input: { city: 'Oslo' } }] },
      { say: [{ text: 'All clear.' }] },
    ]);
    const chat = agent({ ...about, model, tools: { weather }, settings: { reasoning: 'low' } });
    const app = start({ agents: { chat }, log });
    const res = await app.run('chat', 'Weather?');

    expect(server.refused).toStrictEqual([]);
    expect(res).toMatchObject({ text: 'All clear.', steps: 3 });
    expect(JSON.stringify(server.requests[1]?.body)).toMatch(/Rome.*Zürich.*clear.*clear/u);
  });

  test('gives encrypted thoughts back to OpenAI when it stores nothing', async () => {
    const { server, model } = await live('openai', [
      { say: [{ think: 'Look.' }, { call: 'weather', input: { city: 'Rome' } }] },
      { say: [{ text: 'Clear.' }] },
    ]);
    const extra = { openai: { store: false } };
    const chat = agent({ ...about, model, tools: { weather }, settings: { extra } });
    await start({ agents: { chat }, log }).run('chat', 'Weather?');
    const [, second] = server.requests;

    expect(server.refused).toStrictEqual([]);
    expect(second?.body).toMatchObject({
      store: false,
      input: [
        {},
        {},
        { type: 'reasoning', summary: [{ text: 'Look.' }] },
        { type: 'function_call', name: 'weather' },
        { type: 'function_call_output' },
      ],
    });
  });

  test('gives thoughts back to Anthropic that nobody can read', async () => {
    const { server, model } = await live('anthropic', [
      { say: [{ secret: 'x' }, { think: 'Hm.' }, { call: 'weather', input: { city: 'Rome' } }] },
      { say: [{ text: 'Clear.' }] },
    ]);
    const chat = agent({ ...about, model, tools: { weather }, settings: { reasoning: 'low' } });
    await start({ agents: { chat }, log }).run('chat', 'Weather?');
    const [, second] = server.requests;

    expect(server.refused).toStrictEqual([]);
    expect(second?.body).toMatchObject({
      messages: [
        {},
        { content: [{ type: 'redacted_thinking' }, { type: 'thinking' }, { type: 'tool_use' }] },
        { content: [{ type: 'tool_result' }] },
      ],
    });
  });

  test.each(apis)('continues a conversation that has thoughts: %s', async (api) => {
    const { server, model } = await live(api, [
      { say: [{ think: 'Greet.' }, { text: 'Hi, Ann.' }] },
      { say: [{ text: 'Ann.' }] },
    ]);
    const chat = agent({ ...about, model, settings: { reasoning: 'low' } });
    const app = start({ agents: { chat }, log });
    const first = await app.run('chat', 'I am Ann.');
    const talk = [{ role: 'user', content: 'I am Ann.' } as const, ...first.messages];
    const res = await app.run('chat', {
      messages: [...talk, { role: 'user', content: 'Who am I?' }],
    });

    expect(server.refused).toStrictEqual([]);
    expect(res.text).toBe('Ann.');
  });

  test.each(apis)('answers with data: %s', async (api) => {
    const data = { city: 'Rome', tags: ['warm'], more: { high: 30 } };
    const { server, model } = await live(api, [{ say: [{ text: JSON.stringify(data) }] }]);
    const output = z.object({
      city: z.string(),
      tags: z.array(z.string()),
      more: z.object({ high: z.number() }),
    });
    const chat = agent({ ...about, model, output });
    const res = await start({ agents: { chat }, log }).run('chat', 'Rome?');

    expect(server.refused).toStrictEqual([]);
    expect(res.data).toStrictEqual(data);
    // Without the shape in the request, the model could only guess it.
    expect(JSON.stringify(server.requests[0]?.body)).toContain('high');
  });

  test.each(apis)('answers with data that can be anything: %s', async (api) => {
    const { server, model } = await live(api, [{ say: [{ text: '{"city":"Rome","more":7}' }] }]);
    const output = z.object({ city: z.string(), more: z.unknown() });
    const chat = agent({ ...about, model, output });
    const res = await start({ agents: { chat }, log }).run('chat', 'Rome?');

    expect(server.refused).toStrictEqual([]);
    expect(res.data).toStrictEqual({ city: 'Rome', more: 7 });
  });

  test.each(apis)('answers with data that has optional parts: %s', async (api) => {
    const { server, model } = await live(api, [{ say: [{ text: '{"city":"Rome"}' }] }]);
    const output = z.object({
      city: z.string().min(1),
      note: z.string().optional(),
      size: z.number().default(1),
    });
    const chat = agent({ ...about, model, output, tools: { weather } });
    const res = await start({ agents: { chat }, log }).run('chat', 'Rome?');

    expect(server.refused).toStrictEqual([]);
    expect(res.data).toStrictEqual({ city: 'Rome', size: 1 });
  });

  test.each(apis)('sends pictures and files of people: %s', async (api) => {
    const { server, model } = await live(api, [{ say: [{ text: 'A dog.' }] }]);
    const chat = agent({ ...about, model });
    await start({ agents: { chat }, log }).run('chat', {
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is this?' },
            { type: 'file', data: png, media: 'image/png' },
            { type: 'file', data: pdf, media: 'application/pdf', name: 'a.pdf' },
          ],
        },
      ],
    });
    const sent = JSON.stringify(server.requests[0]?.body);

    expect(server.refused).toStrictEqual([]);
    expect(sent).toContain(png);
    expect(sent).toContain(pdf);
  });

  test.each(apis)('sends pictures from the results of tools: %s', async (api) => {
    const { server, model } = await live(api, [
      {
        say: [
          { call: 'photo', input: {} },
          { call: 'weather', input: { city: 'Rome' } },
        ],
      },
      { say: [{ text: 'A dog.' }] },
    ]);
    const photo = tool({
      id: 'photo',
      name: 'Photo',
      description: 'Takes a photo',
      input: z.object({}),
      needs: [],
      run: async () => attach({ ok: true }, [{ type: 'file', data: png, media: 'image/png' }]),
    });
    const chat = agent({ ...about, model, tools: { photo, weather } });
    await start({ agents: { chat }, log }).run('chat', 'Look');

    expect(server.refused).toStrictEqual([]);
    expect(JSON.stringify(server.requests[1]?.body)).toContain(png);
  });

  test.each([
    ['openai', { input: 100, output: 9, cached: 60 }],
    ['compatible', { input: 100, output: 9, cached: 60 }],
    ['anthropic', { input: 100, output: 9, cached: 60, written: 15 }],
    ['google', { input: 100, output: 9, cached: 60 }],
  ] as const)('counts tokens, also cached ones: %s', async (api, usage) => {
    const { model } = await live(api, [{ say: [{ text: 'Hi' }], usage }]);
    const chat = agent({ ...about, model });
    const res = await start({ agents: { chat }, log }).run('chat', 'Hello');

    expect(res.usage).toMatchObject(usage);
  });
});
