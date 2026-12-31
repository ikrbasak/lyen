type Listener = (message: string) => void;

/** The connection of a {@link Client} that only hears messages. */
export type Subscriber = {
  connect(): Promise<unknown>;
  on(event: 'error', fn: (error: Error) => void): unknown;
  subscribe(channel: string, fn: Listener): Promise<void>;
  unsubscribe(channel: string, fn: Listener): Promise<void>;
  destroy(): void;
};

/**
 * The part of a `redis` client that is used here, so that you keep your own
 * version of `redis` and share the connection with the rest of your app.
 *
 * @example
 * ```ts
 * const client: Client = await createClient({ url }).connect();
 * ```
 */
export type Client = {
  sendCommand(args: readonly string[]): Promise<unknown>;
  duplicate(): Subscriber;
};

// Sends one command. Redis takes only texts.
export type Send = (...args: readonly (string | number)[]) => Promise<unknown>;
