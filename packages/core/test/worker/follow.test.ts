import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  FailedError,
  NotFoundError,
  StoppedError,
  SuspendedError,
  createEvents,
  createKit,
  createStore,
} from '#src/index';
import type { App, Context, Events, Store } from '#src/index';
import { log } from '#test/log';

type Deps = { hook: (ctx: Context) => Promise<unknown> };

const { tool, start } = createKit<Deps>();
const quick = { poll: 5 };

const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string(),
  needs: ['hook'],
  run: async ({ deps, ...ctx }) => deps.hook(ctx),
});
const other = tool({ ...work, id: 'other' });

type Place = { readonly store: Store; readonly events: Events };
type Tools = { readonly work: typeof work; readonly other: typeof other };
type Process = App<Tools>;

function boot(hook: Deps['hook'], place: Place): Process {
  return start({ ...place, log, tools: { work, other }, deps: { hook } });
}

// Two processes that share a store and events.
function pair(hook: Deps['hook']): readonly [Process, Process] {
  const shared = { store: createStore(), events: createEvents() };
  return [boot(hook, shared), boot(hook, shared)];
}

async function read(stream: AsyncIterable<unknown>): Promise<readonly unknown[]> {
  const seen: unknown[] = [];
  for await (const event of stream) {
    seen.push(event);
  }
  return seen;
}

function talk(ctx: Context, text: string): void {
  ctx.scope.emit?.({ type: 'text', text, message: 'm', path: ctx.run.path });
}

async function reason(failing: Promise<unknown>): Promise<unknown> {
  const [res] = await Promise.allSettled([failing]);
  return res.status === 'rejected' ? res.reason : undefined;
}

// A tool that writes before and after a moment that the test chooses.
function story(): Deps & { readonly half: Promise<boolean>; readonly go: (now: boolean) => void } {
  const half = Promise.withResolvers<boolean>();
  const go = Promise.withResolvers<boolean>();
  const hook: Deps['hook'] = async (ctx) => {
    talk(ctx, 'Once ');
    talk(ctx, 'upon ');
    half.resolve(true);
    await go.promise;
    talk(ctx, 'a ');
    talk(ctx, 'time');
    return { done: true };
  };
  return { hook, half: half.promise, go: go.resolve };
}

describe('following a run', () => {
  test.each([
    ['this process', 0],
    ['another process', 1],
  ] as const)('someone who joins late in %s misses nothing', async (_name, at) => {
    const { hook, half, go } = story();
    const apps = pair(hook);
    const first = apps[0].stream('work', 'a');
    await half;
    const late = apps[at].follow('work', first.id);
    const texts = read(late.text());
    await vi.waitFor(async () => {
      const again = apps[at].follow('work', first.id).text()[Symbol.asyncIterator]();

      await expect(again.next()).resolves.toMatchObject({ value: 'Once upon ' });
    });
    go(true);
    const heard = await texts;

    expect(heard[0]).toBe('Once upon ');
    expect(heard.join('')).toBe('Once upon a time');
    await expect(late.result).resolves.toStrictEqual({ done: true });
  });

  test('a queued run is followed from before it starts', async () => {
    const [from, to] = pair(async (ctx) => {
      ctx.emit(1);
      return 'ok';
    });
    const stream = from.follow('work', await from.queue('work', 'a'));
    const seen = read(stream);
    const worker = to.work();

    await expect(stream.result).resolves.toBe('ok');
    await expect(seen).resolves.toMatchObject([
      { type: 'start', input: 'a', path: ['work'] },
      { type: 'data', data: 1, path: ['work'] },
      { type: 'end', data: 'ok', path: ['work'] },
    ]);

    await worker.stop();
  });

  test('it stays through waits and new tries', async () => {
    const last = vi.fn<() => Promise<string>>().mockResolvedValue('ok');
    last.mockRejectedValueOnce(new Error('Not yet')).mockRejectedValueOnce(new Error('Not yet'));
    const hook: Deps['hook'] = async (ctx) => {
      ctx.emit(last.mock.calls.length);
      await ctx.sleep(1);
      return last();
    };
    const [from, to] = pair(hook);
    const id = await from.queue('work', 'a', { retry: { max: 2, delay: 1 } });
    const stream = from.follow('work', id);
    const seen = read(stream);
    const worker = to.work(quick);

    await expect(stream.result).resolves.toBe('ok');

    await worker.stop();

    const events = await seen;

    expect(events.at(-1)).toMatchObject({ type: 'end', data: 'ok', path: ['work'] });
  });

  test('a run that has ended gives its result, and one that never was is an error', async () => {
    const [from, to] = pair(async () => 'ok');
    const id = await from.queue('work', 'a');
    const worker = to.work(quick);
    await from.result('work', id);
    const stream = from.follow('work', id);

    await expect(stream.result).resolves.toBe('ok');
    await expect(read(stream)).resolves.toStrictEqual([]);
    await expect(from.follow('other', id).result).rejects.toBeInstanceOf(NotFoundError);
    await expect(from.follow('work', 'none').result).rejects.toBeInstanceOf(NotFoundError);

    await worker.stop();
  });

  test('it fails like the run', async () => {
    const wait = Promise.withResolvers<boolean>();
    const ends: Record<string, (ctx: Context) => Promise<unknown>> = {
      asks: async ({ ask }) => ask('Sure?', z.string()),
      fails: async () => {
        throw new Error('Closed');
      },
      stops: async ({ sleep }) => sleep(60_000),
    };
    const [first, second] = pair(async (ctx) => {
      await wait.promise;
      return ends[ctx.run.id]?.(ctx);
    });
    const names = ['asks', 'fails', 'stops'] as const;
    const own = names.map((id) => first.stream('work', 'a', { id }));
    const late = names.map((id) => second.follow('work', id));
    const events = late.map(async (stream) => stream[Symbol.asyncIterator]().next());
    await Promise.all(events);
    wait.resolve(true);
    await second.stop('stops');
    const [asks, fails, stops] = await Promise.all(late.map(async ({ result }) => reason(result)));
    await Promise.allSettled(own.map(async ({ result }) => result));

    expect(asks).toMatchObject({ name: SuspendedError.name, id: 'asks', question: 'Sure?' });
    expect(fails).toBeInstanceOf(FailedError);
    expect(fails).toMatchObject({ reason: 'Closed' });
    expect(stops).toBeInstanceOf(StoppedError);
  });

  test('it can be given up, and the run goes on', async () => {
    const { hook, half, go } = story();
    const [first, second] = pair(hook);
    const own = first.stream('work', 'a');
    await half;
    const stop = new AbortController();
    const late = second.follow('work', own.id, { signal: stop.signal });
    const texts = late.text()[Symbol.asyncIterator]();
    await texts.next();
    stop.abort(new Error('Enough'));

    await expect(late.result).rejects.toThrow('Enough');
    await expect(texts.next()).resolves.toMatchObject({ done: true });

    go(true);

    await expect(own.result).resolves.toStrictEqual({ done: true });
  });
});
