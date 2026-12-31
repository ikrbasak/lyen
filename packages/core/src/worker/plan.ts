import type { Cron } from '#src/options';
import { NotFoundError } from '#src/run/error';
import type { Tools } from '#src/tool/tools';
import { parse } from '#src/tool/schema';
import { clock } from '#src/worker/cron';
import type { Hub, LooseCron } from '#src/worker/hub';

const prefix = 'plan/';

/** A schedule that was added while the app runs, as listed by `app.crons.list`. */
export type CronInfo = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** The key of the tool. */
  readonly run: string;
  readonly input: unknown;
  readonly cron: string;
  readonly zone: string;
  readonly paused: boolean;
  /** When it comes next, in milliseconds since 1970, unless it is paused. */
  readonly next: number | undefined;
};

/**
 * Schedules that change while the app runs. They are kept in the store, and any
 * worker fires them. Those that never change can be given to `app.work` instead,
 * which wins if both have the same id.
 *
 * @example
 * ```ts
 * await app.crons.set({
 *   id: `digest-${user.id}`,
 *   name: "Digest",
 *   description: "Mails what is new",
 *   run: "digest",
 *   input: { user: user.id },
 *   cron: "0 8 * * *",
 *   zone: user.zone,
 * });
 * ```
 */
export type Crons<TTools extends Tools<never>, TContext> = {
  /**
   * Adds a schedule, or replaces the one with its id, which stays paused if it
   * was. Rejects if the cron or the input is invalid.
   */
  readonly set: (cron: Cron<TTools, TContext>) => Promise<void>;
  /** Lists the schedules, sorted by id. */
  readonly list: () => Promise<readonly CronInfo[]>;
  /** Stops a schedule for now. Rejects with a {@link NotFoundError} if there is none with this id. */
  readonly pause: (id: string) => Promise<void>;
  /** Goes on with a schedule. Times that it missed do not come back. Rejects like `pause`. */
  readonly resume: (id: string) => Promise<void>;
  /** Removes a schedule, if there is one with this id. Runs that it queued go on. */
  readonly delete: (id: string) => Promise<void>;
};

/** A schedule as it is saved. */
export type Plan = {
  readonly cron: LooseCron;
  readonly paused: boolean;
  /** When it was last changed. Earlier times do not count. */
  readonly time: number;
};

function isplan(value: unknown): value is Plan {
  return typeof value === 'object' && value !== null && 'cron' in value && 'paused' in value;
}

export type LooseCrons = {
  readonly set: (cron: LooseCron) => Promise<void>;
} & Pick<Crons<Record<never, never>, unknown>, 'list' | 'pause' | 'resume' | 'delete'>;

type Place = Pick<Hub, 'store'>;

export async function plans({ store }: Place): Promise<readonly Plan[]> {
  const list = await store.list(prefix);
  return list.map(({ value }) => value).filter((value) => isplan(value));
}

export async function readplan({ store }: Place, id: string): Promise<Plan | undefined> {
  const value = await store.get(prefix + encodeURIComponent(id));
  return isplan(value) ? value : undefined;
}

// Where the last time that a schedule fired is kept.
export function markof(id: string): string {
  return `cron/${id}`;
}

function info({ cron, paused }: Plan): CronInfo {
  const { id, name, description, run, input, cron: text, zone = 'UTC' } = cron;
  const next = paused ? undefined : clock(text, zone)(Date.now());
  return { id, name, description, run, input, cron: text, zone, paused, next };
}

export function schedules(hub: Hub): LooseCrons {
  const { store } = hub;
  async function write(cron: LooseCron, paused: boolean, old: Plan | undefined): Promise<void> {
    // Each version has its own time, so that workers see every change.
    const time = Math.max(Date.now(), (old?.time ?? 0) + 1);
    await store.set(prefix + encodeURIComponent(cron.id), { cron, paused, time } satisfies Plan);
  }
  async function change(id: string, paused: boolean): Promise<void> {
    const old = await readplan(hub, id);
    if (!old) {
      throw new NotFoundError('cron', id);
    }
    await write(old.cron, paused, old);
  }
  return {
    set: async (cron): Promise<void> => {
      const { id, run, input, zone = 'UTC' } = cron;
      const tool = hub.tool(run);
      clock(cron.cron, zone);
      await parse(tool.input, input, tool.id);
      const old = await readplan(hub, id);
      await write(cron, old?.paused ?? false, old);
    },
    list: async (): Promise<readonly CronInfo[]> => {
      const all = await plans(hub);
      return all.map((plan) => info(plan));
    },
    pause: async (id) => change(id, true),
    resume: async (id) => change(id, false),
    delete: async (id): Promise<void> => {
      await store.delete(prefix + encodeURIComponent(id));
      await store.delete(markof(id));
    },
  };
}
