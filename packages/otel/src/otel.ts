import { SpanKind, SpanStatusCode, context, trace } from '@opentelemetry/api';
import type { Attributes, Tracer as Otel, Span as OtelSpan } from '@opentelemetry/api';
import type { Span, Tracer } from '@lyen/core';

/** What {@link otel} takes. */
export type OtelOptions = {
  /** Creates the spans. The one of the global provider by default. */
  readonly tracer?: Otel;
};

type Data = Readonly<Record<string, unknown>>;

// The names that OpenTelemetry gives to what models and agents do.
const names: Readonly<Record<string, string>> = {
  input: 'gen_ai.usage.input_tokens',
  output: 'gen_ai.usage.output_tokens',
  cached: 'gen_ai.usage.cache_read.input_tokens',
};

function attributes(data: Data): Attributes {
  const res: Attributes = {};
  for (const [key, value] of Object.entries(data)) {
    if (key === 'reason') {
      res['gen_ai.response.finish_reasons'] = [String(value)];
    } else if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      res[names[key] ?? `lyen.${key}`] = value;
    }
  }
  return res;
}

function about(name: string, kind: 'tool' | 'model'): Attributes {
  return kind === 'model'
    ? { 'gen_ai.operation.name': 'chat', 'gen_ai.request.model': name }
    : { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': name };
}

/**
 * Sends a span for every tool, agent, workflow and model call to
 * OpenTelemetry. They belong to the span that is active when a run starts, such
 * as that of a web request, and spans of other libraries belong to them. It
 * never sends inputs, messages or results, but an error is sent with its text.
 *
 * Set up the OpenTelemetry SDK first. Without it, nothing is sent.
 *
 * @param opts - Which tracer to use.
 * @returns A tracer for `start`.
 *
 * @example
 * ```ts
 * const app = start({ agents: { chat }, trace: otel(), log });
 * ```
 */
export function otel(opts: OtelOptions = {}): Tracer {
  const spans = new WeakMap<Span, OtelSpan>();
  const tracer: Tracer = {
    start: ({ name, kind, run, parent, data }) => {
      const { tracer: from = trace.getTracer('@lyen/otel') } = opts;
      const above = parent && spans.get(parent);
      const outer = above ? trace.setSpan(context.active(), above) : context.active();
      const own = from.startSpan(
        `${kind === 'model' ? 'chat' : 'execute_tool'} ${name}`,
        {
          kind: kind === 'model' ? SpanKind.CLIENT : SpanKind.INTERNAL,
          attributes: { ...about(name, kind), 'lyen.run': run, ...attributes(data) },
        },
        outer,
      );
      const span: Span = {
        end: (more = {}) => {
          own.setAttributes(attributes(more));
          own.end();
        },
        fail: (error) => {
          const err = error instanceof Error ? error : new Error(String(error));
          own.recordException(err);
          own.setAttribute('error.type', err.name);
          own.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
          own.end();
        },
        within: async (work) => context.with(trace.setSpan(outer, own), work),
      };
      spans.set(span, own);
      return span;
    },
  };
  return tracer;
}
