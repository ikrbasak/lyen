import { setTimeout } from 'node:timers/promises';
import { createKit, mockModel } from '@lyen/core';
import type { Message, Model, ModelPart } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { chunks, history } from '#src/index';
import type { ChatOptions, Chunk, Source } from '#src/index';
import { send } from '#test/ui';
import type { Shown } from '#test/ui';

const { tool, agent, start } = createKit<object>();
const log = pino({ enabled: false });
const about = { name: 'Test', description: 'Tests', needs: [] } as const;

const page = tool({
  ...about,
  id: 'page',
  input: z.object({ count: z.number().max(5) }),
  run: async ({ input, emit }) => {
    emit('reading');
    return `page ${input.count}`;
  },
});
const sure = tool({
  ...about,
  id: 'sure',
  input: z.object({}),
  run: async ({ ask }) => ask('Sure?', z.boolean()),
});

const hello: Shown = { id: '1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] };

function chat(...steps: Parameters<typeof mockModel>[0]): (messages: unknown) => Source {
  const own = agent({
    id: 'chat',
    name: 'Chat',
    description: 'Chats',
    instructions: '',
    model: mockModel(steps),
    tools: { page, sure },
  });
  const app = start({ agents: { chat: own }, log });
  return (messages) => app.stream('chat', { messages: history(messages) }, { id: 'one' });
}

async function show(run: ReturnType<typeof chat>, opts?: ChatOptions): Promise<Shown | undefined> {
  return send(hello, { run, opts });
}

async function nil(): Promise<unknown> {
  return undefined;
}

async function* nothing(): AsyncGenerator<never> {
  yield* [];
}

async function fail(error: Error): Promise<never> {
  throw error;
}

// The last chunk before `finish` of a run that rejects.
async function end(error: Error): Promise<Chunk | undefined> {
  const result = fail(error);
  const source: Source = { id: 'one', result, [Symbol.asyncIterator]: nothing };
  const all = await Array.fromAsync(chunks(source));
  return all.at(-2);
}

// Writes a text, in the middle of which a tool ends.
async function* interrupted(over: PromiseWithResolvers<string>): AsyncGenerator<ModelPart> {
  yield { type: 'text', text: 'One ' };
  over.resolve('over');
  await setTimeout(5);
  yield { type: 'text', text: 'two' };
  yield { type: 'finish', reason: 'stop', usage: { input: 0, output: 0, cached: 0 } };
}

// Calls a tool, and then writes while it runs.
function talking(over: PromiseWithResolvers<string>): Model {
  const script = mockModel([[{ name: 'slow', input: {} }]]);
  return {
    id: 'talking',
    stream: (req) => (req.messages.length > 1 ? interrupted(over) : script.stream(req)),
  };
}

describe('streams for useChat', () => {
  test('shows text, and calls of the same tool apart, one of which fails', async () => {
    const run = chat(
      [
        { name: 'page', input: { count: 1 } },
        { name: 'page', input: { count: 9 } },
      ],
      'Two pages',
    );
    const message = await show(run, { error: (error) => `Oh: ${String(error).slice(0, 7)}` });

    expect(message).toMatchObject({ id: 'one', role: 'assistant' });
    expect(message?.parts).toMatchObject([
      { type: 'tool-page', state: 'output-available', input: { count: 1 }, output: 'page 1' },
      { type: 'tool-page', state: 'output-error', input: { count: 9 } },
      { type: 'text', text: 'Two pages', state: 'done' },
    ]);
    expect(JSON.stringify(message?.parts[1])).toContain('Oh: ');
  });

  test('what was shown can be sent back as the history', async () => {
    const run = chat([{ name: 'page', input: { count: 1 } }], 'One page');
    const message = await show(run);
    const back: readonly Message[] = history([hello, message]);

    expect(back).toMatchObject([
      { role: 'user', content: [{ type: 'text', text: 'Hi' }] },
      { role: 'assistant', content: [{ type: 'call', name: 'page', input: { count: 1 } }] },
      { role: 'tool', content: [{ type: 'result', data: 'page 1', failed: false }] },
      { role: 'assistant', content: [{ type: 'text', text: 'One page' }] },
    ]);
  });

  test('tools can be hidden', async () => {
    const run = chat([{ name: 'page', input: { count: 1 } }], 'One page');

    await expect(show(run, { tools: false })).resolves.toMatchObject({
      parts: [{ type: 'text', text: 'One page' }],
    });
  });

  test('a pause shows the question and the run', async () => {
    const run = chat([{ name: 'sure', input: {} }], 'Done');
    const message = await show(run);

    // `useChat` passes a tool in this state to `onToolCall`, so the browser can do the work.
    expect(message?.parts[0]).toMatchObject({ type: 'tool-sure', state: 'input-available' });
    expect(message?.parts.at(-1)).toMatchObject({
      type: 'data-question',
      data: { run: 'one', question: 'Sure?' },
    });
  });

  test('progress is sent, but not kept in the message', async () => {
    const run = chat([{ name: 'page', input: { count: 1 } }], 'One page');
    const all = await Array.fromAsync(chunks(run([hello])));

    expect(all).toContainEqual({
      type: 'data-progress',
      data: { path: ['chat', 'page'], data: 'reading' },
      transient: true,
    });
  });

  test('errors are hidden by default, and a stop is not an error', async () => {
    await expect(end(new Error('key 123'))).resolves.toStrictEqual({
      type: 'error',
      errorText: 'Something went wrong',
    });
    await expect(end(new DOMException('gone', 'AbortError'))).resolves.toStrictEqual({
      type: 'abort',
    });
  });

  test('a tool that returns nothing has still finished', async () => {
    const quiet = tool({ ...about, id: 'quiet', input: z.object({}), run: nil });
    const own = agent({
      id: 'chat',
      name: 'Chat',
      description: 'Chats',
      instructions: '',
      model: mockModel([[{ name: 'quiet', input: {} }], 'Done']),
      tools: { quiet },
    });
    const app = start({ agents: { chat: own }, log });
    const message = await show(() => app.stream('chat', 'Hi'));

    expect(message?.parts[0]).toMatchObject({ type: 'tool-quiet', state: 'output-available' });
  });

  test('a tool in the background shows its real result, and does not cut a text', async () => {
    const over = Promise.withResolvers<string>();
    const slow = tool({
      ...about,
      id: 'slow',
      background: true,
      input: z.object({}),
      run: async () => over.promise,
    });
    const own = agent({
      id: 'chat',
      name: 'Chat',
      description: 'Chats',
      instructions: '',
      model: talking(over),
      tools: { slow },
    });
    const app = start({ agents: { chat: own }, log });
    const message = await show(() => app.stream('chat', 'Hi'));

    expect(message?.parts).toMatchObject([
      { type: 'tool-slow', state: 'output-available', output: 'over' },
      { type: 'text', text: 'One two' },
      { type: 'text', text: 'One two' },
    ]);
    expect(history([hello, message])).toMatchObject([
      { role: 'user' },
      { role: 'assistant', content: [{ type: 'call', name: 'slow' }] },
      { role: 'tool', content: [{ type: 'result', data: 'over' }] },
      { role: 'assistant', content: [{ text: 'One two' }, { text: 'One two' }] },
    ]);
  });

  test('a page that was reloaded joins the run, with what came before', async () => {
    const begun = Promise.withResolvers<string>();
    const over = Promise.withResolvers<string>();
    const slow = tool({
      ...about,
      id: 'slow',
      input: z.object({}),
      run: async () => {
        begun.resolve('begun');
        return over.promise;
      },
    });
    const own = agent({
      id: 'chat',
      name: 'Chat',
      description: 'Chats',
      instructions: '',
      model: mockModel([[{ name: 'slow', input: {} }], 'Done']),
      tools: { slow },
    });
    const app = start({ agents: { chat: own }, log });
    const first = app.stream('chat', 'Hi', { id: 'one' });
    await begun.promise;
    const message = show(() => app.follow('chat', 'one'));
    over.resolve('over');
    await first.result;

    await expect(message).resolves.toMatchObject({
      id: 'one',
      parts: [
        { type: 'tool-slow', output: 'over' },
        { type: 'text', text: 'Done' },
      ],
    });
  });
});
