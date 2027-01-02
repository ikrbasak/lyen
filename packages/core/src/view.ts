import { vitals } from '#src/health';
import type { Sources, Vitals } from '#src/health';
import type { Bag } from '#src/tool/exec';
import type { Tools } from '#src/tool/tools';
import type { Peeking } from '#src/worker/peek';
import { listing } from '#src/workload';
import type { Listing } from '#src/workload';

/** What an app tells about itself and its runs. */
export type View<TTools extends Tools<never>> = Listing<TTools> & Peeking<TTools> & Vitals;

export function view(
  sources: Sources,
  tools: Tools<Bag>,
): Pick<Listing<Tools<Bag>>, 'list' | 'about'> & Vitals {
  return { ...listing(tools), ...vitals(sources, tools) };
}
