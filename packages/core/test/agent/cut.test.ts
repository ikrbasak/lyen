import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  CutError,
  NotFoundError,
  SuspendedError,
  createKit,
  createMemory,
  createStore,
  mockModel,
} from '#src/index';
import type { Agent, App, Message, Model, ModelPart, Schema, StoredMemory, Tool } from '#src/index';
import { log } from '#test/log';

type Deps = { readonly pay: (signal: AbortSignal) => Promise<string> };
type Apps = App<{ readonly chat: Agent<Deps, 'pay', string> }>;

const { agent, start, tool } = createKit<Deps>();
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: 'Be kind.' };
const talk = { prompt: 'Hi', thread: 't', user: 'ada' };
const usage = { input: 0, output: 0, cached: 0 };

const pay: Tool<Deps, 'pay', Schema<object>, string> = tool({
  id: 'pay',
  name: 'Pay',
  description: 'Pays',
  input: z.object({}),
  needs: ['pay'],
  run: async ({ deps, signal }) => deps.pay(signal),
});

async function forever(signal: AbortSignal): Promise<never> {
  const over = Promise.withResolvers<never>();
  signal.addEventListener('abort', () => {
    over.reject(signal.reason);
  });
  return over.promise;
}

// Gives each answer in turn. The last one never ends.
function endless(...answers: readonly (readonly ModelPart[])[]): Model {
  const left = [...answers];
  return {
    id: 'endless',
    async *stream({ signal }): AsyncGenerator<ModelPart> {
      yield* left.shift() ?? [];
      await (left.length === 0 && forever(signal));
      yield { type: 'finish', reason: 'stop', usage };
    },
  };
}

// Notes what a model writes, before anyone reads it.
function loud(model: Model, wrote: string[]): Model {
  return {
    id: 'loud',
    async *stream(req): AsyncGenerator<ModelPart> {
      for await (const part of model.stream(req)) {
        wrote.push(...(part.type === 'text' ? [part.text] : []));
        yield part;
      }
    },
  };
}

type Setup = {
  readonly app: Apps;
  readonly memory: StoredMemory;
  readonly stop: AbortController;
  /** Runs the agent, and stops it once it has written so much. */
  readonly until: (written: string, got: string) => Promise<readonly Message[]>;
};

function setup(model: Model, work: Deps['pay'] = async () => 'paid'): Setup {
  const memory = createMemory({ store: createStore() });
  const chat = agent({ ...about, model, memory, tools: { pay } });
  const app = start({ agents: { chat }, deps: { pay: work }, log });
  const stop = new AbortController();
  return {
    app,
    memory,
    stop,
    until: async (written, got): Promise<readonly Message[]> => {
      const stream = app.stream('chat', talk, { signal: stop.signal });
      let text = '';
      for await (const piece of stream.text()) {
        text += piece;
        if (text === written) {
          stop.abort(new CutError(got));
        }
      }

      await expect(stream.result).rejects.toBeInstanceOf(CutError);

      return memory.read('t');
    },
  };
}

const asked: Message = { role: 'user', content: 'Hi' };
const text = (words: string): Message => ({
  role: 'assistant',
  content: [{ type: 'text', text: words }],
});
const call = { type: 'call', id: 'c1', name: 'pay', input: {} } as const;
const paid = { type: 'result', id: 'c1', name: 'pay', data: 'paid', failed: false } as const;

