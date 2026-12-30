import { setTimeout } from 'node:timers/promises';
import type { Cache } from '@lyen/core';
import type { Case } from '#src/case';

const time = { long: 60_000, short: 20, wait: 40 } as const;

/** What every cache must do. */
export const cache: readonly Case<Cache>[] = [
  { name: 'get of a missing key', run: async (own) => own.get('a'), expected: undefined },
  {
    name: 'set, replace and delete',
    run: async (own) => {
      await own.set('a', { value: 1 }, time.long);
      const first = await own.get('a');
      await own.set('a', { value: 2 }, time.long);
      const second = await own.get('a');
      await own.delete('a');
      return [first, second, await own.get('a')];
    },
    expected: [{ value: 1 }, { value: 2 }, undefined],
  },
  {
    name: 'a value is gone after its time',
    run: async (own) => {
      await own.set('a', 1, time.short);
      await own.set('b', 2, time.long);
      await setTimeout(time.wait);
      return [await own.get('a'), await own.get('b')];
    },
    expected: [undefined, 2],
  },
];
