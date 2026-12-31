import type { Guard, Side, Verdict } from '#src/guard/guard';

/** Personal data that {@link pii} finds. */
export type Personal = 'email' | 'phone' | 'card' | 'iban' | 'ip' | 'secret';

/** What {@link pii} takes. */
export type PiiOptions = {
  /** What to look for. Everything by default. */
  readonly find?: readonly Personal[];
  /** Whether to refuse the text instead of hiding the data. */
  readonly block?: boolean;
  /** Where to look. Everywhere by default. */
  readonly on?: readonly Side[];
  /**
   * Checks an answer while it is written, so that people can read along. It holds back only words
   * that could still become part of a match, so it hides as much as without it. With `block`, what
   * came before the data has been shown.
   */
  readonly live?: boolean;
};

// The check digit of card numbers, so that other long numbers are left alone.
// Every second digit counts double, as the sum of its own digits.
const luhn = { double: '0246813579', base: 10 } as const;

function iscard(text: string): boolean {
  const digits = text.match(/\d/gu) ?? [];
  let sum = 0;
  let twice = false;
  for (const digit of digits.toReversed()) {
    sum += Number(twice ? luhn.double.charAt(Number(digit)) : digit);
    twice = !twice;
  }
  return sum % luhn.base === 0;
}

const always = (): boolean => true;

// In this order, because a card number also looks like a phone number.
const kinds: readonly {
  readonly kind: Personal;
  readonly find: RegExp;
  readonly sure: (text: string) => boolean;
}[] = [
  { kind: 'secret', find: /\b(?:sk|pk|rk|ghp|gho|xox[bp]|AKIA)[-_]?[\w-]{16,}/gu, sure: always },
  { kind: 'email', find: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu, sure: always },
  {
    kind: 'iban',
    find: /\b[A-Z]{2}\d{2}(?: ?[A-Z\d]{4}){3,7}(?: ?[A-Z\d]{1,3})?\b/gu,
    sure: always,
  },
  { kind: 'card', find: /\b\d(?:[ -]?\d){12,18}\b/gu, sure: iscard },
  {
    kind: 'ip',
    find: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?!$|\D)|\b(?!\.\d))){4}/gu,
    sure: always,
  },
  {
    kind: 'phone',
    find: /(?<![\w.])(?:\+|\()\d[\d ().-]{7,}\d\b|\b\d{3}[ .-]\d{3}[ .-]\d{4}\b/gu,
    sure: always,
  },
];

// Everything up to the last space or line that no match can go across. A match
// goes across a space only after a digit, a capital letter or one of `().+-`.
const settled = /^[\s\S]*(?:[^A-Z\d().+\s-]\s|\n)/u;

function cut(text: string): number {
  return settled.exec(text)?.[0].length ?? 0;
}

/**
 * Hides personal data and secrets, such as `[email]` for an address. It uses
 * patterns, so it is fast and needs no model, but it does not find names or
 * street addresses.
 *
 * @param opts - What to find, where, and whether to block.
 * @returns A guard for an agent.
 *
 * @example
 * ```ts
 * const support = agent({ ...rest, guards: [pii({ find: ["card", "secret"] })] });
 * ```
 */
export function pii(opts: PiiOptions = {}): Guard<Record<never, never>, never> {
  const { find, block = false, live = false, on = ['input', 'output', 'result'] } = opts;
  const list = kinds.filter(({ kind }) => !find || find.includes(kind));
  return {
    id: 'pii',
    name: 'Personal data',
    description: 'Hides personal data and secrets',
    on,
    needs: [],
    ...(live && { live: cut }),
    check: ({ text }): Verdict => {
      const found = new Set<Personal>();
      let res = text;
      for (const { kind, find: pattern, sure } of list) {
        res = res.replaceAll(pattern, (match) => {
          if (!sure(match)) {
            return match;
          }
          found.add(kind);
          return `[${kind}]`;
        });
      }
      const reason = `The text contains: ${[...found].join(', ')}`;
      return block && found.size > 0 ? { block: reason } : { text: res };
    },
  };
}
