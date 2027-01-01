import type { Data, Needs, Tools } from '#src/tool/tools';
import { item } from '#src/run/item';
import { nest } from '#src/run/nest';
import type { Matching, Topic } from '#src/run/topic';
import { root } from '#src/run/scope';
import type { Run, Scope } from '#src/run/scope';
import type { Bag, Unit } from '#src/tool/exec';
import type { In, Out, Schema } from '#src/tool/schema';
import type { AnyTool, Approve, Options, Tool } from '#src/tool/tool';
import { draw } from '#src/workflow/draw';
import type { Graph } from '#src/workflow/draw';
import { line, once } from '#src/workflow/line';
import type { Line } from '#src/workflow/line';
import { unreached } from '#src/workflow/rewind';
import type { Rewind } from '#src/workflow/rewind';
import {
  Exit,
  ask,
  branch,
  each,
  exit,
  hold,
  loop,
  map,
  parallel,
  sleep,
  step,
} from '#src/workflow/stage';
import type { Point, Pure, Stage } from '#src/workflow/stage';

/** Adds an error to a tool that cannot take the data that reaches it. */
export type Fits<TData, TStep extends AnyTool<never>> = [TData] extends [In<TStep['input']>]
  ? unknown
  : { readonly 'This tool cannot take the data that reaches it': TData };

type FitsAll<TData, TSteps extends Tools<never>> = {
  readonly [TName in keyof TSteps]: Fits<TData, TSteps[TName]>;
};

/** The type of one item of a list. */
export type Item<TData> = TData extends readonly (infer TItem)[] ? TItem : never;

/** What the `workflow` function of a kit takes. */
export type WorkflowOptions<TSchema extends Schema> = {
  /** What it takes, as a schema of Zod or ArkType. */
  readonly input: TSchema;
  /** Asks a person before a run: always, or when the function returns true. */
  readonly approve?: Approve<Out<TSchema>, Record<never, never>>;
} & Options;

