import { APICallError } from '@ai-sdk/provider';
import { ContextError, createKit } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { adapt } from '#src/index';
import { fake, finish } from '#test/fake';

const { agent, start, tool } = createKit();
const log = pino({ enabled: false });
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: 'Be brief.' };

function rejected(
  message: string,
  more: { statusCode?: number; responseBody?: string } = {},
): Error {
  return new APICallError({
    message,
    url: 'https://a.test',
    requestBodyValues: { prompt: 'prompt is too long' },
    statusCode: 400,
    ...more,
  });
}

async function failure(thrown: unknown): Promise<unknown> {
  const { source, doStream } = fake();
  doStream.mockRejectedValue(thrown);
  const chat = agent({ ...about, model: adapt(source) });
  const [res] = await Promise.allSettled([start({ agents: { chat }, log }).run('chat', 'Hi')]);
  return 'reason' in res ? res.reason : undefined;
}

describe('a request that is too long', () => {
  test.each([
    'prompt is too long: 208310 tokens > 200000 maximum',
    'input length and `max_tokens` exceed context limit: 190000 + 20000 > 200000',
    "This model's maximum context length is 128000 tokens. However, your messages have 130000.",
    'Your input exceeds the context window of this model. Please adjust your input.',
    "This model's maximum prompt length is 131072 but the request contains 140000 tokens.",
    'The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).',
    'Input is too long for requested model.',
    'too many tokens: size limit exceeded by 100 tokens',
    'the request exceeds the available context size. try increasing the context size',
  ])('is told as one: %s', async (message) => {
    const error = rejected(message);
    const wrapped = new Error('Gateway', { cause: error });

    await expect(failure(error)).resolves.toMatchObject({
      name: 'ContextError',
      model: 'fake/one',
      cause: error,
    });
    await expect(failure(wrapped)).resolves.toBeInstanceOf(ContextError);
  });

  test('is found by the code in the body, or in an error that comes in the stream', async () => {
    const responseBody = '{"error":{"code":"context_length_exceeded"}}';
    const inside = { type: 'error', error: { code: 'context_length_exceeded', message: 'No' } };
    const { source } = fake([{ type: 'error', error: inside }]);
    const chat = agent({ ...about, model: adapt(source) });

    await expect(failure(rejected('Bad Request', { responseBody }))).resolves.toBeInstanceOf(
      ContextError,
    );
    await expect(start({ agents: { chat }, log }).run('chat', 'Hi')).rejects.toThrow(ContextError);
  });

  test('is not mistaken for a limit per minute, or for what the request says', async () => {
    const busy = rejected('Too large: maximum context length per minute', { statusCode: 429 });
    const other = rejected('Invalid key');

    await expect(failure(busy)).resolves.toBe(busy);
    await expect(failure(other)).resolves.toBe(other);
  });

  test('an agent shortens it and asks again', async () => {
    const call = { type: 'tool-call', toolName: 'load', input: '"a"' } as const;
    const { source, doStream } = fake([{ ...call, toolCallId: 'c1' }, finish('tool-calls')]);
    doStream.mockResolvedValueOnce({
      stream: ReadableStream.from([{ ...call, toolCallId: 'c2' }, finish('tool-calls')]),
    });
    doStream.mockRejectedValueOnce(rejected('prompt is too long: 9 tokens > 8 maximum'));
    doStream.mockResolvedValueOnce({
      stream: ReadableStream.from([
        { type: 'text-delta' as const, id: 't', delta: 'Done' },
        finish('stop'),
      ]),
    });
    const load = tool({
      ...about,
      id: 'load',
      input: z.string(),
      needs: [],
      run: async () => 'x'.repeat(5000),
    });
    const chat = agent({ ...about, model: adapt(source), tools: { load }, compact: true });
    const res = await start({ agents: { chat }, log }).run('chat', 'Hi');
    const sent = JSON.stringify(doStream.mock.calls[3]?.[0].prompt);

    expect(res).toMatchObject({ text: 'Done', steps: 3 });
    expect(sent).toContain('Shortened to save space');
    expect(sent).toContain('x'.repeat(5000));
  });
});
