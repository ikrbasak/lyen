import { metrics } from '@opentelemetry/api';
import type { Attributes, Counter, Histogram, Meter } from '@opentelemetry/api';

// OpenTelemetry recommends these buckets: each is some times as large as the one before.
const cfg = {
  buckets: 14,
  seconds: { first: 0.01, times: 2 },
  tokens: { first: 1, times: 4 },
  second: 1000,
} as const;

function buckets({ first, times }: { readonly first: number; readonly times: number }): number[] {
  return Array.from({ length: cfg.buckets }, (_item, at) => first * times ** at);
}

type Meters = {
  readonly duration: Histogram;
  readonly tokens: Histogram;
  readonly cost: Counter;
};

type Data = Readonly<Record<string, unknown>>;

/** Called once, when the work is done. */
type Done = (data: Data, error?: string) => void;

function create(meter: Meter): Meters {
  return {
    duration: meter.createHistogram('gen_ai.client.operation.duration', {
      description: 'How long a call of a model, agent or tool takes',
      unit: 's',
      advice: { explicitBucketBoundaries: buckets(cfg.seconds) },
    }),
    tokens: meter.createHistogram('gen_ai.client.token.usage', {
      description: 'How many tokens a call of a model uses',
      unit: '{token}',
      advice: { explicitBucketBoundaries: buckets(cfg.tokens) },
    }),
    cost: meter.createCounter('lyen.cost', { description: 'What the calls of models cost' }),
  };
}

/**
 * Prepares the metrics. They hold only names, and no ids of runs or people,
 * because each new value would be a series of its own.
 *
 * @param own - The meter to use, or else the global one.
 * @returns A function to call when work starts, which returns one for its end.
 */
export function measure(own: Meter | undefined): (about: Attributes) => Done {
  const memo: { meters?: Meters } = {};
  return (about) => {
    // Not earlier, because the global one works only after the SDK was set up.
    memo.meters ??= create(own ?? metrics.getMeter('@lyen/otel'));
    const { duration, tokens, cost } = memo.meters;
    const begun = performance.now();
    return (data, error) => {
      // A paused tool has not finished, and starts again later.
      if (data.suspended !== true) {
        const more = error === undefined ? about : { ...about, 'error.type': error };
        duration.record((performance.now() - begun) / cfg.second, more);
      }
      for (const type of ['input', 'output'] as const) {
        const count = data[type];
        if (typeof count === 'number') {
          tokens.record(count, { ...about, 'gen_ai.token.type': type });
        }
      }
      if (typeof data.cost === 'number') {
        cost.add(data.cost, about);
      }
    };
  };
}
