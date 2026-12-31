/** What every backend does if you do not say otherwise. */
export const usual = {
  run: { timeout: 60_000, max: 1_000_000 },
  /** For everything but programs. */
  files: { timeout: 30_000, max: 10_000_000 },
  list: 10_000,
} as const;
