import { many } from '#src/run/many';
import { item } from '#src/run/item';
import { nest } from '#src/run/nest';
import { context } from '#src/run/context';
import { details } from '#src/run/scope';
import type { Topic } from '#src/run/topic';
import type { Run, Scope } from '#src/run/scope';
import { exec, find } from '#src/tool/exec';
import type { Bag, Unit } from '#src/tool/exec';
import type { Schema } from '#src/tool/schema';
import type { Drawing } from '#src/workflow/draw';

/** What the functions of a workflow get. */
export type Point<TData, TInput> = {
  /** What the stage before returned. */
  readonly data: TData;
  /** What the workflow was started with. */
  readonly input: TInput;
  readonly run: Run;
};

export type Work = {
  readonly deps: Bag;
  readonly scope: Scope;
} & Omit<Point<unknown, unknown>, 'run'>;

export type Stage = {
  /** What `app.restart` calls it. */
  readonly name: string;
  readonly parts: readonly Unit[];
  readonly run: (work: Work) => Promise<unknown>;
} & Drawing;

type Units = Readonly<Record<string, Unit>>;
export type Pure<TData> = (at: Point<unknown, unknown>) => TData | Promise<TData>;

type Waiting = {
  readonly match?: Pure<Readonly<Record<string, unknown>>>;
  readonly timeout?: number;
};

export function step(tool: Unit): Stage {
  return {
    name: tool.id,
    kind: 'step',
    label: tool.name,
    parts: [tool],
    run: async ({ data, deps, scope }): Promise<unknown> =>
      exec({ name: tool.id, tool, deps, input: data, scope }),
  };
}

export function map(change: Pure<unknown>): Stage {
  return {
    name: 'map',
    kind: 'map',
    label: 'map',
    parts: [],
    run: async ({ data, input, scope }): Promise<unknown> =>
      change({ data, input, run: details(scope) }),
  };
}

export function parallel(tools: Units): Stage {
  const list = Object.entries(tools);
  return {
    name: 'parallel',
    kind: 'step',
    label: 'parallel',
    inner: Object.keys(tools),
    parts: Object.values(tools),
    run: async ({ data, deps, scope }): Promise<unknown> => {
      const res = await many(scope, { count: list.length }, async (at, own) => {
        const [name, tool] = list[at] ?? [];
        return name !== undefined && tool && exec({ name, tool, deps, input: data, scope: own });
      });
      return Object.fromEntries(list.map(([name], at) => [name, res[at]]));
    },
  };
}

type Chosen = {
  readonly key: string;
  readonly state: unknown;
};

function ischosen(state: unknown): state is Chosen {
  return typeof state === 'object' && state !== null && 'key' in state;
}

export function branch(choose: Pure<string>, tools: Units): Stage {
  return {
    name: 'branch',
    kind: 'choice',
    label: 'choose',
    inner: Object.keys(tools),
    parts: Object.values(tools),
    run: async ({ data, input, deps, scope }): Promise<unknown> => {
      // The choice is kept, because the function may decide otherwise later.
      const saved = ischosen(scope.state) ? scope.state : undefined;
      const key = saved?.key ?? (await choose({ data, input, run: details(scope) }));
      const tool = find(tools, key);
      return nest(
        scope,
        saved,
        (state): Chosen => ({ key, state }),
        async (own) => exec({ name: key, tool, deps, input: data, scope: own }),
      );
    },
  };
}

type Round = {
  readonly count: number;
  /** Wrapped anew for each round, so that it is saved once. */
  readonly data: { readonly value?: unknown };
  readonly state: unknown;
};

function isround(state: unknown): state is Round {
  return typeof state === 'object' && state !== null && 'count' in state;
}

export function loop(
  tool: Unit,
  until: (at: { data: unknown; count: number; run: Run }) => boolean | Promise<boolean>,
): Stage {
  return {
    name: tool.id,
    kind: 'loop',
    label: tool.name,
    parts: [tool],
    run: async ({ data: first, deps, scope }): Promise<unknown> => {
      let saved = isround(scope.state) ? scope.state : undefined;
      let data = saved ? saved.data.value : first;
      for (let count = saved?.count ?? 0; ; count += 1) {
        scope.signal.throwIfAborted();
        const input = data;
        const box = saved?.data ?? item({ value: input });
        data = await nest(
          scope,
          saved,
          (state): Round => ({ count, data: box, state }),
          async (own) => exec({ name: tool.id, tool, deps, input, scope: own }),
        );
        saved = undefined;
        if (await until({ data, count: count + 1, run: details(scope) })) {
          return data;
        }
        await scope.save?.({
          count: count + 1,
          data: item({ value: data }),
          state: undefined,
        } satisfies Round);
      }
    },
  };
}

export function each(tool: Unit, limit: number | undefined): Stage {
  return {
    name: tool.id,
    kind: 'each',
    label: `each: ${tool.name}`,
    parts: [tool],
    run: async ({ data, deps, scope }): Promise<unknown> => {
      const items: readonly unknown[] = Array.isArray(data) ? data : [];
      return many(scope, { count: items.length, limit }, async (at, own) =>
        exec({ name: tool.id, tool, deps, input: items[at], scope: own }),
      );
    },
  };
}

export function sleep(delay: number): Stage {
  return {
    name: 'sleep',
    kind: 'sleep',
    label: `sleep ${delay} ms`,
    parts: [],
    run: async ({ data, scope }): Promise<unknown> => {
      await context('sleep', scope).sleep(delay);
      return data;
    },
  };
}

export function hold(topic: Topic, opts: Waiting): Stage {
  const { match, timeout } = opts;
  return {
    name: 'wait',
    kind: 'wait',
    label: topic.name,
    parts: [],
    run: async ({ data, input, scope }): Promise<unknown> => {
      const values = (await match?.({ data, input, run: details(scope) })) ?? {};
      const more = { match: values, ...(timeout !== undefined && { timeout }) };
      return { data, event: await context('wait', scope).wait(topic, more) };
    },
  };
}

export function ask(question: Pure<unknown>, schema: Schema): Stage {
  return {
    name: 'ask',
    kind: 'ask',
    label: 'ask',
    parts: [],
    run: async ({ data, input, scope }): Promise<unknown> => {
      const text = await question({ data, input, run: details(scope) });
      return { data, answer: await context('ask', scope).ask(text, schema) };
    },
  };
}

/** What a stage returns to end the workflow. */
export class Exit {
  readonly data: unknown;

  constructor(data: unknown) {
    this.data = data;
  }
}

export function exit(when: Pure<boolean>, make: Pure<unknown> = ({ data }) => data): Stage {
  return {
    name: 'exit',
    kind: 'exit',
    label: 'exit',
    parts: [],
    run: async ({ data, input, scope }): Promise<unknown> => {
      const at = { data, input, run: details(scope) };
      return (await when(at)) ? new Exit(await make(at)) : data;
    },
  };
}
