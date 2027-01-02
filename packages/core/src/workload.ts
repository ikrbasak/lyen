import { prompt } from '#src/agent/prompt';
import type { RunFilter, RunInfo } from '#src/run/record';
import { find } from '#src/tool/exec';
import type { Bag, Unit } from '#src/tool/exec';
import { json } from '#src/tool/schema';
import type { Part, Traits } from '#src/tool/tool';
import type { Tools } from '#src/tool/tools';
import type { Graph } from '#src/workflow/draw';

/** What kind of thing an app can run. A graph is a `workflow` too. */
export type WorkKind = 'tool' | 'agent' | 'workflow';

/** Something that an app can run, as listed by `app.list`. */
export type Workload<TKey extends string = string> = {
  /** The name that `app.run` and the other methods take. */
  readonly key: TKey;
  readonly kind: WorkKind;
  readonly id: string;
  /** What people see. */
  readonly name: string;
  readonly description: string;
};

/** A tool or a skill that something is made of. */
export type WorkPart = {
  readonly id: string;
  readonly kind: WorkKind | 'skill';
  readonly name: string;
  readonly description: string;
  /** What it takes, as JSON Schema. A skill takes nothing, and some inputs cannot be described. */
  readonly input?: Readonly<Record<string, unknown>>;
  readonly agent?: Traits;
  /** The ids of what it is made of itself. They are in the same list. */
  readonly parts: readonly string[];
};

/** All about something that an app can run, as plain data that can be sent as JSON. */
export type WorkloadDetails<TKey extends string = string> = {
  /** What it takes, as JSON Schema. */
  readonly input: Readonly<Record<string, unknown>>;
  /** The names of the dependencies that it and its parts use. */
  readonly needs: readonly string[];
  /** Everything it is made of, however deep, each once. */
  readonly parts: readonly WorkPart[];
  /** Its model, instructions, limits and so on, if it is an agent. */
  readonly agent?: Traits;
  /** The steps of a workflow or graph. */
  readonly graph?: Graph;
} & Workload<TKey>;

/** What an app can tell about what it runs. */
export type Listing<TTools extends Tools<never>> = {
  /**
   * Lists everything that can be run: agents, workflows and graphs, then tools.
   *
   * @example
   * ```ts
   * const names = app.list().map(({ key, kind }) => `${kind} ${key}`);
   * ```
   */
  list: () => readonly Workload<keyof TTools & string>[];
  /**
   * Describes one of them: what it takes, needs and is made of. An interface can
   * make a form of `input` and a drawing of `graph`. The name can come from outside, such as from an
   * address. Throws a {@link NotFoundError}
   * if there is none with this name.
   *
   * @example
   * ```ts
   * const { input, graph } = app.about("checkout");
   * ```
   */
  about: (name: string) => WorkloadDetails<keyof TTools & string>;
  /**
   * Lists the saved runs: queued, paused, stopped, failed, or still running. Finished
   * runs are not kept, see `createHistory` for those. The oldest comes first, if the ids are
   * those that Lyen makes. The list has the runs of everyone, so filter it before a person sees it.
   *
   * @example
   * ```ts
   * const waiting = await app.runs({ status: "paused", first: 20 });
   * ```
   */
  runs: (filter?: RunFilter) => Promise<readonly RunInfo[]>;
};

function graphof(tool: object): Graph | undefined {
  const shape: { readonly graph?: Graph } = tool;
  return shape.graph;
}

export function kindof(tool: Pick<Unit, 'input'>): WorkKind {
  if (tool.input === prompt) {
    return 'agent';
  }
  return graphof(tool) ? 'workflow' : 'tool';
}

function isunit(part: Part): part is Part & Unit {
  return 'input' in part && 'run' in part;
}

function text(part: Part, key: 'name' | 'description'): string {
  const value: unknown = Reflect.get(part, key);
  return typeof value === 'string' ? value : '';
}

// Parts never have to be described to a model, so nobody has checked that they can be.
function inputof(part: Part): WorkPart['input'] {
  try {
    return isunit(part) ? json(part.input) : undefined;
  } catch {
    return undefined;
  }
}

function traitsof({ traits }: Part): Pick<WorkPart, 'agent'> {
  return traits ? { agent: { ...traits } } : {};
}

function collect(parts: readonly Part[], seen: Map<string, WorkPart>): void {
  for (const part of parts) {
    const { id, parts: inner = [] } = part;
    if (!seen.has(id)) {
      const input = inputof(part);
      seen.set(id, {
        id,
        kind: isunit(part) ? kindof(part) : 'skill',
        name: text(part, 'name'),
        description: text(part, 'description'),
        ...(input && { input }),
        ...traitsof(part),
        parts: inner.map((item) => item.id),
      });
      collect(inner, seen);
    }
  }
}

function brief(key: string, tool: Unit): Workload {
  const { id, name, description } = tool;
  return { key, kind: kindof(tool), id, name, description };
}

export function listing(tools: Tools<Bag>): Pick<Listing<Tools<Bag>>, 'list' | 'about'> {
  const res: Pick<Listing<Tools<Bag>>, 'list' | 'about'> = {
    list: () => Object.entries(tools).map(([key, tool]) => brief(key, tool)),
    about: (key) => {
      const tool = find(tools, key);
      const parts = new Map<string, WorkPart>();
      collect(tool.parts ?? [], parts);
      const graph = graphof(tool);
      return {
        ...brief(key, tool),
        input: json(tool.input),
        needs: tool.needs,
        parts: [...parts.values()],
        ...traitsof(tool),
        ...(graph && { graph }),
      };
    },
  };
  return res;
}
