/** A step of a {@link Graph}. */
export type GraphNode = {
  readonly id: string;
  readonly kind:
    | 'start'
    | 'end'
    | 'step'
    | 'map'
    | 'choice'
    | 'loop'
    | 'each'
    | 'sleep'
    | 'wait'
    | 'ask'
    | 'exit';
  readonly label: string;
};

/** An arrow between two boxes. */
export type GraphEdge = {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
};

/**
 * The shape of a workflow or graph, as plain data that can be sent as JSON. The
 * parents of a node are where its arrows come from, and it can have several.
 */
export type Graph = {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
};

/** How one stage of a workflow is drawn. */
export type Drawing = {
  readonly kind: GraphNode['kind'];
  readonly label: string;
  /** The tools that run side by side, or of which one is chosen. */
  readonly inner?: readonly string[];
};

export function draw(stages: readonly Drawing[]): Graph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  // Joins new boxes to the ends of the drawing, which they then become.
  function add(next: readonly GraphNode[], from: readonly string[], named = false): string[] {
    nodes.push(...next);
    for (const { id: to, label } of next) {
      edges.push(...from.map((id) => ({ from: id, to, ...(named && { label }) })));
    }
    return next.map(({ id }) => id);
  }
  let ends = add([{ id: 'start', kind: 'start', label: 'start' }], []);
  for (const [at, { kind, label, inner = [] }] of stages.entries()) {
    const id = `s${at}`;
    const choice = kind === 'choice';
    if (choice || inner.length === 0) {
      ends = add([{ id, kind, label }], ends);
    }
    if (kind === 'loop') {
      edges.push({ from: id, to: id, label: 'again' });
    }
    if (kind === 'exit') {
      edges.push({ from: id, to: 'end', label: 'yes' });
    }
    if (inner.length > 0) {
      const own = inner.map((name): GraphNode => ({
        id: `${id}_${name}`,
        kind: 'step',
        label: name,
      }));
      ends = add(own, ends, choice);
    }
  }
  add([{ id: 'end', kind: 'end', label: 'end' }], ends);
  return { nodes, edges };
}
