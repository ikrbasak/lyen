import type { Agent } from '#src/agent/options';
import type { History } from '#src/history/history';
import type { Tools } from '#src/tool/tools';
import type { Cache } from '#src/service/cache';
import type { Events } from '#src/service/events';
import type { Logger } from '#src/service/log';
import type { Store } from '#src/service/store';
import type { Tracer } from '#src/service/trace';
import type { Graph } from '#src/workflow/draw';

/** The services an app uses, besides `deps`. */
export type Services = {
  /** Where paused runs and conversations are kept. In memory by default. */
  readonly store?: Store;
  /** Where tools with `cache` keep the results. In memory by default. */
  readonly cache?: Cache;
  /** Lets `stop` and `nudge` reach runs in other processes. Off by default. */
  readonly events?: Events;
  /** Remembers every run, also those that have ended. Made with `createHistory`. Off by default. */
  readonly history?: History;
  /** Your Pino logger. For no output, pass `pino({ enabled: false })`. */
  readonly log: Logger;
  /** Off by default. */
  readonly trace?: Tracer;
  /**
   * Your own checks for `app.ready` and `app.health`, such as whether your
   * database answers. One that throws or rejects has failed.
   */
  readonly checks?: Readonly<Record<string, (signal: AbortSignal) => unknown>>;
};

/** Agents by the key they are registered under. */
export type Agents<TDeps> = Readonly<Record<string, Agent<TDeps, keyof TDeps, unknown>>>;

/** Workflows and graphs by the key they are registered under. */
export type Workflows<TDeps> = Tools<TDeps>;

type All<TTools, TAgents, TFlows> = {
  readonly [TName in keyof TTools | keyof TAgents | keyof TFlows]: TName extends keyof TTools
    ? TTools[TName]
    : TName extends keyof TAgents
      ? TAgents[TName]
      : TName extends keyof TFlows
        ? TFlows[TName]
        : never;
};

// The condition is always true. Without it, the compiler guesses the groups from the type that a
// function around `start` returns, and then finds each name in all of them.
/** Everything registered in an app, in one set. */
export type Merge<TTools, TAgents, TFlows> = [TTools, TAgents, TFlows] extends [
  infer TOwn,
  infer THelpers,
  infer TSteps,
]
  ? All<TOwn, THelpers, TSteps>
  : never;

type Shared<TTools, TAgents, TFlows> =
  | (keyof TTools & keyof TAgents)
  | (keyof TTools & keyof TFlows)
  | (keyof TAgents & keyof TFlows);

/** Adds an error when a name is used in more than one group, or a plain tool is among the workflows. */
export type Checked<TTools, TAgents, TFlows> = [Shared<TTools, TAgents, TFlows>] extends [never]
  ? [TFlows[keyof TFlows]] extends [{ readonly graph: Graph }]
    ? unknown
    : { readonly 'Only workflows and graphs can be in `workflows`': never }
  : { readonly 'This name is used more than once': Shared<TTools, TAgents, TFlows> };

/** The `deps` of `start`, which can be left out when nothing needs any. */
export type Given<TDeps, TKey extends keyof TDeps> = [TKey] extends [never]
  ? { readonly deps?: Pick<TDeps, never> }
  : {
      /** What everything registered needs together, without what `context` lists. */
      readonly deps: Pick<TDeps, TKey>;
    };

/** What the `start` function of a kit takes, besides {@link Given}. */
export type StartOptions<
  TDeps,
  TTools extends Tools<TDeps>,
  TAgents extends Agents<TDeps>,
  TFlows extends Workflows<TDeps>,
  TLate extends keyof TDeps,
> = {
  /** Agents by the name that `app.run` and the other methods take. */
  readonly agents?: TAgents;
  /** Workflows and graphs. */
  readonly workflows?: TFlows;
  /** Tools to run directly. Those that agents and workflows use need no place here. */
  readonly tools?: TTools;
  /** The dependencies that differ per run, such as the signed-in user. Pass them with each run. */
  readonly context?: readonly TLate[];
} & Services;
