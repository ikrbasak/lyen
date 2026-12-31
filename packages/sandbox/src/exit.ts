import type { Done } from '#src/launch';
import type { Exit } from '#src/sandbox';

// What a program did, once it is clear that the sandbox itself worked.
export function exit({ code, out, err, stopped }: Done, signal: AbortSignal | undefined): Exit {
  if (stopped === 'abort') {
    signal?.throwIfAborted();
  }
  const res = { code, out: out.toString(), err: err.toString() };
  return stopped === 'time' || stopped === 'output' ? { ...res, stopped } : res;
}
