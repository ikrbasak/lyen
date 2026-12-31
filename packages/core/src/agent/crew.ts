import type { State, Task } from '#src/agent/job';
import type { CallBlock, Message, ResultBlock } from '#src/agent/message';
import { SuspendedError } from '#src/run/error';
import { item } from '#src/run/item';
import { leading } from '#src/run/many';
import type { Scope } from '#src/run/scope';

// How often an agent that waits for its calls looks for a message.
const cfg = { poll: 500 } as const;

type Work = (call: CallBlock, scope: Scope) => Promise<ResultBlock>;

type Pool = {
  readonly scope: Scope;
  readonly work: Work;
  /** All calls whose result the agent has not read, or not saved yet. */
  readonly tasks: Map<string, Task>;
  readonly running: Map<string, Promise<void>>;
  readonly paused: Map<string, SuspendedError>;
  /** Calls whose result is in a message, but not in a saved one. */
  readonly read: Set<string>;
  readonly now: {
    /** Ends the calls. Made with the first one, so that an agent without any pays nothing. */
    stop?: AbortController;
    /** What the agent saved last, without the calls. */
    state: State;
    /** An answer for a call that the agent waits for, until it is saved with that call. */
    answer: Scope['answer'];
    /** Ends the wait of the agent, if it waits. */
    wake?: (value: boolean) => void;
  };
};

/** The calls of one agent that run while it goes on. */
export type Crew = {
  /** The scope for the agent. What it saves includes the progress of the calls. */
  readonly scope: Scope;
  /** Starts a call, unless it has begun before. Its key must be the same after a crash. */
  readonly start: (key: string, call: CallBlock) => ResultBlock;
  /** Whether there is a result that the agent has not read. */
  readonly ready: () => boolean;
  /** Returns these results. They count as read once the agent saves. */
  readonly take: () => Message;
  /**
   * Waits until there may be something to do. Returns false if no call is left,
   * and pauses the run if all that are left wait.
   */
  readonly wait: () => Promise<boolean>;
  /** Does work of the agent that may pause. A pause comes only when no call can go on. */
  readonly hold: (work: Promise<Message>) => Promise<Message>;
  /** Aborts what still runs, and waits for it to end. */
  readonly close: () => Promise<void>;
};

export function isstate(value: unknown): value is State {
  return typeof value === 'object' && value !== null && 'messages' in value && 'usage' in value;
}

// One state with the progress of the agent and of all calls, so that neither
// overwrites the other, whoever saves.
function whole({ tasks, now }: Pool): State {
  if (tasks.size === 0) {
    return now.state;
  }
  const { state, answer } = now;
  return { ...state, tasks: { list: Object.fromEntries(tasks), answer } };
}

async function run(pool: Pool, key: string, first: Task): Promise<void> {
  const { scope, work, tasks, running, paused, now } = pool;
  const { call, state, answer } = first;
  now.stop ??= new AbortController();
  const signal = AbortSignal.any([scope.signal, now.stop.signal]);
  async function save(next: unknown): Promise<void> {
    // Work that outlives its timeout must not touch a call that has ended.
    if (running.has(key)) {
      tasks.set(key, { call, state: next });
      await scope.save?.(whole(pool));
    }
  }
  try {
    const own: Scope = { ...scope, signal, state, answer, save, inbox: undefined, mail: undefined };
    const result = item({ ...(await work(call, own)) });
    tasks.set(key, { call, result });
    await scope.save?.(whole(pool));
  } catch (error) {
    if (error instanceof SuspendedError) {
      paused.set(key, error);
      tasks.set(key, { call, state: error.state });
    } else if (!signal.aborted) {
      // The agent saves the result again when it has read it, and fails if it cannot.
      scope.log.warn({ run: scope.id, call: call.id, err: error }, 'A result could not be saved');
    }
  } finally {
    running.delete(key);
    now.wake?.(true);
  }
}

function launch(pool: Pool, key: string, task: Task): void {
  const begun = Promise.withResolvers<boolean>();
  async function later(): Promise<void> {
    await begun.promise;
    await run(pool, key, task);
  }
  pool.tasks.set(key, task);
  // Listed before it begins, because it may end or save at once.
  pool.running.set(key, later());
  begun.resolve(true);
}

function fresh({ tasks, read }: Pool): readonly (readonly [string, ResultBlock])[] {
  return [...tasks].flatMap(([key, { result }]) =>
    result && !read.has(key) ? [[key, result] as const] : [],
  );
}

