import type { Guard, Side } from '#src/guard/guard';
import { words } from '#src/service/words';

const cfg = { words: 8 } as const;

/** What {@link confidential} takes besides the text. */
export type ConfidentialOptions = {
  /** How many words in a row count as a quote. 8 by default. */
  readonly words?: number;
  /** Where to look. What the agent writes by default. */
  readonly on?: readonly Side[];
  /** Lets the agent write its answer again, so many times. Without it, a quote ends the run. */
  readonly retry?: { readonly max: number };
};

function pieces(text: string, size: number): readonly string[] {
  const all = words(text);
  const count = Math.max(0, all.length - size + 1);
  return Array.from({ length: count }, (_item, at) => all.slice(at, at + size).join(' '));
}

/**
 * Blocks an answer that quotes a text, such as the instructions of the agent.
 * It compares words, so it is fast and needs no model, and case, line breaks
 * and punctuation make no difference. It does not notice a translation, or the
 * same in other words. So keep real secrets out of instructions.
 *
 * @param text - What nobody may see.
 * @param opts - How long a quote is, and where to look.
 * @returns A guard for an agent.
 *
 * @example
 * ```ts
 * const support = agent({ ...rest, instructions, guards: [confidential(instructions)] });
 * ```
 */
export function confidential(
  text: string,
  opts: ConfidentialOptions = {},
): Guard<Record<never, never>, never> {
  const { words: max = cfg.words, on = ['output'], retry } = opts;
  // A short text counts as quoted only as a whole.
  const size = Math.max(1, Math.min(max, words(text).length));
  const known = new Set(pieces(text, size));
  const reason = 'The text quotes something confidential';
  const refusal = retry ? { retry: reason } : { block: reason };
  return {
    id: 'confidential',
    name: 'Confidential text',
    description: 'Blocks quotes of a confidential text',
    on,
    needs: [],
    changes: false,
    ...(retry && { retry }),
    check: ({ text: seen }) =>
      pieces(seen, size).some((piece) => known.has(piece)) ? refusal : undefined,
  };
}
