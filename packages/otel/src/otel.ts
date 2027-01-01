import { SpanKind, SpanStatusCode, context, trace } from '@opentelemetry/api';
import type { Attributes, Meter, Tracer as Otel, Span as OtelSpan } from '@opentelemetry/api';
import type { Rated, Span, Tracer } from '@lyen/core';
import { explained, given, isdata, returned, write } from '#src/content';
import type { Clean, Kind } from '#src/content';
import { measure } from '#src/measure';

/** What {@link otel} takes. */
export type OtelOptions = {
  /** Creates the spans. The one of the global provider by default. */
  readonly tracer?: Otel;
  /** Counts durations, tokens and cost. The one of the global provider by default. */
  readonly meter?: Meter;
  /**
   * Sends prompts, answers, comments, and what tools get and return. Off by default, because they can hold
   * personal data. A function changes every text in them first, and the texts of errors. If it
   * throws, nothing of them is sent. Files are only named.
   */
  readonly content?: boolean | ((text: string) => string);
  /** Sends the `thread` and `user` of a prompt, and who gave feedback. Off by default. */
  readonly owner?: boolean;
};

type Data = Readonly<Record<string, unknown>>;

// The names that OpenTelemetry gives to what models and agents do.
const names: Readonly<Record<string, string>> = {
  input: 'gen_ai.usage.input_tokens',
  output: 'gen_ai.usage.output_tokens',
  cached: 'gen_ai.usage.cache_read.input_tokens',
  written: 'gen_ai.usage.cache_creation.input_tokens',
};

const titles = { model: 'chat', agent: 'invoke_agent', tool: 'execute_tool' } as const;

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

function about(name: string, kind: Kind): Attributes {
  if (kind === 'model') {
    return { 'gen_ai.operation.name': titles.model, 'gen_ai.request.model': name };
  }
  return kind === 'agent'
    ? { 'gen_ai.operation.name': titles.agent, 'gen_ai.agent.name': name }
    : { 'gen_ai.operation.name': titles.tool, 'gen_ai.tool.name': name };
}

function talker(kind: Kind, input: unknown): Attributes {
  const { thread, user } = kind === 'agent' && isdata(input) ? input : {};
  return {
    ...(typeof thread === 'string' && { 'gen_ai.conversation.id': thread }),
    ...(typeof user === 'string' && { 'user.id': user }),
  };
}

function opinion(
  { message, comment, by }: Rated,
  clean: Clean | undefined,
  owner: boolean,
): Attributes {
  return {
    ...(message !== undefined && { 'lyen.message': message }),
    ...(clean && comment !== undefined && explained(comment, clean)),
    ...(owner && by !== undefined && { 'user.id': by }),
  };
}

function same(text: string): string {
  return text;
}

// An error with cleaned texts. One that cannot be cleaned only keeps its name.
function cleaned(error: Error, clean: Clean): Error {
  const res = new Error('The error could not be cleaned');
  res.name = error.name;
  res.stack = '';
  try {
    const [message, stack] = [clean(error.message), clean(error.stack ?? '')];
    return Object.assign(res, { message, stack });
  } catch {
    return res;
  }
}

/**
 * Sends a span for every tool, agent, workflow and model call to
 * OpenTelemetry, and metrics of how long they take, how many tokens they use and
 * what they cost. Spans belong to the span that is active when a run starts, such
 * as that of a web request, and spans of other libraries belong to them. It
 * sends no inputs, messages or results unless you set `content`, but an error is
 * sent with its text.
 *
 * Pass it to `createFeedback` of `@lyen/evals` too, and what users say is sent as
 * well. A comment needs `content`, and who wrote it needs `owner`.
 *
 * Set up the OpenTelemetry SDK first. Without it, nothing is sent.
 *
 * @param opts - Which tracer and meter to use, and what to send.
 * @returns A tracer for `start`.
 *
 * @example
 * ```ts
 * const app = start({ agents: { chat }, trace: otel(), log });
 *
 * const hide = (text: string) => text.replaceAll(/\S+@\S+/gu, "[mail]");
 * const open = start({ agents: { chat }, trace: otel({ content: hide }), log });
 * ```
 */
export function otel(opts: OtelOptions = {}): Tracer {
  const { content = false, owner = false } = opts;
  const clean = typeof content === 'function' ? content : same;
  const spans = new WeakMap<Span, OtelSpan>();
  const metrics = measure(opts.meter);
  const tracer: Tracer = {
    start: ({ name, kind, input, run, parent, data, tags = {} }) => {
      const { tracer: from = trace.getTracer('@lyen/otel') } = opts;
      const done = metrics.begin(about(name, kind));
      const above = parent && spans.get(parent);
      const outer = above ? trace.setSpan(context.active(), above) : context.active();
      const own = from.startSpan(
        `${titles[kind]} ${name}`,
        {
          kind: kind === 'model' ? SpanKind.CLIENT : SpanKind.INTERNAL,
          attributes: {
            ...about(name, kind),
            'lyen.run': run,
            ...Object.fromEntries(
              Object.entries(tags).map(([key, value]) => [`lyen.tag.${key}`, value]),
            ),
            ...attributes(data),
            ...(owner && talker(kind, input)),
            ...(content !== false && write(given(kind, input), clean)),
          },
        },
        outer,
      );
      const span: Span = {
        end: (more, output) => {
          own.setAttributes(attributes(more ?? {}));
          done(more ?? {});
          if (content !== false) {
            own.setAttributes(write(returned(kind, output, more?.reason), clean));
          }
          own.end();
        },
        fail: (error) => {
          const err = cleaned(error instanceof Error ? error : new Error(String(error)), clean);
          own.recordException(err);
          own.setAttribute('error.type', err.name);
          done({}, err.name);
          own.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
          own.end();
        },
        within: async (work) => context.with(trace.setSpan(outer, own), work),
      };
      spans.set(span, own);
      return span;
    },
    rate: (rated) => {
      const { tracer: from = trace.getTracer('@lyen/otel') } = opts;
      const { name, run, score } = rated;
      const label = { 'gen_ai.evaluation.name': name };
      const attrs = {
        ...label,
        'lyen.run': run,
        ...(score !== undefined && { 'gen_ai.evaluation.score.value': score }),
        ...opinion(rated, content === false ? undefined : clean, owner),
      };
      from.startSpan(`feedback ${name}`, { attributes: attrs }).end();
      if (score !== undefined) {
        metrics.rate(score, label);
      }
    },
  };
  return tracer;
}
