import type { ModelRequest } from '#src/agent/model';

/** A timed piece of work. Exactly one of `end` and `fail` is called. */
export type Span = {
  /**
   * Ends the span. `data` holds results such as token counts, and `output` what was returned: for a
   * model its `Message`, and for an agent its `Reply`. A paused run has no output.
   */
  end(data?: Readonly<Record<string, unknown>>, output?: unknown): void;
  /** Ends the span with the error that stopped it. */
  fail(error: unknown): void;
  /** Does the work inside the span, so that spans of other libraries, such as a database client, belong to it. */
  within?<TData>(work: () => Promise<TData>): Promise<TData>;
};

export async function within<TData>(
  span: Span | undefined,
  work: () => Promise<TData>,
): Promise<TData> {
  return span?.within ? span.within(work) : work();
}

/**
 * What a span is about. `input` can hold personal data, so a tracer should send
 * it only if it was asked to.
 */
export type Traced =
  | {
      readonly kind: 'tool' | 'agent';
      /** What it was given, not checked yet. */
      readonly input: unknown;
    }
  | { readonly kind: 'model'; readonly input: ModelRequest };

/**
 * Receives a span for every tool, agent, workflow and model call.
 *
 * @example
 * ```ts
 * const trace: Tracer = {
 *   start: ({ name }) => ({ end: () => console.log(name), fail: console.error }),
 * };
 * ```
 */
export type Tracer = {
  start(
    opts: Traced & {
      readonly name: string;
      /** The id of the run that the span belongs to. */
      readonly run: string;
      readonly parent: Span | undefined;
      readonly data: Readonly<Record<string, unknown>>;
    },
  ): Span;
};
