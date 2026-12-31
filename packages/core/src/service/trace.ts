/** A timed piece of work. Exactly one of `end` and `fail` is called. */
export type Span = {
  /** Ends the span. `data` holds results such as token counts. */
  end(data?: Readonly<Record<string, unknown>>): void;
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
  start(opts: {
    name: string;
    kind: 'tool' | 'model';
    /** The id of the run that the span belongs to. */
    run: string;
    parent: Span | undefined;
    data: Readonly<Record<string, unknown>>;
  }): Span;
};
