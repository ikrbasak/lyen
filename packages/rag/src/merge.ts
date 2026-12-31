import type { Match } from '@lyen/core';

// How little the first places count more than later ones. 60 is the usual value.
const cfg = { flat: 60 } as const;

// Databases score words on scales of their own, so only the order and the
// distance to the best one mean something.
export function relative(matches: readonly Match[]): readonly Match[] {
  const best = matches[0]?.score ?? 1;
  return matches.map(({ id, data, score }) => ({ id, data, score: score / best }));
}

// Joins lists by the places in them, because their scores cannot be compared
// (reciprocal rank fusion). The first in every list gets 1.
export function merge(lists: readonly (readonly Match[])[]): readonly Match[] {
  const all = new Map<string, Match>();
  for (const list of lists) {
    // A meaning with nothing in common would only fill the list.
    for (const [at, { id, data }] of list.filter((item) => item.score > 0).entries()) {
      const place = (cfg.flat + 1) / (cfg.flat + 1 + at) / lists.length;
      all.set(id, { id, data, score: (all.get(id)?.score ?? 0) + place });
    }
  }
  return [...all.values()].toSorted((left, right) => right.score - left.score);
}

// Waits for all before it fails, so that nothing is still being written when
// the caller tries again.
export async function settle(work: readonly Promise<void>[]): Promise<void> {
  const done = await Promise.allSettled(work);
  const failed = done.find(({ status }) => status === 'rejected');
  if (failed?.status === 'rejected') {
    throw failed.reason;
  }
}
