import { APICallError } from '@ai-sdk/provider';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { createKit } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { adapt, router } from '#src/index';
import { fake, finish } from '#test/fake';

const { tool, agent, start } = createKit();
const log = pino({ enabled: false });
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: 'Be brief.' };

describe('model adapter', () => {
  test('runs an agent with tools, and gives the provider its data back', async () => {
    const mark = { fake: { signature: 'abc' } };
    const { source, doStream } = fake(
      [
        { type: 'reasoning-start', id: 'r1' },
        { type: 'reasoning-delta', id: 'r1', delta: 'Look it up' },
        { type: 'reasoning-end', id: 'r1', providerMetadata: mark },
        { type: 'reasoning-delta', id: 'r2', delta: 'Now' },
        { type: 'tool-call', toolCallId: 'c1', toolName: 'when', input: '{"day":"May 1"}' },
        finish('tool-calls'),
      ],
      [
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', delta: 'In ' },
        { type: 'text-delta', id: 't', delta: 'spring' },
        finish('stop'),
      ],
    );
    const when = tool({
      id: 'when',
      name: 'When',
      description: 'Finds a date',
      input: z.object({ day: z.string() }),
      needs: [],
      run: async () => ({ date: new Date(0) }),
    });
    const chat = agent({ ...about, model: adapt(source), tools: { when } });
    const res = await start({ agents: { chat }, log }).run('chat', 'When?');

    expect(res).toMatchObject({ text: 'In spring', usage: { input: 14, output: 4, cached: 6 } });
    expect(doStream.mock.calls[0]?.[0]).toMatchObject({
      tools: [{ type: 'function', name: 'when', inputSchema: { required: ['day'] } }],
      toolChoice: { type: 'auto' },
    });
    expect(doStream.mock.calls[1]?.[0].prompt).toStrictEqual([
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: [{ type: 'text', text: 'When?' }] },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Look it up', providerOptions: mark },
          { type: 'reasoning', text: 'Now' },
          { type: 'tool-call', toolCallId: 'c1', toolName: 'when', input: { day: 'May 1' } },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'c1',
            toolName: 'when',
            output: { type: 'json', value: { date: '1970-01-01T00:00:00.000Z' } },
          },
        ],
      },
    ]);
  });

  test('logs once what the provider warns about', async () => {
    const turn: LanguageModelV4StreamPart[] = [
      {
        type: 'stream-start',
        warnings: [
          { type: 'unsupported', feature: 'temperature' },
          { type: 'deprecated', setting: 'user', message: 'Use another one' },
          { type: 'other', message: 'Slow today' },
        ],
      },
      { type: 'text-delta', id: 't', delta: 'Hi' },
      finish('stop'),
    ];
    const warn = vi.fn<(data: object, text: string) => void>();
    const chat = agent({ ...about, model: adapt(fake(turn, turn).source) });
    const app = start({ agents: { chat }, log: Object.assign(pino({ enabled: false }), { warn }) });

    await expect(app.run('chat', 'Hi')).resolves.toMatchObject({ text: 'Hi' });

    await app.run('chat', 'Hi');

    expect(warn.mock.calls).toMatchObject([
      [{ model: 'fake/one' }, 'temperature: not supported as it was asked for'],
      [{ model: 'fake/one' }, 'user: Use another one'],
      [{ model: 'fake/one' }, 'Slow today'],
    ]);
  });

  test('sends settings, the output format and files', async () => {
    const { source, doStream } = fake([
      { type: 'text-delta', id: 't', delta: '{"ok":true}' },
      finish('stop'),
    ]);
    const chat = agent({
      ...about,
      model: adapt(source),
      output: z.object({ ok: z.boolean() }),
      settings: { tokens: 9, temperature: 0, reasoning: 'low', extra: { fake: { fast: true } } },
    });
    const file = { type: 'file', data: 'https://a.test/a.png', media: 'image/png' } as const;
    const res = await start({ agents: { chat }, log }).run('chat', {
      messages: [{ role: 'user', content: [file, { ...file, data: 'aGk=' }] }],
    });
    const sent = doStream.mock.calls[0]?.[0];

    expect(res.data).toStrictEqual({ ok: true });
    expect(sent).toMatchObject({
      maxOutputTokens: 9,
      temperature: 0,
      reasoning: 'low',
      providerOptions: { fake: { fast: true } },
      responseFormat: { type: 'json', schema: { required: ['ok'] } },
    });
    expect(sent).not.toHaveProperty('tools');
    expect(sent?.prompt[1]?.content).toMatchObject([
      { data: { type: 'url', url: new URL('https://a.test/a.png') } },
      { data: { type: 'data', data: 'aGk=' } },
    ]);
  });

  test('falls back to another provider when one fails', async () => {
    const bad = fake([{ type: 'error', error: new Error('overloaded') }]);
    const good = fake([{ type: 'text-delta', id: 't', delta: 'Hi' }, finish('stop')]);
    const model = router({
      first: { languageModel: () => bad.source },
      second: { languageModel: () => good.source },
    });
    const chat = agent({ ...about, model: [model('first/a'), model('second/b')] });

    await expect(start({ agents: { chat }, log }).run('chat', 'Hi')).resolves.toMatchObject({
      text: 'Hi',
    });
  });

  test('an error that would only happen again is not retried', async () => {
    const { source, doStream } = fake();
    const error = { message: 'Wrong key', url: '', requestBodyValues: {}, statusCode: 401 };
    doStream.mockRejectedValue(new APICallError(error));
    const chat = agent({ ...about, model: adapt(source), retry: { max: 3 } });

    await expect(start({ agents: { chat }, log }).run('chat', 'Hi')).rejects.toThrow('Wrong key');
    expect(doStream).toHaveBeenCalledTimes(1);
  });

  test('a log does not get the conversation when a provider fails', async () => {
    const lines: string[] = [];
    const write = (line: string): void => {
      lines.push(line);
    };
    const heard = pino({ level: 'trace' }, { write });
    const { source, doStream } = fake();
    const request = { message: 'No', url: '', requestBodyValues: { messages: ['my address'] } };
    const error = new APICallError({ ...request, statusCode: 400 });
    doStream.mockRejectedValue(error);
    const chat = agent({ ...about, model: adapt(source) });
    const app = start({ agents: { chat }, log: heard });

    await expect(app.run('chat', 'my address')).rejects.toThrow('No');
    expect(lines.join('')).toContain('APICallError');
    expect(lines.join('')).not.toContain('my address');
    // Code that looks for it still finds it.
    expect(error.requestBodyValues).toStrictEqual(request.requestBodyValues);
  });
});
