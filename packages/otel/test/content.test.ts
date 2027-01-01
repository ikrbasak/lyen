import { attach, createKit, mockModel } from '@lyen/core';
import type { HostedTool, Logger, Model, ModelPart, Tracer } from '@lyen/core';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { otel } from '#src/index';
import type { OtelOptions } from '#src/index';

const log: Logger = pino({ enabled: false });

type Traces = { readonly trace: Tracer; readonly spans: () => readonly ReadableSpan[] };

function record(opts: OtelOptions): Traces {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
  });
  return {
    trace: otel({ tracer: provider.getTracer('test'), ...opts }),
    spans: () => exporter.getFinishedSpans(),
  };
}

function hide(text: string): string {
  return text.replaceAll(/\S+@\S+/gu, '***');
}

const { tool, agent, start } = createKit();
const find = tool({
  id: 'find',
  name: 'Find',
  description: 'Finds an order',
  input: z.object({ mail: z.string() }),
  needs: [],
  run: async ({ input }) => ({ order: 7, mail: input.mail }),
});

const file = { type: 'file', data: 'c2VjcmV0', media: 'image/png', name: 'me.png' } as const;
const input = {
  messages: [{ role: 'user', content: [{ type: 'text', text: 'I am zoe@x.io' }, file] }],
  thread: 'one',
  // Not a word of only hex digits, because the random ids in a trace can have those.
  user: 'zoe',
} as const;

// Runs an agent that calls one tool.
async function traced(opts: OtelOptions): Promise<readonly ReadableSpan[]> {
  const chat = agent({
    id: 'chat',
    name: 'Chat',
    description: 'Chats',
    instructions: 'Help.',
    model: mockModel([[{ name: 'find', input: { mail: 'zoe@x.io' } }], 'Sent to zoe@x.io']),
    tools: { find },
  });
  const { trace, spans } = record(opts);
  const app = start({ agents: { chat }, trace, log });
  await app.run('chat', input);
  return spans();
}

function parsed(value: unknown): unknown {
  return JSON.parse(String(value));
}

