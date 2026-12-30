import { describe, expect, test } from 'vitest';
import { clock } from '#src/worker/cron';

function coming(text: string, after: string, zone = 'UTC'): string {
  return new Date(clock(text, zone)(Date.parse(after))).toISOString().slice(0, 16);
}

describe('cron', () => {
  test.each([
    ['* * * * *', '2026-01-01T00:00:30Z', '2026-01-01T00:01'],
    ['*/15 * * * *', '2026-01-01T00:15:00Z', '2026-01-01T00:30'],
    ['10-30/10 5 * * *', '2026-01-01T05:20:00Z', '2026-01-01T05:30'],
    ['0 9 * * 1-5', '2026-01-02T09:00:00Z', '2026-01-05T09:00'],
    ['0 0 * * 7', '2026-01-01T00:00:00Z', '2026-01-04T00:00'],
    ['0 0 13 * 5', '2026-01-01T00:00:00Z', '2026-01-02T00:00'],
    ['0 0 29 2 *', '2026-01-01T00:00:00Z', '2028-02-29T00:00'],
    ['5,10 0 31 12 *', '2026-12-31T00:05:00Z', '2026-12-31T00:10'],
  ])('%s after %s', (text, after, expected) => {
    expect(coming(text, after)).toBe(expected);
  });

  test('uses the time of the zone', () => {
    expect(coming('0 9 * * *', '2026-01-01T00:00:00Z', 'Asia/Dhaka')).toBe('2026-01-01T03:00');
  });

  test('a time that a clock change skips or repeats comes once', () => {
    const zone = 'America/New_York';

    expect(coming('30 2 * * *', '2026-03-08T06:00:00Z', zone)).toBe('2026-03-08T07:30');
    expect(coming('30 1 * * *', '2026-11-01T05:30:00Z', zone)).toBe('2026-11-02T06:30');
  });

  test('a schedule for every hour goes on through a clock change', () => {
    expect(coming('0 * * * *', '2026-11-01T05:00:00Z', 'America/New_York')).toBe(
      '2026-11-01T06:00',
    );
  });

  test.each([
    '',
    '* * * *',
    '60 * * * *',
    '* * 0 * *',
    '5-1 * * * *',
    '*/0 * * * *',
    'a * * * *',
    '0 0 31 2 *',
  ])('rejects "%s"', (text) => {
    expect(() => clock(text, 'UTC')).toThrow(/cron/iu);
  });

  test('rejects an unknown zone', () => {
    expect(() => clock('* * * * *', 'Mars/Base')).toThrow(RangeError);
  });
});
