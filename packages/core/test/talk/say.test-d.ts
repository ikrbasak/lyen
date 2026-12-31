import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, createMemory, createStore, mockModel } from '#src/index';
import type { Said } from '#src/index';
import { log } from '#test/log';

type Deps = { user: { name: string } };

const { agent, tool, start } = createKit<Deps>();
const memory = createMemory({ store: createStore() });
const about = { name: 'Chat', description: 'Chats', instructions: '', model: mockModel([]) };
const chat = agent({ ...about, id: 'chat', memory });
const mine = agent({ ...about, id: 'mine', memory, needs: ['user'] });
const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string(),
  needs: [],
  run: async () => 'ok',
});
const app = start({ agents: { chat, mine }, tools: { work }, context: ['user'], log });
const user = { name: 'Ada' };

describe('saying something in a conversation', () => {
  test('takes a text or parts, and a thread', () => {
    expectTypeOf(app.say('chat', { prompt: 'Hi', thread: 't' })).toEqualTypeOf<Promise<Said>>();
    expectTypeOf(
      app.say(
        'chat',
        { prompt: [{ type: 'text', text: 'Hi' }], thread: 't', user: 'ada' },
        { id: '1', busy: 'stop', delay: 5 },
      ),
    ).toEqualTypeOf<Promise<Said>>();
    // @ts-expect-error the thread is missing
    expectTypeOf(app.say('chat', { prompt: 'Hi' })).not.toBeAny();
    // @ts-expect-error a text alone names no conversation
    expectTypeOf(app.say('chat', 'Hi')).not.toBeAny();
    // @ts-expect-error there is no such way
    expectTypeOf(app.say('chat', { prompt: 'Hi', thread: 't' }, { busy: 'push' })).not.toBeAny();
  });

  test('is only for agents of the app', () => {
    // @ts-expect-error a tool holds no conversation
    expectTypeOf(app.say('work', { prompt: 'Hi', thread: 't' })).not.toBeAny();
    // @ts-expect-error there is no such agent
    expectTypeOf(app.say('other', { prompt: 'Hi', thread: 't' })).not.toBeAny();
  });

  test('needs the context of the agent', () => {
    expectTypeOf(
      app.say('mine', { prompt: 'Hi', thread: 't' }, { context: { user } }),
    ).toEqualTypeOf<Promise<Said>>();
    // @ts-expect-error the user is missing
    expectTypeOf(app.say('mine', { prompt: 'Hi', thread: 't' })).not.toBeAny();
    expectTypeOf(
      // @ts-expect-error a name is a text
      app.say('mine', { prompt: 'Hi', thread: 't' }, { context: { user: { name: 1 } } }),
    ).not.toBeAny();
  });
});
