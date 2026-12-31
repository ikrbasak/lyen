import type { App } from '#src/app';
import { ends } from '#src/run/end';
import { root } from '#src/run/scope';
import { drafts, feed, texts } from '#src/run/stream';
import type { Stream } from '#src/run/stream';
import { tracker } from '#src/run/track';
import type { Control } from '#src/run/track';
import { createCache } from '#src/service/cache';
import { createStore } from '#src/service/store';
import type { Agents, Checked, Given, Merge, Services, StartOptions, Workflows } from '#src/start';
import { exec, find } from '#src/tool/exec';
import type { Bag } from '#src/tool/exec';
import type { Part } from '#src/tool/tool';
import type { Needs, Tools } from '#src/tool/tools';
import type { LooseOptions } from '#src/worker/again';
import { background } from '#src/worker/background';
import type { Background } from '#src/worker/background';
import { control, enqueue } from '#src/worker/control';
import { jobs } from '#src/worker/jobs';
import type { Hub } from '#src/worker/hub';

type Runner = {
  readonly run: (name: string, input: unknown, opts?: LooseOptions) => Promise<unknown>;
  readonly stream: (name: string, input: unknown, opts?: LooseOptions) => Stream<unknown>;
} & Background &
  Control;

async function pipe(result: Promise<unknown>, close: () => void): Promise<unknown> {
  try {
    return await result;
  } finally {
    close();
  }
}

type LooseStart = {
  readonly agents?: Tools<Bag>;
  readonly workflows?: Tools<Bag>;
  readonly tools?: Tools<Bag>;
  readonly deps?: Bag;
} & Services;

// Two things with one id could not be told apart in logs and traces.
function unique(parts: readonly Part[], seen = new Map<string, Part>()): void {
  for (const part of parts) {
    const { id } = part;
    const old = seen.get(id);
    if (old && old !== part) {
      throw new Error(`Two different things have the id "${id}"`);
    }
    if (!old) {
      seen.set(id, part);
      unique(part.parts ?? [], seen);
    }
  }
}

// Everything that can be run, by name.
function register({ agents, workflows, tools }: LooseStart): Tools<Bag> {
  const all = [agents, workflows, tools].flatMap((group) => Object.entries(group ?? {}));
  const res = Object.fromEntries(all);
  if (Object.keys(res).length < all.length) {
    throw new Error('Two entries of `start` have the same name');
  }
  unique(Object.values(res));
  return res;
}

// No keys, for a group that is left out.
type None = Record<never, never>;

// Two signatures because the compiler cannot link a tool looked up by key to its
// own input, deps and result. Callers see the first, which the type tests cover.
export function launch<
  TDeps,
  TTools extends Tools<TDeps> = None,
  TAgents extends Agents<TDeps> = None,
  TFlows extends Workflows<TDeps> = None,
  TLate extends keyof TDeps = never,
>(
  opts: StartOptions<TDeps, TTools, TAgents, TFlows, TLate> &
    Given<TDeps, Exclude<Needs<TTools> | Needs<TAgents> | Needs<TFlows>, TLate>> &
    Checked<TTools, TAgents, TFlows>,
): App<NoInfer<Merge<TTools, TAgents, TFlows>>, Pick<TDeps, TLate>>;
export function launch(opts: LooseStart): Control {
  const { deps = {}, store = createStore(), cache = createCache(), events, log, trace } = opts;
  const tools = register(opts);
  const base = { store, cache, trace, log };
  const kept = ends(store, log);
  const active = tracker(
    { store, events, log, ends: kept },
    async ({ name, input, context }, scope) =>
      exec({
        name,
        tool: find(tools, name),
        deps: context ? { ...deps, ...context } : deps,
        input,
        scope,
      }),
  );
  const { go, saved } = active;
  const queued = jobs(store, saved);

  const hub: Hub = {
    store,
    saved,
    ends: kept,
    events,
    log,
    jobs: queued,
    bells: new Set(),
    waiting: new Map(),
    triggers: new Map(),
    has: (name) => Object.hasOwn(tools, name),
    go: async (old, { lost }, signal) => {
      const { id, name, input, state, job } = old;
      const scope = root({ ...base, id, state, signal, answer: job?.answer, durable: true });
      return go({ name, input, context: job?.context, old, lost }, scope);
    },
    queue: async (name, input, more) => enqueue(hub, tools, { name, input, ...more }),
  };

  const app: Runner = {
    run: async (name, input, { context, ...rest } = {}) =>
      go({ name, input, context }, root({ ...base, ...rest })),
    stream: (name, input, { context, ...rest } = {}) => {
      const { events: heard, push, close } = feed();
      const scope = root({ ...base, ...rest, emit: push });
      const result = pipe(go({ name, input, context }, scope), close);
      // A caller may only read the events, so an unread failure is not a crash.
      void Promise.allSettled([result]);
      return {
        id: scope.id,
        result,
        text: () => texts(heard),
        drafts: () => drafts(heard),
        [Symbol.asyncIterator]: () => heard[Symbol.asyncIterator](),
      };
    },
    ...background(hub, active, base),
    ...control(hub, active),
    nudge: active.nudge,
    runs: active.runs,
  };
  return app;
}
