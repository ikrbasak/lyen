import type { Event } from '#src/run/scope';

/**
 * A run in progress. Read its events once with `for await`, and get what the
 * tool returned from `result`, which rejects if the run fails or pauses. The
 * loop then ends without throwing.
 *
 * @example
 * ```ts
 * const stream = app.stream("chat", "Hi");
 * for await (const text of stream.text()) process.stdout.write(text);
 * const data = await stream.result;
 * ```
 */
export interface Stream<TData> extends AsyncIterable<Event> {
  /** The id of the run. */
  readonly id: string;
  /** What the tool returns. */
  readonly result: Promise<TData>;
  /** Only the text that the tool itself writes, without nested tools. */
  text(): AsyncIterable<string>;
}

export interface Feed {
  readonly events: AsyncIterable<Event>;
  readonly push: (event: Event) => void;
  readonly close: () => void;
}

export function feed(): Feed {
  const state = { items: [] as Event[], open: true, wake: Promise.withResolvers<boolean>() };
  async function* read(): AsyncGenerator<Event> {
    while (state.open || state.items.length > 0) {
      if (state.items.length === 0) {
        await state.wake.promise;
      }
      state.wake = Promise.withResolvers();
      // Taking the whole batch keeps a fast producer from shifting one by one.
      const batch = state.items;
      state.items = [];
      yield* batch;
    }
  }
  const res: Feed = {
    events: { [Symbol.asyncIterator]: read },
    push: (event) => {
      state.items.push(event);
      state.wake.resolve(true);
    },
    close: () => {
      state.open = false;
      state.wake.resolve(true);
    },
  };
  return res;
}

export async function* texts(events: AsyncIterable<Event>): AsyncGenerator<string> {
  for await (const event of events) {
    if (event.type === 'text' && event.path.length === 1) {
      yield event.text;
    }
  }
}
