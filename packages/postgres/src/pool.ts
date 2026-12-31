type Row = Readonly<Record<string, unknown>>;

type Runner = {
  query(text: string, values?: unknown[]): Promise<{ readonly rows: readonly Row[] }>;
};

type Message = { readonly channel: string; readonly payload?: string | undefined };

/** One connection of a {@link Pool}. */
export type Client = Runner & {
  on(event: 'notification', fn: (message: Message) => void): unknown;
  on(event: 'error', fn: (error: Error) => void): unknown;
  on(event: 'end', fn: () => void): unknown;
  off(event: 'error', fn: (error: Error) => void): unknown;
  release(destroy?: boolean): void;
};

/**
 * The part of a `pg` pool that is used here, so that you keep your own version
 * of `pg` and share its connections with the rest of your app.
 *
 * @example
 * ```ts
 * const pool: Pool = new pg.Pool({ connectionString });
 * ```
 */
export type Pool = Runner & { connect(): Promise<Client> };

// Two processes that create the same table at once would fail, so they take turns.
export async function setup(pool: Pool, sql: string): Promise<void> {
  await pool.query(`SELECT pg_advisory_xact_lock(5399110); ${sql}`);
}
