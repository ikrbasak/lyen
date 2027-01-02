import { series } from '#src/run/record';
import { newer } from '#src/history/shelf';
import type { Kept } from '#src/history/shelf';
import type { Archive, PastStep } from '#src/service/archive';
import type { Logger } from '#src/service/log';

const cfg = {
  // Steps that wait to be written. More are left out, so that a slow database cannot fill the memory.
  most: 10_000,
  // How long the end of a run waits until it is written.
  patience: 5000,
  prune: { often: 60_000, first: 1000 },
} as const;

export type WriterOptions = {
  readonly archive: Archive;
  readonly log: Logger;
  /** For how many milliseconds a run is kept. */
  readonly keep: number;
};

/** Writes what it is given soon, and together. Nothing of it throws or rejects. */
export type Writer = {
  readonly run: (run: Kept) => void;
  readonly step: (step: PastStep) => void;
  /** Resolves once all is written, or after a few seconds. */
  readonly settled: () => Promise<void>;
};

type Waiting = {
  runs: Map<string, Kept>;
  steps: PastStep[];
  /** How many steps had no room. */
  left: number;
  pruned: number;
  /** Whether nobody waits for it, because it did not answer in time. */
  slow: boolean;
};

export function createWriter({ archive, log, keep }: WriterOptions): Writer {
  const now: Waiting = { runs: new Map(), steps: [], left: 0, pruned: 0, slow: false };

  async function prune(): Promise<void> {
    const time = Date.now();
    if (keep === Infinity || time - now.pruned < cfg.prune.often) {
      return;
    }
    now.pruned = time;
    try {
      await archive.prune({ before: time - keep, first: cfg.prune.first });
    } catch (error) {
      log.warn({ err: error }, 'Old runs could not be removed from the history');
    }
  }

  const write = series(async () => {
    const { runs, steps, left } = now;
    if (runs.size === 0 && steps.length === 0) {
      return;
    }
    Object.assign(now, { runs: new Map(), steps: [], left: 0 });
    try {
      await archive.save({ runs: [...runs.values()], steps });
    } catch (error) {
      log.warn({ err: error, runs: runs.size, steps: steps.length }, 'The history was not saved');
    }
    now.slow = false;
    if (left > 0) {
      log.warn({ steps: left }, 'The history is too slow, some steps are missing');
    }
    void prune();
  });

  const res: Writer = {
    run: (run) => {
      now.runs.set(run.id, newer(now.runs.get(run.id), run));
      void write();
    },
    step: (step) => {
      if (now.steps.length < cfg.most) {
        now.steps.push(step);
      } else {
        now.left += 1;
      }
      void write();
    },
    settled: async () => {
      if (now.slow) {
        return;
      }
      const { promise, resolve } = Promise.withResolvers<'late'>();
      const timer = setTimeout(() => {
        resolve('late');
      }, cfg.patience);
      const first = await Promise.race([write(), promise]);
      clearTimeout(timer);
      if (first === 'late' && !now.slow) {
        now.slow = true;
        log.warn('The history does not answer, runs no longer wait for it');
      }
    },
  };
  return res;
}
