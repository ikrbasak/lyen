import type { Agent, App, Listener, Model, Speaker } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { createCall, realtime, voiced } from '#src/index';
import type { Call, CallPart, Live } from '#src/index';

declare const app: App<
  { readonly chat: Agent<{ readonly voice: Model }, 'voice', string> },
  { readonly voice: Model }
>;
declare const live: Live;
declare const model: Model;
declare const listener: Listener;
declare const speaker: Speaker;

describe('types of a call', () => {
  test('its model fits into the context of a run', () => {
    const call = createCall({
      live,
      reply: ({ text, voice, signal }) => app.stream('chat', text, { signal, context: { voice } }),
    });

    expectTypeOf(call).resolves.toEqualTypeOf<Call>();
    expectTypeOf<Extract<CallPart, { type: 'sound' }>>()
      .toHaveProperty('data')
      .toEqualTypeOf<Uint8Array>();
  });

  test('a run without the model, and a live model without a key, do not work', () => {
    expectTypeOf(realtime).returns.toEqualTypeOf<Live>();

    // @ts-expect-error the agent needs the voice
    void createCall({ live, reply: ({ text }) => app.stream('chat', text, { context: {} }) });
    // @ts-expect-error there is no key
    realtime({ model: 'gpt-realtime-2.1' });
  });

  test('a text model needs somebody who listens and somebody who speaks', () => {
    expectTypeOf(voiced({ model, listener, speaker })).toEqualTypeOf<Live>();
    expectTypeOf(
      voiced({ model, listener, speaker, detect: (frame) => frame.length > 0 }),
    ).toEqualTypeOf<Live>();

    // @ts-expect-error nobody speaks
    expectTypeOf(voiced({ model, listener })).not.toBeAny();
    // @ts-expect-error a speaker does not listen
    expectTypeOf(voiced({ model, listener: speaker, speaker })).not.toBeAny();
  });
});
