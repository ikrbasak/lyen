import { text, why, whys } from '#src/contract/case';
import type { ContractCase } from '#src/contract/case';
import type { Sandboxes } from '#src/sandbox';

const cfg = { long: 1000 } as const;

const names = ['a/b', 'a_b', '../a', '--rm', '', 'é', 'x'.repeat(cfg.long)];

export const many: readonly ContractCase<Sandboxes>[] = [
  {
    name: 'the same key finds the same sandbox, and another key does not',
    run: async (boxes): Promise<unknown> => {
      const ada = await boxes.open('ada');
      await ada.write('secret', 'of ada');
      const again = await boxes.open('ada');
      const bob = await boxes.open('bob');
      return {
        again: await text(again, 'secret'),
        keys: [ada.key === again.key, ada.key === bob.key],
        bob: await why(bob.read('secret')),
      };
    },
    expected: { again: 'of ada', keys: [true, false], bob: 'missing' },
  },
  {
    name: 'opened twice at once, there is one sandbox',
    run: async (boxes): Promise<unknown> => {
      const [one, other] = await Promise.all([boxes.open('ada'), boxes.open('ada')]);
      await one.write('a', 'shared');
      return text(other, 'a');
    },
    expected: 'shared',
  },
  {
    name: 'close ends one sandbox with its files, and nothing else',
    run: async (boxes): Promise<unknown> => {
      const ada = await boxes.open('ada');
      const bob = await boxes.open('bob');
      await ada.write('a', '');
      await bob.write('b', 'kept');
      await boxes.close('ada');
      await boxes.close('nobody');
      const lost = await whys(ada.read('a'), ada.run(['true']), ada.write('a', ''));
      const fresh = await boxes.open('ada');
      const { items } = await fresh.list('.');
      return { lost, items, bob: await text(bob, 'b') };
    },
    expected: { lost: ['lost', 'lost', 'lost'], items: [], bob: 'kept' },
  },
  {
    name: 'any text can be a key',
    run: async (boxes): Promise<unknown> => {
      const seen = new Set<string>();
      for (const key of names) {
        const box = await boxes.open(key);
        seen.add(box.key);
        await box.write('a', key);
        await boxes.close(key);
      }
      return seen.size;
    },
    expected: names.length,
  },
];
