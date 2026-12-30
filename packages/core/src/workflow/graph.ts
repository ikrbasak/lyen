import type { Data } from '#src/tool/tools';
import { many } from '#src/run/many';
import { details, root } from '#src/run/scope';
import type { Run, Scope } from '#src/run/scope';
import { exec } from '#src/tool/exec';
import type { Bag, Unit } from '#src/tool/exec';
import type { In, Out, Schema } from '#src/tool/schema';
import type { AnyTool, Tool } from '#src/tool/tool';
import type { Graph, GraphEdge, GraphNode } from '#src/workflow/draw';
import type { WorkflowOptions } from '#src/workflow/workflow';

/** What the functions of a graph get. */
export interface Place<TResults, TInput> {
  /** What the nodes in `after` returned, by name. */
  readonly results: TResults;
  /** What the graph was started with. */
  readonly input: TInput;
  readonly run: Run;
}

/** How a node of a graph fits in. */
export interface NodeOptions<TPlace, TAfter, TData> {
  /** The nodes to wait for. Without it, the node runs at once. */
  readonly after?: readonly TAfter[];
  /** Makes the input of the tool. */
  readonly with: (at: TPlace) => TData | Promise<TData>;
}

/** Makes a node of a graph run only sometimes. */
export interface Condition<TPlace> {
  /** Skips the node unless this returns true. Its result is then `undefined`, and later nodes still run. */
  readonly when: (at: TPlace) => boolean | Promise<boolean>;
}

/** How a node of a graph runs for each item of a list. */
export interface Fanout {
  /** How many may run at once. All by default. */
  readonly limit?: number;
}

type Unused<TName, TResults> = TName extends keyof TResults
  ? { readonly 'This graph already has a node with this name': TName }
  : unknown;

type With<TResults, TName extends string, TData> = {
  readonly [TKey in keyof TResults | TName]: TKey extends keyof TResults ? TResults[TKey] : TData;
};

/** The methods that add nodes to a {@link GraphTool}. */
export interface Nodes<TDeps, TKey extends keyof TDeps, TSchema extends Schema, TResults> {
  /** The shape of the graph. Draw it with {@link mermaid}. */
  readonly graph: Graph;
  /** Runs a tool once the nodes in `after` have finished, if `when` allows it. */
  node<
    TName extends string,
    TStep extends AnyTool<TDeps>,
    TAfter extends keyof TResults & string = never,
  >(
    name: TName & Unused<TName, TResults>,
    tool: TStep,
    opts: NodeOptions<Place<Pick<TResults, TAfter>, Out<TSchema>>, TAfter, In<TStep['input']>> &
      Condition<Place<Pick<TResults, TAfter>, Out<TSchema>>>,
  ): GraphTool<
    TDeps,
    TKey | TStep['needs'][number],
    TSchema,
    With<TResults, TName, Data<TStep> | undefined>
  >;
  /** Runs a tool once the nodes in `after` have finished. */
  node<
    TName extends string,
    TStep extends AnyTool<TDeps>,
    TAfter extends keyof TResults & string = never,
  >(
    name: TName & Unused<TName, TResults>,
    tool: TStep,
    opts: NodeOptions<Place<Pick<TResults, TAfter>, Out<TSchema>>, TAfter, In<TStep['input']>>,
  ): GraphTool<TDeps, TKey | TStep['needs'][number], TSchema, With<TResults, TName, Data<TStep>>>;
  /** Runs a tool for each item of the list that `with` returns, if `when` allows it. Keeps the order. */
  each<
    TName extends string,
    TStep extends AnyTool<TDeps>,
    TAfter extends keyof TResults & string = never,
  >(
    name: TName & Unused<TName, TResults>,
    tool: TStep,
    opts: NodeOptions<
      Place<Pick<TResults, TAfter>, Out<TSchema>>,
      TAfter,
      readonly In<TStep['input']>[]
    > &
      Condition<Place<Pick<TResults, TAfter>, Out<TSchema>>> &
      Fanout,
  ): GraphTool<
    TDeps,
    TKey | TStep['needs'][number],
    TSchema,
    With<TResults, TName, readonly Data<TStep>[] | undefined>
  >;
  /** Runs a tool for each item of the list that `with` returns. Keeps the order. */
  each<
    TName extends string,
    TStep extends AnyTool<TDeps>,
    TAfter extends keyof TResults & string = never,
  >(
    name: TName & Unused<TName, TResults>,
    tool: TStep,
    opts: NodeOptions<
      Place<Pick<TResults, TAfter>, Out<TSchema>>,
      TAfter,
      readonly In<TStep['input']>[]
    > &
      Fanout,
  ): GraphTool<
    TDeps,
    TKey | TStep['needs'][number],
    TSchema,
    With<TResults, TName, readonly Data<TStep>[]>
  >;
  /** Makes the result of the graph. Without it, the result holds what every node returned. */
  end<TData>(
    make: (at: Place<TResults, Out<TSchema>>) => TData | Promise<TData>,
  ): Tool<TDeps, TKey, TSchema, TData> & { readonly graph: Graph };
}

