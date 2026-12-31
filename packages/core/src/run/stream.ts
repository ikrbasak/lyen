import { draft } from '#src/run/draft';
import type { Drafted } from '#src/run/draft';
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
export type Stream<TData> = {
  /** The id of the run. */
  readonly id: string;
  /** What the tool returns. */
  readonly result: Promise<TData>;
  /** Only the text that the tool itself writes, without nested tools. */
  text(): AsyncIterable<string>;
  /**
   * The structured answer of an agent while it is written, each time with more
   * of it. Wait for `result` to get the whole answer, checked by its schema.
   *
   * @example
   * ```ts
   * for await (const draft of stream.drafts()) show(draft.title ?? "…");
   * ```
   */
  drafts(): AsyncIterable<Drafted<TData>>;
} & AsyncIterable<Event>;

export type Feed = {
  readonly events: AsyncIterable<Event>;
  readonly push: (event: Event) => void;
  readonly close: () => void;
};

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

export async function* drafts(events: AsyncIterable<Event>): AsyncGenerator {
  const now = { message: '', text: '', last: '' };
  for await (const event of events) {
    if (event.type === 'text' && event.path.length === 1) {
      const { message, text } = event;
      // Each message is a new try, for example after an invalid answer.
      Object.assign(now, { message, text: message === now.message ? now.text + text : text });
      const value = draft(now.text);
      const json = JSON.stringify(value);
      if (value !== undefined && json !== now.last) {
        now.last = json;
        yield value;
      }
    }
  }
}

// Ends the events with the run, however that ends.
export function createStream(
  id: string,
  events: AsyncIterable<Event>,
  work: Promise<unknown>,
  close: () => void,
): Stream<unknown> {
  async function pipe(): Promise<unknown> {
    try {
      return await work;
    } finally {
      close();
    }
  }
  const result = pipe();
  // A caller may only read the events, so an unread failure is not a crash.
  void Promise.allSettled([result]);
  return {
    id,
    result,
    text: () => texts(events),
    drafts: () => drafts(events),
    [Symbol.asyncIterator]: () => events[Symbol.asyncIterator](),
  };
}