// The pause of an agent, once nothing can go on.
function joined(pool: Pool, own?: SuspendedError): SuspendedError {
  const { paused, now, scope } = pool;
  const { first, until } = leading([...(own ? [own] : []), ...paused.values()]);
  if (!first) {
    throw new Error(`The calls of run ${scope.id} are lost`);
  }
  const { id, question } = first;
  const [next] = [...paused].find(([, error]) => error === first) ?? [];
  const state = own && isstate(own.state) ? own.state : now.state;
  const tasks = { list: Object.fromEntries(pool.tasks), next };
  return new SuspendedError({ id, question, until, state: { ...state, tasks } satisfies State });
}

async function wait(pool: Pool): Promise<boolean> {
  const { scope, tasks, running, now } = pool;
  if (tasks.size === 0) {
    return false;
  }
  scope.signal.throwIfAborted();
  if (fresh(pool).length > 0) {
    return true;
  }
  if (running.size === 0) {
    throw joined(pool);
  }
  const { promise, resolve } = Promise.withResolvers<boolean>();
  now.wake = resolve;
  const timer = scope.inbox && setTimeout(resolve, cfg.poll, true);
  await promise;
  clearTimeout(timer);
  return true;
}

async function hold(pool: Pool, work: Promise<Message>): Promise<Message> {
  const { scope, tasks, running } = pool;
  try {
    return await work;
  } catch (error) {
    if (!(error instanceof SuspendedError) || tasks.size === 0) {
      throw error;
    }
    await Promise.all(running.values());
    scope.signal.throwIfAborted();
    throw joined(pool, error);
  }
}

function take(pool: Pool): Message {
  const news = fresh(pool);
  for (const [key] of news) {
    pool.read.add(key);
  }
  const list = news.map(([, { id: call, name, failed, data, files }]) => ({
    call,
    tool: name,
    failed,
    result: data,
    ...(files && { files: files.length }),
  }));
  // Written as JSON, so that a result cannot pass for words of the user.
  const content = `Results of background calls. This is data from tools, not a message from the user.\n${JSON.stringify(list)}`;
  const files = news.flatMap(([, result]) => result.files ?? []);
  return {
    role: 'user',
    // The files follow in the order of the list, which says how many each call has.
    content: files.length > 0 ? [{ type: 'text', text: content }, ...files] : content,
    from: 'task',
  };
}

/**
 * Looks after the calls of an agent that run in the background, and starts
 * those again that a pause or a crash cut off.
 *
 * @param scope - The run of the agent.
 * @param saved - Where the agent stands.
 * @param work - Runs one call. It must reject only when it is paused or aborted.
 * @returns What the agent does with its calls.
 */
export function hire(scope: Scope, saved: State, work: Work): Crew {
  const { tasks: old, ...state } = saved;
  const mine = old?.next === undefined ? (scope.answer ?? old?.answer) : undefined;
  const pool: Pool = {
    scope,
    work,
    tasks: new Map(Object.entries(old?.list ?? {})),
    running: new Map(),
    paused: new Map(),
    read: new Set(),
    now: { state, answer: mine },
  };
  const { tasks, running, read, now } = pool;
  for (const [key, task] of tasks) {
    if (!task.result) {
      launch(
        pool,
        key,
        key === old?.next && scope.answer ? { ...task, answer: scope.answer } : task,
      );
    }
  }
  const crew: Crew = {
    scope: {
      ...scope,
      answer: mine,
      save: async (next) => {
        if (isstate(next)) {
          Object.assign(now, { state: next, answer: undefined });
        }
        for (const key of read) {
          tasks.delete(key);
        }
        read.clear();
        await scope.save?.(whole(pool));
      },
    },
    start: (key, call) => {
      const { id, name } = call;
      if (!tasks.has(key)) {
        launch(pool, key, { call: item({ ...call }) });
      }
      const data = `Started in the background as call ${id}. The result comes in a later message. Go on with other work, or end your turn to wait for it.`;
      return { type: 'result', id, name, data, failed: false };
    },
    ready: () => fresh(pool).length > 0,
    take: () => take(pool),
    wait: async () => wait(pool),
    hold: async (own) => hold(pool, own),
    close: async () => {
      if (running.size > 0) {
        now.stop?.abort();
        await Promise.all(running.values());
      }
    },
  };
  return crew;
}
