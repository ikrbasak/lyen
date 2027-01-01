import { createFloor } from '#src/call/floor';
import { createStage } from '#src/call/stage';
import type { Call, CallOptions, CallPart } from '#src/call/types';
import type { Answer, Running } from '#src/source';
import type { LiveEvent } from '#src/live';

type Now = {
  /** How many turns of the person are not written down yet. */
  talking: number;
  /** Takes what the session tells. */
  on: (event: LiveEvent) => unknown;
  over?: Promise<void>;
};

/**
 * Lets a person talk with an agent, and interrupt it. Each thing they say starts an ordinary run,
 * whose model is the live one. So tools, guards, approval, limits and memory work as always.
 *
 * Resolves once the model can hear, and rejects if it cannot be reached.
 *
 * @param opts - The live model, and how to answer.
 * @returns The call.
 *
 * @example
 * ```ts
 * const call = await createCall({
 *   live: realtime({ key, model: "gpt-realtime-2.1", voice: "marin" }),
 *   thread: { memory, id: "t1" },
 *   reply: ({ text, voice, signal }) =>
 *     app.stream("chat", { prompt: text, thread: "t1" }, { signal, context: { voice } }),
 * });
 * microphone.on("data", (data) => call.send(data));
 * for await (const part of call) {
 *   if (part.type === "sound") player.add(part.data);
 *   if (part.type === "interrupted") player.clear();
 * }
 * ```
 */
export async function createCall(opts: CallOptions): Promise<Call> {
  const { live, reply, thread, signal = new AbortController().signal } = opts;
  const stage = createStage();
  const early: LiveEvent[] = [];
  const now: Now = { talking: 0, on: (event) => early.push(event) };
  const session = await live.open({
    signal,
    on: (event) => {
      now.on(event);
    },
  });
  const floor = createFloor({ live, thread, session, stage, quiet: () => now.talking === 0 });

  async function shut(...error: readonly [error?: unknown]): Promise<void> {
    session.close();
    await floor.close();
    stage.end(...error);
  }
  async function close(): Promise<void> {
    now.over ??= shut();
    return now.over;
  }
  function said(text: string): void {
    now.talking -= 1;
    if (text === '') {
      floor.flush();
      return;
    }
    stage.tell({ type: 'said', text });
    void floor.next({ start: (turn, all): Running<Answer> => reply({ ...turn, text: all }), text });
  }
  function take(event: LiveEvent): void {
    if (event.type === 'said') {
      said(event.text);
    } else if (event.type === 'closed') {
      now.over ??= shut(event.error);
    } else {
      now.talking += 1;
      // While the agent works in silence, it goes on until it is clear that something was said.
      if (stage.loud()) {
        floor.stop();
      }
    }
  }
  async function* read(): AsyncGenerator<CallPart> {
    try {
      yield* stage.read();
    } finally {
      await close();
    }
  }

  now.on = take;
  for (const event of early) {
    take(event);
  }
  signal.addEventListener(
    'abort',
    () => {
      void close();
    },
    { once: true },
  );
  const call: Call = {
    send: session.send,
    run: async (start, { run } = {}): Promise<void> => floor.next({ start, run }),
    close,
    [Symbol.asyncIterator]: read,
  };
  return call;
}
