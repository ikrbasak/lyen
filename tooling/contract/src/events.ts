import type { Events } from '@lyen/core';
import type { Case } from '#src/case';

type Seen = { readonly topic: string; readonly data: unknown };

// Resolves once the last message has come, so nothing waits for a fixed time.
async function collect(
  own: Events,
  topics: readonly string[],
  send: () => Promise<void>,
): Promise<readonly Seen[]> {
  const seen: Seen[] = [];
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const closes = await Promise.all(
    topics.map(async (topic) =>
      own.subscribe(topic, (data) => {
        if (data === 'end') {
          resolve(true);
        } else {
          seen.push({ topic, data });
        }
      }),
    ),
  );
  await send();
  await own.publish(topics[0] ?? '', 'end');
  await promise;
  await Promise.all(closes.map(async (close) => close()));
  return seen;
}

const large = 'ä😀"'.repeat(20_000);

/** What all events must do. */
export const events: readonly Case<Events>[] = [
  {
    name: 'messages reach the subscribers of their topic, in order',
    run: async (own) =>
      collect(own, ['a/1', 'b'], async () => {
        await own.publish('a/1', { value: [1, null] });
        await own.publish('a/2', 'lost');
        await own.publish('b', 'other');
        await own.publish('a/1', { value: [1, null] });
      }),
    expected: [
      { topic: 'a/1', data: { value: [1, null] } },
      { topic: 'b', data: 'other' },
      { topic: 'a/1', data: { value: [1, null] } },
    ],
  },
  {
    name: 'every subscriber gets a message',
    run: async (own) =>
      collect(own, ['a', 'a'], async () => {
        await own.publish('a', 1);
      }),
    expected: [
      { topic: 'a', data: 1 },
      { topic: 'a', data: 1 },
    ],
  },
  {
    name: 'a message can be large',
    run: async (own) => {
      const [seen] = await collect(own, ['a'], async () => {
        await own.publish('a', large);
      });
      return seen?.data === large;
    },
    expected: true,
  },
  {
    name: 'a closed subscription gets nothing more',
    run: async (own) => {
      const seen: unknown[] = [];
      const close = await own.subscribe('a', (data) => {
        seen.push(data);
      });
      await close();
      await collect(own, ['a'], async () => {
        await own.publish('a', 1);
      });
      return seen;
    },
    expected: [],
  },
];