describe('an answer that is cut off', () => {
  test('while it is written, only what the person got is kept', async () => {
    const model = endless([
      { type: 'text', text: 'It is sunny. ' },
      { type: 'text', text: 'And warm.' },
    ]);
    const { until } = setup(model);

    await expect(until('It is sunny. And warm.', 'It is sunny. ')).resolves.toStrictEqual([
      asked,
      text('It is sunny. '),
    ]);
  });

  test('before anything was heard, the question is kept', async () => {
    const { until } = setup(endless([{ type: 'text', text: 'It' }]));

    await expect(until('It', '')).resolves.toStrictEqual([asked]);
  });

  test('what tools have done stays, and what was said before them is cut too', async () => {
    const meta = { itemId: 'msg_1' };
    const model = endless(
      [{ type: 'text', text: 'I pay now.', meta }, call],
      [{ type: 'text', text: 'Done.' }],
    );
    const { until } = setup(model);

    await expect(until('I pay now.Done.', 'I pay')).resolves.toStrictEqual([
      asked,
      { role: 'assistant', content: [{ type: 'text', text: 'I pay' }, call] },
      { role: 'tool', content: [paid] },
    ]);
  });

  test('an open call gets a result, so that the conversation can go on', async () => {
    const begun = Promise.withResolvers<boolean>();
    const model = endless([call], []);
    const { app, memory, stop } = setup(model, async (signal) => {
      begun.resolve(true);
      return forever(signal);
    });
    const run = app.run('chat', talk, { signal: stop.signal });
    await begun.promise;
    stop.abort(new CutError(''));

    await expect(run).rejects.toBeInstanceOf(CutError);

    const data = 'Interrupted by a new message of the user. It may have done a part of its work.';

    await expect(memory.read('t')).resolves.toStrictEqual([
      asked,
      { role: 'assistant', content: [call] },
      { role: 'tool', content: [{ ...paid, data, failed: true }] },
    ]);
  });

  test('what was said before a pause stays', async () => {
    const wrote: string[] = [];
    const model = endless(
      [
        { type: 'text', text: 'May I?' },
        { ...call, name: 'sure' },
      ],
      [{ type: 'text', text: 'Done.' }],
    );
    const memory = createMemory({ store: createStore() });
    const sure = tool({
      ...pay,
      id: 'sure',
      name: 'Sure',
      needs: [],
      approve: true,
      run: async () => 'paid',
    });
    const chat = agent({ ...about, model: loud(model, wrote), memory, tools: { sure } });
    const app = start({ agents: { chat }, deps: { pay: async () => 'paid' }, log });
    const { id, result } = app.stream('chat', talk);

    await expect(result).rejects.toBeInstanceOf(SuspendedError);

    const stop = new AbortController();
    const run = app.resume('chat', id, true, { signal: stop.signal });

    await expect.poll(() => wrote).toStrictEqual(['May I?', 'Done.']);

    stop.abort(new CutError('Do'));

    await expect(run).rejects.toBeInstanceOf(CutError);
    await expect(memory.read('t')).resolves.toMatchObject([
      asked,
      { content: [{ text: 'May I?' }, { name: 'sure' }] },
      { role: 'tool' },
      { content: [{ text: 'Do' }] },
    ]);
  });

  test('for another reason, nothing is kept', async () => {
    const { app, memory, stop } = setup(endless([{ type: 'text', text: 'It' }]));
    const stream = app.stream('chat', talk, { signal: stop.signal });
    for await (const piece of stream.text()) {
      stop.abort(new Error(`Gone after ${piece}`));
    }

    await expect(stream.result).rejects.toThrow('Gone after It');
    await expect(memory.read('t')).resolves.toStrictEqual([]);
  });

  test('after it was written, a turn can still be cut', async () => {
    const model = mockModel(['It is sunny. And warm.', 'Yes.']);
    const { app, memory } = setup(model);
    const { id, result } = app.stream('chat', talk);
    await result;
    await memory.threads.cut('t', { run: id, text: 'It is' });
    await memory.threads.cut('t', { run: id, text: 'It is' });
    await app.run('chat', { ...talk, prompt: 'And?' });

    expect(model.requests[1]?.messages.slice(1)).toStrictEqual([
      asked,
      text('It is'),
      { role: 'user', content: 'And?' },
    ]);
    await expect(memory.threads.cut('t', { run: 'x', text: '' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(memory.threads.cut('x', { run: id, text: '' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  test('text that is in no message does not count for the next one', async () => {
    const { app, memory } = setup(mockModel(['It is warm.']));
    const { id, result } = app.stream('chat', talk);
    await result;
    await memory.threads.cut('t', { run: id, text: 'I do not know. It is' });

    await expect(memory.read('t')).resolves.toStrictEqual([asked, text('It is')]);
  });
});
