import { SuspendedError, createKit, mockModel, priced } from '@lyen/core';
import type { Logger } from '@lyen/core';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { otel } from '#src/index';

const log: Logger = pino({ enabled: false });
const { tool, agent, start } = createKit();

const find = tool({
  id: 'find',
  name: 'Find',
  description: 'Finds an order',
  input: z.string(),
  needs: [],
  approve: ({ input }) => input === 'secret',
  run: async ({ input }): Promise<string> => {
    if (input === 'none') {
      throw new RangeError('No such order');
    }
    return input;
  },
});

describe('metrics', () => {
  test('durations, tokens and cost are counted by name, and a pause is not', async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter });
    const provider = new MeterProvider({ readers: [reader] });
    const chat = agent({
      id: 'chat',
      name: 'Chat',
      description: 'Chats',
      instructions: 'Help.',
      model: priced(mockModel([[{ name: 'find', input: 'a' }], 'Done']), {
        input: 100_000,
        output: 200_000,
      }),
      tools: { find },
    });
    const app = start({
      agents: { chat },
      tools: { find },
      trace: otel({ meter: provider.getMeter('test') }),
      log,
    });
    await app.run('chat', 'Hi');

    await expect(app.run('find', 'none')).rejects.toThrow('No such order');
    await expect(app.run('find', 'secret')).rejects.toThrow(SuspendedError);

    await reader.forceFlush();
    const all = exporter
      .getMetrics()
      .flatMap(({ scopeMetrics }) => scopeMetrics.flatMap((scope) => scope.metrics))
      .flatMap(({ descriptor, dataPoints }) =>
        dataPoints.map(({ attributes, value }) => ({ name: descriptor.name, attributes, value })),
      );
    const model = { 'gen_ai.operation.name': 'chat', 'gen_ai.request.model': 'mock' };
    const call = { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': 'find' };
    const duration = 'gen_ai.client.operation.duration';
    const tokens = 'gen_ai.client.token.usage';

    expect(all).toHaveLength(7);
    expect(all).toMatchObject([
      { name: duration, attributes: model, value: { count: 2 } },
      { name: duration, attributes: call, value: { count: 1 } },
      { name: duration, attributes: { 'gen_ai.agent.name': 'chat' }, value: { count: 1 } },
      { name: duration, attributes: { ...call, 'error.type': 'RangeError' }, value: { count: 1 } },
      { name: tokens, attributes: { ...model, 'gen_ai.token.type': 'input' }, value: { sum: 20 } },
      { name: tokens, attributes: { ...model, 'gen_ai.token.type': 'output' }, value: { sum: 10 } },
      { name: 'lyen.cost', attributes: model, value: 4 },
    ]);

    await provider.shutdown();
  });
});
