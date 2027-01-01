import type { Event, Stream } from '@lyen/core';

/** What a run of an agent returns. */
export type Answer = { readonly text: string };

/** A run of an agent: a stream, or a promise such as that of `app.resume`. */
export type Running<TData extends Answer> = Live<TData> | Promise<TData>;

/** What is needed of a stream. */
export type Live<TData> = Pick<Stream<TData>, 'id' | 'result'> & AsyncIterable<Event>;

export function isstream<TData extends Answer>(
  from: Running<TData> | AsyncIterable<string>,
): from is Live<TData> {
  return 'result' in from;
}

// Reads what the agent of a run writes, and `undefined` where another text begins or a tool starts.
export async function* written(run: Running<Answer>): AsyncGenerator<string | undefined> {
  if (!isstream(run)) {
    const { text } = await run;
    yield text;
    return;
  }
  let message = '';
  for await (const event of run) {
    if (event.type === 'text' && event.path.length === 1) {
      if (event.message !== message) {
        yield;
      }
      ({ message } = event);
      yield event.text;
    } else if (event.type === 'start') {
      // What it said before is not held back until the tool is done.
      yield;
    }
  }
}
