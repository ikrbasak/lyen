/**
 * Writes log lines. A Pino logger fits as it is.
 *
 * @example
 * ```ts
 * const app = start({ tools: { user }, deps: { db }, log: pino() });
 * ```
 */
export interface Logger {
  debug(data: object, text: string): void;
  info(data: object, text: string): void;
  warn(data: object, text: string): void;
  error(data: object, text: string): void;
}

function skip(): void {
  // Logging is off until the app is given a logger.
}

export const silent: Logger = { debug: skip, info: skip, warn: skip, error: skip };
