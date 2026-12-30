import { SuspendedError } from '#src/run/error';
import type { Scope } from '#src/run/scope';

/** Progress of nested work, if there is any to continue from. */
export type Saved = { readonly state: unknown } | undefined;

/**
 * Runs one part of a larger run. The part sees only its own progress, and
 * whatever it saves or pauses with is wrapped into the progress of the whole.
 *
 * @param scope - The scope of the whole.
 * @param saved - The part's own progress, if the run stopped inside it.
 * @param wrap - Turns the part's progress into that of the whole.
 * @param work - The part.
 * @returns What the part returns.
 */
export async function nest<TData>(
  scope: Scope,
  saved: Saved,
  wrap: (state: unknown) => unknown,
  work: (scope: Scope) => Promise<TData>,
): Promise<TData> {
  const { save } = scope;
  async function keep(state: unknown): Promise<void> {
    await save?.(wrap(state));
  }
  try {
    return await work({
      ...scope,
      state: saved?.state,
      answer: saved && scope.answer,
      save: save && keep,
    });
  } catch (error) {
    if (error instanceof SuspendedError) {
      const { id, question, until, state } = error;
      throw new SuspendedError({ id, question, until, state: wrap(state) });
    }
    throw error;
  }
}
