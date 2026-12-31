import { tracker } from '#src/run/track';
import type { Tracker } from '#src/run/track';

/** A run that has its result, as `app.watch` tells it. */
export type Finished<TInput = unknown, TData = unknown> = {
  /** The id of the run. */
  readonly id: string;
  readonly input: TInput;
  readonly data: TData;
};

type Hear = (run: Finished) => unknown;

type Watch = (name: string, hear: Hear) => () => void;

// Tells those who watch a tool about its finished runs, however they were started.
export function watched(...args: Parameters<typeof tracker>): {
  readonly active: Tracker;
  readonly watch: Watch;
} {
  const [{ log }] = args;
  const inner = tracker(...args);
  const all = new Map<string, Set<Hear>>();

  // Someone who fails must not disturb the run or the others.
  async function tell(hear: Hear, run: Finished): Promise<void> {
    try {
      await hear(run);
    } catch (error) {
      log.error({ run: run.id, err: error }, 'A watcher failed');
    }
  }

  const go: Tracker['go'] = async (call, scope) => {
    const data = await inner.go(call, scope);
    for (const hear of all.get(call.name) ?? []) {
      void tell(hear, { id: scope.id, input: call.input, data });
    }
    return data;
  };
  const watch: Watch = (name, hear) => {
    const own = all.get(name) ?? new Set();
    // Wrapped, so that the same function can watch twice.
    const each: Hear = async (run) => hear(run);
    own.add(each);
    all.set(name, own);
    return () => {
      own.delete(each);
    };
  };
  return { active: { ...inner, go }, watch };
}
