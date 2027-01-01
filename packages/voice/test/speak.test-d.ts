import type { Agent, App, Reply, Speaker, StoredMemory } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { speak } from '#src/index';
import type { Speech } from '#src/index';

type City = { readonly name: string };
declare const app: App<{ readonly chat: Agent<object, never, City> }>;
declare const speaker: Speaker;
declare const memory: StoredMemory;
declare function texts(): AsyncIterable<string>;
declare function numbers(): AsyncIterable<number>;

describe('types of speech', () => {
  test('the result is that of the run', () => {
    const thread = { memory, id: 't' };
    const stream = speak((signal) => app.stream('chat', 'Hi', { signal }), { speaker, thread });
    const promise = speak(async () => app.resume('chat', 'r', true), { speaker });

    expectTypeOf(stream).toEqualTypeOf<Speech<Reply<City>>>();
    expectTypeOf(promise).toEqualTypeOf<Speech<Reply<City>>>();
    expectTypeOf(speak(texts, { speaker })).toEqualTypeOf<Speech<undefined>>();
  });

  test('something that is no text cannot be said', () => {
    expectTypeOf(speak).toBeCallableWith(texts, { speaker });

    // @ts-expect-error numbers are no text
    speak(numbers, { speaker });
    // @ts-expect-error nobody speaks
    speak(texts, {});
  });
});
