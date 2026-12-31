import { series } from '#src/run/record';
import type { Event } from '#src/run/scope';
import type { Begun, Outcome, Tape } from '#src/run/tape';
import type { Events } from '#src/service/events';
import type { Logger } from '#src/service/log';

const cfg = {
  topic: 'run/',
  reply: 'feed/',
  beat: 5000,
  lost: 15_000,
  ask: 200,
  wait: 2000,
} as const;

/** Sent to the process of a run by someone who wants to follow it. */
export type FollowRequest = {
  readonly type: 'follow' | 'leave';
  readonly reply: string;
  readonly name: string;
  /** The tapes that the follower has already heard from the start. */
  readonly seen: readonly string[];
  /** Whether to tell where the run began too, for someone who has not followed it before. */
  readonly whole?: boolean;
};

export function isfollow(value: unknown): value is FollowRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    (value.type === 'follow' || value.type === 'leave')
  );
}

type Packet =
  | { readonly type: 'hello'; readonly tape: string; readonly begun?: Begun }
  | { readonly type: 'beat' }
  | { readonly type: 'events'; readonly events: readonly Event[] }
  | { readonly type: 'end'; readonly data?: unknown }
  | { readonly type: 'failed'; readonly error: string };

function ispacket(value: unknown): value is Packet {
  return typeof value === 'object' && value !== null && 'type' in value;
}

export type Source = {
  readonly events: Events;
  readonly log: Logger;
  readonly id: string;
  readonly name: string;
  readonly tape: Tape;
};

/** Answers those who follow a run of this process. */
export type Relay = (request: FollowRequest) => void;

function words(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createRelay({ events, log, id, name, tape }: Source): Relay {
  const key = crypto.randomUUID();
  const leaves = new Map<string, () => void>();

  async function serve({ reply, seen, whole }: FollowRequest, left: Promise<false>): Promise<void> {
    const pending: Event[] = [];
    async function send(packet: Packet): Promise<void> {
      try {
        await events.publish(reply, packet);
      } catch (error) {
        log.warn({ run: id, err: error }, 'An event could not be sent');
        if (packet.type === 'end') {
          await send({ type: 'failed', error: 'The result could not be sent' });
        }
      }
    }
    // What happens while a packet is sent goes into the next one.
    const flush = series(async () => {
      const batch = pending.splice(0);
      if (batch.length > 0) {
        await send({ type: 'events', events: batch });
      }
    });
    const known = seen.includes(key);
    const more = whole === true && !known ? { begun: tape.begun } : {};
    await send({ type: 'hello', tape: key, ...more });
    const stop = tape.play((event) => {
      pending.push(event);
      void flush();
    }, known);
    const timer = setInterval(() => {
      void send({ type: 'beat' });
    }, cfg.beat);
    const outcome = await Promise.race([tape.ended, left]);
    stop();
    clearInterval(timer);
    if (outcome !== false) {
      await flush();
      await send(
        outcome.ok
          ? { type: 'end', data: outcome.data }
          : { type: 'failed', error: words(outcome.error) },
      );
    }
  }

  return (request) => {
    const { type, reply } = request;
    if (type === 'leave') {
      leaves.get(reply)?.();
    } else if (request.name === name && !leaves.has(reply)) {
      const { promise, resolve } = Promise.withResolvers<false>();
      leaves.set(reply, () => {
        resolve(false);
      });
      void serve(request, promise);
    }
  };
}

export type Follower = {
  readonly id: string;
  readonly name: string;
  readonly push: (event: Event) => void;
  /** The tapes heard so far. */
  readonly seen: Set<string>;
  readonly signal: AbortSignal;
  /** Called before the events of each start of the run, with where it began. */
  readonly begun?: ((begun: Begun) => void) | undefined;
};

// Follows a run that is active in another process, until it ends there. Returns
// false if no process has it, or the one that has it is gone.
export async function join(
  events: Events,
  { id, name, push, seen, signal, begun }: Follower,
): Promise<Outcome | false> {
  const reply = cfg.reply + crypto.randomUUID();
  const { promise, resolve } = Promise.withResolvers<Outcome | false>();
  const whole = begun !== undefined;
  const request = { type: 'follow', reply, name, seen: [...seen], whole } satisfies FollowRequest;
  async function ask(): Promise<void> {
    await Promise.allSettled([events.publish(cfg.topic + id, request)]);
  }
  function quit(): void {
    resolve(false);
  }
  let silence = setTimeout(quit, cfg.wait);
  // The run may have begun so recently that its process does not listen yet.
  const asking = setInterval(() => {
    void ask();
  }, cfg.ask);
  const close = await events.subscribe(reply, (packet) => {
    clearTimeout(silence);
    clearInterval(asking);
    silence = setTimeout(quit, cfg.lost);
    if (!ispacket(packet)) {
      return;
    }
    if (packet.type === 'hello') {
      seen.add(packet.tape);
      if (packet.begun) {
        begun?.(packet.begun);
      }
    } else if (packet.type === 'events') {
      for (const event of packet.events) {
        push(event);
      }
    } else if (packet.type === 'end') {
      resolve({ ok: true, data: packet.data });
    } else if (packet.type === 'failed') {
      resolve({ ok: false, error: packet.error });
    }
  });
  signal.addEventListener('abort', quit);
  try {
    await ask();
    return await promise;
  } finally {
    signal.removeEventListener('abort', quit);
    clearInterval(asking);
    clearTimeout(silence);
    const leave = { ...request, type: 'leave' } satisfies FollowRequest;
    await Promise.allSettled([events.publish(cfg.topic + id, leave), close()]);
  }
}
