import type { Rated } from '@lyen/core';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { describe, expect, test } from 'vitest';
import { otel } from '#src/index';
import type { OtelOptions } from '#src/index';

const rated: Rated = {
  name: 'answers',
  run: 'one',
  message: 'm',
  score: 0,
  comment: 'Ask ada@x.io',
  by: 'ada',
};
const base = {
  'gen_ai.evaluation.name': 'answers',
  'gen_ai.evaluation.score.value': 0,
  'lyen.run': 'one',
  'lyen.message': 'm',
};

function sent(opts: OtelOptions, item: Rated): readonly { name: string; attributes: object }[] {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
  otel({ tracer: provider.getTracer('test'), ...opts }).rate?.(item);
  return exporter.getFinishedSpans().map(({ name, attributes }) => ({ name, attributes }));
}

function hide(text: string): string {
  return text.replaceAll(/\S+@\S+/gu, '***');
}

function broken(): string {
  throw new Error('No');
}

describe('feedback', () => {
  test('is a span, without the comment and the person', () => {
    expect(sent({}, rated)).toStrictEqual([{ name: 'feedback answers', attributes: base }]);
  });

  test('has the cleaned comment and the person if asked for', () => {
    expect(sent({ content: hide, owner: true }, rated)[0]?.attributes).toStrictEqual({
      ...base,
      'gen_ai.evaluation.explanation': 'Ask ***',
      'user.id': 'ada',
    });
    expect(sent({ content: broken }, rated)[0]?.attributes).toStrictEqual({
      ...base,
      'lyen.content': 'failed',
    });
  });

  test('scores are counted by name, and a comment alone is not', async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter });
    const provider = new MeterProvider({ readers: [reader] });
    const trace = otel({ meter: provider.getMeter('test') });
    trace.rate?.(rated);
    trace.rate?.({ name: 'answers', run: 'two', score: 1 });
    trace.rate?.({ name: 'answers', run: 'two', comment: 'Good' });
    await reader.forceFlush();
    const points = exporter
      .getMetrics()
      .flatMap(({ scopeMetrics }) => scopeMetrics.flatMap((scope) => scope.metrics))
      .flatMap(({ descriptor, dataPoints }) =>
        dataPoints.map(({ attributes, value }) => ({ name: descriptor.name, attributes, value })),
      );

    expect(points).toMatchObject([{ name: 'lyen.feedback', value: { count: 2, sum: 1 } }]);
    expect(points[0]?.attributes).toStrictEqual({ 'gen_ai.evaluation.name': 'answers' });

    await provider.shutdown();
  });
});
