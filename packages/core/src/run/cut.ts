/**
 * Abort a run with this if the person has not got all of the answer, for example because they
 * interrupted the voice that read it out. The run rejects with it, as with any other reason. But an
 * agent with a memory first keeps the turn in the conversation: what was asked, what its tools have
 * done, and of its answers only `text`. What it wrote before a pause counts as told.
 *
 * Only the agent that was run does that, not one inside of another tool.
 *
 * @example
 * ```ts
 * const stop = new AbortController();
 * const stream = app.stream("chat", { prompt, thread }, { signal: stop.signal });
 * // All that was read out so far, word for word as it was streamed.
 * stop.abort(new CutError("It is sunny in Rome."));
 * ```
 */
export class CutError extends Error {
  override readonly name = 'CutError';
  /** What the person got of all answers since the run began or went on. */
  readonly text: string;

  constructor(text: string) {
    super('The person did not want to get the rest of the answer');
    this.text = text;
  }
}