/**
 * Named tools that each run as soon as the ones they wait for have finished.
 * A node can only wait for nodes added before it, so a graph never has a cycle.
 * A graph is a tool, so it can be a node, a step of a workflow, or a tool of an
 * agent. Finished nodes are saved, and never repeated after a pause.
 *
 * @example
 * ```ts
 * const report = graph({
 *   id: "report",
 *   name: "Report",
 *   description: "Counts the orders of a user",
 *   input: z.string(),
 * })
 *   .node("user", user, { with: ({ input }) => ({ id: input }) })
 *   .each("orders", order, { after: ["user"], with: ({ results }) => results.user.orders })
 *   .end(({ results }) => `${results.user.name}: ${results.orders.length} orders`);
 * ```
 */
export type GraphTool<TDeps, TKey extends keyof TDeps, TSchema extends Schema, TResults> = Tool<
  TDeps,
  TKey,
  TSchema,
  TResults
> &
  Nodes<TDeps, TKey, TSchema, TResults>;

type Spot = Place<Bag, unknown>;

type LooseOptions = NodeOptions<Spot, string, unknown> & Partial<Condition<Spot>> & Fanout;

type Node = LooseOptions & {
  readonly name: string;
  readonly tool: Unit;
  readonly list: boolean;
};

type Make = (at: Spot) => unknown;

// A graph whose types no longer matter.
interface Loose extends Unit {
  readonly graph: Graph;
  readonly node: (name: string, tool: Unit, opts: LooseOptions) => Loose;
  readonly each: (name: string, tool: Unit, opts: LooseOptions) => Loose;
  readonly end: (make: Make) => Unit & { readonly graph: Graph };
}

function draw(nodes: readonly Node[]): Graph {
  const used = new Set(nodes.flatMap(({ after = [] }) => after));
  const boxes = nodes.map(({ name, list }): GraphNode => ({
    id: `s_${name}`,
    kind: list ? 'each' : 'step',
    label: list ? `each: ${name}` : name,
  }));
  const edges = nodes.flatMap(({ name, after = [], when }) => {
    const from = after.length > 0 ? after.map((id) => `s_${id}`) : ['start'];
    const to = `s_${name}`;
    return from.map((id): GraphEdge => (when ? { from: id, to, label: 'if' } : { from: id, to }));
  });
  const last = nodes.filter(({ name }) => !used.has(name)).map(({ name }) => `s_${name}`);
  return {
    nodes: [
      { id: 'start', kind: 'start', label: 'start' },
      ...boxes,
      { id: 'end', kind: 'end', label: 'end' },
    ],
    edges: [...edges, ...last.map((from): GraphEdge => ({ from, to: 'end' }))],
  };
}

async function visit(
  node: Node,
  at: Spot,
  { deps, scope }: { deps: Bag; scope: Scope },
): Promise<unknown> {
  const { name, tool, when, list, limit } = node;
  // A node that has begun is not asked again.
  if (scope.state === undefined && when && !(await when(at))) {
    return undefined;
  }
  const input = await node.with(at);
  if (!list) {
    return exec({ name, tool, deps, input, scope });
  }
  const items: readonly unknown[] = Array.isArray(input) ? input : [];
  return many(scope, { count: items.length, limit }, async (place, own) =>
    exec({ name, tool, deps, input: items[place], scope: own }),
  );
}

function chain(opts: WorkflowOptions<Schema>, nodes: readonly Node[], make: Make): Loose {
  const { approve = false, ...rest } = opts;
  const parts = nodes.map(({ tool }) => tool);
  const place = new Map(nodes.map(({ name }, at) => [name, at]));
  const after = nodes.map((node) => (node.after ?? []).flatMap((name) => place.get(name) ?? []));
  function add(name: string, tool: Unit, more: LooseOptions, list: boolean): Loose {
    return chain(opts, [...nodes, { ...more, name, tool, list }], make);
  }
  const flow: Loose = {
    ...rest,
    approve: typeof approve === 'boolean' ? (): boolean => approve : approve,
    parts,
    needs: [...new Set(parts.flatMap(({ needs }) => needs))],
    graph: draw(nodes),
    run: async ({ input, deps, scope = root() }) => {
      const run = details(scope);
      const all = await many(scope, { count: nodes.length, after }, async (at, own, result) => {
        const node = nodes[at];
        const list = (node?.after ?? []).map((name): [string, unknown] => [
          name,
          result(place.get(name) ?? -1),
        ]);
        const known: Bag = Object.fromEntries(list);
        const spot: Spot = { input, run, results: known };
        return node && visit(node, spot, { deps, scope: own });
      });
      const results = Object.fromEntries(nodes.map(({ name }, at) => [name, all[at]]));
      return make({ input, run, results });
    },
    node: (name, tool, more) => add(name, tool, more, false),
    each: (name, tool, more) => add(name, tool, more, true),
    end: (last) => chain(opts, nodes, last),
  };
  return flow;
}

// Two signatures for the same reason as `launch`: nodes treat tools alike.
export function open<TDeps, TSchema extends Schema>(
  opts: WorkflowOptions<TSchema>,
): GraphTool<TDeps, never, TSchema, Record<never, never>>;
export function open(opts: WorkflowOptions<Schema>): Unit {
  return chain(opts, [], ({ results }) => results);
}
