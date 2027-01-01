import { book, put as change, isbook } from '#src/run/book';
import { SuspendedError } from '#src/run/error';
import { item } from '#src/run/item';
import { details, wait } from '#src/run/scope';
import type { Context, Scope } from '#src/run/scope';
import { collect, forget } from '#src/run/topic';
import type { Topic, WaitOptions } from '#src/run/topic';
import { parse } from '#src/tool/schema';
import type { Schema } from '#src/tool/schema';

// Each `ask`, `step` and `sleep` leaves one entry, in the order they were called.
type Done<TData> = {
  readonly value: TData;
};

// Does not look for `value`, because JSON drops it when it is `undefined`.

function isdone<TData>(part: unknown): part is Done<TData> {
  return typeof part === 'object' && part !== null;
}

// A sleep keeps when it ends, so a run that is cut off waits only for what is left.
function isnap(part: unknown): part is { readonly until: number } {
  return typeof part === 'object' && part !== null && 'until' in part;
}

// A wait for an event that has not ended.
type Open = { readonly token: string; readonly until?: number | undefined };

function isopen(part: unknown): part is Open {
  return typeof part === 'object' && part !== null && 'token' in part;
}

function saved({ state, answer }: Scope): unknown[] {
  const old: readonly unknown[] = Array.isArray(state) ? state : [];
  // One that is still empty becomes a book with its first entry, since most tools have none.
  const done = old.length > 0 || answer ? book([...old], old) : [];
  if (answer) {
    change(done, done.length, item({ value: answer.value }));
  }
  return done;
}

// How often a run that no worker runs looks for its event.
const pause = 1000;

function begin(timeout: number | undefined): Open {
  const until = timeout === undefined ? undefined : Date.now() + timeout;
  return { token: crypto.randomUUID(), until };
}

type Slot = {
  readonly old: unknown;
  /** The progress of the whole tool. */
  readonly state: unknown;
  readonly set: (part: unknown) => Promise<void>;
};

async function event(
  scope: Scope,
  { old, state, set }: Slot,
  topic: Topic,
  { match = {}, timeout }: WaitOptions<Schema>,
): Promise<unknown> {
  const { id, store, signal, durable } = scope;
  if (!store) {
    throw new Error('Only a tool that an app runs can wait for an event');
  }
  if (isdone(old) && !isopen(old)) {
    return old.value;
  }
  const open = isopen(old) ? old : begin(timeout);
  if (!isopen(old)) {
    await set(open);
  }
  const ticket = { token: open.token, run: id, topic: topic.id, match };
  for (;;) {
    const mail = await collect(store, ticket);
    const left = (open.until ?? Infinity) - Date.now();
    if (mail || left <= 0) {
      await set(item({ value: mail?.data }));
      await forget(store, ticket);
      return mail?.data;
    }
    if (durable) {
      const question = { type: 'wait', topic: topic.id, match };
      throw new SuspendedError({ id, question, state, until: open.until });
    }
    await wait(Math.min(left, pause), signal);
  }
}

export function context(tool: string, scope: Scope): Context {
  const done = saved(scope);
  let next = 0;
  function take(): unknown {
    next += 1;
    return done[next - 1];
  }
  async function put(at: number, part: unknown): Promise<void> {
    change(isbook(done) ? done : book(done), at, part);
    await scope.save?.(done);
  }
  const ctx: Context = {
    scope,
    run: details(scope),
    signal: scope.signal,
    log: scope.log.child({ tool, run: scope.id }),
    emit: (data) => {
      scope.emit?.({ type: 'data', data, path: scope.path });
    },
    ask: async (question, schema) => {
      const old = take();
      if (!isdone(old)) {
        throw new SuspendedError({ id: scope.id, question, state: done });
      }
      return parse(schema, old.value, tool);
    },
    step: async <TData>(work: () => Promise<TData>): Promise<TData> => {
      const at = next;
      const old = take();
      if (isdone<TData>(old)) {
        return old.value;
      }
      const value = await work();
      await put(at, item({ value }));
      return value;
    },
    sleep: async (delay) => {
      const at = next;
      const old = take();
      const until = isnap(old) ? old.until : Date.now() + delay;
      if (!isnap(old)) {
        await put(at, { until });
      }
      if (scope.durable && until > Date.now()) {
        throw new SuspendedError({ id: scope.id, question: { type: 'sleep' }, state: done, until });
      }
      await wait(until - Date.now(), scope.signal);
    },
    wait: async (topic, opts = {}) => {
      const at = next;
      const old = take();
      const data = await event(
        scope,
        { old, state: done, set: async (part) => put(at, part) },
        topic,
        opts,
      );
      return data === undefined ? undefined : parse(topic.data, data, tool);
    },
  };
  return ctx;
}
