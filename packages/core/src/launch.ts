import type { App } from '#src/app';
import { naming } from '#src/named';
import type { LooseNaming } from '#src/named';
import { register } from '#src/register';
import { watched } from '#src/run/finish';
import type { Finished } from '#src/run/finish';
import { root } from '#src/run/scope';
import { createStream, feed } from '#src/run/stream';
import type { Stream } from '#src/run/stream';
import type { Control } from '#src/run/track';
import { services } from '#src/services';
import type { Agents, Checked, Given, Merge, Services, StartOptions, Workflows } from '#src/start';
import { exec, find } from '#src/tool/exec';
import type { Bag } from '#src/tool/exec';
import type { Needs, Tools } from '#src/tool/tools';
import { view } from '#src/view';
import type { View } from '#src/view';
import type { LooseOptions } from '#src/worker/again';
import { background } from '#src/worker/background';
import type { Background } from '#src/worker/background';
import { createHub } from '#src/worker/create';

type Runner = {
  readonly run: (name: string, input: unknown, opts?: LooseOptions) => Promise<unknown>;
  readonly stream: (name: string, input: unknown, opts?: LooseOptions) => Stream<unknown>;
  readonly watch: (name: string, hear: (run: Finished) => unknown) => () => void;
} & Background &
  Control &
  LooseNaming &
  View<Tools<Bag>>;

type LooseStart = {
  readonly agents?: Tools<Bag>;
  readonly workflows?: Tools<Bag>;
  readonly tools?: Tools<Bag>;
  readonly deps?: Bag;
} & Services;

// No keys, for a group that is left out.
type None = Record<never, never>;

// Reads only what the run needs, because a getter may open a connection.
function joined(needs: readonly string[], deps: Bag, context: Bag): Bag {
  return Object.fromEntries(
    needs.map((key) => [key, Object.hasOwn(context, key) ? context[key] : deps[key]]),
  );
}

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
  const { deps = {} } = opts;
  const tools = register([opts.agents, opts.workflows, opts.tools]);
  const { store, cache, events, log, trace, teller } = services(opts, tools);
  const base = { store, cache, trace, log };
  const { active, watch } = watched(
    { store, events, log, teller },
    async ({ name, input, context }, scope) => {
      const tool = find(tools, name);
      const all = context ? joined(tool.needs, deps, context) : deps;
      return exec({ name, tool, deps: all, input, scope });
    },
  );
  const { go } = active;
  const hub = createHub(tools, active, { ...base, events });

  const app: Omit<Runner, 'named'> = {
    run: async (name, input, { context, ...rest } = {}) =>
      go({ name, input, context }, root({ ...base, ...rest })),
    stream: (name, input, { context, ...rest } = {}) => {
      const { events: heard, push, close } = feed();
      const scope = root({ ...base, ...rest, emit: push });
      return createStream(scope.id, heard, go({ name, input, context }, scope), close);
    },
    ...background(hub, active, base),
    ...view({ ...opts, store, cache }, tools),
    watch: (name, hear) => {
      find(tools, name);
      return watch(name, hear);
    },
    nudge: active.nudge,
    runs: active.runs,
  };
  return { ...app, ...naming(tools, app) };
}
