import { root } from '#src/run/scope';
import type { Scope } from '#src/run/scope';
import type { Tracker } from '#src/run/track';
import type { Events } from '#src/service/events';
import type { Logger } from '#src/service/log';
import type { Store } from '#src/service/store';
import { find } from '#src/tool/exec';
import { over } from '#src/talk/next';
import { wanted } from '#src/talk/wake';
import type { Bag } from '#src/tool/exec';
import type { Tools } from '#src/tool/tools';
import { enqueue } from '#src/worker/control';
import type { Hub } from '#src/worker/hub';
import { jobs } from '#src/worker/jobs';

/** The services that every run of an app gets. */
export type Base = Pick<Scope, 'cache' | 'trace'> & {
  readonly store: Store;
  readonly log: Logger;
};

export function createHub(
  tools: Tools<Bag>,
  { saved, ends, go }: Tracker,
  { events, ...base }: Base & { readonly events: Events | undefined },
): Hub {
  const { store, log } = base;
  const hub: Hub = {
    store,
    saved,
    ends,
    events,
    log,
    jobs: jobs({
      store,
      saved,
      over: async (...ended) => over(hub, ...ended),
      wanted: async (run) => wanted({ store, saved }, run),
    }),
    bells: new Set(),
    waiting: new Map(),
    triggers: new Map(),
    tool: (name) => find(tools, name),
    has: (name) => Object.hasOwn(tools, name),
    go: async (old, { lease: { lost }, signal, mail }) => {
      const { id, name, input, state, job } = old;
      const { answer, tags } = job ?? {};
      const scope = root({ ...base, id, state, signal, answer, tags, mail, durable: true });
      return go({ name, input, context: job?.context, old, lost }, scope);
    },
    queue: async (name, input, more) => enqueue(hub, tools, { name, input, ...more }),
  };
  return hub;
}
