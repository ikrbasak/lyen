import { createKit, mockModel } from '@lyen/core';
import type { Logger } from '@lyen/core';
import { SpanStatusCode, context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { otel } from '#src/index';

const log: Logger = pino({ enabled: false });
const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({
  spanProcessors: [new SimpleSpanProcessor({ exporter })],
});
const tracer = provider.getTracer('test');

type Deps = { db: { query(): Promise<string> } };

const { tool, agent, start } = createKit<Deps>();
const find = tool({
  id: 'find',
  name: 'Find',
  description: 'Finds a secret',
  input: z.string(),
  needs: ['db'],
  run: async ({ deps }) => deps.db.query(),
});

// Traces itself, as an instrumented database client does.
async function query(): Promise<string> {
  tracer.startSpan('query').end();
  return 'classified';
}

describe('traces', () => {
  test('every call is a span in the trace of the caller, also those of libraries', async () => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    const chat = agent({
      id: 'chat',
      name: 'Chat',
      description: 'Chats',
      instructions: 'Help.',
      model: mockModel([[{ name: 'find', input: 'private' }], 'Done']),
      tools: { find },
    });
    const app = start({ agents: { chat }, deps: { db: { query } }, trace: otel({ tracer }), log });
    const request = tracer.startSpan('request');
    await context.with(trace.setSpan(context.active(), request), async () =>
      app.run('chat', 'personal', { id: 'one' }),
    );
    request.end();
    const spans = exporter.getFinishedSpans();
    const ids = new Map(spans.map((span) => [span.spanContext().spanId, span.name]));
    const tree = spans.map((span) => [span.name, ids.get(String(span.parentSpanContext?.spanId))]);

    expect(tree).toStrictEqual([
      ['chat mock', 'invoke_agent chat'],
      ['query', 'execute_tool find'],
      ['execute_tool find', 'invoke_agent chat'],
      ['chat mock', 'invoke_agent chat'],
      ['invoke_agent chat', 'request'],
      ['request', undefined],
    ]);
    expect(spans[0]?.attributes).toStrictEqual({
      'gen_ai.operation.name': 'chat',
      'gen_ai.request.model': 'mock',
      'gen_ai.usage.input_tokens': 10,
      'gen_ai.usage.output_tokens': 5,
      'gen_ai.usage.cache_read.input_tokens': 0,
      'gen_ai.response.finish_reasons': ['calls'],
      'lyen.run': 'one',
      'lyen.messages': 2,
      'lyen.tools': 1,
    });
    expect(JSON.stringify(spans.map((span) => span.attributes))).not.toMatch(
      /private|personal|classified/u,
    );
  });

  test('tags are attributes that cannot replace others', async () => {
    exporter.reset();
    const app = start({
      tools: { find },
      deps: { db: { query } },
      trace: otel({ tracer }),
      log,
    });
    await app.run('find', 'a', { id: 'two', tags: { plan: 'free', run: 'x' } });
    const span = exporter.getFinishedSpans().find(({ name }) => name === 'execute_tool find');

    expect(span?.attributes).toMatchObject({
      'lyen.tag.plan': 'free',
      'lyen.tag.run': 'x',
      'lyen.run': 'two',
    });
  });

  test('a failure is an error on the span', async () => {
    exporter.reset();
    const db = {
      query: async (): Promise<string> => {
        throw new TypeError('offline');
      },
    };
    const app = start({ tools: { find }, deps: { db }, trace: otel({ tracer }), log });

    await expect(app.run('find', 'a')).rejects.toThrow('offline');

    const [span] = exporter.getFinishedSpans();

    expect(span?.status).toStrictEqual({ code: SpanStatusCode.ERROR, message: 'offline' });
    expect(span?.attributes['error.type']).toBe('TypeError');
    expect(span?.events).toHaveLength(1);
  });

  test('without an SDK, nothing happens', async () => {
    const app = start({ tools: { find }, deps: { db: { query } }, trace: otel(), log });

    await expect(app.run('find', 'a')).resolves.toBe('classified');
  });
});
