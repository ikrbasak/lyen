import { createKit, mockModel } from '@lyen/core';
import type { Message, Stream } from '@lyen/core';
import { pino } from 'pino';
import { describe, expectTypeOf, test } from 'vitest';
import { history, respond } from '#src/index';

const { agent, start } = createKit<object>();
const chat = agent({
  id: 'chat',
  name: 'Chat',
  description: 'Chats',
  instructions: '',
  model: mockModel([]),
});
const app = start({ agents: { chat }, log: pino({ enabled: false }) });

describe('types of streams for useChat', () => {
  test('respond takes the stream of a run, and history gives messages', () => {
    expectTypeOf(respond(app.stream('chat', { messages: history([]) }))).toEqualTypeOf<Response>();
    expectTypeOf(respond(app.follow('chat', 'id'))).toEqualTypeOf<Response>();
    expectTypeOf(history).returns.toEqualTypeOf<readonly Message[]>();
    expectTypeOf<Stream<string>>().toExtend<Parameters<typeof respond>[0]>();
    // @ts-expect-error a result is not a stream
    expectTypeOf(respond(app.run('chat', 'Hi'))).not.toBeAny();
  });
});
