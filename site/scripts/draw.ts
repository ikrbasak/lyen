// Draws a workflow or a graph from its `graph`, as SVG.
import type { Graph, GraphNode } from '@lyen/core';

const cfg = {
  /** A letter of the two fonts, in pixels. */
  letter: { text: 7.5, code: 7.3 },
  step: { high: 44, pad: 46, icon: 16 },
  small: { high: 28, pad: 24 },
  point: 20,
  /** Between two layers, and between two nodes next to each other. */
  gap: { along: 26, across: 22, label: 46 },
  /** How far an arrow goes around what is between its ends, and the room for it and its name. */
  around: { far: 26, room: 52 },
  /** At each side, and at both. */
  edge: { one: 14, both: 28 },
  /** Nodes that run many times have more of themselves behind them. */
  stack: { far: 8, near: 4 },
  round: 12,
  arrow: 5,
  /** The bend of an arrow that comes back to its node. */
  back: { round: 10, wide: 20 },
  /** The widest drawing from left to right that fits beside the sidebar. */
  widest: 690,
  half: 0.5,
  letters: { above: 7, below: 4, beside: 8 },
} as const;

type Axis = 'down' | 'right';
type Box = {
  readonly node: GraphNode;
  readonly layer: number;
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly top: number;
};

const icons: Readonly<Partial<Record<GraphNode['kind'], string>>> = {
  step: 'M3 2h10v10H6a3 3 0 0 1-3-3z',
  each: 'M5 2h9v9M2 5h9v9H5a3 3 0 0 1-3-3z',
  loop: 'M13 8a5 5 0 1 1-1.500-3.500M13 2v3h-3',
  wait: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 5v3l2 1.500',
  ask: 'M8 2.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM3 14c0-3 2-4.500 5-4.500s5 1.500 5 4.500',
};

