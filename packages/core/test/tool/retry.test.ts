import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import { log } from '#test/log';

const { tool, start } = createKit();

// The way a provider of the AI SDK says when to come back.
function busy(responseHeaders: unknown): Error {
  return Object.assign(new Error('busy'), { responseHeaders });
}

describe('retry', () => {
  test.each([
    ['seconds', { 'retry-after': '2' }, 0, 2000],
    ['milliseconds', { 'retry-after-ms': '1500', 'retry-after': '2' }, 0, 1500],
    ['a date', { 'retry-after': 'Fri, 01 Jan 2027 00:00:03 GMT' }, 0, 3000],
    ['less than its own delay', { 'retry-after': '1' }, 5000, 5000],
    ['too long', { 'retry-after': '86400' }, 0, 60_000],
    ['a date that is over', { 'retry-after': 'Thu, 31 Dec 2026 00:00:00 GMT' }, 10, 10],
    ['nonsense', { 'retry-after': 'soon' }, 10, 10],
    ['no headers', undefined, 10, 10],
  ])('waits as long as the server asks: %s', async (_name, headers, delay, time) => {
    vi.useFakeTimers({ now: new Date('2027-01-01T00:00:00Z') });
    const work = vi.fn<() => Promise<string>>();
    work.mockRejectedValueOnce(busy(headers)).mockResolvedValueOnce('ok');
    const flaky = tool({
      id: 'flaky',
      name: 'Flaky',
      description: 'Fails once',
      input: z.string(),
      needs: [],
      retry: { max: 1, delay },
      run: async () => work(),
    });
    const res = start({ tools: { flaky }, log }).run('flaky', '');
    await vi.advanceTimersByTimeAsync(time - 1);

    expect(work).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);

    await expect(res).resolves.toBe('ok');

    vi.useRealTimers();
  });
});
