import type { Message } from '#src/agent/message';
import type { Job } from '#src/run/record';
import { defer, look, remove } from '#src/talk/box';
import type { Part, Slip } from '#src/talk/box';
import type { Hub } from '#src/worker/hub';
import type { Lease } from '#src/worker/lease';
import { watch } from '#src/worker/watch';

/** What people have said since a run last looked. */
export type News = {
  readonly messages: readonly Message[];
  /** Whether it interrupts the open tool calls. */
  readonly cut: boolean;
  /** Leaves the messages to a run of their own. */
  readonly refuse: () => Promise<void>;
};

/** The conversation of a run, as its outermost agent sees it. */
export type Mail = {
  /**
   * Looks for messages. Those in `known` must be saved with the run, because
   * nothing else keeps them from then on.
   */
  readonly read: (known: ReadonlySet<string>) => Promise<News>;
};

/** The {@link Mail} of a run that this process has. */
export type Post = {
  readonly mail: Mail;
  /** Aborts when a message interrupts the run. */
  readonly cut: AbortSignal;
  readonly close: () => void;
};

// Where to hear that something has changed in a conversation.
export function channel(thread: string): string {
  return `talk/${thread}`;
}

function messagesof(list: readonly Slip[]): readonly Message[] {
  return list.flatMap(({ input }) => input.messages);
}

function openpart(hub: Hub, part: Part, lease: Lease): Post {
  const { store, log } = hub;
  const stop = new AbortController();
  const over = new AbortController();
  const now = { taken: new Set<string>(), watched: false };

  async function interrupted(): Promise<true | undefined> {
    try {
      const { cut } = await look(store, part, now.taken);
      return cut || undefined;
    } catch (error) {
      log.warn({ thread: part.thread, err: error }, 'The messages could not be read');
      return undefined;
    }
  }
  async function guard(): Promise<void> {
    const { signal } = over;
    const [res] = await Promise.allSettled([
      watch(hub, channel(part.thread), { signal, look: interrupted }),
    ]);
    if (res.status === 'fulfilled') {
      stop.abort(new Error('Interrupted by a new message'));
    }
  }

  const mail: Mail = {
    read: async (known) => {
      const { list, cut, old } = await look(store, part, known);
      // Another process that takes over from here on finds what was saved before.
      if (old.length > 0 && (await lease.held())) {
        for (const slip of old) {
          await remove(store, part.thread, slip);
        }
      }
      now.taken = new Set([...known, ...list.map(({ id }) => id)]);
      if (!now.watched) {
        now.watched = true;
        void guard();
      }
      return { messages: messagesof(list), cut, refuse: async () => defer(store, list) };
    },
  };
  const res: Post = {
    mail,
    cut: stop.signal,
    close: () => {
      over.abort();
    },
  };
  return res;
}

// What a run of a conversation reads. All others have none.
export function open(hub: Hub, job: Job | undefined, lease: Lease): Post | undefined {
  return job?.talk && openpart(hub, job.talk, lease);
}
