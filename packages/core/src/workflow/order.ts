import { many, without } from '#src/run/many';
import type { Scope } from '#src/run/scope';
import { exec } from '#src/tool/exec';
import type { Bag, Unit } from '#src/tool/exec';
import type { Graph, GraphEdge, GraphNode } from '#src/workflow/draw';
import type { Condition, Fanout, NodeOptions, Place } from '#src/workflow/graph';
import { unreached } from '#src/workflow/rewind';

export type Spot = Place<Bag, unknown>;

export type LooseOptions = NodeOptions<Spot, string, unknown> & Partial<Condition<Spot>> & Fanout;

export type Node = LooseOptions & {
  readonly name: string;
  readonly tool: Unit;
  readonly list: boolean;
};

export function draw(nodes: readonly Node[]): Graph {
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

// Forgets a node and all that depend on it, directly or not.
export function back(nodes: readonly Node[], at: number, states: Iterable<unknown>): unknown {
  const first = nodes[at];
  const gone = new Set([first?.name]);
  // A node only waits for earlier ones, so one pass finds them all.
  for (const { name, after = [] } of nodes) {
    if (after.some((other) => gone.has(other))) {
      gone.add(name);
    }
  }
  const places = nodes.flatMap(({ name }, place) => (gone.has(name) ? [place] : []));
  const needs = nodes.flatMap(({ name }, place) =>
    (first?.after ?? []).includes(name) ? [place] : [],
  );
  const [last] = states;
  const state = without(last, places);
  if (!needs.every((place) => place in state.done)) {
    throw unreached(first?.name);
  }
  return state;
}

// The nodes of a graph, and which ones each of them waits for.
export type Order = {
  readonly nodes: readonly Node[];
  readonly place: ReadonlyMap<string, number>;
  readonly after: readonly (readonly number[])[];
};

export function sort(nodes: readonly Node[]): Order {
  const place = new Map(nodes.map(({ name }, at) => [name, at]));
  const after = nodes.map((node) => (node.after ?? []).flatMap((name) => place.get(name) ?? []));
  return { nodes, place, after };
}

type Work = { readonly deps: Bag; readonly scope: Scope } & Omit<Spot, 'results'>;

// Runs all nodes, and returns their results by name.
export async function walk({ nodes, place, after }: Order, work: Work): Promise<Bag> {
  const { input, run, deps, scope } = work;
  const all = await many(scope, { count: nodes.length, after }, async (at, own, result) => {
    const node = nodes[at];
    const list = (node?.after ?? []).map((name): [string, unknown] => [
      name,
      result(place.get(name) ?? -1),
    ]);
    const spot: Spot = { input, run, results: Object.fromEntries(list) };
    return node && visit(node, spot, { deps, scope: own });
  });
  return Object.fromEntries(nodes.map(({ name }, at) => [name, all[at]]));
}
