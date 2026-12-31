import type { In, Schema } from '#src/tool/schema';
import type { Store } from '#src/service/store';

/**
 * A kind of event that can start runs and wake waiting ones. Create one with
 * the `topic` function of a kit.
 *
 * @example
 * ```ts
 * const paid = topic({
 *   id: "order-paid",
 *   name: "Order paid",
 *   description: "A customer paid an order",
 *   data: z.object({ order: z.string(), total: z.number() }),
 * });
 * await app.send(paid, { order: "7", total: 20 });
 * ```
 */
export type Topic<TSchema extends Schema = Schema> = {
  /** Names it in the store. Must stay the same between versions of an app. */
  readonly id: string;
  /** What people see. */
  readonly name: string;
  /** Tells people when it happens. */
  readonly description: string;
  /** What each event carries. It is saved, so it must be plain data. */
  readonly data: TSchema;
};

type Plain = string | number | boolean;

/** Values that an event must have to count. */
export type Matching<TInput> = {
  readonly [TKey in keyof TInput as TInput[TKey] extends Plain ? TKey : never]?: TInput[TKey];
};

/** Which event to wait for, and how long. */
export type WaitOptions<TSchema extends Schema> = {
  /** Only an event that has all of these values. Any event by default. */
  readonly match?: Matching<In<TSchema>>;
  /** Milliseconds after which the wait ends without an event. Without it, the wait has no end. */
  readonly timeout?: number;
};

/** What a run waits for, as it is stored. */
export type Ticket = {
  readonly token: string;
  readonly run: string;
  readonly topic: string;
  readonly match: Readonly<Record<string, unknown>>;
  /** When the wait began. */
  readonly time?: number;
};

const enc = encodeURIComponent;

export function ticketkey({ topic, run, token }: Omit<Ticket, 'match' | 'time'>): string {
  return `wait/${enc(topic)}/${enc(run)}/${token}`;
}

// Where the events are that a run has not read yet.
export function mailof(run: string): string {
  return `got/${enc(run)}/`;
}

function mailkey({ run, token }: Pick<Ticket, 'run' | 'token'>): string {
  return mailof(run) + token;
}

export function isticket(value: unknown): value is Ticket {
  return typeof value === 'object' && value !== null && 'token' in value && 'match' in value;
}

export function fits(data: unknown, match: Ticket['match']): boolean {
  const values = new Map<string, unknown>(
    typeof data === 'object' && data !== null ? Object.entries(data) : [],
  );
  return Object.entries(match).every(
    ([key, value]) => value === undefined || values.get(key) === value,
  );
}

// Hands an event to a run that waits for it.
export async function deliver(store: Store, ticket: Ticket, data: unknown): Promise<void> {
  await store.set(mailkey(ticket), { data });
}

// Looks for an event, and asks for one if there is none yet.
export async function collect(
  store: Store,
  ticket: Ticket,
): Promise<{ readonly data?: unknown } | undefined> {
  const mail = await store.get(mailkey(ticket));
  if (typeof mail === 'object' && mail !== null) {
    return mail;
  }
  await store.set(ticketkey(ticket), { time: Date.now(), ...ticket } satisfies Ticket);
  return undefined;
}

export async function forget(store: Store, ticket: Omit<Ticket, 'match' | 'time'>): Promise<void> {
  await Promise.all([store.delete(ticketkey(ticket)), store.delete(mailkey(ticket))]);
}

// Whether a run goes on by itself, unlike one that waits for a person.
export function automatic(question: unknown): boolean {
  return (
    typeof question === 'object' &&
    question !== null &&
    'type' in question &&
    (question.type === 'sleep' || question.type === 'wait')
  );
}
