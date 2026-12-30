/** Writes one line, with or without data. */
export interface Write {
  (data: object, text?: string): void;
  (text: string): void;
}

/**
 * The part of a [Pino](https://getpino.io) logger that Lyen uses. Create and
 * configure the logger yourself; Lyen only writes to it. Lines carry `run` and
 * `tool`, and errors are under `err`, where Pino expects them.
 *
 * @example
 * ```ts
 * const app = start({ tools: { user }, deps: { db }, log: pino({ level: "debug" }) });
 * ```
 */
export interface Logger {
  readonly debug: Write;
  readonly info: Write;
  readonly warn: Write;
  readonly error: Write;
  /** Creates a logger that adds `data` to every line. */
  child(data: Record<string, unknown>): Logger;
}

function skip(): void {
  // Without a logger, nothing is written.
}

export const silent: Logger = {
  debug: skip,
  info: skip,
  warn: skip,
  error: skip,
  child: () => silent,
};
