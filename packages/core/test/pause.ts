import { SuspendedError } from '#src/index';

// Waits for a run that must pause, and returns what it is waiting for.
export async function paused(run: Promise<unknown>): Promise<SuspendedError> {
  const [res] = await Promise.allSettled([run]);
  if (res.status === 'rejected' && res.reason instanceof SuspendedError) {
    return res.reason;
  }
  throw new Error('The run did not pause');
}
