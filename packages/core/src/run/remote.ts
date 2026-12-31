import type { Message } from '#src/agent/message';
import { isfollow } from '#src/run/relay';
import type { Relay } from '#src/run/relay';
import type { Events } from '#src/service/events';

const cfg = { topic: 'run/', reply: 'reply/', wait: 2000, beat: 500 } as const;

type Ask = { readonly type: 'stop' } | { readonly type: 'nudge'; readonly message: Message };

type Request = Ask & { readonly reply: string };

function isrequest(value: unknown): value is Request {
  return typeof value === 'object' && value !== null && 'type' in value && 'reply' in value;
}

/** What another process can do with a run that is active in this one. */
export type Remote = {
  readonly nudge: (message: Message) => void;
  /** Resolves when the run has ended. */
  readonly stop: () => Promise<void>;
  readonly follow: Relay;
};

/**
 * Lets other processes reach a run that is active in this one.
 *
 * @param events - What connects the processes.
 * @param id - The run.
 * @param remote - What they can do with it.
 * @returns A function that ends it.
 */
export async function listen(
  events: Events,
  id: string,
  remote: Remote,
): Promise<() => Promise<void>> {
  async function answer({ reply, ...request }: Request): Promise<void> {
    if (request.type === 'nudge') {
      remote.nudge(request.message);
      await events.publish(reply, 'ended');
      return;
    }
    async function beat(): Promise<void> {
      await Promise.allSettled([events.publish(reply, 'working')]);
    }
    // Shows that this process is still alive while the run ends.
    const timer = setInterval(() => {
      void beat();
    }, cfg.beat);
    try {
      await Promise.all([beat(), remote.stop()]);
    } finally {
      clearInterval(timer);
    }
    await events.publish(reply, 'ended');
  }
  return events.subscribe(cfg.topic + id, (data) => {
    if (isfollow(data)) {
      remote.follow(data);
    } else if (isrequest(data)) {
      // Whoever asked stops waiting by itself when a reply is lost.
      void Promise.allSettled([answer(data)]);
    }
  });
}

/**
 * Reaches a run that is active in another process.
 *
 * @param events - What connects the processes.
 * @param id - The run.
 * @param ask - What to do with it. Resolves for `stop` once the run has ended.
 * @returns False if no process has the run, or the one that has it is gone.
 */
export async function reach(events: Events, id: string, ask: Ask): Promise<boolean> {
  const reply = cfg.reply + crypto.randomUUID();
  const { promise: found, resolve } = Promise.withResolvers<boolean>();
  const timer = setTimeout(resolve, cfg.wait, false);
  const close = await events.subscribe(reply, (data) => {
    if (data === 'ended') {
      resolve(true);
    } else {
      timer.refresh();
    }
  });
  try {
    await events.publish(cfg.topic + id, { ...ask, reply });
    return await found;
  } finally {
    clearTimeout(timer);
    await close();
  }
}
