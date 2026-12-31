import type { Mark } from '#src/scorer';

/** A score from 0 to 1, and why. */
export type Grade = { readonly score: number; readonly reason?: string };

export function explain(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function grade(mark: Mark): Grade {
  const res = typeof mark === 'object' ? mark : { score: Number(mark) };
  if (!(res.score >= 0 && res.score <= 1)) {
    throw new Error(`A score must be from 0 to 1, not ${res.score}`);
  }
  return res;
}
