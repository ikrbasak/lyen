import { type } from 'arktype';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { DeclinedError, NotFoundError, createKit, createStore } from '#src/index';
import type { Event, Tracer } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { mail: { send(to: string): Promise<string> } };

const { tool, start } = createKit<Deps>();

describe('runs', () => {
  test('a name from Object.prototype is not a tool', async () => {
    const echo = tool({
      id: 'echo',
      name: 'echo',
      description: 'echo',
      input: z.string(),
      needs: [],
      run: async ({ input }) => input,
    });
    const app = start({ tools: { echo }, log });

    // @ts-expect-error constructor is not registered
    await expect(app.run('constructor', '')).rejects.toBeInstanceOf(NotFoundError);
  });

  test('ask pauses, and resume continues with the answer', async () => {
    const refund = tool({
      id: 'refund',
      name: 'refund',
      description: 'refund',
      input: z.string(),
      needs: [],
      run: async ({ input, ask }) => {
        const amount = await ask({ text: 'How much?' }, z.number());
        const sure = await ask({ text: `Refund ${amount}?` }, type('boolean'));
        return { input, amount, sure };
      },
    });
    const app = start({ tools: { refund }, log });

    const first = await paused(app.run('refund', 'o1'));

    expect(first.question).toStrictEqual({ text: 'How much?' });

    const second = await paused(app.resume('refund', first.id, 20));

    expect(second.id).toBe(first.id);
    expect(second.question).toStrictEqual({ text: 'Refund 20?' });
    await expect(app.resume('refund', first.id, true)).resolves.toStrictEqual({
      input: 'o1',
      amount: 20,
      sure: true,
    });
    await expect(app.resume('refund', first.id, true)).rejects.toBeInstanceOf(NotFoundError);
  });

  test('a wrong answer leaves the run paused', async () => {
    const pick = tool({
      id: 'pick',
      name: 'pick',
      description: 'pick',
      input: z.string(),
      needs: [],
      run: async ({ ask }) => ask('Which?', z.number()),
    });
    const app = start({ tools: { pick }, log });
    const { id } = await paused(app.run('pick', ''));

    await expect(app.resume('pick', id, 'x')).rejects.toThrow('Invalid input for tool "pick"');
    await expect(app.resume('pick', id, 3)).resolves.toBe(3);
  });

  test('a paused run continues in another app with the same store', async () => {
    const send = vi.fn<Deps['mail']['send']>(async (to) => `sent ${to}`);
    const invite = tool({
      id: 'invite',
      name: 'invite',
      description: 'invite',
      input: z.string(),
      needs: ['mail'],
      run: async ({ input, deps, ask, step }) => {
        const sent = await step(async () => deps.mail.send(input));
        const seen = await ask('Did it arrive?', z.boolean());
        return { sent, seen };
      },
    });
    const store = createStore();
    const opts = { log, tools: { invite }, deps: { mail: { send } }, store };
    const { id } = await paused(start(opts).run('invite', 'ada'));

    await expect(start(opts).resume('invite', id, true)).resolves.toStrictEqual({
      sent: 'sent ada',
      seen: true,
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('approve asks before the tool runs', async () => {
    const send = vi.fn<Deps['mail']['send']>(async (to) => to);
    const mail = tool({
      id: 'mail',
      name: 'mail',
      description: 'mail',
      input: z.string(),
      needs: ['mail'],
      approve: true,
      run: async ({ input, deps, ask }) => {
        const who = await ask('Who signs?', z.string());
        return deps.mail.send(`${input} from ${who}`);
      },
    });
    const app = start({ tools: { mail }, deps: { mail: { send } }, log });

    const no = await paused(app.run('mail', 'ada'));

    expect(no.question).toStrictEqual({
      type: 'approval',
      tool: 'mail',
      name: 'mail',
      description: 'mail',
      input: 'ada',
    });
    await expect(app.resume('mail', no.id, false)).rejects.toBeInstanceOf(DeclinedError);
    expect(send).not.toHaveBeenCalled();

    const yes = await paused(app.run('mail', 'ada'));
    const next = await paused(app.resume('mail', yes.id, true));

    expect(next.question).toBe('Who signs?');
    await expect(app.resume('mail', yes.id, 'bob')).resolves.toBe('ada from bob');
  });

  test('retries errors, up to the limit', async () => {
    const work = vi.fn<() => Promise<string>>();
    work.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce('ok');
    const flaky = tool({
      id: 'flaky',
      name: 'flaky',
      description: 'flaky',
      input: z.string(),
      needs: [],
      retry: { max: 1 },
      run: async () => work(),
    });
    const app = start({ tools: { flaky }, log });

    await expect(app.run('flaky', '')).resolves.toBe('ok');

    work.mockRejectedValue(new Error('down'));

    await expect(app.run('flaky', '')).rejects.toThrow('down');
    expect(work).toHaveBeenCalledTimes(4);
  });

  test('a timeout and a cancel both abort the tool', async () => {
    const seen: boolean[] = [];
    const slow = tool({
      id: 'slow',
      name: 'slow',
      description: 'slow',
      input: z.string(),
      needs: [],
      timeout: 20,
      run: async ({ signal, sleep }) => {
        signal.addEventListener('abort', () => {
          seen.push(true);
        });
        await sleep(5000);
      },
    });
    const app = start({ tools: { slow }, log });
    const stop = new AbortController();

    await expect(app.run('slow', '')).rejects.toThrow('timeout');

    const run = app.run('slow', '', { signal: stop.signal });
    stop.abort(new Error('stopped'));

    await expect(run).rejects.toThrow('stopped');
    expect(seen).toContain(true);
  });

  test('stream reports events and the result', async () => {
    const count = tool({
      id: 'count',
      name: 'count',
      description: 'count',
      input: z.number(),
      needs: [],
      run: async ({ input, emit }) => {
        emit({ half: input / 2 });
        return input;
      },
    });
    const stream = start({ tools: { count }, log }).stream('count', 4);
    const events: Event[] = [];
    for await (const event of stream) {
      events.push(event);
    }

    expect(events).toMatchObject([
      { type: 'start', input: 4, path: ['count'] },
      { type: 'data', data: { half: 2 }, path: ['count'] },
      { type: 'end', data: 4, path: ['count'] },
    ]);
    await expect(stream.result).resolves.toBe(4);
  });

  test('a failing stream ends, and only the result rejects', async () => {
    const bad = tool({
      id: 'bad',
      name: 'bad',
      description: 'bad',
      input: z.string(),
      needs: [],
      run: async () => {
        throw new Error('boom');
      },
    });
    const stream = start({ tools: { bad }, log }).stream('bad', '');
    const seen = await Array.fromAsync(stream, (event) => event.type);

    expect(seen).toStrictEqual(['start', 'fail']);
    await expect(stream.result).rejects.toThrow('boom');
  });

  test('traces a tool from start to end, and its failure', async () => {
    const lines: unknown[] = [];
    const trace: Tracer = {
      start: ({ name, kind }) => {
        lines.push(`${kind} ${name}`);
        return {
          end: (): void => {
            lines.push('end');
          },
          fail: (error): void => {
            lines.push(error);
          },
        };
      },
    };
    const boom = new Error('boom');
    const work = vi.fn<() => Promise<string>>().mockResolvedValueOnce('ok').mockRejectedValue(boom);
    const flaky = tool({
      id: 'flaky',
      name: 'flaky',
      description: 'flaky',
      input: z.string(),
      needs: [],
      run: async () => work(),
    });
    const app = start({ tools: { flaky }, trace, log });
    await app.run('flaky', '');

    await expect(app.run('flaky', '')).rejects.toBe(boom);

    expect(lines).toStrictEqual(['tool flaky', 'end', 'tool flaky', boom]);
  });
});
