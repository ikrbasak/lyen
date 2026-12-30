import { many } from '#src/run/many';
import { nest } from '#src/run/nest';
import { context, details } from '#src/run/scope';
import type { Run, Scope } from '#src/run/scope';
import { exec, find } from '#src/tool/exec';
import type { Bag, Unit } from '#src/tool/exec';
import type { Schema } from '#src/tool/schema';
import type { Drawing } from '#src/workflow/draw';

/** What the functions of a workflow get. */
export interface Point<TData, TInput> {
  /** What the stage before returned. */
  readonly data: TData;
  /** What the workflow was started with. */
  readonly input: TInput;
  readonly run: Run;
}

export interface Work extends Omit<Point<unknown, unknown>, 'run'> {
  readonly deps: Bag;
  readonly scope: Scope;
}

export interface Stage extends Drawing {
  readonly needs: readonly string[];
  readonly run: (work: Work) => Promise<unknown>;
}

type Units = Readonly<Record<string, Unit>>;
export type Pure<TData> = (at: Point<unknown, unknown>) => TData | Promise<TData>;

function needsof(tools: Units): readonly string[] {
  return Object.values(tools).flatMap(({ needs }) => needs);
}

export function step(tool: Unit): Stage {
  return {
    kind: 'step',
    label: tool.id,
    needs: tool.needs,
    run: async ({ data, deps, scope }): Promise<unknown> =>
      exec({ name: tool.id, tool, deps, input: data, scope }),
  };
}

export function map(change: Pure<unknown>): Stage {
  return {
    kind: 'map',
    label: 'map',
    needs: [],
    run: async ({ data, input, scope }): Promise<unknown> =>
      change({ data, input, run: details(scope) }),
  };
}

export function parallel(tools: Units): Stage {
  const list = Object.entries(tools);
  return {
    kind: 'step',
    label: 'parallel',
    inner: Object.keys(tools),
    needs: needsof(tools),
    run: async ({ data, deps, scope }): Promise<unknown> => {
      const res = await many(scope, { count: list.length }, async (at, own) => {
        const [name, tool] = list[at] ?? [];
        return name !== undefined && tool && exec({ name, tool, deps, input: data, scope: own });
      });
      return Object.fromEntries(list.map(([name], at) => [name, res[at]]));
    },
  };
}

interface Chosen {
  readonly key: string;
  readonly state: unknown;
}

function ischosen(state: unknown): state is Chosen {
  return typeof state === 'object' && state !== null && 'key' in state;
}

export function branch(choose: Pure<string>, tools: Units): Stage {
  return {
    kind: 'choice',
    label: 'choose',
    inner: Object.keys(tools),
    needs: needsof(tools),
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

interface Round {
  readonly count: number;
  readonly data: unknown;
  readonly state: unknown;
}

function isround(state: unknown): state is Round {
  return typeof state === 'object' && state !== null && 'count' in state;
}

export function loop(
  tool: Unit,
  until: (at: { data: unknown; count: number; run: Run }) => boolean | Promise<boolean>,
): Stage {
  return {
    kind: 'loop',
    label: tool.id,
    needs: tool.needs,
    run: async ({ data: first, deps, scope }): Promise<unknown> => {
      let saved = isround(scope.state) ? scope.state : undefined;
      let data = saved ? saved.data : first;
      for (let count = saved?.count ?? 0; ; count += 1) {
        scope.signal.throwIfAborted();
        const input = data;
        data = await nest(
          scope,
          saved,
          (state): Round => ({ count, data: input, state }),
          async (own) => exec({ name: tool.id, tool, deps, input, scope: own }),
        );
        saved = undefined;
        if (await until({ data, count: count + 1, run: details(scope) })) {
          return data;
        }
        await scope.save?.({ count: count + 1, data, state: undefined } satisfies Round);
      }
    },
  };
}

export function each(tool: Unit, limit: number | undefined): Stage {
  return {
    kind: 'each',
    label: `each: ${tool.id}`,
    needs: tool.needs,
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
    kind: 'sleep',
    label: `sleep ${delay} ms`,
    needs: [],
    run: async ({ data, scope }): Promise<unknown> => {
      await context('sleep', scope).sleep(delay);
      return data;
    },
  };
}

export function ask(question: Pure<unknown>, schema: Schema): Stage {
  return {
    kind: 'ask',
    label: 'ask',
    needs: [],
    run: async ({ data, input, scope }): Promise<unknown> => {
      const text = await question({ data, input, run: details(scope) });
      return { data, answer: await context('ask', scope).ask(text, schema) };
    },
  };
}
