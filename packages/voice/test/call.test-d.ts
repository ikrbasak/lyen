import type { Agent, App, Model } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { createCall, realtime } from '#src/index';
import type { Call, CallPart, Live } from '#src/index';

declare const app: App<
  { readonly chat: Agent<{ readonly voice: Model }, 'voice', string> },
  { readonly voice: Model }
>;
declare const live: Live;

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
});