describe('content in traces', () => {
  test('is left out unless asked for, and so is who talks', async () => {
    const list = await traced({});
    const text = JSON.stringify(list.map((span) => span.attributes));

    expect(text).not.toMatch(/zoe|Help|gen_ai\.(?:input|output|conversation|tool\.call)/u);
  });

  test('has the prompts, answers and calls in the form of OpenTelemetry', async () => {
    const [ask, call, answer, whole] = await traced({ content: true });
    const user = {
      role: 'user',
      parts: [
        { type: 'text', content: 'I am zoe@x.io' },
        { type: 'file', mime_type: 'image/png', name: 'me.png' },
      ],
    };
    const asked = {
      type: 'tool_call',
      id: '1-0',
      name: 'find',
      arguments: { mail: 'zoe@x.io' },
    };

    expect(ask?.attributes['gen_ai.system_instructions']).toBe(
      '[{"type":"text","content":"Help."}]',
    );
    expect(parsed(ask?.attributes['gen_ai.input.messages'])).toStrictEqual([user]);
    expect(parsed(ask?.attributes['gen_ai.output.messages'])).toStrictEqual([
      { role: 'assistant', parts: [asked], finish_reason: 'tool_call' },
    ]);
    expect(parsed(call?.attributes['gen_ai.tool.call.arguments'])).toStrictEqual({
      mail: 'zoe@x.io',
    });
    expect(parsed(call?.attributes['gen_ai.tool.call.result'])).toStrictEqual({
      order: 7,
      mail: 'zoe@x.io',
    });
    expect(parsed(answer?.attributes['gen_ai.input.messages'])).toStrictEqual([
      user,
      { role: 'assistant', parts: [asked] },
      {
        role: 'tool',
        parts: [
          { type: 'tool_call_response', id: '1-0', response: { order: 7, mail: 'zoe@x.io' } },
        ],
      },
    ]);
    expect(parsed(whole?.attributes['gen_ai.input.messages'])).toStrictEqual([user]);
    expect(parsed(whole?.attributes['gen_ai.output.messages'])).toStrictEqual([
      {
        role: 'assistant',
        parts: [{ type: 'text', content: 'Sent to zoe@x.io' }],
        finish_reason: 'stop',
      },
    ]);
  });

  test('names the files in results without their data', async () => {
    const photo = tool({
      id: 'photo',
      name: 'Photo',
      description: 'Takes a photo',
      input: z.string(),
      needs: [],
      run: async () => ({ text: 'A cat', content: [file] }),
      show: ({ text, content }) => attach(text, content),
    });
    const model = mockModel([[{ name: 'photo', input: 'cat' }], 'Done']);
    const about = { id: 'chat', name: 'Chat', description: 'Chats', instructions: 'Help.' };
    const { trace, spans } = record({ content: true });
    const app = start({
      agents: { chat: agent({ ...about, model, tools: { photo } }) },
      trace,
      log,
    });
    await app.run('chat', 'Go');
    const [, call, answer] = spans();
    const messages = parsed(answer?.attributes['gen_ai.input.messages']);

    expect(parsed(call?.attributes['gen_ai.tool.call.result'])).toStrictEqual({
      text: 'A cat',
      content: [{ type: 'file', media: 'image/png', name: 'me.png' }],
    });
    expect(messages).toMatchObject([
      {},
      {},
      { parts: [{ response: 'A cat', files: [{ mime_type: 'image/png', name: 'me.png' }] }] },
    ]);
    expect(JSON.stringify(spans().map((span) => span.attributes))).not.toContain('c2VjcmV0');
  });

  test('is cleaned wherever a text is, also in errors', async () => {
    const list = await traced({ content: hide });
    const text = JSON.stringify(list.map((span) => span.attributes));

    expect(text).toContain('***');
    expect(text).not.toContain('zoe@x.io');

    const lose = tool({
      id: 'lose',
      name: 'Lose',
      description: 'Fails',
      input: z.string(),
      needs: [],
      run: async ({ input: mail }): Promise<string> => {
        throw new Error(`No order of ${mail}`);
      },
    });
    const { trace, spans } = record({ content: hide });
    const app = start({ tools: { lose }, trace, log });

    await expect(app.run('lose', 'zoe@x.io')).rejects.toThrow('zoe@x.io');

    const [span] = spans();

    expect(span?.status.message).toBe('No order of ***');
    expect(JSON.stringify([span?.events, span?.attributes])).not.toContain('zoe@x.io');
  });

  test('that cannot be cleaned or written is left out, and the run goes on', async () => {
    const list = await traced({
      content: () => {
        throw new Error('broken');
      },
    });

    expect(list).toHaveLength(4);
    expect(list[1]?.attributes).toMatchObject({ 'lyen.content': 'failed' });
    expect(JSON.stringify(list.map((span) => span.attributes))).not.toContain('zoe');

    const count = tool({
      id: 'count',
      name: 'Count',
      description: 'Counts',
      input: z.bigint(),
      needs: [],
      run: async ({ input: number }) => number,
    });
    const { trace, spans } = record({ content: true });
    const app = start({ tools: { count }, trace, log });

    await expect(app.run('count', 5n)).resolves.toBe(5n);
    expect(spans()[0]?.attributes['lyen.content']).toBe('failed');
  });

  test('can name the conversation and the user', async () => {
    const list = await traced({ owner: true });
    const [ask] = list;
    const whole = list.at(-1);

    expect(whole?.name).toBe('invoke_agent chat');
    expect(whole?.attributes).toMatchObject({
      'gen_ai.agent.name': 'chat',
      'gen_ai.conversation.id': 'one',
      'user.id': 'zoe',
    });
    expect(ask?.attributes['gen_ai.input.messages']).toBeUndefined();
  });

  test('has what a tool of the provider found and its sources, but no files or encoded data', async () => {
    const { trace, spans } = record({ content: true });
    const blob = 'x'.repeat(5000);
    const web: HostedTool = { kind: 'acme.search', args: {}, providers: ['acme'] };
    const own = { id: 's1', name: 'web', by: 'acme' } as const;
    const data = [{ title: 'A page', secret: blob }];
    const parts: readonly ModelPart[] = [
      { type: 'call', ...own, input: { query: 'May' } },
      { type: 'result', ...own, data, failed: false, meta: { blob } },
      { type: 'source', id: '1', title: 'A', url: 'https://a.test', meta: { blob } },
      { type: 'file', data: blob, media: 'image/png' },
      { type: 'finish', reason: 'stop', usage: { input: 1, output: 1, cached: 0 } },
    ];
    const model: Model = {
      id: 'acme',
      async *stream(): AsyncGenerator<ModelPart> {
        yield* parts;
      },
    };
    const about = { id: 'chat', name: 'Chat', description: 'Chats', instructions: '' };
    const chat = agent({ ...about, model, hosted: { web } });
    await start({ agents: { chat }, trace, log }).run('chat', 'Hi');
    const [answer] = spans();

    expect(answer?.attributes['lyen.hosted']).toBe(1);
    expect(parsed(answer?.attributes['gen_ai.output.messages'])).toStrictEqual([
      {
        role: 'assistant',
        finish_reason: 'stop',
        parts: [
          { type: 'tool_call', id: 's1', name: 'web', arguments: { query: 'May' } },
          {
            type: 'tool_call_response',
            id: 's1',
            response: [{ title: 'A page', secret: '[5000 characters]' }],
          },
          { type: 'source', id: '1', title: 'A', uri: 'https://a.test' },
          { type: 'file', mime_type: 'image/png' },
        ],
      },
    ]);
  });
});
