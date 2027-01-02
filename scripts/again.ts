import { setTimeout } from 'node:timers/promises';

const cfg = { second: 1000, first: 5, factor: 3, most: 45 } as const;

/**
 * Does something that depends on another service, and up to three times more if it fails. So it must
 * do no harm when it happens twice.
 *
 * @param what - What is done, for the log.
 * @param work - Does it.
 * @param passing - Whether an error may be gone a little later. By default, each one may.
 * @returns What `work` returns.
 */
export async function again<TData>(
  what: string,
  work: () => TData | Promise<TData>,
  passing: (error: unknown) => boolean = () => true,
): Promise<TData> {
  for (let wait: number = cfg.first; wait <= cfg.most; wait *= cfg.factor) {
    try {
      return await work();
    } catch (error) {
      if (!passing(error)) {
        throw error;
      }
      console.warn(`${what} failed, next try in ${wait} s: ${String(error)}`);
      await setTimeout(wait * cfg.second);
    }
  }
  return work();
}
