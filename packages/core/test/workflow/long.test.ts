import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createKit, createStore } from '#src/index';
import type { Store, Tool } from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';

const { tool, graph, workflow, start } = createKit();
const about = { name: 'Test', description: 'Tests', input: z.number() } as const;

type Plain = Tool<Record<never, never>, never, typeof about.input, number>;

// A graph whose nodes are only known at run time.
type Growing = Plain & {
  readonly node: (
    name: string,
    part: Plain,
    opts: {
      readonly after?: readonly string[];
      readonly with: (at: { readonly results: Readonly<Record<string, number>> }) => number;
    },
  ) => Growing;
  readonly end: (make: (at: { readonly results: unknown }) => number) => Plain;
};

function isgrowing(value: object): value is Growing {
  return 'node' in value;
}

const add = tool({ ...about, id: 'add', needs: [], run: async ({ input }) => input + 1 });
const twice = tool({
  ...about,
  id: 'twice',
  needs: [],
  run: async ({ input, step }) => {
    const half = await step(async () => input);
    return step(async () => half + input);
  },
});

// Each node waits for the one before it.
function deep(size: number, part: Plain = add): Plain {
  let last: object = graph({ ...about, id: 'deep' });
  for (let at = 0; at < size; at += 1) {
    const before = `n${at - 1}`;
    last = isgrowing(last)
      ? last.node(`n${at}`, part, {
          after: at > 0 ? [before] : [],
          with: ({ results }) => results[before] ?? 0,
        })
      : last;
  }
  return isgrowing(last) ? last.end(() => size) : add;
}

function flow(size: number, part: Plain = add): Plain {
  let last = workflow({ ...about, id: 'flow' }).step(part);
  for (let at = 1; at < size; at += 1) {
    last = last.step(part);
  }
  return last;
}

function wide(size: number): Plain {
  return graph({ ...about, id: 'wide' })
    .each('all', twice, { with: () => Array.from({ length: size }, (_item, at) => at), limit: 10 })
    .end(({ results }) => results.all.length);
}

function steps(size: number): Plain {
  return tool({
    ...about,
    id: 'steps',
    needs: [],
    run: async ({ step }) => {
      for (let at = 0; at < size; at += 1) {
        await step(async () => at);
      }
      return size;
    },
  });
}

type Left = { readonly store: Store; readonly count: number };

// Keeps what the store holds after each write of progress, as a crash would leave it, and how much was done then.
function watched(
  base: Store,
  done: readonly number[],
): { readonly store: Store; readonly left: readonly Left[] } {
  const left: Left[] = [];
  const store: Store = {
    ...base,
    set: async (key, value) => {
      await base.set(key, value);
      if (key.startsWith('log/')) {
        left.push({ store: await crashed(base), count: done.length });
      }
    },
  };
  return { store, left };
}

async function written(part: Plain): Promise<number> {
  const base = createStore();
  let size = 0;
  const store: Store = {
    ...base,
    set: async (key, value) => {
      size += JSON.stringify(value).length;
      await base.set(key, value);
    },
  };
  await start({ tools: { part }, store, log }).run('part', 0);
  return size;
}

function tracked(): { readonly part: Plain; readonly ran: number[] } {
  const ran: number[] = [];
  const part = tool({
    ...add,
    run: async ({ input }) => {
      ran.push(input);
      return input + 1;
    },
  });
  return { part, ran };
}

describe('long workflows and graphs', () => {
  test.each([
    { name: 'a deep graph', make: deep },
    { name: 'a workflow', make: flow },
    { name: 'a list', make: wide },
    { name: 'a tool with steps', make: steps },
  ])('twice as many parts of $name write about twice as much', async ({ make }) => {
    const [half, whole] = await Promise.all([written(make(200)), written(make(400))]);

    // It would be four times as much if all of it was written each time.
    expect(whole / half).toBeLessThan(2.3);
  });

  test.each([
    { name: 'graph', make: deep },
    { name: 'workflow', make: flow },
  ])('adding to a $name does not go through all that is there', async ({ make }) => {
    let reads = 0;
    const part: Plain = {
      ...add,
      get needs() {
        reads += 1;
        return [];
      },
    };
    await start({ tools: { part: make(200, part) }, log }).run('part', 0);

    expect(reads).toBeLessThan(200 * 4);
  });

  test('a crash after any write repeats nothing, also after a crash before', async () => {
    const { part, ran } = tracked();
    const inner = deep(8, part);
    const tools = {
      outer: workflow({ ...about, id: 'outer' })
        .step(inner)
        .step(inner),
    };
    const first = watched(createStore(), ran);
    await start({ tools, store: first.store, log }).run('outer', 0, { id: 'one' });
    const all = ran.splice(0);

    expect(all).toHaveLength(16);
    expect(first.left.length).toBeGreaterThan(16);

    for (const { store, count } of first.left) {
      const second = watched(store, ran);
      const app = start({ tools, store: second.store, log });

      await expect(app.continue('outer', 'one')).resolves.toBe(8);

      const rest = ran.splice(0);

      expect(rest).toStrictEqual(all.slice(count));

      for (const again of second.left) {
        await start({ tools, store: again.store, log }).continue('outer', 'one');

        expect(ran.splice(0)).toStrictEqual(rest.slice(again.count));
      }
    }
  });

  test('a run that an older version saved goes on', async () => {
    const { part, ran } = tracked();
    const store = createStore();
    const from = '000000000000001';
    const last = '000000000000002/000000001';
    const row = { id: 'one', name: 'part', input: 0, status: 'running', time: 1 };
    await store.set('run/one', { ...row, question: undefined, inbox: [], from, last: from });
    await store.set('log/one/000000000000002/000000000', {
      items: [{ value: 1 }],
      first: 0,
      state: { done: { 0: { '#': 0 } }, open: {} },
      inbox: [],
    });
    await store.set(`log/one/${last}`, {
      items: [{ value: 2 }],
      first: 1,
      state: { done: { 0: { '#': 0 }, 1: { '#': 1 } }, open: { 0: undefined, 1: undefined } },
      inbox: [],
    });
    const app = start({ tools: { part: deep(4, part) }, store, log });

    await expect(app.continue('part', 'one')).resolves.toBe(4);
    expect(ran).toStrictEqual([2, 3]);
  });
});
