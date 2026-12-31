import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, createMemory, createStore, mockModel } from '#src/index';
import type { Heard, Message } from '#src/index';
import { log } from '#test/log';

const { agent, tool, start } = createKit();
const memory = createMemory({ store: createStore() });
const about = { name: 'Chat', description: 'Chats', instructions: '', model: mockModel([]) };
const chat = agent({ ...about, id: 'chat', memory });
const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string(),
  needs: [],
  run: async () => 'ok',
});
const app = start({ agents: { chat }, tools: { work }, log });

describe('listening to a conversation', () => {
  test('gives messages, events and pauses, each with its run', () => {
    const stream = app.listen('chat', { thread: 't', user: 'ada' }, { last: 5 });

    expectTypeOf(stream).toEqualTypeOf<AsyncIterable<Heard>>();
    expectTypeOf<Heard['run']>().toEqualTypeOf<string>();
    expectTypeOf<Extract<Heard, { type: 'message' }>['message']>().toEqualTypeOf<Message>();
    expectTypeOf<Extract<Heard, { type: 'text' | 'reasoning' }>['text']>().toEqualTypeOf<string>();
    expectTypeOf<Extract<Heard, { type: 'paused' }>['question']>().toEqualTypeOf<unknown>();
    expectTypeOf<Extract<Heard, { type: 'paused' }>['time']>().toEqualTypeOf<number>();
  });

  test('needs an agent and a thread', () => {
    // @ts-expect-error the thread is missing
    expectTypeOf(app.listen('chat', {})).not.toBeAny();
    // @ts-expect-error a tool holds no conversation
    expectTypeOf(app.listen('work', { thread: 't' })).not.toBeAny();
  });
});
