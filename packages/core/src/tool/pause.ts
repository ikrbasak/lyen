/** A server that asks for more is not worth the wait of a run. */
const longest = 60_000;
const second = 1000;

function headers(error: unknown): Readonly<Record<string, unknown>> {
  if (typeof error !== 'object' || error === null || !('responseHeaders' in error)) {
    return {};
  }
  const { responseHeaders: all } = error;
  return typeof all === 'object' && all !== null ? { ...all } : {};
}

// How long a server asks to wait, in milliseconds. It can say that in seconds or as a date.
function asked(error: unknown): number {
  const { 'retry-after-ms': exact, 'retry-after': usual } = headers(error);
  if (typeof exact === 'string' && Number(exact) >= 0) {
    return Number(exact);
  }
  if (typeof usual !== 'string') {
    return 0;
  }
  const time = Number(usual) * second;
  return Number.isNaN(time) ? Date.parse(usual) - Date.now() : time;
}

/**
 * Decides how long to wait before another try.
 *
 * @param error - What went wrong. Errors of AI SDK providers have the headers of the response.
 * @param delay - The least to wait, in milliseconds.
 * @returns The delay, or what the server asks for if that is longer, up to one minute.
 */
export function pause(error: unknown, delay: number): number {
  const time = asked(error);
  return Number.isNaN(time) ? delay : Math.max(delay, Math.min(time, longest));
}