/** The methods that add stages to a {@link Workflow}. */
export type Stages<TDeps, TKey extends keyof TDeps, TSchema extends Schema, TData, TEnd = never> = {
  /** The shape of the workflow, as plain data. */
  readonly graph: Graph;
  /** The names of the stages, which `app.restart` can go back to. A tool gives its id to its stage, and the others are named like the method. One that comes again gets a number. */
  readonly steps: readonly string[];
  /** Runs a tool with the data so far. Its result is the data of the next stage. */
  step<TStep extends AnyTool<TDeps>>(
    tool: TStep & Fits<TData, TStep>,
  ): Workflow<TDeps, TKey | TStep['needs'][number], TSchema, Data<TStep>, TEnd>;
  /** Changes the data with a function. Use a tool instead for work that needs deps. */
  map<TNext>(
    change: (at: Point<TData, Out<TSchema>>) => TNext | Promise<TNext>,
  ): Workflow<TDeps, TKey, TSchema, TNext, TEnd>;
  /** Runs tools at the same time with the same data. Returns the results by key. */
  parallel<TSteps extends Tools<TDeps>>(
    tools: TSteps & FitsAll<TData, TSteps>,
  ): Workflow<
    TDeps,
    TKey | Needs<TSteps>,
    TSchema,
    { readonly [TName in keyof TSteps]: Data<TSteps[TName]> },
    TEnd
  >;
  /** Runs the one tool whose key `choose` returns. */
  branch<TSteps extends Tools<TDeps>>(
    choose: (
      at: Point<TData, Out<TSchema>>,
    ) => (keyof TSteps & string) | Promise<keyof TSteps & string>,
    tools: TSteps & FitsAll<TData, TSteps>,
  ): Workflow<TDeps, TKey | Needs<TSteps>, TSchema, Data<TSteps[keyof TSteps]>, TEnd>;
  /** Runs a tool on its own result until `until` returns true. `count` starts at 1. */
  loop<TStep extends AnyTool<TDeps>>(
    tool: TStep & Fits<TData | Data<TStep>, TStep>,
    until: (at: { data: Data<TStep>; count: number; run: Run }) => boolean | Promise<boolean>,
  ): Workflow<TDeps, TKey | TStep['needs'][number], TSchema, Data<TStep>, TEnd>;
  /** Runs a tool for each item of a list, at most `limit` at once. Keeps the order. */
  each<TStep extends AnyTool<TDeps>>(
    tool: TStep & (TData extends readonly unknown[] ? Fits<Item<TData>, TStep> : never),
    opts?: { readonly limit?: number },
  ): Workflow<TDeps, TKey | TStep['needs'][number], TSchema, readonly Data<TStep>[], TEnd>;
  /** Waits for some milliseconds, then passes the data on. */
  sleep(delay: number): Workflow<TDeps, TKey, TSchema, TData, TEnd>;
  /** Waits for an event, then adds what it carries to the data, or `undefined` when the time is over. */
  wait<TEvent extends Schema>(
    topic: Topic<TEvent>,
    opts?: {
      /** Only an event that has all of these values. */
      readonly match?: (at: Point<TData, Out<TSchema>>) => Matching<In<TEvent>>;
      readonly timeout?: number;
    },
  ): Workflow<
    TDeps,
    TKey,
    TSchema,
    { readonly data: TData; readonly event: Out<TEvent> | undefined },
    TEnd
  >;
  /** Pauses until someone answers, then adds the answer to the data. */
  ask<TAnswer extends Schema>(
    question: (at: Point<TData, Out<TSchema>>) => unknown,
    schema: TAnswer,
  ): Workflow<TDeps, TKey, TSchema, { readonly data: TData; readonly answer: Out<TAnswer> }, TEnd>;
  /**
   * Ends the workflow here if `when` returns true. The result is what `make`
   * returns, or else the data so far. A workflow around this one goes on.
   */
  exit<TLast = TData>(
    when: (at: Point<TData, Out<TSchema>>) => boolean | Promise<boolean>,
    make?: (at: Point<TData, Out<TSchema>>) => TLast | Promise<TLast>,
  ): Workflow<TDeps, TKey, TSchema, TData, TEnd | TLast>;
};

/**
 * Tools in a fixed order. Each method returns a new workflow with one more
 * stage, whose data is typed from the stage before. A workflow is a tool, so it
 * can be a step of another workflow, or a tool of an agent.
 *
 * Finished stages are saved, and never repeated after a pause.
 *
 * @example
 * ```ts
 * const onboard = workflow({
 *   id: "onboard",
 *   name: "Onboard",
 *   description: "Welcomes a new user",
 *   input: z.object({ id: z.string() }),
 * })
 *   .step(user)
 *   .branch(({ data }) => (data.vip ? "call" : "mail"), { call, mail });
 * ```
 */
export type Workflow<
  TDeps,
  TKey extends keyof TDeps,
  TSchema extends Schema,
  TData,
  TEnd = never,
> = Tool<TDeps, TKey, TSchema, TData | TEnd> & Stages<TDeps, TKey, TSchema, TData, TEnd>;

type State = {
  /** The position of the stage to run next. */
  readonly at: number;
  /** Wrapped anew for each stage, so that it is saved once. */
  readonly data: { readonly value?: unknown };
  /** The stage's own progress, if it was stopped inside. */
  readonly inner?: { readonly state?: unknown } | undefined;
};

function isstate(value: unknown): value is State {
  return typeof value === 'object' && value !== null && 'at' in value;
}

