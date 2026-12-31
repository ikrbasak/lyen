import type { Guard, Side } from '#src/guard/guard';

/**
 * Blocks a text that is too long, before it costs anything.
 *
 * @param max - The most characters to allow.
 * @param on - Where to look. What people send by default.
 * @returns A guard for an agent.
 *
 * @example
 * ```ts
 * const support = agent({ ...rest, guards: [length(4000)] });
 * ```
 */
export function length(
  max: number,
  on: readonly Side[] = ['input'],
): Guard<Record<never, never>, never> {
  return {
    id: 'length',
    name: 'Length',
    description: `Allows at most ${max} characters`,
    on,
    needs: [],
    changes: false,
    check: ({ text }) =>
      text.length > max
        ? { block: `The text has ${text.length} characters, and ${max} are allowed` }
        : undefined,
  };
}

/**
 * Removes characters that people cannot see but models read, which can hide
 * instructions. Also writes the same letter always the same way.
 *
 * @param on - Where to look. What people send and tools return by default.
 * @returns A guard for an agent.
 *
 * @example
 * ```ts
 * const support = agent({ ...rest, guards: [visible()] });
 * ```
 */
export function visible(
  on: readonly Side[] = ['input', 'result'],
): Guard<Record<never, never>, never> {
  return {
    id: 'visible',
    name: 'Visible text',
    description: 'Removes hidden characters',
    on,
    needs: [],
    check: ({ text }) => ({
      // Keeps the joiner that some emoji and scripts are written with.
      text: text.normalize('NFC').replaceAll(/[[\p{Cc}\p{Cf}]--[\t\n\r\u{200C}\u{200D}]]/gv, ''),
    }),
  };
}
