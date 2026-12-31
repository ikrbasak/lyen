import type { Message } from '#src/agent/message';
import { StoppedError } from '#src/run/error';
import { createRelay } from '#src/run/relay';
import { listen } from '#src/run/remote';
import type { Tape } from '#src/run/tape';
import type { Events } from '#src/service/events';
import type { Logger } from '#src/service/log';

/** A run that is active in this process. */
export type Live = {
  readonly name: string;
  readonly stop: AbortController;
  readonly inbox: Message[];
  readonly tape: Tape;
};

export async function halt(id: string, { stop, tape }: Live): Promise<void> {
  stop.abort(new StoppedError(id));
  await tape.ended;
}

type Shared = { readonly events: Events | undefined; readonly log: Logger };

// Lets other processes reach a run. Works beside the run itself, so slow or
// failing events do not hold it up.
export async function open({ events, log }: Shared, id: string, self: Live): Promise<void> {
  if (!events) {
    return;
  }
  const { name, tape, inbox } = self;
  try {
    const close = await listen(events, id, {
      stop: async () => halt(id, self),
      nudge: (message) => {
        inbox.push(message);
      },
      follow: createRelay({ events, log, id, name, tape }),
    });
    await tape.ended;
    await close();
  } catch (error) {
    log.warn({ run: id, err: error }, 'Events failed');
  }
}
