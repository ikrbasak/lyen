import { both } from '#src/history/both';
import { teller } from '#src/history/teller';
import type { Teller } from '#src/history/teller';
import { createCache } from '#src/service/cache';
import { createStore } from '#src/service/store';
import type { Services } from '#src/start';
import type { Bag } from '#src/tool/exec';
import type { Tools } from '#src/tool/tools';
import { kindof } from '#src/workload';

/** The services of an app, with those that it does without a setting. */
export type Served = Required<Pick<Services, 'store' | 'cache' | 'log'>> & {
  readonly [TKey in 'events' | 'trace']: Services[TKey];
} & { readonly teller: Teller | undefined };

export function services(opts: Services, tools: Tools<Bag>): Served {
  const { store = createStore(), cache = createCache(), events, log, trace, history } = opts;
  const own = history?.recorder;
  const tell =
    own &&
    teller(own, (name) => {
      const tool = Object.hasOwn(tools, name) ? tools[name] : undefined;
      return tool ? kindof(tool) : 'tool';
    });
  const all = trace && own ? both(trace, own.trace) : (trace ?? own?.trace);
  return { store, cache, events, log, trace: all, teller: tell };
}
