// The brand page on paper, or as a PDF. `brand-print.css` has the looks, and this adds the date and the
// pictures on the first and the last page.

import { finale, sheet } from '#src/brand/sheet';

const plural = new Intl.PluralRules('en', { type: 'ordinal' });
const ends: Readonly<Record<string, string>> = { one: 'st', two: 'nd', few: 'rd' };

/**
 * Writes a date in UTC, such as `Friday, 1st Jan, 2027`.
 *
 * @param date - The date.
 * @returns The text, without the name of the time zone.
 */
export function written(date: Date): string {
  const part = (options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(date);
  const day = date.getUTCDate();
  const end = ends[plural.select(day)] ?? 'th';
  return `${part({ weekday: 'long' })}, ${day}${end} ${part({ month: 'short' })}, ${date.getUTCFullYear()}`;
}

function stamp(): void {
  const now = new Date();
  for (const one of document.querySelectorAll<HTMLTimeElement>('[data-printed]')) {
    one.textContent = `${written(now)} (UTC)`;
    one.dateTime = now.toISOString();
  }
}

/** Puts the date on the cover whenever the page is printed. */
export function print(): void {
  stamp();
  addEventListener('beforeprint', stamp);
  addEventListener(
    'beforeprint',
    () => {
      const picture = document.querySelector<SVGElement>('.cover svg');
      if (picture) {
        sheet(picture);
      }
      const last = document.querySelector<SVGElement>('.finale svg');
      if (last) {
        finale(last);
      }
    },
    { once: true },
  );
  for (const button of document.querySelectorAll('[data-print]')) {
    button.addEventListener('click', () => {
      globalThis.print();
    });
  }
}
