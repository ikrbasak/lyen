// What `@lyen/core` takes from `node:crypto`, for the browser. Only the brand page uses it.
const cfg = { time: 12, radix: 16, first: 8, zero: '0' } as const;

/**
 * Makes an id that sorts by time.
 *
 * @returns A UUID of version 7.
 */
export function randomUUIDv7(): string {
  const time = Date.now().toString(cfg.radix).padStart(cfg.time, cfg.zero);
  // All but the time and the version is the same as in version 4.
  const rest = crypto.randomUUID().replace(/^.{15}/u, '');
  return `${time.slice(0, cfg.first)}-${time.slice(cfg.first)}-7${rest}`;
}