function safe(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// The cards behind a node say that it runs for each item.
function called({ kind, label }: GraphNode): string {
  return kind === 'each' ? label.replace(/^each: /u, '') : label;
}

function measure(node: GraphNode): { width: number; height: number } {
  const { kind } = node;
  const { length } = called(node);
  if (kind === 'start' || kind === 'end') {
    return { width: cfg.point, height: cfg.point };
  }
  return kind in icons
    ? { width: length * cfg.letter.text + cfg.step.pad, height: cfg.step.high }
    : { width: length * cfg.letter.code + cfg.small.pad, height: cfg.small.high };
}

// What a node waits for is before it: its layer is the longest way from the start.
function rank({ nodes, edges }: Graph): ReadonlyMap<string, number> {
  const found = new Map<string, number>();
  for (const { id } of nodes) {
    const before = edges.filter(({ from, to }) => to === id && from !== id);
    found.set(id, Math.max(-1, ...before.map(({ from }) => found.get(from) ?? 0)) + 1);
  }
  return found;
}

type Plan = {
  readonly boxes: ReadonlyMap<string, Box>;
  readonly width: number;
  readonly height: number;
};

function plan(graph: Graph, axis: Axis): Plan {
  const layers = rank(graph);
  const rows = Map.groupBy(graph.nodes, ({ id }) => layers.get(id) ?? 0);
  const isDown = axis === 'down';
  const sizes = [...rows]
    .toSorted(([one], [two]) => one - two)
    .map(([index, nodes]) => {
      const all = nodes.map((node) => ({ node, ...measure(node) }));
      // The name of a way needs room on it.
      const names = graph.edges
        .filter(({ from, to }) => layers.get(to) === index && layers.get(from) === index - 1)
        .flatMap(({ label }) => label ?? []);
      const across = all.map(({ width, height }) => (isDown ? width : height));
      return {
        index,
        all,
        along: Math.max(...all.map(({ width, height }) => (isDown ? height : width))),
        across: across.reduce((sum, one) => sum + one, 0) + cfg.gap.across * (all.length - 1),
        before: Math.max(
          cfg.gap.along,
          ...names.map((name) =>
            isDown ? cfg.gap.label : name.length * cfg.letter.code + cfg.gap.along,
          ),
        ),
      };
    });
  // Ways around need room beside the nodes. From top to bottom it is on both sides, to keep the middle.
  const isAround = graph.edges.some(
    ({ from, to }) => from === to || (layers.get(to) ?? 0) - (layers.get(from) ?? 0) > 1,
  );
  const side = isAround ? cfg.around.room : 0;
  const wide =
    Math.max(...sizes.map(({ across }) => across)) + cfg.edge.both + side + (isDown ? side : 0);
  const boxes = new Map<string, Box>();
  let along = cfg.edge.one - cfg.gap.along;
  for (const { index, all, along: deep, across, before } of sizes) {
    along += index === 0 ? cfg.gap.along : before;
    let at = (wide - (isDown ? 0 : side) - across) * cfg.half;
    for (const { node, width, height } of all) {
      const middle = along + (deep - (isDown ? height : width)) * cfg.half;
      boxes.set(node.id, {
        node,
        layer: index,
        width,
        height,
        left: isDown ? at : middle,
        top: isDown ? middle : at,
      });
      at += (isDown ? width : height) + cfg.gap.across;
    }
    along += deep;
  }
  const long = along + cfg.edge.one;
  return { boxes, width: isDown ? wide : long, height: isDown ? long : wide };
}

type Way = {
  readonly line: string;
  readonly left: number;
  readonly top: number;
  readonly anchor: 'start' | 'middle' | 'end';
};

// An arrow to the next layer bends, one over several layers goes around them, and one to the same node
// comes back from the side.
function way(from: Box, to: Box, axis: Axis, { width, height }: Plan): Way {
  const isDown = axis === 'down';
  const middle = (box: Box): { left: number; top: number } => ({
    left: box.left + box.width * cfg.half,
    top: box.top + box.height * cfg.half,
  });
  const [one, two] = [middle(from), middle(to)];
  if (from === to) {
    const turn = cfg.around.far;
    return isDown
      ? {
          line: `M${from.left + from.width} ${one.top - cfg.back.round}h${turn - cfg.round}a${cfg.back.round} ${cfg.back.round} 0 0 1 0 ${cfg.back.wide}h${cfg.round - turn + cfg.arrow}`,
          left: from.left + from.width + turn + cfg.letters.beside,
          top: one.top + cfg.letters.below,
          anchor: 'start',
        }
      : {
          line: `M${one.left - cfg.back.round} ${from.top + from.height}v${turn - cfg.round}a${cfg.back.round} ${cfg.back.round} 0 0 0 ${cfg.back.wide} 0v${cfg.round - turn + cfg.arrow}`,
          left: one.left,
          top: from.top + from.height + turn + cfg.round,
          anchor: 'middle',
        };
  }
  if (to.layer - from.layer > 1) {
    const far = (isDown ? width : height) - cfg.edge.one - cfg.around.far;
    const turn = cfg.round;
    return isDown
      ? {
          line: `M${from.left + from.width} ${one.top}H${far - turn}a${turn} ${turn} 0 0 1 ${turn} ${turn}V${two.top - turn}a${turn} ${turn} 0 0 1 ${-turn} ${turn}H${to.left + to.width + cfg.arrow}`,
          left: far + cfg.letters.beside,
          top: (one.top + two.top) * cfg.half,
          anchor: 'start',
        }
      : {
          line: `M${one.left} ${from.top + from.height}V${far - turn}a${turn} ${turn} 0 0 0 ${turn} ${turn}H${two.left - turn}a${turn} ${turn} 0 0 0 ${turn} ${-turn}V${to.top + to.height + cfg.arrow}`,
          left: (one.left + two.left) * cfg.half,
          top: far - cfg.letters.above,
          anchor: 'middle',
        };
  }
  const start = isDown ? from.top + from.height : from.left + from.width;
  const end = (isDown ? to.top : to.left) - cfg.arrow;
  const turn = (start + end) * cfg.half;
  return isDown
    ? {
        line: `M${one.left} ${start}C${one.left} ${turn} ${two.left} ${turn} ${two.left} ${end}`,
        left: two.left + cfg.letters.beside,
        top: end - cfg.letters.below,
        anchor: 'start',
      }
    : {
        line: `M${start} ${one.top}C${turn} ${one.top} ${turn} ${two.top} ${end} ${two.top}`,
        left: end,
        top: two.top - cfg.letters.above,
        anchor: 'end',
      };
}

// The shape of the piece in the logo: only the lower left corner is round.
function piece(width: number, height: number, round: number): string {
  return `M0 0H${width}V${height}H${round}a${round} ${round} 0 0 1 ${-round} ${-round}z`;
}

function shape({ node, layer, width, height, left, top }: Box): string {
  const { id, kind } = node;
  const round = Math.min(cfg.round, height * cfg.half);
  const body = piece(width, height, round);
  const icon = icons[kind];
  const behind =
    kind === 'each'
      ? [cfg.stack.far, cfg.stack.near]
          .map(
            (back) => `<path class="behind" d="${body}" transform="translate(${back} ${-back})"/>`,
          )
          .join('')
      : '';
  const isPoint = kind === 'start' || kind === 'end';
  const at = (height - cfg.step.icon) * cfg.half;
  const words = isPoint
    ? ''
    : `<text x="${icon === undefined ? width * cfg.half : at + cfg.step.icon + cfg.letters.beside}" y="${height * cfg.half}" dy="0.34em"${icon === undefined ? ' text-anchor="middle"' : ''}>${safe(called(node))}</text>`;
  const picture =
    icon === undefined ? '' : `<path class="icon" d="${icon}" transform="translate(${at} ${at})"/>`;
  return `<g class="node ${kind}" data-node="${safe(id)}" data-kind="${kind}" style="--at:${layer}" transform="translate(${left} ${top})">${behind}<path class="body" d="${body}"/>${picture}${words}</g>`;
}

function svg(graph: Graph, axis: Axis): { readonly width: number; readonly text: string } {
  const all = plan(graph, axis);
  const ways = graph.edges.map(({ from, to, label }) => {
    const [one, two] = [all.boxes.get(from), all.boxes.get(to)];
    if (!one || !two) {
      throw new Error(`An arrow goes from ${from} to ${to}, and one of them does not exist`);
    }
    const { line, left, top, anchor } = way(one, two, axis, all);
    return {
      line: `<g class="way${label === undefined ? '' : ' maybe'}" data-from="${safe(from)}" data-to="${safe(to)}" style="--at:${one.layer}"><path class="line" d="${line}" marker-end="url(#flow-arrow)"/><path class="light" d="${line}" pathLength="1"/></g>`,
      name:
        label === undefined
          ? ''
          : `<text class="why" x="${left}" y="${top}" text-anchor="${anchor}">${safe(label)}</text>`,
    };
  });
  // Ways with the same name that end at the same node share it. Names lie above all lines.
  const lines = [...ways.map(({ line }) => line), ...new Set(ways.map(({ name }) => name))].join(
    '',
  );
  const [width, height] = [Math.ceil(all.width), Math.ceil(all.height)];
  const text = `<svg class="${axis}" style="--beats:${Math.max(...[...all.boxes.values()].map(({ layer }) => layer))}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true">${lines}${[...all.boxes.values()].map((box) => shape(box)).join('')}</svg>`;
  return { width, text };
}

/**
 * Says a graph in words, for people who cannot see it and for programs.
 *
 * @param graph - The shape of a workflow or a graph.
 * @returns Each node with what comes after it.
 */
export function say(graph: Graph): string {
  const { nodes, edges } = graph;
  const names = new Map(nodes.map(({ id, label }) => [id, label]));
  return nodes
    .flatMap(({ id, label }) => {
      const next = edges
        .filter(({ from }) => from === id)
        .map(({ to, label: why }) => `${names.get(to)}${why === undefined ? '' : ` (${why})`}`);
      return next.length > 0 ? [`${label} → ${next.join(', ')}`] : [];
    })
    .join('; ');
}

/**
 * Draws a workflow or a graph, from left to right if that fits, and from top to bottom for phones.
 *
 * @param name - What the code calls it.
 * @param title - Its name for people.
 * @param graph - Its shape.
 * @returns One line of HTML, so that Markdown leaves it alone.
 */
export function figure(name: string, title: string, graph: Graph): string {
  const right = svg(graph, 'right');
  const isFit = right.width <= cfg.widest;
  const arrow = `<svg class="defs" width="0" height="0" aria-hidden="true"><marker id="flow-arrow" viewBox="0 0 6 6" refX="1" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L6 3L0 6z"/></marker></svg>`;
  const words = safe(say(graph));
  return `<figure class="flow not-content${isFit ? ' both' : ''}" role="img" aria-label="${safe(title)}: ${words}" data-words="${words}"><figcaption><b>${safe(title)}</b><code>${safe(name)}.graph</code></figcaption>${arrow}${isFit ? right.text : ''}${svg(graph, 'down').text}</figure>`;
}
