import type { ModelRequest } from '#src/agent/model';

/** Labels of a run, by name. */
export type Tags = Readonly<Record<string, string>>;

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

/** What a person said about a run. A `comment` can hold personal data, and so can `by`. */
export type Rated = {
  /** The id of the feedback that it belongs to. */
  readonly name: string;
  /** The id of the run. */
  readonly run: string;
  /** The id of one answer of the run. */
  readonly message?: string;
  /** From 0 to 1. */
  readonly score?: number;
  readonly comment?: string;
  /** Who said it. */
  readonly by?: string;
};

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
      /** The labels of the run. Every span of it gets them. */
      readonly tags?: Tags | undefined;
    },
  ): Span;
  /** Hears of the feedback on a run, usually long after the run. */
  rate?(rated: Rated): void;
};
