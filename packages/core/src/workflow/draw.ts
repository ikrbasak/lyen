/** One box of a {@link Graph}. */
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

/** The shape of a workflow, for drawing it. */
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

function safe(text: string): string {
  return text.replaceAll('"', '#quot;');
}

// Every id gets a prefix, because `end` is a word of the Mermaid language.
function slug(id: string): string {
  return `n_${id.replaceAll(/\W/gu, '_')}`;
}

/**
 * Writes a graph as a Mermaid flowchart, which GitHub and many editors draw.
 *
 * @param graph - The graph of a workflow.
 * @returns The Mermaid text.
 *
 * @example
 * ```ts
 * console.log(mermaid(onboard.graph));
 * ```
 */
export function mermaid(graph: Graph): string {
  const nodes = graph.nodes.map(({ id, kind, label }) => {
    const text = `"${safe(label)}"`;
    return `  ${slug(id)}${kind === 'choice' || kind === 'exit' ? `{${text}}` : `[${text}]`}`;
  });
  const edges = graph.edges.map(({ from, to, label }) => {
    const arrow = label === undefined ? '-->' : `-->|"${safe(label)}"|`;
    return `  ${slug(from)} ${arrow} ${slug(to)}`;
  });
  return ['flowchart TD', ...nodes, ...edges].join('\n');
}
