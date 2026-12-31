import type { Ends } from '#src/run/end';
import type { Records, Saved } from '#src/run/record';
import type { Events } from '#src/service/events';
import type { Logger } from '#src/service/log';
import type { Store } from '#src/service/store';
import type { Mail } from '#src/talk/mail';
import type { Bag, Unit } from '#src/tool/exec';
import type { LooseQueue } from '#src/worker/control';
import type { Triggers } from '#src/worker/dispatch';
import type { Jobs } from '#src/worker/jobs';
import type { Lease } from '#src/worker/lease';
import type { LooseLimits } from '#src/worker/limit';

/** Where workers hear that something is queued. */
export const topic = 'work';

/** How a worker works. */
export type WorkSettings = {
  /** How many runs may be active at once in this worker. 10 by default. */
  readonly limit?: number;
  /** Milliseconds after which another worker takes over from one that is gone. 30 seconds by default. */
  readonly lease?: number;
  /** Milliseconds between two looks at the queue. One second by default. */
  readonly poll?: number;
  /** Called after a queued run has finished. */
  readonly done?: (run: { id: string; name: string; data: unknown }) => unknown;
  /** Called after a queued run has failed for the last time. */
  readonly failed?: (run: { id: string; name: string; error: unknown }) => unknown;
};

/** One schedule, once its types no longer matter. */
export type LooseCron = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly run: string;
  readonly input: unknown;
  readonly cron: string;
  readonly zone?: string;
  readonly context?: Bag;
};

export type LooseWork = {
  readonly limits?: LooseLimits;
  readonly crons?: readonly LooseCron[];
} & WorkSettings;

/** How a worker does a run. */
export type Going = {
  readonly lease: Lease;
  readonly signal: AbortSignal;
  /** What it reads, if it is part of a conversation. */
  readonly mail: Mail | undefined;
};

/** What a worker needs from its app. */
export type Hub = {
  readonly store: Store;
  readonly saved: Records;
  readonly ends: Ends;
  readonly jobs: Jobs;
  readonly events: Events | undefined;
  readonly log: Logger;
  readonly go: (run: Saved, how: Going) => Promise<unknown>;
  readonly queue: (name: string, input: unknown, opts: LooseQueue) => Promise<string>;
  /** Whether the app has a tool of this name. A newer version may queue others. */
  readonly has: (name: string) => boolean;
  readonly tool: (name: string) => Unit;
  readonly triggers: Triggers;
  /** Called when something is queued in this process. */
  readonly bells: Set<() => void>;
  /** Called when a run changes that someone in this process waits for, by its id. */
  readonly waiting: Map<string, Set<() => void>>;
};

// Tells every worker that something is queued.
export async function ring({ bells, events, log }: Hub): Promise<void> {
  for (const wake of bells) {
    wake();
  }
  try {
    await events?.publish(topic, {});
  } catch (error) {
    // Workers also look by themselves.
    log.warn({ err: error }, 'Events failed');
  }
}

// A callback that fails must not disturb the worker.
export async function tell(log: Logger, call: () => unknown): Promise<void> {
  try {
    await call();
  } catch (error) {
    log.error({ err: error }, 'A worker callback failed');
  }
}