async function play(
  stages: readonly Stage[],
  { input, deps, scope }: { input: unknown; deps: Bag; scope: Scope },
): Promise<unknown> {
  const old: State = isstate(scope.state) ? scope.state : { at: 0, data: item({ value: input }) };
  let { data } = old;
  for (const [place, stage] of stages.slice(old.at).entries()) {
    scope.signal.throwIfAborted();
    const at = old.at + place;
    const before = data;
    const value = await nest(
      scope,
      place === 0 && old.inner ? { state: old.inner.state } : undefined,
      (state): State => ({ at, data: before, inner: { state } }),
      async (own) => stage.run({ data: before.value, input, deps, scope: own }),
    );
    if (value instanceof Exit) {
      return value.data;
    }
    data = item({ value });
    await scope.save?.({ at: at + 1, data } satisfies State);
  }
  return data.value;
}

function names(stages: readonly Stage[]): readonly string[] {
  const seen = new Map<string, number>();
  return stages.map(({ name }) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count > 1 ? `${name} ${count}` : name;
  });
}

// The data that a stage began with is in every state saved before or in it.
function back(steps: readonly string[], at: number, states: Iterable<unknown>): unknown {
  if (at === 0) {
    return undefined;
  }
  const [now] = states;
  // After going back once, there can be later states that no longer count.
  if (isstate(now) && now.at >= at) {
    for (const state of states) {
      if (isstate(state) && state.at === at) {
        return { at, data: state.data } satisfies State;
      }
    }
  }
  throw unreached(steps[at]);
}

// A workflow whose types no longer matter.
type Loose = {
  readonly graph: Graph;
  readonly step: (tool: Unit) => Loose;
  readonly map: (change: Pure<unknown>) => Loose;
  readonly parallel: (tools: Readonly<Record<string, Unit>>) => Loose;
  readonly branch: (choose: Pure<string>, tools: Readonly<Record<string, Unit>>) => Loose;
  readonly loop: (tool: Unit, until: Parameters<typeof loop>[1]) => Loose;
  readonly each: (tool: Unit, opts?: { readonly limit?: number }) => Loose;
  readonly sleep: (delay: number) => Loose;
  readonly wait: (topic: Topic, opts?: Parameters<typeof hold>[1]) => Loose;
  readonly ask: (question: Pure<unknown>, schema: Schema) => Loose;
  readonly exit: (when: Pure<boolean>, make?: Pure<unknown>) => Loose;
} & Rewind &
  Unit;

function chain(opts: WorkflowOptions<Schema>, stages: Line<Stage>): Loose {
  function add(stage: Stage): Loose {
    return chain(opts, stages.add(stage));
  }
  const { approve = false, ...rest } = opts;
  // Only the last of a long chain is used, so the others must not cost anything.
  const parts = once(() => stages.all().flatMap((stage) => stage.parts));
  const needs = once(() => [...new Set(parts().flatMap((part) => part.needs))]);
  const steps = once(() => names(stages.all()));
  const graph = once(() => draw(stages.all()));
  const flow: Loose = {
    ...rest,
    get steps() {
      return steps();
    },
    rewind: (at, states) => back(steps(), at, states),
    approve: typeof approve === 'boolean' ? (): boolean => approve : approve,
    get parts() {
      return parts();
    },
    get needs() {
      return needs();
    },
    get graph() {
      return graph();
    },
    run: async ({ input, deps, scope = root() }) => play(stages.all(), { input, deps, scope }),
    step: (tool) => add(step(tool)),
    map: (change) => add(map(change)),
    parallel: (tools) => add(parallel(tools)),
    branch: (choose, tools) => add(branch(choose, tools)),
    loop: (tool, until) => add(loop(tool, until)),
    each: (tool, more) => add(each(tool, more?.limit)),
    sleep: (delay) => add(sleep(delay)),
    wait: (topic, more = {}) => add(hold(topic, more)),
    ask: (question, schema) => add(ask(question, schema)),
    exit: (when, make) => add(exit(when, make)),
  };
  return flow;
}

// Two signatures for the same reason as `launch`: stages treat tools alike.
export function begin<TDeps, TSchema extends Schema>(
  opts: WorkflowOptions<TSchema>,
): Workflow<TDeps, never, TSchema, Out<TSchema>>;
export function begin(opts: WorkflowOptions<Schema>): Unit {
  return chain(opts, line());
}
